/** Applies the organisation's brand colour to the CSS tokens. */
export function applyBrand(hex: string | undefined) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return;
  const root = document.documentElement.style;
  root.setProperty('--brand', hex);
  root.setProperty('--brand-fg', readableOn(hex));
}

export function readableOn(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#ffffff';
}

export function setTitle(...parts: (string | undefined | null)[]) {
  document.title = parts.filter(Boolean).join(' · ') || 'Guestle';
}

/** Where the open-source project lives. Forks: point this at your repository. */
export const PROJECT_URL = 'https://github.com/Kababey/guestle';
