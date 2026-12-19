// Google Drive backup.
// Signs in with Google Identity Services and keeps one zip (the same file as "Export all
// recipes") in a "Cookbook backups" folder in the user's Drive. The drive.file scope means
// the app can only see and change files it created itself – nothing else in the Drive.
// Drive keeps earlier versions of the file for about 30 days (File → Manage versions).
import { GOOGLE_CLIENT_ID } from './config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_NAME = 'Cookbook backups';
const FILE_NAME = 'cookbook-backup.zip';
const KEY = {
  connected: 'cookbook.drive.connected',
  email: 'cookbook.drive.email',
  last: 'cookbook.drive.lastBackup',   // start time of the last successful backup
  dirty: 'cookbook.drive.changedAt'    // time of the last change to the recipes
};
const TOKEN_KEY = 'cookbook.drive.token'; // sessionStorage: gone when the app is closed

/** Thrown when Google needs the user to sign in again (needs a tap, so a popup is allowed). */
export class NeedsSignIn extends Error {
  constructor() { super('Sign in to Google again to back up'); this.name = 'NeedsSignIn'; }
}

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} }
};

export const configured = () => !!GOOGLE_CLIENT_ID;
export const isConnected = () => configured() && ls.get(KEY.connected) === '1';
export const accountEmail = () => ls.get(KEY.email) || '';
export const lastBackup = () => Number(ls.get(KEY.last)) || 0;
export const hasPending = () => (Number(ls.get(KEY.dirty)) || 0) > lastBackup();

// ---------- status, for the Settings screen ----------
// state: 'idle' | 'working' | 'signin' | 'error'
export const status = { state: 'idle', message: '' };
export const events = new EventTarget();
function setStatus(state, message = '') {
  status.state = state;
  status.message = message;
  events.dispatchEvent(new Event('change'));
}

// ---------- sign-in ----------
let token = null;
try { token = JSON.parse(sessionStorage.getItem(TOKEN_KEY)); } catch {}
const tokenValid = () => !!(token && token.value && token.exp > Date.now() + 60000);

function dropToken() {
  token = null;
  try { sessionStorage.removeItem(TOKEN_KEY); } catch {}
}

let gisPromise = null;
/** Loads Google's sign-in script. Called early so a tap can open the popup right away. */
export function preload() {
  if (!configured()) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      if (window.google?.accounts?.oauth2) return resolve();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { gisPromise = null; s.remove(); reject(new Error('Couldn’t reach Google – check your connection')); };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

/** Opens Google's sign-in popup. Must start from a tap. */
async function signIn(consent) {
  await preload();
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      login_hint: accountEmail() || undefined,
      callback: (r) => {
        if (r.error) return reject(new Error(r.error === 'access_denied' ? 'Google access wasn’t allowed' : (r.error_description || r.error)));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return reject(new Error('Tick the Google Drive box to allow backups'));
        token = { value: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token)); } catch {}
        resolve();
      },
      error_callback: (e) => reject(new Error(e && e.type === 'popup_closed' ? 'Sign-in was closed' : 'Google sign-in didn’t open – allow pop-ups and try again'))
    });
    client.requestAccessToken({ prompt: consent ? 'consent' : '' });
  });
}

/**
 * Call first thing in a tap that changes recipes (Save, Delete, reorder…). If Google's
 * one-hour pass has run out or is about to, renews it now: Google only lets a sign-in
 * window open straight after a tap. For an account that already allowed access, the
 * window flashes and closes by itself. If it can't open, the reminder takes over.
 */
let renewing = null;
export function renewOnTap() {
  if (!isConnected() || renewing) return;
  if (token && token.exp > Date.now() + 5 * 60000) return;
  if (!window.google?.accounts?.oauth2) return; // sign-in script not loaded (offline)
  renewing = signIn(false)
    .catch((err) => console.warn('Google pass not renewed', err))
    .finally(() => { renewing = null; });
}

// ---------- Drive API ----------
async function api(url, opts = {}) {
  if (!tokenValid()) throw new NeedsSignIn();
  let res;
  try {
    res = await fetch(url.startsWith('https:') ? url : API + url, {
      ...opts,
      headers: { Authorization: `Bearer ${token.value}`, ...(opts.headers || {}) }
    });
  } catch {
    throw new Error('No internet connection');
  }
  if (res.status === 401) { dropToken(); throw new NeedsSignIn(); }
  if (opts.allow404 && res.status === 404) return null;
  if (!res.ok) {
    let msg = `Google Drive error ${res.status}`;
    try { const j = await res.json(); if (j.error && j.error.message) msg = j.error.message; } catch {}
    if (res.status === 403 && /storage quota/i.test(msg)) msg = 'Your Google Drive is full';
    throw new Error(msg);
  }
  return res;
}

const q = (s) => encodeURIComponent(s);

async function findFolder() {
  const res = await api(`files?q=${q(`name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`)}&fields=files(id)&orderBy=createdTime&spaces=drive`);
  const { files } = await res.json();
  return files.length ? files[0].id : null;
}

async function ensureFolder() {
  const found = await findFolder();
  if (found) return found;
  const res = await api('files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' })
  });
  return (await res.json()).id;
}

/** The newest backup file the app made, or null. */
async function findBackup(folderId) {
  const folder = folderId || await findFolder();
  if (!folder) return null;
  const res = await api(`files?q=${q(`name='${FILE_NAME}' and '${folder}' in parents and trashed=false`)}&fields=files(id,modifiedTime,size)&orderBy=modifiedTime desc&spaces=drive`);
  const { files } = await res.json();
  return files[0] || null;
}

/** Uploads the zip, replacing the existing file's content (Drive keeps the old version). */
async function upload(blob, folderId, fileId) {
  const meta = fileId ? {} : { name: FILE_NAME, parents: [folderId], mimeType: 'application/zip' };
  const start = await api(`${UPLOAD}${fileId ? '/' + fileId : ''}?uploadType=resumable&fields=id`, {
    method: fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/zip', 'X-Upload-Content-Length': String(blob.size) },
    body: JSON.stringify(meta),
    allow404: !!fileId
  });
  if (!start) return upload(blob, folderId, null); // the file was deleted from Drive: make a new one
  const session = start.headers.get('Location');
  if (!session) throw new Error('Google Drive didn’t accept the upload');
  let res;
  try {
    res = await fetch(session, { method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: blob });
  } catch {
    throw new Error('No internet connection');
  }
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
}

// ---------- the app plugs in how to build and restore a backup ----------
let buildZip = null;      // async () => Blob
let restoreZip = null;    // async (blob) => void
let countRecipes = null;  // async () => number
export function init(opts) {
  ({ buildZip, restoreZip, countRecipes } = opts);
  addEventListener('online', () => { if (isConnected() && hasPending()) schedule(1000); });
  // closing or switching away from the app: send waiting changes now
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && isConnected() && hasPending() && tokenValid()) { clearTimeout(timer); autoBackup(); }
  });
  if (!isConnected()) return;
  preload().catch(() => {});
  if (hasPending()) schedule(1500);
}

// ---------- backup / restore ----------
let running = null;

/** Backs up now. With interactive (from a tap) it may open Google sign-in. */
export function backup({ interactive = false } = {}) {
  if (running) return running;
  running = (async () => {
    setStatus('working');
    try {
      if (!tokenValid() && renewing) await renewing;
      if (!tokenValid()) {
        if (!interactive) throw new NeedsSignIn();
        await signIn(false);
      }
      const started = Date.now();
      const blob = await buildZip();
      const folder = await ensureFolder();
      const existing = await findBackup(folder);
      await upload(blob, folder, existing && existing.id);
      ls.set(KEY.last, String(started));
      setStatus('idle');
    } catch (err) {
      setStatus(err instanceof NeedsSignIn ? 'signin' : 'error', err.message);
      throw err;
    } finally {
      running = null;
    }
  })();
  return running;
}

let timer = 0;
let askedToSignIn = false;
function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(autoBackup, ms);
}

async function autoBackup() {
  if (!isConnected() || !hasPending()) return;
  if (running) { await running.catch(() => {}); return schedule(500); }
  try {
    await backup();
  } catch (err) {
    if (err instanceof NeedsSignIn && !askedToSignIn) {
      askedToSignIn = true; // once per app session; Settings shows it after that
      events.dispatchEvent(new Event('needsignin'));
    }
    return;
  }
  if (hasPending()) schedule(500); // something changed while uploading
}

/** Call after any change to the recipes. */
export function noteChange() {
  ls.set(KEY.dirty, String(Date.now()));
  if (!isConnected()) return;
  events.dispatchEvent(new Event('change'));
  schedule(4000);
}

/**
 * First connection on this phone: sign in, then merge any backup already in Drive
 * (so a new phone gets its recipes back), then back up everything.
 * Returns what happened, for a message.
 */
export async function connect() {
  setStatus('working');
  try {
    await signIn(true);
    const about = await (await api('about?fields=user(emailAddress)')).json();
    ls.set(KEY.email, (about.user && about.user.emailAddress) || '');
    ls.set(KEY.connected, '1');
    const existing = await findBackup();
    if (existing) {
      const blob = await (await api(`files/${existing.id}?alt=media`)).blob();
      await restoreZip(blob);
    }
    ls.set(KEY.dirty, String(Date.now()));
    setStatus('idle');
    if (await countRecipes()) await backup();
    return { restored: !!existing };
  } catch (err) {
    setStatus(err instanceof NeedsSignIn ? 'signin' : 'error', err.message);
    throw err;
  }
}

/** Downloads the Drive backup and merges it into this phone's recipes. */
export async function restore() {
  setStatus('working');
  try {
    if (!tokenValid()) await signIn(false);
    const existing = await findBackup();
    if (!existing) { setStatus('idle'); return false; }
    const blob = await (await api(`files/${existing.id}?alt=media`)).blob();
    setStatus('idle');
    await restoreZip(blob);
    return true;
  } catch (err) {
    setStatus(err instanceof NeedsSignIn ? 'signin' : 'error', err.message);
    throw err;
  }
}

/** Stops backing up from this phone. The backup file stays in Drive. */
export function disconnect() {
  try { if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token.value, () => {}); } catch {}
  dropToken();
  clearTimeout(timer);
  [KEY.connected, KEY.email, KEY.last].forEach(ls.del);
  setStatus('idle');
}
