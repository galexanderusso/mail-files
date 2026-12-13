// Pictures for the PDF: what a JPEG or a PNG picture of a message is, read with limits. Pictures come from
// strangers, like every other part of a message. Nothing here loops without end or builds more than its limits
// allow: a PNG is unpacked by the system's own unpacker, which is told the most it may give out; of a JPEG only
// the first lines are read (its size and kind), and the picture itself goes into the PDF as it is.
// Other kinds of picture (GIF, HEIC, TIFF, WebP, BMP, SVG) are named and not shown.
import zlib from 'node:zlib';
import crypto from 'node:crypto';

export const PICTURE_LIMITS = { bytes: 12_000_000, pixels: 16_000_000, side: 12_000, perMessage: 12, perDocument: 80, documentBytes: 80_000_000, tiny: 3 };

const ENDINGS = { jpg: 'JPEG', jpeg: 'JPEG', jpe: 'JPEG', png: 'PNG', gif: 'GIF', heic: 'HEIC', heif: 'HEIC', tif: 'TIFF', tiff: 'TIFF', webp: 'WebP', bmp: 'BMP', svg: 'SVG' };
const ending = (name) => (/\.([A-Za-z0-9]{1,6})$/.exec(String(name || '').trim()) || ['', ''])[1].toLowerCase();

// Is an attachment a picture, going by its name and declared type?
export function isPicture(name, type) { return /^image\//i.test(String(type || '')) || Boolean(ENDINGS[ending(name)]); }

// The kind of a picture, told by its first bytes (the name is asked only when the bytes say nothing).
export function pictureKind(name, bytes) {
  const b = bytes || Buffer.alloc(0);
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'JPEG';
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return 'PNG';
  const head = b.toString('latin1', 0, 16);
  if (head.startsWith('GIF8')) return 'GIF';
  if (head.startsWith('BM')) return 'BMP';
  if (head.startsWith('II*\0') || head.startsWith('MM\0*')) return 'TIFF';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'WebP';
  if (head.slice(4, 8) === 'ftyp') return 'HEIC';
  return ENDINGS[ending(name)] && !['JPEG', 'PNG'].includes(ENDINGS[ending(name)]) ? ENDINGS[ending(name)] : '';
}

export class PictureError extends Error {}
const no = (why) => { throw new PictureError(why); };
const sized = (w, h, L) => { if (!(w > 0 && h > 0)) no('it has no size'); if (w > L.side || h > L.side || w * h > L.pixels) no(`it is larger than the limit (${w} x ${h} pixels)`); };

// A JPEG: its size, its colours, and which way up it is to be shown. The picture data is not looked into.
function readJpeg(b, L) {
  let i = 2; let found = null; let adobe = false; let turn = 0; let noted = false;
  for (let rounds = 0; i + 4 <= b.length && rounds < 2000; rounds++) {
    if (b[i] !== 0xff) no('it is damaged');
    let m = b[i + 1];
    if (m === 0xff) { i++; continue; } // filling
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) break; // the end, or the start of the picture data
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) no('it is damaged');
    const at = i + 4; const end = i + 2 + len;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (m > 0xc2) no('it is a kind of JPEG that a PDF cannot hold');
      if (end - at < 6) no('it is damaged');
      found = { bits: b[at], height: b.readUInt16BE(at + 1), width: b.readUInt16BE(at + 3), colors: b[at + 5] };
    } else if (m === 0xee && end - at >= 12 && b.toString('latin1', at, at + 5) === 'Adobe') adobe = true;
    else if (m === 0xe1 && !noted && end - at >= 14 && b.toString('latin1', at, at + 6) === 'Exif\0\0') { noted = true; turn = exifTurn(b.subarray(at + 6, end)); } // (the first such note is the camera's)
    i = end;
  }
  if (!found) no('it is damaged (it does not say how large it is)');
  if (found.bits !== 8 || ![1, 3, 4].includes(found.colors)) no('it is a kind of JPEG that a PDF cannot hold');
  sized(found.width, found.height, L);
  return { kind: 'jpeg', width: found.width, height: found.height, colors: found.colors, inverted: found.colors === 4 && adobe, turn, data: b };
}
// How many degrees, clockwise, a photograph is to be turned to stand upright (a camera held on its side says so).
function exifTurn(t) {
  try {
    if (t.length < 14) return 0;
    const le = t.toString('latin1', 0, 2) === 'II'; if (!le && t.toString('latin1', 0, 2) !== 'MM') return 0;
    const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)); const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
    const dir = u32(4); if (dir + 2 > t.length) return 0;
    const n = Math.min(u16(dir), 200);
    for (let k = 0; k < n; k++) { const e = dir + 2 + k * 12; if (e + 12 > t.length) break; if (u16(e) === 0x0112) return { 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 }[u16(e + 8)] || 0; }
  } catch { /* no usable note on which way up */ }
  return 0;
}

// A PNG: unpacked within its limit, every line checked, and packed again by the connector. What goes into the PDF
// is the connector's own packing of the picture, not the sender's bytes.
function readPng(b, L) {
  let i = 8; let head = null; let palette = null; let clear = null; const parts = []; let packed = 0;
  for (let rounds = 0; i + 12 <= b.length && rounds < 100_000; rounds++) {
    const len = b.readUInt32BE(i); const type = b.toString('latin1', i + 4, i + 8); const at = i + 8;
    if (len > b.length - at - 4) no('it is damaged');
    if (type === 'IHDR') { if (len < 13) no('it is damaged'); head = { width: b.readUInt32BE(at), height: b.readUInt32BE(at + 4), bits: b[at + 8], type: b[at + 9], interlaced: b[at + 12] !== 0 }; } else if (type === 'PLTE') palette = b.subarray(at, at + Math.min(len, 768));
    else if (type === 'tRNS') clear = b.subarray(at, at + Math.min(len, 256));
    else if (type === 'IDAT') { parts.push(b.subarray(at, at + len)); packed += len; } else if (type === 'IEND') break;
    if (!head) no('it is damaged');
    i = at + len + 4;
  }
  if (!head || !parts.length) no('it is damaged');
  const { width, height, bits, type } = head;
  sized(width, height, L);
  if (head.interlaced) no('it is stored in a way that is not shown here (interlaced)');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels || ![1, 2, 4, 8, 16].includes(bits) || (type !== 0 && type !== 3 && bits < 8) || (type === 3 && (bits > 8 || !palette || palette.length < 3))) no('it is a kind of PNG that is not shown here');
  const rowBytes = Math.ceil((width * channels * bits) / 8); const want = height * (rowBytes + 1);
  let raw;
  try { raw = zlib.inflateSync(Buffer.concat(parts, packed), { maxOutputLength: want }); } catch { no('it is damaged (it cannot be unpacked, or holds more than its size says)'); }
  if (raw.length !== want) no('it is damaged (it holds less than its size says)');
  for (let y = 0; y < height; y++) if (raw[y * (rowBytes + 1)] > 4) no('it is damaged');
  const simple = (type === 0 || type === 2 || (type === 3 && !clear));
  const pack = (data) => zlib.deflateSync(data, { level: data.length > 12_000_000 ? 1 : 6 });
  if (simple) return { kind: 'png', width, height, bits, colors: type === 2 ? 3 : 1, palette: type === 3 ? Buffer.from(palette.subarray(0, Math.floor(palette.length / 3) * 3)) : null, rows: true, data: pack(raw), alpha: null };
  // With a see-through part: the lines are put back as they were drawn, and colour and see-through are parted.
  const bpp = Math.max(1, (channels * bits) >> 3); const px = Buffer.alloc(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (rowBytes + 1)]; const src = y * (rowBytes + 1) + 1; const dst = y * rowBytes; const up = dst - rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const a = x >= bpp ? px[dst + x - bpp] : 0; const bb = y > 0 ? px[up + x] : 0; const c = x >= bpp && y > 0 ? px[up + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += bb; else if (f === 3) v += (a + bb) >> 1; else if (f === 4) { const p = a + bb - c; const pa = Math.abs(p - a); const pb = Math.abs(p - bb); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? bb : c; }
      px[dst + x] = v & 0xff;
    }
  }
  const n = width * height; const step = bits === 16 ? 2 : 1;
  let color; let alpha = Buffer.alloc(n); let colors;
  if (type === 3) { // numbers that point into a list of colours, some of them see-through
    color = Buffer.alloc(n * 3); colors = 3; const most = Math.floor(palette.length / 3);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const bit = x * bits; const idx = (px[y * rowBytes + (bit >> 3)] >> (8 - bits - (bit & 7))) & ((1 << bits) - 1); const k = y * width + x; const p = idx < most ? idx * 3 : 0;
      color[k * 3] = palette[p]; color[k * 3 + 1] = palette[p + 1]; color[k * 3 + 2] = palette[p + 2]; alpha[k] = idx < clear.length ? clear[idx] : 255;
    }
  } else {
    colors = type === 4 ? 1 : 3; color = Buffer.alloc(n * colors);
    for (let k = 0; k < n; k++) { const s = k * channels * step; for (let c = 0; c < colors; c++) color[k * colors + c] = px[s + c * step]; alpha[k] = px[s + colors * step]; }
  }
  let solid = true; for (let k = 0; k < n; k++) if (alpha[k] !== 255) { solid = false; break; }
  if (solid) alpha = null;
  return { kind: 'png', width, height, bits: 8, colors, palette: null, rows: false, data: pack(color), alpha: alpha ? pack(alpha) : null };
}

// One picture, ready for the PDF. Throws PictureError with the reason, in plain words, when it cannot be shown.
export function readPicture(name, bytes, limits = PICTURE_LIMITS) {
  if (!bytes || !bytes.length) no('it is empty');
  if (bytes.length > limits.bytes) no(`it is larger than ${Math.round(limits.bytes / 1e6)} MB`);
  const kind = pictureKind(name, bytes);
  if (kind !== 'JPEG' && kind !== 'PNG') no(kind ? `it is a ${kind} picture; only JPEG and PNG pictures are shown here` : 'it is not a kind of picture that is shown here');
  let pic;
  try { pic = kind === 'JPEG' ? readJpeg(bytes, limits) : readPng(bytes, limits); } catch (e) { if (e instanceof PictureError) throw e; no('it is damaged'); }
  pic.key = crypto.createHash('sha256').update(bytes).digest('hex');
  pic.size = pic.data.length + (pic.alpha ? pic.alpha.length : 0);
  return pic;
}
