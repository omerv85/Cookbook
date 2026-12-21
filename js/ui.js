// Small UI helpers shared by the screens.

/** Escapes text for safe use inside HTML (all recipe text goes through this). */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const svg = (body, { size = 22, stroke = 'currentColor', width = 1.9 } = {}) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  back: svg('<path d="M15 18l-6-6 6-6"/>', { width: 2 }),
  edit: svg('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>', { size: 20 }),
  plus: svg('<path d="M12 5v14M5 12h14"/>', { width: 2.2 }),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>', { size: 18, width: 2 }),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', { size: 20, width: 2 }),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', { width: 1.8 }),
  pot: svg('<path d="M4 11h16v2a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7z"/><path d="M8 7c0-1.5 1-1.5 1-3M12 7c0-1.5 1-1.5 1-3M16 7c0-1.5 1-1.5 1-3"/>', { size: 28, width: 1.6 }),
  camera: svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', { size: 26, width: 1.8 }),
  grip: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>',
  chat: svg('<path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4.1A8 8 0 1 1 20 11.5z"/><path d="M9 10.5h6M9 13.5h4"/>', { size: 20 }),
  share: svg('<circle cx="5.5" cy="12" r="3.3"/><circle cx="18.5" cy="4.8" r="3.3"/><circle cx="18.5" cy="19.2" r="3.3"/><path d="M8.4 10.4l7.2-4M8.4 13.6l7.2 4"/>', { size: 20 }),
  phone: svg('<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M12 7v7M9 11l3 3 3-3"/>', { size: 22, width: 1.8 }),
  download: svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', { width: 1.8 }),
  upload: svg('<path d="M12 15V4M7 9l5-5 5 5M5 20h14"/>', { width: 1.8 }),
  sort: svg('<path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5"/>', { size: 18, width: 2 }),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', { size: 20, width: 2.4 }),
  cloud: svg('<path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.4 9.1 4.5 4.5 0 0 0 7 18z"/>', { width: 1.8 }),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>', { size: 18 })
};

let toastTimer;
/** Shows a message. With an action it stays until tapped, unless ms is given. */
export function toast(message, action, ms) {
  const el = document.getElementById('toast');
  el.innerHTML = `<span>${esc(message)}</span>` + (action ? `<button type="button">${esc(action.label)}</button>` : '');
  if (action) el.querySelector('button').onclick = () => { el.hidden = true; action.run(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  if (!action || ms) toastTimer = setTimeout(() => { el.hidden = true; }, ms || 3500);
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function relativeDate(ts) {
  const days = Math.round((startOfDay(ts) - startOfDay(Date.now())) / 86400000);
  if (days > -7) return rtf.format(days, 'day');
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}
const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };

export const fullDate = (ts) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Lower-cases and strips Hebrew niqqud / accents so search matches either way. */
export const normalize = (s) => String(s || '').normalize('NFKD')
  .replace(/[\u0591-\u05C7\u0300-\u036f]/g, '')
  .toLowerCase();

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function formatBytes(b) {
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(1)} GB`;
}
