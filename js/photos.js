// Shrinks photos before saving so the phone's storage lasts.

async function toBlob(canvas, quality) {
  const webp = await new Promise((r) => canvas.toBlob(r, 'image/webp', quality));
  if (webp && webp.type === 'image/webp') return webp;
  return new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
}

async function scaled(bitmap, max, quality) {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return toBlob(canvas, quality);
}

/** Returns { blob, thumb } from an image file or blob. */
export async function preparePhoto(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const blob = await scaled(bitmap, 1600, 0.8);
    const thumb = await scaled(bitmap, 360, 0.75);
    return { blob, thumb };
  } finally {
    bitmap.close();
  }
}
