import * as db from './db.js';
import { preparePhoto } from './photos.js';
import { decodeRecipe, shareText, whatsappUrl, LIMITS, MAX_CAPTION, MAX_SHARED_PHOTOS } from './share.js';
import { recipePicture, canSendPicture } from './snapshot.js';
import { makeZip, readZip } from './zip.js';
import * as drive from './drive.js';
import { esc, icons, toast, relativeDate, fullDate, normalize, plural, formatBytes } from './ui.js';

const APP_VERSION = '0.6.4';
const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet-root');

// ---------- object URLs for photos (released when leaving a screen) ----------
let urls = [];
const objUrl = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
const releaseUrls = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; };

// ---------- navigation ----------
// Screens: #/ home · #/recipe/<id> · #/edit/<id> · #/new · #/settings · #r=<data> shared recipe
let leaveGuard = null;   // set by the edit screen while there are unsaved changes
let guardHash = null;
let currentView = null;
let homeScroll = 0;
let homeQuery = '';

const depth = () => (history.state && history.state.d) || 0;

function go(hash) {
  if (leaveGuard && !leaveGuard()) return;
  leaveGuard = null;
  history.pushState({ d: depth() + 1 }, '', hash);
  route();
}

function goBack(fallback) {
  if (depth() > 0) history.back();
  else { history.replaceState(null, '', fallback); route(); }
}

function replaceWith(hash) {
  history.replaceState(history.state, '', hash);
  route();
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#/"]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  go(a.getAttribute('href'));
});

window.addEventListener('popstate', () => {
  if (leaveGuard && location.hash !== guardHash) {
    if (!leaveGuard()) { history.pushState({ d: depth() + 1 }, '', guardHash); return; }
    leaveGuard = null;
  }
  route();
});

async function route() {
  if (currentView === 'home') homeScroll = window.scrollY;
  closeSheet();
  releaseUrls();
  const hash = location.hash;
  try {
    if (hash.startsWith('#r=')) return await showImport(hash.slice(3));
    const [view, id] = hash.replace(/^#\/?/, '').split('/');
    if (view === 'recipe' && id) return await viewRecipe(decodeURIComponent(id));
    if (view === 'edit' && id) return await viewEdit(decodeURIComponent(id));
    if (view === 'new') return await viewEdit(null);
    if (view === 'settings') return await viewSettings();
    return await viewHome();
  } catch (err) {
    console.error(err);
    currentView = 'error';
    $app.innerHTML = `<div class="screen center-screen"><h1 class="h-display">Something went wrong</h1>
      <p class="muted">${esc(err.message || err)}</p><a class="btn btn-primary" href="#/">Back to my cookbook</a></div>`;
  }
}

function setView(name, title, html) {
  if (name !== 'home') arranging = false;
  currentView = name;
  document.title = title ? `${title} · Cookbook` : 'Cookbook';
  $app.innerHTML = html;
  window.scrollTo(0, name === 'home' ? homeScroll : 0);
}

// ---------- install (PWA) ----------
let installPrompt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if ((currentView === 'empty' || currentView === 'settings') && !leaveGuard) route();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  toast('Cookbook is installed');
  if (currentView === 'empty' || currentView === 'settings') route();
});

async function promptInstall() {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  route();
}

// ---------- home ----------
const SORTS = {
  edited: { label: 'Recently edited', fn: (a, b) => b.updatedAt - a.updatedAt },
  added: { label: 'Newest first', fn: (a, b) => b.createdAt - a.createdAt },
  az: { label: 'A–Z', fn: (a, b) => collator.compare(a.title, b.title) },
  // own order; recipes never arranged (no pos) go on top, newest first
  mine: { label: 'My order', fn: (a, b) => (a.pos ?? -1) - (b.pos ?? -1) || b.createdAt - a.createdAt }
};
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const SORT_KEY = 'cookbook.sort';
let sortBy = SORTS[localStorage.getItem(SORT_KEY)] ? localStorage.getItem(SORT_KEY) : 'edited';
let arranging = false;   // home screen is in drag-to-reorder mode

function setSort(key) {
  sortBy = key;
  try { localStorage.setItem(SORT_KEY, key); } catch {}
}

async function viewHome() {
  const recipes = (await db.listRecipes()).sort(SORTS[sortBy].fn);
  if (!recipes.length) { arranging = false; return viewEmpty(); }

  const covers = await db.getPhotos(recipes.map((r) => r.photoIds[0]).filter(Boolean));
  const coverUrl = new Map();
  covers.forEach((p) => p && coverUrl.set(p.id, objUrl(p.thumb || p.blob)));

  if (arranging) homeQuery = '';
  setView('home', '', `
    <div class="screen home${arranging ? ' arranging' : ''}">
      <div class="home-top">
        <header class="home-header">
          <div>
            <h1 class="h-display">My Cookbook</h1>
            <p class="muted">${plural(recipes.length, 'recipe')}</p>
          </div>
          <a class="round-btn" href="#/settings" aria-label="Settings">${icons.gear}</a>
        </header>
        ${arranging ? '' : `<div class="search">
          ${icons.search}
          <label for="search" class="sr-only">Search recipes</label>
          <input id="search" type="search" dir="auto" placeholder="Search recipes or ingredients" autocomplete="off">
        </div>`}
        <div class="list-bar">
          <span class="section-label" id="list-label"></span>
          ${arranging
            ? '<button type="button" class="btn btn-green btn-small" id="arrange-done">Done</button>'
            : `<button type="button" class="sort-btn" id="sort" aria-haspopup="dialog">${icons.sort}<span>Sort</span></button>`}
        </div>
      </div>
      <div class="cards" id="list"></div>
      ${arranging ? '' : `<a class="fab" href="#/new">${icons.plus}<span>New recipe</span></a>`}
    </div>`);

  const index = recipes.map((r) => ({ r, text: normalize(r.title + '\n' + r.ingredients.join('\n')) }));
  const $list = document.getElementById('list');
  const $label = document.getElementById('list-label');

  const cardInner = (r) => {
    const cover = r.photoIds[0] && coverUrl.get(r.photoIds[0]);
    const photos = r.photoIds.length ? plural(r.photoIds.length, 'photo') : 'no photos yet';
    return `${cover ? `<img class="thumb" src="${cover}" alt="" loading="lazy">` : `<div class="thumb thumb-empty">${icons.pot}</div>`}
      <div class="card-body">
        <span class="card-title" dir="auto">${esc(r.title)}</span>
        <span class="card-meta">${plural(r.ingredients.length, 'ingredient')} · ${photos}</span>
        <span class="card-date">Edited ${relativeDate(r.updatedAt)}</span>
      </div>`;
  };

  if (arranging) {
    $label.textContent = 'Drag to reorder';
    $list.innerHTML = recipes.map((r) => `<div class="card" data-id="${esc(r.id)}">
        ${cardInner(r)}<span class="grip card-grip" aria-hidden="true">${icons.grip}</span>
      </div>`).join('');
    document.getElementById('arrange-done').addEventListener('click', () => { arranging = false; viewHome(); });
    enableCardDrag($list, async (ids) => {
      setSort('mine');
      try { await db.setOrder(ids); } catch (err) { console.error(err); toast('Couldn’t save the new order'); }
    });
    return;
  }

  const $search = document.getElementById('search');
  const render = () => {
    const q = normalize(homeQuery).trim();
    const shown = q ? index.filter((x) => q.split(/\s+/).every((w) => x.text.includes(w))).map((x) => x.r) : recipes;
    $label.textContent = q ? (shown.length ? `${shown.length} match${shown.length === 1 ? '' : 'es'}` : 'No matches') : SORTS[sortBy].label;
    $list.innerHTML = shown.map((r) => `<a class="card" href="#/recipe/${encodeURIComponent(r.id)}">${cardInner(r)}</a>`).join('');
  };
  $search.value = homeQuery;
  $search.addEventListener('input', () => { homeQuery = $search.value; render(); });
  document.getElementById('sort').addEventListener('click', () => openSortSheet(recipes));
  render();
}

function openSortSheet(recipes) {
  const opts = Object.entries(SORTS).map(([key, s]) => `
    <button type="button" class="row-btn sort-option" data-sort="${key}" aria-pressed="${key === sortBy}">
      <span class="grow">${s.label}</span>${key === sortBy ? icons.check : ''}
    </button>`).join('');
  $sheet.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-handle"></div>
      <h2 id="sheet-title" class="h-section">Sort recipes</h2>
      <div class="panel list-panel">${opts}</div>
      <button type="button" class="btn btn-dashed" id="arrange">${icons.grip}<span>Arrange my own order</span></button>
    </section>`;
  $sheet.querySelector('[data-close]').addEventListener('click', closeSheet);
  $sheet.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    setSort(b.dataset.sort);
    closeSheet();
    viewHome();
  }));
  document.getElementById('arrange').addEventListener('click', async () => {
    // start from the order on screen, so switching from A–Z keeps A–Z as the starting point
    if (sortBy !== 'mine') {
      try { await db.setOrder(recipes.map((r) => r.id)); } catch (err) { console.error(err); }
      setSort('mine');
    }
    arranging = true;
    closeSheet();
    window.scrollTo(0, 0);
    viewHome();
  });
}

/** Drag cards by their grip; scrolls the page when dragging near the top or bottom. */
function enableCardDrag($list, onDrop) {
  $list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.grip');
    if (!grip) return;
    e.preventDefault();
    const card = grip.closest('.card');
    const startOrder = [...$list.children].map((c) => c.dataset.id).join();
    let lastY = e.clientY;
    let timer = 0;
    card.classList.add('dragging');
    // stop the browser's scroll anchoring from fighting the auto-scroll as the card moves
    document.documentElement.style.overflowAnchor = 'none';

    const place = () => {
      let before = null;
      for (const c of $list.children) {
        if (c === card) continue;
        const b = c.getBoundingClientRect();
        if (lastY < b.top + b.height / 2) { before = c; break; }
      }
      if (before !== card.nextSibling) $list.insertBefore(card, before);
    };
    // speed depends on how deep into the edge zone the finger is, up to ~1.2 screens a second
    let lastT = performance.now();
    const autoScroll = () => {
      const t = performance.now();
      const ms = Math.min(t - lastT, 100);
      lastT = t;
      const top = document.querySelector('.home-top').getBoundingClientRect().bottom;
      const zone = 70;
      let depthIn = 0;
      if (lastY < top + zone) depthIn = -Math.min(1, (top + zone - lastY) / zone);
      else if (lastY > innerHeight - zone) depthIn = Math.min(1, (lastY - (innerHeight - zone)) / zone);
      const dy = Math.round(depthIn * ms * 1.0);
      if (dy) { window.scrollBy(0, dy); place(); }
    };
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      lastY = ev.clientY;
      place();
    };
    const end = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      clearInterval(timer);
      document.documentElement.style.overflowAnchor = '';
      card.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      const ids = [...$list.children].map((c) => c.dataset.id);
      if (ids.join() !== startOrder) { drive.renewOnTap(); onDrop(ids); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    timer = setInterval(autoScroll, 16);
  });
}

function installCard() {
  if (isStandalone() || !installPrompt) return '';
  return `<div class="install-card">
    <span class="install-icon">${icons.phone}</span>
    <div class="install-text"><strong>Install on your phone</strong><span>Opens like an app, works offline.</span></div>
    <button type="button" class="btn btn-green btn-small" data-install>Install</button>
  </div>`;
}

function viewEmpty() {
  setView('empty', '', `
    <div class="screen empty">
      <header class="home-header"><h1 class="h-display">My Cookbook</h1>
        <a class="round-btn" href="#/settings" aria-label="Settings">${icons.gear}</a></header>
      ${installCard()}
      <div class="empty-body">
        <svg width="132" height="112" viewBox="0 0 132 112" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M22 50h88v10c0 24-18 40-40 40h-8c-22 0-40-16-40-40z" fill="#F1D9C9" stroke="#7A3A12" stroke-width="3"/>
          <path d="M14 50h104" stroke="#7A3A12" stroke-width="3"/>
          <path d="M110 58h10a6 6 0 0 1 0 12h-12" stroke="#7A3A12" stroke-width="3"/>
          <path d="M48 36c0-6 6-6 6-14M66 36c0-6 6-6 6-14M84 36c0-6 6-6 6-14" stroke="#C2410C" stroke-width="3"/>
        </svg>
        <h2 class="h-display h-md">Your cookbook is empty</h2>
        <p class="muted">Start with a dish you make all the time. Add the ingredients, write how you cook it, snap a photo.</p>
        <a class="btn btn-primary btn-pill" href="#/new">${icons.plus}<span>Add your first recipe</span></a>
        <a class="link" href="#/settings">Restore from a backup</a>
      </div>
    </div>`);
  $app.querySelector('[data-install]')?.addEventListener('click', promptInstall);
}

// ---------- recipe page ----------
function instructionsHtml(text) {
  return text.replace(/\s+$/, '').split('\n')
    .map((line) => (line.trim() ? `<p dir="auto">${esc(line)}</p>` : '<div class="para-gap"></div>'))
    .join('');
}

function notFound() {
  setView('missing', 'Not found', `<div class="screen center-screen">
    <h1 class="h-display h-md">This recipe isn’t here</h1>
    <p class="muted">It may have been deleted.</p>
    <a class="btn btn-primary btn-pill" href="#/">Back to my cookbook</a></div>`);
}

async function viewRecipe(id) {
  const r = await db.getRecipe(id);
  if (!r) return notFound();
  const photos = (await db.getPhotos(r.photoIds)).filter(Boolean);
  const big = photos.map((p) => objUrl(p.blob));
  const small = photos.map((p) => objUrl(p.thumb || p.blob));
  const editHref = `#/edit/${encodeURIComponent(r.id)}`;
  const dates = r.updatedAt - r.createdAt > 60000
    ? `Added ${fullDate(r.createdAt)} · Edited ${relativeDate(r.updatedAt)}`
    : `Added ${fullDate(r.createdAt)}`;

  setView('recipe', r.title, `
    <article class="screen recipe">
      ${photos.length ? `
      <div class="hero">
        <div class="hero-track" id="hero-track">
          ${big.map((u, i) => `<img src="${u}" alt="Photo ${i + 1} of ${big.length}" data-i="${i}">`).join('')}
        </div>
        ${photos.length > 1 ? `<span class="hero-count" id="hero-count">1 / ${photos.length}</span>` : ''}
        <button type="button" class="round-btn hero-back" data-back aria-label="Back to cookbook">${icons.back}</button>
        <a class="pill-btn hero-edit" href="${editHref}">${icons.edit}<span>Edit</span></a>
      </div>` : `
      <div class="topbar">
        <button type="button" class="round-btn" data-back aria-label="Back to cookbook">${icons.back}</button>
        <a class="pill-btn" href="${editHref}">${icons.edit}<span>Edit</span></a>
      </div>`}
      <div class="content">
        <div class="title-block">
          <h1 class="h-display h-lg" dir="auto">${esc(r.title)}</h1>
          <p class="meta">${dates}</p>
        </div>
        ${r.ingredients.length ? `
        <section class="panel">
          <h2 class="h-section">Ingredients</h2>
          <ul class="ing-view">${r.ingredients.map((x) => `<li dir="auto">${esc(x)}</li>`).join('')}</ul>
        </section>` : ''}
        ${r.instructions.trim() ? `
        <section class="stack">
          <h2 class="h-section">Instructions</h2>
          <div class="instructions">${instructionsHtml(r.instructions)}</div>
        </section>` : ''}
        ${photos.length ? `
        <section class="stack">
          <h2 class="h-section">Photos</h2>
          <div class="photo-grid">${small.map((u, i) => `<button type="button" class="photo-tile" data-view="${i}" aria-label="Open photo ${i + 1}"><img src="${u}" alt=""></button>`).join('')}</div>
        </section>` : ''}
        <button type="button" class="btn btn-green btn-pill btn-block" id="share">${canSendPicture() ? `<span>Share</span>${icons.share}` : `${icons.chat}<span>Share on WhatsApp</span>`}</button>
      </div>
    </article>`);

  $app.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => goBack('#/')));

  const track = document.getElementById('hero-track');
  const count = document.getElementById('hero-count');
  if (track && count) {
    track.addEventListener('scroll', () => {
      const i = Math.round(Math.abs(track.scrollLeft) / track.clientWidth);
      count.textContent = `${i + 1} / ${photos.length}`;
    }, { passive: true });
  }
  track?.addEventListener('click', (e) => { const img = e.target.closest('img'); if (img) openViewer(big, +img.dataset.i); });
  $app.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => openViewer(big, +b.dataset.view)));

  // Drawn ahead of time: the phone only opens its share menu right after a tap.
  const picture = canSendPicture()
    ? recipePicture(r, photos[0]?.blob).catch((err) => { console.error(err); return null; })
    : null;
  document.getElementById('share').addEventListener('click', () => shareRecipe(r, photos, picture));
}

function openViewer(list, start) {
  $sheet.innerHTML = `<div class="viewer" role="dialog" aria-label="Photo viewer">
    <div class="viewer-track">${list.map((u, i) => `<img src="${u}" alt="Photo ${i + 1} of ${list.length}">`).join('')}</div>
    <button type="button" class="round-btn viewer-close" aria-label="Close photo">${icons.close}</button>
  </div>`;
  const track = $sheet.querySelector('.viewer-track');
  requestAnimationFrame(() => { track.scrollLeft = start * track.clientWidth; });
  $sheet.querySelector('.viewer-close').addEventListener('click', closeSheet);
  $sheet.querySelector('.viewer').focus?.();
}

function closeSheet() { $sheet.innerHTML = ''; }

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $sheet.firstChild) closeSheet(); });

// ---------- new / edit ----------
let rowKey = 0;
const nextKey = () => `k${++rowKey}`;

async function viewEdit(id) {
  const existing = id ? await db.getRecipe(id) : null;
  if (id && !existing) return notFound();

  const st = {
    ingredients: (existing ? existing.ingredients : []).map((t) => ({ k: nextKey(), t })),
    photos: [],      // { id, url, isNew }
    added: [],       // { id, blob, thumb }
    removed: [],     // ids of saved photos to delete
    dirty: false,
    busy: false
  };
  if (!st.ingredients.length) st.ingredients.push({ k: nextKey(), t: '' });
  if (existing) {
    const photos = (await db.getPhotos(existing.photoIds)).filter(Boolean);
    st.photos = photos.map((p) => ({ id: p.id, url: objUrl(p.thumb || p.blob), isNew: false }));
  }

  setView('edit', existing ? `Edit ${existing.title}` : 'New recipe', `
    <div class="screen edit">
      <header class="edit-bar">
        <button type="button" class="text-btn" id="cancel">Cancel</button>
        <h1 class="edit-title">${existing ? 'Edit recipe' : 'New recipe'}</h1>
        <button type="button" class="btn btn-primary btn-small" id="save">Save</button>
      </header>
      <div class="content form">
        <div class="field">
          <label for="title" class="label">Title</label>
          <input id="title" class="input input-title" dir="auto" maxlength="${LIMITS.title}" autocomplete="off" placeholder="e.g. Grandma's chicken soup">
        </div>
        <section class="field">
          <div class="label-row"><h2 class="label">Ingredients</h2><span class="hint">Drag to reorder</span></div>
          <div class="ing-list" id="ing"></div>
          <button type="button" class="btn-dashed" id="add-ing">${icons.plus}<span>Add ingredient</span></button>
          <p class="hint">Tip: paste a whole list – each line becomes an ingredient.</p>
        </section>
        <div class="field">
          <label for="steps" class="label">Instructions</label>
          <textarea id="steps" class="input textarea" dir="auto" rows="8" maxlength="${LIMITS.instructions}" placeholder="Write it the way you'd tell a friend…"></textarea>
        </div>
        <section class="field">
          <h2 class="label">Photos</h2>
          <div class="photo-grid" id="photos"></div>
          <input type="file" id="file" accept="image/*" multiple hidden>
          <p class="hint">Take a picture or pick from the gallery. Photos are shrunk to save space.</p>
        </section>
        ${existing ? '<button type="button" class="btn-danger" id="delete">Delete recipe</button>' : ''}
      </div>
    </div>`);

  const $title = document.getElementById('title');
  const $steps = document.getElementById('steps');
  const $ing = document.getElementById('ing');
  const $photos = document.getElementById('photos');
  const $file = document.getElementById('file');
  $title.value = existing ? existing.title : '';
  $steps.value = existing ? existing.instructions : '';

  const markDirty = () => { st.dirty = true; };
  leaveGuard = () => !st.dirty || confirm('Discard your changes?');
  guardHash = location.hash;

  const grow = () => { $steps.style.height = 'auto'; $steps.style.height = Math.max(200, $steps.scrollHeight + 2) + 'px'; };
  $steps.addEventListener('input', () => { markDirty(); grow(); });
  $title.addEventListener('input', markDirty);
  requestAnimationFrame(grow);
  if (!existing) $title.focus();

  // ingredients
  const renderIngredients = (focusKey) => {
    $ing.innerHTML = st.ingredients.map((row, i) => `
      <div class="ing-row" data-k="${row.k}">
        <span class="grip" aria-hidden="true">${icons.grip}</span>
        <input class="ing-input" dir="auto" maxlength="${LIMITS.ingredient}" aria-label="Ingredient ${i + 1}" placeholder="Amount and ingredient" enterkeyhint="next">
        <button type="button" class="icon-btn" data-remove aria-label="Remove ingredient ${i + 1}">${icons.close}</button>
      </div>`).join('');
    $ing.querySelectorAll('.ing-input').forEach((inp, i) => { inp.value = st.ingredients[i].t; });
    if (focusKey) $ing.querySelector(`[data-k="${focusKey}"] input`)?.focus();
  };
  const rowOf = (el) => st.ingredients.findIndex((r) => r.k === el.closest('.ing-row').dataset.k);
  const insertAfter = (i, texts) => {
    const rows = texts.map((t) => ({ k: nextKey(), t }));
    st.ingredients.splice(i + 1, 0, ...rows);
    markDirty();
    renderIngredients(rows[rows.length - 1].k);
  };

  $ing.addEventListener('input', (e) => {
    if (!e.target.matches('.ing-input')) return;
    st.ingredients[rowOf(e.target)].t = e.target.value;
    markDirty();
  });
  $ing.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.ing-input')) { e.preventDefault(); insertAfter(rowOf(e.target), ['']); }
  });
  $ing.addEventListener('paste', (e) => {
    if (!e.target.matches('.ing-input')) return;
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (!/\r?\n/.test(text.trim())) return;
    e.preventDefault();
    const lines = text.split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:[-–•*·▪]|\d+[.)])\s*/, '').trim())
      .filter(Boolean);
    const i = rowOf(e.target);
    if (!st.ingredients[i].t.trim()) { st.ingredients[i].t = lines.shift() || ''; }
    if (lines.length) insertAfter(i, lines); else { markDirty(); renderIngredients(st.ingredients[i].k); }
  });
  $ing.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    const i = rowOf(btn);
    if (st.ingredients.length === 1) st.ingredients[0].t = '';
    else st.ingredients.splice(i, 1);
    markDirty();
    renderIngredients();
  });
  // drag to reorder, using the grip handle
  $ing.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.grip');
    if (!grip) return;
    e.preventDefault();
    const row = grip.closest('.ing-row');
    row.classList.add('dragging');
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      let before = null;
      for (const r of $ing.children) {
        if (r === row) continue;
        const b = r.getBoundingClientRect();
        if (ev.clientY < b.top + b.height / 2) { before = r; break; }
      }
      if (before !== row.nextSibling) $ing.insertBefore(row, before);
    };
    const end = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      row.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      const order = [...$ing.children].map((r) => r.dataset.k);
      const before = st.ingredients.map((r) => r.k).join();
      st.ingredients.sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k));
      if (before !== order.join()) { markDirty(); renderIngredients(); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
  document.getElementById('add-ing').addEventListener('click', () => insertAfter(st.ingredients.length - 1, ['']));
  renderIngredients();

  // photos
  const renderPhotos = () => {
    $photos.innerHTML = st.photos.map((p, i) => `
      <div class="photo-item">
        <img src="${p.url}" alt="Photo ${i + 1}">
        <button type="button" class="photo-remove" data-remove-photo="${i}" aria-label="Remove photo ${i + 1}">${icons.close}</button>
      </div>`).join('') + `
      <button type="button" class="photo-add" id="add-photo" ${st.busy ? 'disabled' : ''}>
        ${icons.camera}<span>${st.busy ? 'Adding…' : 'Add photo'}</span>
      </button>`;
  };
  $photos.addEventListener('click', (e) => {
    if (e.target.closest('#add-photo')) { $file.click(); return; }
    const rm = e.target.closest('[data-remove-photo]');
    if (!rm) return;
    const [p] = st.photos.splice(+rm.dataset.removePhoto, 1);
    if (p.isNew) st.added = st.added.filter((a) => a.id !== p.id);
    else st.removed.push(p.id);
    markDirty();
    renderPhotos();
  });
  $file.addEventListener('change', async () => {
    const files = [...$file.files];
    $file.value = '';
    if (!files.length) return;
    st.busy = true;
    renderPhotos();
    let failed = 0;
    for (const f of files) {
      try {
        const { blob, thumb } = await preparePhoto(f);
        const pid = db.newId();
        st.added.push({ id: pid, blob, thumb });
        st.photos.push({ id: pid, url: objUrl(thumb), isNew: true });
        markDirty();
      } catch (err) { console.error(err); failed++; }
    }
    st.busy = false;
    renderPhotos();
    if (failed) toast(`${plural(failed, 'photo')} couldn’t be added`);
  });
  renderPhotos();

  // cancel / save / delete
  const fallback = existing ? `#/recipe/${encodeURIComponent(existing.id)}` : '#/';
  document.getElementById('cancel').addEventListener('click', () => {
    if (!leaveGuard()) return;
    leaveGuard = null;
    goBack(fallback);
  });

  document.getElementById('save').addEventListener('click', async () => {
    if (st.busy) { toast('Wait for the photos to finish adding'); return; }
    drive.renewOnTap();
    const now = Date.now();
    const recipe = {
      id: existing ? existing.id : db.newId(),
      title: $title.value.trim() || 'Untitled recipe',
      ingredients: st.ingredients.map((r) => r.t.trim()).filter(Boolean),
      instructions: $steps.value.replace(/\s+$/, ''),
      photoIds: st.photos.map((p) => p.id),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      ...(existing && existing.pos != null ? { pos: existing.pos } : {})
    };
    try {
      await db.saveRecipe(recipe, { addPhotos: st.added, removePhotoIds: st.removed });
    } catch (err) {
      console.error(err);
      toast(err && err.name === 'QuotaExceededError' ? 'Your phone is out of space for photos' : 'Couldn’t save the recipe');
      return;
    }
    db.requestPersistence();
    leaveGuard = null;
    toast('Saved');
    if (existing && depth() > 0) history.back();
    else replaceWith(`#/recipe/${encodeURIComponent(recipe.id)}`);
  });

  document.getElementById('delete')?.addEventListener('click', async () => {
    if (!confirm(`Delete “${existing.title}”? This can’t be undone.`)) return;
    drive.renewOnTap();
    await db.deleteRecipe(existing.id);
    leaveGuard = null;
    toast('Recipe deleted');
    history.replaceState(null, '', '#/');
    route();
  });
}

// ---------- sharing a recipe (with photos through the sender's Drive) ----------
const SHARE_CACHE = 'cookbook.share.';   // + recipe id → the photos zip already uploaded
const REUSE_DAYS = 20;                    // reuse it while friends still have 10+ days to open it

const photoSig = (r) => r.photoIds.slice(0, MAX_SHARED_PHOTOS).join();

function cachedSharedPhotos(r) {
  try {
    const c = JSON.parse(localStorage.getItem(SHARE_CACHE + r.id));
    if (c && c.sig === photoSig(r) && Date.now() - c.at < REUSE_DAYS * 86400000) return { id: c.id, count: c.count };
  } catch {}
  return null;
}

const openChat = (text) => window.open(whatsappUrl(text), '_blank', 'noopener');

/** picture: promise of the recipe's image file, or null when this device can't send one. */
async function sendRecipe(r, sharedPhotos, picture) {
  let text;
  try {
    text = await shareText(r, sharedPhotos);
  } catch (err) {
    console.error(err);
    toast('Couldn’t create the share link');
    return;
  }
  const file = await picture;
  if (!file) return openChat(text);
  // A link that doesn't fit under the picture would arrive broken, so it goes separately.
  const fits = text.length <= MAX_CAPTION;
  try {
    await navigator.share({ files: [file], text: fits ? text : r.title });
  } catch (err) {
    if (err.name === 'AbortError' || err.name === 'InvalidStateError') return; // closed, or already open
    console.error(err);
    if (err.name === 'NotAllowedError') toast('The picture is ready', { label: 'Send', run: () => sendRecipe(r, sharedPhotos, picture) });
    else toast('Couldn’t send the picture', { label: 'Send the link', run: () => openChat(text) });
    return;
  }
  if (!fits) openLinkSheet(r, text);
}

function openLinkSheet(r, text) {
  $sheet.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-handle"></div>
      <div class="stack-sm">
        <span class="eyebrow">One more step</span>
        <h2 id="sheet-title" class="h-display h-md">Send the link too</h2>
      </div>
      <p class="note">${icons.info}<span>This recipe’s link is too long to go under the picture. Send it as its own message so your friend can add the recipe to their cookbook.</span></p>
      <div class="stack-sm">
        <button type="button" class="btn btn-green btn-pill btn-block" id="link-send">${icons.chat}<span>Send the link</span></button>
        <button type="button" class="btn btn-ghost btn-block" data-close>Picture only</button>
      </div>
    </section>`;
  $sheet.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeSheet));
  document.getElementById('link-send').addEventListener('click', () => { closeSheet(); openChat(text); });
}

function shareRecipe(r, photos, picture) {
  if (!photos.length) return sendRecipe(r, null, picture);
  const cached = drive.canSharePhotos() && cachedSharedPhotos(r);
  if (cached) return sendRecipe(r, cached, picture);
  if (drive.canSharePhotos()) drive.renewOnTap();
  openShareSheet(r, photos, picture);
}

function openShareSheet(r, photos, picture) {
  const skip = picture ? 'Send picture and link only' : 'Send without photos';
  const sending = photos.slice(0, MAX_SHARED_PHOTOS);
  const n = plural(sending.length, 'photo');
  $sheet.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-handle"></div>
      <div class="stack-sm">
        <span class="eyebrow">${picture ? 'Share' : 'Share on WhatsApp'}</span>
        <h2 id="sheet-title" class="h-display h-md" dir="auto">${esc(r.title)}</h2>
      </div>
      <p class="note">${icons.info}<span id="share-status"></span></p>
      <div class="stack-sm">
        <button type="button" class="btn btn-green btn-pill btn-block" id="share-send"></button>
        <button type="button" class="btn btn-ghost btn-block" id="share-alt"></button>
      </div>
    </section>`;
  const $panel = $sheet.querySelector('.sheet');
  const $status = document.getElementById('share-status');
  const $send = document.getElementById('share-send');
  const $alt = document.getElementById('share-alt');
  let shared = null;
  let onSend = () => {};
  let onAlt = closeSheet;
  $sheet.querySelector('[data-close]').addEventListener('click', closeSheet);
  $send.addEventListener('click', () => onSend());
  $alt.addEventListener('click', () => onAlt());
  const sendText = () => { closeSheet(); sendRecipe(r, null, picture); };

  const show = (state, message = '') => {
    if (!$panel.isConnected) return;
    let send = picture ? `<span>Send</span>${icons.share}` : `${icons.chat}<span>Send on WhatsApp</span>`;
    let alt = 'Cancel';
    $send.disabled = false;
    onSend = () => { closeSheet(); sendRecipe(r, shared, picture); };
    onAlt = closeSheet;
    if (state === 'off') {
      $status.textContent = drive.sharingSetUp()
        ? `To let your friend save the photos too, connect Google Drive in Settings. The ${picture ? 'recipe picture and link are' : 'text is'} sent either way.`
        : `Photo sharing isn’t set up in this app yet, so only the ${picture ? 'recipe picture and link are' : 'text is'} sent.`;
      send = picture ? `<span>${skip}</span>${icons.share}` : `${icons.chat}<span>${skip}</span>`;
      onSend = sendText;
    } else if (state === 'uploading') {
      $status.textContent = `Uploading ${n} to your Google Drive…`;
      $send.disabled = true;
      alt = skip;
      onAlt = sendText;
    } else if (state === 'ready') {
      $status.textContent = `${n} ready. Anyone with the link can see them for ${drive.sharedPhotoDays} days.`;
    } else if (state === 'signin') {
      $status.textContent = 'Google needs you to sign in to upload the photos.';
      send = `${icons.cloud}<span>Sign in to Google</span>`;
      onSend = async () => {
        try { await drive.signInFromTap(); upload(); } catch (err) { console.error(err); show('error', err.message); }
      };
      alt = skip;
      onAlt = sendText;
    } else {
      $status.textContent = `The photos couldn’t be uploaded: ${message}`;
      send = '<span>Try again</span>';
      onSend = upload;
      alt = skip;
      onAlt = sendText;
    }
    $send.innerHTML = send;
    $alt.textContent = alt;
  };

  async function upload() {
    show('uploading');
    try {
      const files = [];
      for (const [i, p] of sending.entries()) {
        files.push({ name: `photos/${i + 1}.${EXT[p.blob.type] || 'jpg'}`, data: new Uint8Array(await p.blob.arrayBuffer()) });
      }
      const id = await drive.sharePhotos(makeZip(files));
      shared = { id, count: sending.length };
      try { localStorage.setItem(SHARE_CACHE + r.id, JSON.stringify({ ...shared, sig: photoSig(r), at: Date.now() })); } catch {}
      show('ready');
    } catch (err) {
      console.error(err);
      show(err instanceof drive.NeedsSignIn ? 'signin' : 'error', err.message);
    }
  }

  if (drive.canSharePhotos()) upload();
  else show('off');
}

/** Downloads a friend's shared photos and prepares them like photos added on this phone. */
async function receivePhotos(sharedPhotos) {
  const entries = await readZip(await drive.downloadShared(sharedPhotos.id));
  const images = [...entries]
    .map(([name, bytes]) => ({ m: /^photos\/(\d{1,3})\.(webp|jpe?g|png)$/i.exec(name), bytes }))
    .filter((x) => x.m)
    .sort((a, b) => a.m[1] - b.m[1])
    .slice(0, MAX_SHARED_PHOTOS);
  const out = [];
  for (const { m, bytes } of images) {
    try {
      const { blob, thumb } = await preparePhoto(new Blob([bytes], { type: MIME[m[2].toLowerCase()] || 'image/jpeg' }));
      out.push({ id: db.newId(), blob, thumb });
    } catch (err) { console.warn('Skipped a shared photo', err); }
  }
  if (!out.length) throw new Error('The photos couldn’t be read');
  return out;
}

// ---------- shared recipe (from a link) ----------
async function showImport(data) {
  await viewHome();
  let shared;
  try {
    shared = await decodeRecipe(data);
  } catch (err) {
    console.error(err);
    history.replaceState(null, '', '#/');
    toast('This recipe link is damaged or incomplete');
    return route();
  }
  const withPhotos = !!(shared.photos && drive.canReceivePhotos());
  const photoNote = withPhotos
    ? `<p class="note">${icons.camera}<span>Includes ${plural(shared.photos.count, 'photo')}, downloaded when you add the recipe.</span></p>`
    : `<p class="note">${icons.info}<span>No photos came with this recipe. You can add your own after saving.</span></p>`;
  const preview = shared.ingredients.slice(0, 3);
  const more = shared.ingredients.length - preview.length;
  $sheet.innerHTML = `
    <div class="sheet-backdrop"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-handle"></div>
      <div class="stack-sm">
        <span class="eyebrow">A friend shared a recipe</span>
        <h1 id="sheet-title" class="h-display h-md" dir="auto">${esc(shared.title)}</h1>
        <span class="meta">${plural(shared.ingredients.length, 'ingredient')}${shared.instructions.trim() ? ' · instructions included' : ''}</span>
      </div>
      ${preview.length ? `<div class="sheet-preview">
        <ul class="ing-view ing-compact">${preview.map((x) => `<li dir="auto">${esc(x)}</li>`).join('')}</ul>
        ${more > 0 ? `<span class="meta">+ ${more} more</span>` : ''}
      </div>` : ''}
      ${photoNote}
      <div class="stack-sm">
        <button type="button" class="btn btn-primary btn-pill btn-block" id="import-add">Add to my cookbook</button>
        <button type="button" class="btn btn-ghost btn-block" id="import-cancel">Not now</button>
      </div>
    </section>`;
  document.getElementById('import-cancel').addEventListener('click', () => { history.replaceState(null, '', '#/'); route(); });
  document.getElementById('import-add').addEventListener('click', async (e) => {
    drive.renewOnTap();
    const button = e.currentTarget;
    button.disabled = true;
    let addPhotos = [];
    let photoProblem = '';
    if (withPhotos) {
      button.textContent = `Adding ${plural(shared.photos.count, 'photo')}…`;
      try { addPhotos = await receivePhotos(shared.photos); } catch (err) { console.error(err); photoProblem = err.message; }
    }
    const { photos: _ignored, ...text } = shared;
    const now = Date.now();
    const recipe = { id: db.newId(), ...text, photoIds: addPhotos.map((p) => p.id), createdAt: now, updatedAt: now };
    try {
      await db.saveRecipe(recipe, { addPhotos });
    } catch (err) {
      console.error(err);
      button.disabled = false;
      button.textContent = 'Add to my cookbook';
      toast(err && err.name === 'QuotaExceededError' ? 'Your phone is out of space for photos' : 'Couldn’t save the recipe');
      return;
    }
    db.requestPersistence();
    toast(photoProblem ? `Recipe added without photos – ${photoProblem.charAt(0).toLowerCase() + photoProblem.slice(1)}` : 'Added to your cookbook');
    history.replaceState(null, '', '#/');
    history.pushState({ d: 1 }, '', `#/recipe/${encodeURIComponent(recipe.id)}`);
    route();
  });
}

// ---------- settings & backup ----------
async function viewSettings() {
  const recipes = await db.listRecipes();
  const photoCount = recipes.reduce((n, r) => n + r.photoIds.length, 0);
  let usage = null;
  try { usage = (await navigator.storage.estimate()).usage; } catch {}
  let persisted = false;
  try { persisted = await navigator.storage.persisted(); } catch {}

  let installRow;
  if (isStandalone()) installRow = `<div class="row-static">${icons.phone}<span class="grow">Installed on this phone</span></div>`;
  else if (installPrompt) installRow = `<button type="button" class="row-btn" data-install>${icons.phone}<span class="grow">Install on this phone</span></button>`;
  else installRow = `<div class="row-static">${icons.phone}<span class="grow">To install, open Chrome’s ⋮ menu and choose <b>Add to Home screen</b> or <b>Install app</b>.</span></div>`;

  setView('settings', 'Settings', `
    <div class="screen settings">
      <header class="settings-header">
        <button type="button" class="round-btn plain" data-back aria-label="Back to cookbook">${icons.back}</button>
        <h1 class="h-display h-md">Settings</h1>
      </header>
      <div class="content">
        <section class="stack-sm">
          <h2 class="label">On this phone</h2>
          <div class="panel stack-sm">
            <div class="split"><strong>${plural(recipes.length, 'recipe')} · ${plural(photoCount, 'photo')}</strong>
              ${usage != null ? `<span class="meta">${formatBytes(usage)} used</span>` : ''}</div>
            <p class="meta">Saved in this browser’s storage on the device${persisted ? ', protected from automatic clean-up' : ''}. Clearing site data or uninstalling deletes it – keep a backup.</p>
          </div>
        </section>
        <section class="stack-sm">
          <h2 class="label">Backup file</h2>
          <div class="panel list-panel">
            <button type="button" class="row-btn" id="export" ${recipes.length ? '' : 'disabled'}>${icons.download}<span class="grow">Export all recipes</span><span class="meta">.zip</span></button>
            <button type="button" class="row-btn" id="restore">${icons.upload}<span class="grow">Restore from a backup file</span></button>
            <input type="file" id="restore-file" accept=".zip,application/zip" hidden>
          </div>
        </section>
        <section class="stack-sm" id="drive-section"></section>
        <section class="stack-sm">
          <h2 class="label">App</h2>
          <div class="panel list-panel">
            ${installRow}
            <div class="row-static split"><span>Version</span><span class="meta">${APP_VERSION}</span></div>
          </div>
        </section>
      </div>
    </div>`);

  $app.querySelector('[data-back]').addEventListener('click', () => goBack('#/'));
  $app.querySelector('[data-install]')?.addEventListener('click', promptInstall);
  renderDriveSection();
  drive.preload().catch(() => {});
  document.getElementById('export').addEventListener('click', (e) => exportBackup(e.currentTarget));
  const $restore = document.getElementById('restore-file');
  document.getElementById('restore').addEventListener('click', () => $restore.click());
  $restore.addEventListener('change', async () => {
    const f = $restore.files[0];
    $restore.value = '';
    if (f) await restoreBackup(f);
  });
}

const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
const MIME = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

/** The backup file: recipes.json plus every photo, as a zip. */
async function buildBackupZip() {
  const enc = new TextEncoder();
  const recipes = await db.listRecipes();
  const photos = await db.listPhotos();
  const files = [{
    name: 'recipes.json',
    data: enc.encode(JSON.stringify({ app: 'cookbook', format: 1, exportedAt: new Date().toISOString(), recipes }, null, 1))
  }];
  for (const p of photos) {
    files.push({ name: `photos/${p.id}.${EXT[p.blob.type] || 'jpg'}`, data: new Uint8Array(await p.blob.arrayBuffer()) });
  }
  return { zip: makeZip(files), count: recipes.length };
}

async function exportBackup(button) {
  button.disabled = true;
  try {
    const { zip, count } = await buildBackupZip();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip);
    a.download = `cookbook-backup-${new Date().toISOString().slice(0, 10)}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(`Exported ${plural(count, 'recipe')}`);
  } catch (err) {
    console.error(err);
    toast('Export failed');
  } finally {
    button.disabled = false;
  }
}

const validId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);

async function restoreBackup(file) {
  toast('Restoring…');
  try {
    const entries = await readZip(file);
    const json = entries.get('recipes.json');
    if (!json) throw new Error('No recipes.json');
    const data = JSON.parse(new TextDecoder().decode(json));
    if (!data || data.app !== 'cookbook' || !Array.isArray(data.recipes)) throw new Error('Not a Cookbook backup');

    const photoFiles = new Map();
    for (const [name, bytes] of entries) {
      const m = /^photos\/([\w-]{1,64})\.(\w+)$/.exec(name);
      if (m) photoFiles.set(m[1], new Blob([bytes], { type: MIME[m[2].toLowerCase()] || 'image/jpeg' }));
    }

    let added = 0, updated = 0, skipped = 0;
    for (const raw of data.recipes) {
      if (!raw || !validId(raw.id)) { skipped++; continue; }
      const recipe = {
        id: raw.id,
        title: String(raw.title || 'Untitled recipe').slice(0, LIMITS.title),
        ingredients: (Array.isArray(raw.ingredients) ? raw.ingredients : []).map((x) => String(x).slice(0, LIMITS.ingredient)),
        instructions: String(raw.instructions || '').slice(0, LIMITS.instructions),
        photoIds: (Array.isArray(raw.photoIds) ? raw.photoIds : []).filter((pid) => validId(pid) && photoFiles.has(pid)),
        createdAt: Number(raw.createdAt) || Date.now(),
        updatedAt: Number(raw.updatedAt) || Date.now(),
        ...(Number.isFinite(raw.pos) ? { pos: raw.pos } : {})
      };
      const current = await db.getRecipe(recipe.id);
      if (current && current.updatedAt >= recipe.updatedAt) { skipped++; continue; }
      const addPhotos = [];
      for (const pid of recipe.photoIds) {
        const blob = photoFiles.get(pid);
        let thumb = blob;
        try { thumb = (await preparePhoto(blob)).thumb; } catch {}
        addPhotos.push({ id: pid, blob, thumb });
      }
      const removePhotoIds = current ? current.photoIds.filter((pid) => !recipe.photoIds.includes(pid)) : [];
      await db.saveRecipe(recipe, { addPhotos, removePhotoIds });
      current ? updated++ : added++;
    }
    db.requestPersistence();
    const parts = [];
    if (added) parts.push(`${added} added`);
    if (updated) parts.push(`${updated} updated`);
    if (skipped) parts.push(`${skipped} already up to date`);
    toast(`Restore done: ${parts.join(', ') || 'nothing to restore'}`);
    route();
  } catch (err) {
    console.error(err);
    toast('That file isn’t a Cookbook backup');
  }
}

// ---------- Google Drive backup ----------
function backupAgo(ts) {
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const time = new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${relativeDate(ts)}, ${time}`;
}

function renderDriveSection() {
  const $s = document.getElementById('drive-section');
  if (!$s) return;
  const head = `<h2 class="label">Google Drive</h2>`;

  if (!drive.configured()) {
    $s.innerHTML = `${head}<div class="panel stack-sm">
      <p>Back up automatically to your own Google Drive, and restore on a new phone.</p>
      <p class="meta">Not set up in this copy of the app yet.</p></div>`;
    return;
  }

  const busy = drive.status.state === 'working';
  if (!drive.isConnected()) {
    $s.innerHTML = `${head}<div class="panel stack-sm">
      <p>Back up automatically to a <b>Cookbook backups</b> folder in your Google Drive. If you already have a backup there, its recipes are added to this phone.</p>
      <p class="meta">The app can only see files it creates – nothing else in your Drive.</p>
      ${drive.status.state === 'error' ? `<p class="meta drive-error">${esc(drive.status.message)}</p>` : ''}
      <button type="button" class="btn btn-green btn-pill" id="drive-connect" ${busy ? 'disabled' : ''}>${icons.cloud}<span>${busy ? 'Connecting…' : 'Connect Google Drive'}</span></button>
    </div>`;
    document.getElementById('drive-connect').addEventListener('click', async () => {
      try {
        const { restored } = await drive.connect();
        toast(restored ? 'Connected – your Drive backup was added' : 'Connected – backups are on');
      } catch (err) { console.error(err); }
    });
    return;
  }

  let line;
  const st = drive.status;
  if (st.state === 'working') line = 'Backing up…';
  else if (st.state === 'signin') line = '<span class="drive-error">Sign in again to back up your latest changes</span>';
  else if (st.state === 'error') line = `<span class="drive-error">Last backup didn’t work: ${esc(st.message)}</span>`;
  else if (drive.hasPending()) line = drive.lastBackup() ? `Changes waiting · last backup ${backupAgo(drive.lastBackup())}` : 'Changes waiting to back up';
  else line = drive.lastBackup() ? `Backed up ${backupAgo(drive.lastBackup())}` : 'Nothing backed up yet';

  $s.innerHTML = `${head}<div class="panel list-panel">
      <div class="row-static">${icons.cloud}<span class="grow stack-xs"><span>${line}</span>
        ${drive.accountEmail() ? `<span class="meta">${esc(drive.accountEmail())}</span>` : ''}</span></div>
      <button type="button" class="row-btn" id="drive-backup" ${busy ? 'disabled' : ''}>${icons.upload}<span class="grow">Back up now</span></button>
      <button type="button" class="row-btn" id="drive-restore" ${busy ? 'disabled' : ''}>${icons.download}<span class="grow">Restore from Drive</span></button>
      <button type="button" class="row-btn" id="drive-disconnect" ${busy ? 'disabled' : ''}>${icons.close}<span class="grow">Disconnect</span></button>
    </div>
    <p class="hint">Backs up a few seconds after each change. Drive keeps older copies for about 30 days.</p>`;
  document.getElementById('drive-backup').addEventListener('click', backupNowFromTap);
  document.getElementById('drive-restore').addEventListener('click', async () => {
    try {
      if (!(await drive.restore())) toast('No backup in your Drive yet');
    } catch (err) { console.error(err); }
  });
  document.getElementById('drive-disconnect').addEventListener('click', () => {
    if (!confirm('Stop backing up to Google Drive from this phone? The backup already in your Drive stays there.')) return;
    drive.disconnect();
    toast('Disconnected from Google Drive');
  });
}

async function backupNowFromTap() {
  try {
    await drive.backup({ interactive: true });
    toast('Backed up to Google Drive');
  } catch (err) { console.error(err); if (currentView !== 'settings') toast(err.message); }
}

drive.events.addEventListener('change', () => { if (currentView === 'settings') renderDriveSection(); });
drive.events.addEventListener('needsignin', () => {
  toast('Changes not backed up – Google needs you to sign in', { label: 'Back up', run: backupNowFromTap }, 10000);
});
db.onChange(drive.noteChange);
drive.init({
  buildZip: async () => (await buildBackupZip()).zip,
  restoreZip: (blob) => restoreBackup(blob),
  countRecipes: async () => (await db.listRecipes()).length
});

// ---------- service worker (offline + updates) ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = (worker) => toast('A new version is ready', { label: 'Refresh', run: () => worker.postMessage('skipWaiting') });
    if (reg.waiting && hadController) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    // An installed app often stays open in the background, so look again when it's reopened.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (reg.waiting && hadController) offer(reg.waiting);
      else reg.update().catch(() => {});
    });
  }).catch((err) => console.warn('Service worker not registered', err));
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
}

route();
