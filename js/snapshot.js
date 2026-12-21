// Draws a recipe as one picture (looking like the recipe page) to send in a chat.

const C = { paper: '#F6F4EF', card: '#FFFFFF', ink: '#1C1B19', muted: '#5F5B54', line: '#E4E0D7', lineSoft: '#EFECE5', tomato: '#C2410C' };
const SANS = "Inter, Heebo, system-ui, 'Segoe UI', Roboto, sans-serif";
const DISPLAY = "'Bricolage Grotesque', Heebo, system-ui, sans-serif";
const FONT = {
  title: `700 32px ${DISPLAY}`,
  heading: `600 20px ${DISPLAY}`,
  ingredient: `400 15px ${SANS}`,
  body: `400 16px ${SANS}`,
  note: `500 14px ${SANS}`
};

// Chats shrink pictures to about 1600 px on the long side, so a very tall one becomes
// unreadable. Longer recipes get a wider picture; past the widest, the rest is left out.
const WIDTHS = [420, 500, 580, 660];
const MAX_RATIO = 2;
const OUTPUT_LONG_SIDE = 2000;
const PAD = 20;
const PANEL_PAD = 16;
const BULLET = 18;

const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;
/** Same rule as dir="auto": the first letter decides. */
const isRtl = (text) => RTL.test((/\p{L}/u.exec(text) || [''])[0]);

function wrapText(ctx, font, text, width) {
  ctx.font = font;
  const fits = (s) => ctx.measureText(s).width <= width;
  const lines = [];
  let line = '';
  for (let word of text.trim().split(/\s+/)) {
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) { line = joined; continue; }
    if (line) lines.push(line);
    while (!fits(word)) { // a single word wider than the picture
      const chars = [...word];
      let n = 1;
      while (n < chars.length && fits(chars.slice(0, n + 1).join(''))) n++;
      if (n >= chars.length) break;
      lines.push(chars.slice(0, n).join(''));
      word = chars.slice(n).join('');
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Splits the recipe into rows, top to bottom: { y, h, panel?, draw(ctx, y) }. */
function layout(ctx, r, bitmap, W) {
  const maxH = W * MAX_RATIO;
  const rows = [];
  let y = 0;
  const full = () => y > maxH;
  const add = (h, draw, panel) => { rows.push({ y, h, draw, panel }); y += h; };
  const addText = (text, { font, lineHeight, inset = PAD, bullet, color = C.ink, panel, pad = 0, rule }) => {
    const rtl = isRtl(text);
    const indent = bullet ? BULLET : 0;
    const lines = wrapText(ctx, font, text, W - inset * 2 - indent);
    lines.forEach((line, i) => {
      const top = i === 0 ? pad : 0;
      const bottom = i === lines.length - 1 ? pad : 0;
      add(lineHeight + top + bottom, (c, at) => {
        if (rule && i === 0) { c.fillStyle = C.lineSoft; c.fillRect(inset, at, W - inset * 2, 1); }
        const mid = at + top + lineHeight / 2;
        if (bullet && i === 0) {
          c.fillStyle = C.tomato;
          c.beginPath();
          c.arc(rtl ? W - inset - 3 : inset + 3, mid, 3, 0, Math.PI * 2);
          c.fill();
        }
        c.font = font;
        c.fillStyle = color;
        c.direction = rtl ? 'rtl' : 'ltr';
        c.textAlign = rtl ? 'right' : 'left';
        c.textBaseline = 'middle';
        c.fillText(line, rtl ? W - inset - indent : inset + indent, mid);
      }, panel);
    });
  };

  if (bitmap) {
    const h = Math.round(W * 0.7);
    add(h, (c, at) => {
      const scale = Math.max(W / bitmap.width, h / bitmap.height);
      const sw = W / scale;
      const sh = h / scale;
      c.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, at, W, h);
    });
  }
  add(22);
  addText(r.title, { font: FONT.title, lineHeight: 36 });
  if (r.ingredients.length) {
    const inset = PAD + PANEL_PAD;
    add(20);
    add(PANEL_PAD, null, true);
    addText('Ingredients', { font: FONT.heading, lineHeight: 28, inset, panel: true });
    add(6, null, true);
    for (const x of r.ingredients) {
      if (full()) break;
      addText(x, { font: FONT.ingredient, lineHeight: 22, inset, bullet: true, panel: true, pad: 4, rule: true });
    }
    add(PANEL_PAD - 4, null, true);
  }
  if (r.instructions.trim()) {
    add(24);
    addText('Instructions', { font: FONT.heading, lineHeight: 28 });
    add(8);
    for (const line of r.instructions.trimEnd().split('\n')) {
      if (full()) break;
      if (line.trim()) addText(line, { font: FONT.body, lineHeight: 26 });
      else add(13);
    }
  }
  add(24);

  if (!full()) return { rows, height: y, cut: false };
  const noteH = 56;
  const kept = rows.filter((row) => row.y + row.h <= maxH - noteH);
  const last = kept[kept.length - 1];
  y = last ? last.y + last.h : 0;
  const start = kept.length;
  kept.push({ y, h: noteH, draw: (c, at) => {
    c.font = FONT.note;
    c.fillStyle = C.muted;
    c.direction = 'ltr';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('… open the link for the full recipe', W / 2, at + noteH / 2);
  } });
  return { rows: kept, height: kept[start].y + noteH, cut: true };
}

async function loadFonts(text) {
  if (!document.fonts) return;
  // Offline, or a slow connection: draw with the phone's own fonts instead of waiting.
  await Promise.race([
    Promise.allSettled(Object.values(FONT).map((f) => document.fonts.load(f, text))),
    new Promise((resolve) => setTimeout(resolve, 2500))
  ]);
}

/** Returns the recipe as a JPEG file. photo is an optional image blob for the top. */
export async function recipePicture(r, photo) {
  await loadFonts(`Ingredients ${r.title} ${r.ingredients.join(' ')} ${r.instructions}`);
  const bitmap = photo ? await createImageBitmap(photo).catch(() => null) : null;
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let W;
    let page;
    for (W of WIDTHS) {
      page = layout(ctx, r, bitmap, W);
      if (!page.cut) break;
    }
    const scale = Math.min(3, OUTPUT_LONG_SIDE / Math.max(W, page.height));
    canvas.width = Math.floor(W * scale);
    canvas.height = Math.floor(page.height * scale);
    ctx.scale(scale, scale);
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, W, page.height + 1);

    const panel = page.rows.filter((row) => row.panel);
    if (panel.length) {
      const top = panel[0].y;
      const end = panel[panel.length - 1];
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(PAD, top, W - PAD * 2, end.y + end.h - top, 18);
      else ctx.rect(PAD, top, W - PAD * 2, end.y + end.h - top);
      ctx.fillStyle = C.card;
      ctx.fill();
      ctx.strokeStyle = C.line;
      ctx.stroke();
    }
    for (const row of page.rows) row.draw?.(ctx, row.y);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('Couldn’t draw the recipe picture');
    return new File([blob], 'recipe.jpg', { type: 'image/jpeg' });
  } finally {
    bitmap?.close();
  }
}

/**
 * True on phones whose browser can hand a picture to other apps. Computers keep the plain
 * WhatsApp link, because their share menu usually doesn't list WhatsApp.
 */
export function canSendPicture() {
  try {
    return matchMedia('(pointer: coarse)').matches
      && !!navigator.canShare?.({ files: [new File(['x'], 'recipe.jpg', { type: 'image/jpeg' })] });
  } catch {
    return false;
  }
}
