// Small CSV parser for imports (guest lists, certificate recipients).
// Handles quotes, CRLF, BOM, and `,` / `;` / tab delimiters (Excel in many
// locales exports with semicolons). XLSX users can "Save as CSV" first.

export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const firstLine = text.slice(0, text.indexOf('\n') >>> 0);
  const delim = ([',', ';', '\t'] as const).reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',' as string);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(Boolean));
}

const fold = (s: string) =>
  s
    .replace(/İ/g, 'i')
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const PATTERNS = {
  email: /^(e ?mail|e posta|eposta|mail)( address| adresi)?$/,
  full: /^((full )?name|ad soyad|adi soyadi|isim soyisim|ad soyadi|name surname|isim)$/,
  first: /^(first ?name|given name|ad|adi|adiniz)$/,
  last: /^(last ?name|surname|family name|soyad|soyadi|soyadiniz|soyisim)$/,
};

export type Column = 'skip' | 'email' | 'first' | 'last' | 'full' | `field:${string}`;

/** Guesses what each column is from its header. */
export function guessColumns(header: string[], fields: { id: string; label: string }[]): Column[] {
  const used = new Set<string>();
  return header.map(h => {
    const k = fold(h);
    for (const [col, re] of Object.entries(PATTERNS)) {
      if (!used.has(col) && re.test(k)) {
        used.add(col);
        return col as Column;
      }
    }
    const f = fields.find(f => fold(f.label) === k || fold(f.id) === k);
    if (f && !used.has(f.id)) {
      used.add(f.id);
      return `field:${f.id}` as Column;
    }
    return 'skip';
  });
}

export function hasHeader(rows: string[][]): boolean {
  const first = rows[0] ?? [];
  return !first.some(c => c.includes('@'));
}

export function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: parts[0] ?? '', last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts.at(-1)! };
}
