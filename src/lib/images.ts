// Client-side image preparation before upload. D1 rows hold at most 2 MB, so
// large certificate backgrounds are downscaled and re-encoded in the browser.

const MAX_BYTES = 1_850_000;

function loadFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This file is not a readable image'));
    img.src = URL.createObjectURL(file);
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality));
}

/** Downscales to `maxWidth` and encodes as JPEG (photos) or PNG (logos with transparency). */
export async function prepareImage(file: File, { maxWidth, keepTransparency }: { maxWidth: number; keepTransparency?: boolean }): Promise<Blob> {
  if (file.type === 'image/svg+xml' && keepTransparency) return file;
  const img = await loadFile(file);
  const scale = Math.min(1, maxWidth / img.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d')!;
  if (!keepTransparency) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(img.src);

  if (keepTransparency) {
    const png = await toBlob(canvas, 'image/png');
    if (png.size <= MAX_BYTES) return png;
  }
  for (const q of [0.9, 0.8, 0.7, 0.6, 0.5]) {
    const jpg = await toBlob(canvas, 'image/jpeg', q);
    if (jpg.size <= MAX_BYTES) return jpg;
  }
  throw new Error('Image is too large even after compression');
}
