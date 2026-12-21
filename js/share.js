// Packs a recipe's text into a link (no server): #r=<format><base64url data>
//   format "1" = deflate-raw compressed JSON, "0" = plain JSON
//   JSON: { v: 1, t: title, i: ingredients[], s: instructions, p?: Drive file id of the
//           photos zip, n?: number of photos }

const enc = new TextEncoder();
const dec = new TextDecoder();
const MAX_DECODED = 256 * 1024; // refuse anything that unpacks bigger than this

export const LIMITS = { title: 200, ingredients: 300, ingredient: 500, instructions: 50000 };

function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function readLimited(stream, limit) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) { reader.cancel(); throw new Error('Shared recipe is too large'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

const canCompress = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

export const MAX_SHARED_PHOTOS = 10;

export async function encodeRecipe(r, photos) {
  const o = { v: 1, t: r.title, i: r.ingredients, s: r.instructions };
  if (photos) { o.p = photos.id; o.n = photos.count; }
  const raw = enc.encode(JSON.stringify(o));
  if (canCompress) {
    const packed = await readLimited(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw')), Infinity);
    return '1' + toB64url(packed);
  }
  return '0' + toB64url(raw);
}

const str = (v, max) => (typeof v === 'string' ? v : '').slice(0, max);

/** Returns { title, ingredients, instructions, photos: { id, count } | null } or throws. */
export async function decodeRecipe(data) {
  const kind = data[0];
  const bytes = fromB64url(data.slice(1));
  let raw;
  if (kind === '1') {
    if (!canCompress) throw new Error('This browser can’t open shared recipes');
    raw = await readLimited(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')), MAX_DECODED);
  } else if (kind === '0') {
    if (bytes.length > MAX_DECODED) throw new Error('Shared recipe is too large');
    raw = bytes;
  } else {
    throw new Error('Unknown link format');
  }
  const o = JSON.parse(dec.decode(raw));
  if (!o || typeof o !== 'object' || o.v !== 1) throw new Error('Unknown link format');
  const title = str(o.t, LIMITS.title).trim();
  const ingredients = (Array.isArray(o.i) ? o.i : [])
    .slice(0, LIMITS.ingredients)
    .map((x) => str(x, LIMITS.ingredient).trim())
    .filter(Boolean);
  const instructions = str(o.s, LIMITS.instructions);
  if (!title && !ingredients.length && !instructions.trim()) throw new Error('The shared recipe is empty');
  const photos = typeof o.p === 'string' && /^[\w-]{10,200}$/.test(o.p)
    ? { id: o.p, count: Math.max(1, Math.min(MAX_SHARED_PHOTOS, Number(o.n) | 0)) }
    : null;
  return { title: title || 'Shared recipe', ingredients, instructions, photos };
}

export async function shareLink(recipe, photos) {
  const base = location.origin + location.pathname;
  return base + '#r=' + (await encodeRecipe(recipe, photos));
}

/** WhatsApp cuts off text under a picture after this many characters. */
export const MAX_CAPTION = 1024;

export async function shareText(recipe, photos) {
  const link = await shareLink(recipe, photos);
  return `${recipe.title}\n\nA recipe from my Cookbook – tap the link to add it to yours:\n${link}`;
}

export const whatsappUrl = (text) => 'https://wa.me/?text=' + encodeURIComponent(text);
