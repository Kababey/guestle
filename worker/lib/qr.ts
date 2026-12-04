// QR rendering without extra dependencies beyond qrcode-svg's module matrix.
// PNG output (needed because most email clients block SVG) uses a tiny encoder on
// top of CompressionStream('deflate'), which produces the zlib stream PNG expects.

import QRCode from 'qrcode-svg';

interface QrMatrix {
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
}

function matrix(content: string): QrMatrix {
  // qrcode-svg exposes its internal QR model on `.qrcode`.
  return (new QRCode({ content, ecl: 'M', padding: 0, width: 1, height: 1 }) as unknown as { qrcode: QrMatrix }).qrcode;
}

export function qrSvg(content: string, size = 320): string {
  const qr = matrix(content);
  const n = qr.getModuleCount();
  const margin = 4;
  const total = n + margin * 2;
  let path = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) path += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

export async function qrPng(content: string, scale = 8): Promise<Uint8Array> {
  const qr = matrix(content);
  const n = qr.getModuleCount();
  const margin = 4;
  const size = (n + margin * 2) * scale;

  // One grayscale byte per pixel, each row prefixed with filter type 0.
  const raw = new Uint8Array(size * (size + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size + 1);
    const mr = Math.floor(y / scale) - margin;
    for (let x = 0; x < size; x++) {
      const mc = Math.floor(x / scale) - margin;
      const dark = mr >= 0 && mr < n && mc >= 0 && mc < n && qr.isDark(mr, mc);
      raw[rowStart + 1 + x] = dark ? 0 : 255;
    }
  }

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, size);
  dv.setUint32(4, size);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale

  return concat([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', await deflate(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of data) crc = CRC_TABLE[(crc ^ b) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
