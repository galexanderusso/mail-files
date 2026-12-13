// Pictures for suite 7: PNG pictures made here, of every kind the connector reads, JPEG pictures kept as small
// files in tests/fixtures/pictures (made once on the Mac from pictures made here), and hostile ones.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const pictureFile = (name) => fs.readFileSync(path.join(HERE, '..', 'fixtures', 'pictures', name));
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
const SIGN = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const header = (w, h, bits, type, interlaced = 0) => { const d = Buffer.alloc(13); d.writeUInt32BE(w, 0); d.writeUInt32BE(h, 4); d[8] = bits; d[9] = type; d[12] = interlaced; return chunk('IHDR', d); };

// The colour of one place in the test picture: four fields of plain colour with a diagonal across, so that a
// picture turned or mirrored is told at once. Returns [red, green, blue, how solid (0 to 255)].
export function colourAt(x, y, w, h) {
  if (Math.abs(x * h - y * w) < Math.max(w, h)) return [0, 0, 0, 255];
  const left = x < w / 2; const top = y < h / 2;
  return top ? (left ? [220, 30, 30, 255] : [30, 160, 60, 255]) : (left ? [40, 70, 210, 255] : [240, 200, 40, 90]);
}

// A PNG picture of w by h. kind: 'rgb', 'rgba', 'gray', 'graya', 'indexed' (with see-through colours when `clear`),
// 'rgb16'. Each line uses another of PNG's five ways of writing a line, so that all five are read.
export function makePng(w, h, kind = 'rgb', { clear = false, interlaced = 0 } = {}) {
  const ch = { rgb: 3, rgba: 4, gray: 1, graya: 2, indexed: 1, rgb16: 6 }[kind]; const type = { rgb: 2, rgba: 6, gray: 0, graya: 4, indexed: 3, rgb16: 2 }[kind];
  const palette = [[220, 30, 30], [30, 160, 60], [40, 70, 210], [240, 200, 40], [0, 0, 0]];
  const px = Buffer.alloc(w * h * ch);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a] = colourAt(x, y, w, h); const o = (y * w + x) * ch; const grey = Math.round((r + g + b) / 3);
    if (kind === 'rgb') { px[o] = r; px[o + 1] = g; px[o + 2] = b; } else if (kind === 'rgba') { px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = a; } else if (kind === 'gray') px[o] = grey; else if (kind === 'graya') { px[o] = grey; px[o + 1] = a; } else if (kind === 'indexed') px[o] = palette.findIndex((p) => p[0] === r && p[1] === g && p[2] === b); else { px[o] = r; px[o + 1] = 0x11; px[o + 2] = g; px[o + 3] = 0x22; px[o + 4] = b; px[o + 5] = 0x33; }
  }
  const row = w * ch; const bpp = ch; const raw = Buffer.alloc(h * (row + 1));
  for (let y = 0; y < h; y++) {
    const f = y % 5; raw[y * (row + 1)] = f;
    for (let x = 0; x < row; x++) {
      const cur = px[y * row + x]; const a = x >= bpp ? px[y * row + x - bpp] : 0; const b = y > 0 ? px[(y - 1) * row + x] : 0; const c = x >= bpp && y > 0 ? px[(y - 1) * row + x - bpp] : 0;
      let pred = 0;
      if (f === 1) pred = a; else if (f === 2) pred = b; else if (f === 3) pred = (a + b) >> 1; else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      raw[y * (row + 1) + 1 + x] = (cur - pred) & 0xff;
    }
  }
  const parts = [SIGN, header(w, h, kind === 'rgb16' ? 16 : 8, type, interlaced)];
  if (kind === 'indexed') { parts.push(chunk('PLTE', Buffer.from(palette.flat()))); if (clear) parts.push(chunk('tRNS', Buffer.from([255, 255, 255, 90]))); }
  const z = zlib.deflateSync(raw); const half = Math.floor(z.length / 2);
  parts.push(chunk('IDAT', z.subarray(0, half)), chunk('IDAT', z.subarray(half)), chunk('IEND', Buffer.alloc(0))); // (in two pieces, as large pictures are)
  return Buffer.concat(parts);
}
// A PNG whose head and content are given as they are (for hostile pictures).
export const rawPng = (head, packed, more = []) => Buffer.concat([SIGN, head, ...more, chunk('IDAT', packed), chunk('IEND', Buffer.alloc(0))]);

// Puts into a JPEG the note a camera leaves on which way up the photograph is (1 to 8).
export function withTurn(jpeg, orientation) {
  const tiff = Buffer.alloc(26); tiff.write('MM', 0, 'latin1'); tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4); tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x0112, 10); tiff.writeUInt16BE(3, 12); tiff.writeUInt32BE(1, 14); tiff.writeUInt16BE(orientation, 18);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]); const seg = Buffer.alloc(4); seg[0] = 0xff; seg[1] = 0xe1; seg.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), seg, body, jpeg.subarray(2)]);
}
