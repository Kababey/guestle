// Certificates are drawn in the browser on a <canvas>. This keeps the Worker far
// below the Free plan's 10 ms CPU limit (server-side PDF rendering would not be)
// and lets recipients download a PNG or PDF themselves.

import '@fontsource/playfair-display/600.css';
import '@fontsource/great-vibes/400.css';
import { translate } from '@shared/i18n';
import type { CertificateFont, Locale } from '@shared/settings';

export interface CertificateSpec {
  fullName: string;
  eventName: string;
  eventDate: string; // already formatted
  organizer: string;
  verifyUrl: string;
  locale: Locale;
  brand: string;
  template: {
    imageUrl: string | null;
    nameX: number;
    nameY: number;
    nameSize: number;
    nameColor: string;
    font: CertificateFont;
    title: string;
  };
}

export const FONT_FAMILIES: Record<CertificateFont, string> = {
  serif: '"Playfair Display", Georgia, serif',
  sans: '"Inter Variable", system-ui, sans-serif',
  script: '"Great Vibes", "Brush Script MT", cursive',
};

const FONT_WEIGHT: Record<CertificateFont, number> = { serif: 600, sans: 600, script: 400 };

const imageCache = new Map<string, Promise<HTMLImageElement>>();
function loadImage(url: string): Promise<HTMLImageElement> {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not load certificate template'));
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}

async function ensureFont(font: CertificateFont, px: number) {
  try {
    await document.fonts.load(`${FONT_WEIGHT[font]} ${Math.round(px)}px ${FONT_FAMILIES[font]}`);
  } catch {
    /* fall back to system font */
  }
}

/** Shrinks the font until the text fits `maxWidth`. */
function fitFont(ctx: CanvasRenderingContext2D, text: string, font: CertificateFont, size: number, maxWidth: number): number {
  let s = size;
  ctx.font = `${FONT_WEIGHT[font]} ${s}px ${FONT_FAMILIES[font]}`;
  while (ctx.measureText(text).width > maxWidth && s > 8) {
    s *= 0.94;
    ctx.font = `${FONT_WEIGHT[font]} ${s}px ${FONT_FAMILIES[font]}`;
  }
  return s;
}

export async function renderCertificate(canvas: HTMLCanvasElement, spec: CertificateSpec): Promise<void> {
  const ctx = canvas.getContext('2d')!;
  const tpl = spec.template;

  if (tpl.imageUrl) {
    const img = await loadImage(tpl.imageUrl);
    const scale = Math.min(1, 3508 / img.naturalWidth);
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const size = tpl.nameSize * canvas.width;
    await ensureFont(tpl.font, size);
    const s = fitFont(ctx, spec.fullName, tpl.font, size, canvas.width * 0.86);
    ctx.fillStyle = tpl.nameColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${FONT_WEIGHT[tpl.font]} ${s}px ${FONT_FAMILIES[tpl.font]}`;
    ctx.fillText(spec.fullName, tpl.nameX * canvas.width, tpl.nameY * canvas.height);
    return;
  }

  // Built-in design: A4 landscape at 150 dpi.
  const W = 1754;
  const H = 1240;
  canvas.width = W;
  canvas.height = H;
  const t = (k: string, v?: Record<string, string>) => translate(spec.locale, k, v);
  await Promise.all([ensureFont(tpl.font, 110), ensureFont('sans', 30), ensureFont('serif', 64)]);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  // Soft corner wash in the brand colour.
  const g = ctx.createRadialGradient(W, 0, 0, W, 0, W * 0.7);
  g.addColorStop(0, hexA(spec.brand, 0.14));
  g.addColorStop(1, hexA(spec.brand, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const g2 = ctx.createRadialGradient(0, H, 0, 0, H, W * 0.5);
  g2.addColorStop(0, hexA(spec.brand, 0.1));
  g2.addColorStop(1, hexA(spec.brand, 0));
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);
  // Frame
  ctx.strokeStyle = spec.brand;
  ctx.lineWidth = 6;
  ctx.strokeRect(56, 56, W - 112, H - 112);
  ctx.strokeStyle = hexA(spec.brand, 0.35);
  ctx.lineWidth = 2;
  ctx.strokeRect(76, 76, W - 152, H - 152);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = spec.brand;
  ctx.font = `600 30px ${FONT_FAMILIES.sans}`;
  ctx.letterSpacing = '8px';
  ctx.fillText((spec.organizer || spec.eventName).toUpperCase(), W / 2, 230);
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#111827';
  ctx.font = `600 76px ${FONT_FAMILIES.serif}`;
  ctx.fillText(tpl.title || t('Certificate of Attendance'), W / 2, 360);

  ctx.fillStyle = '#6b7280';
  ctx.font = `400 32px ${FONT_FAMILIES.sans}`;
  ctx.fillText(t('This certifies that'), W / 2, 480);

  const nameSize = fitFont(ctx, spec.fullName, tpl.font, tpl.font === 'script' ? 140 : 104, W - 360);
  ctx.fillStyle = tpl.nameColor || '#111827';
  ctx.font = `${FONT_WEIGHT[tpl.font]} ${nameSize}px ${FONT_FAMILIES[tpl.font]}`;
  ctx.fillText(spec.fullName, W / 2, 640);
  ctx.strokeStyle = hexA(spec.brand, 0.5);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 420, 690);
  ctx.lineTo(W / 2 + 420, 690);
  ctx.stroke();

  ctx.fillStyle = '#374151';
  ctx.font = `400 34px ${FONT_FAMILIES.sans}`;
  ctx.fillText(t('attended {event}', { event: spec.eventName }), W / 2, 780);
  if (spec.eventDate) {
    ctx.fillStyle = '#6b7280';
    ctx.font = `400 28px ${FONT_FAMILIES.sans}`;
    ctx.fillText(spec.eventDate, W / 2, 836);
  }

  ctx.fillStyle = '#9ca3af';
  ctx.font = `400 20px ${FONT_FAMILIES.sans}`;
  ctx.fillText(t('Verify at {url}', { url: spec.verifyUrl }), W / 2, H - 120);
}

function hexA(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export async function downloadPng(canvas: HTMLCanvasElement, filename: string) {
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/png'));
  if (blob) save(blob, `${filename}.png`);
}

export async function downloadPdf(canvas: HTMLCanvasElement, filename: string) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const jpg = await pdf.embedJpg(await (await fetch(canvas.toDataURL('image/jpeg', 0.92))).arrayBuffer());
  // Fit the long edge to A4 (842 pt).
  const landscape = canvas.width >= canvas.height;
  const w = landscape ? 842 : (842 * canvas.width) / canvas.height;
  const h = landscape ? (842 * canvas.height) / canvas.width : 842;
  const page = pdf.addPage([w, h]);
  page.drawImage(jpg, { x: 0, y: 0, width: w, height: h });
  pdf.setTitle(filename);
  save(new Blob([(await pdf.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), `${filename}.pdf`);
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
