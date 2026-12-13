// Reading a TrueType font file of this computer, and cutting it down to the characters a PDF really uses, so that
// the PDF carries its own letters (accents and non-Latin scripts included) without carrying the whole font.
import fs from 'node:fs';

const tagOf = (b, o) => b.toString('latin1', o, o + 4);

export class Font {
  constructor(file) {
    this.file = file;
    const buf = fs.readFileSync(file);
    let base = 0;
    if (tagOf(buf, 0) === 'ttcf') base = buf.readUInt32BE(12); // a collection: its first font
    const kind = buf.readUInt32BE(base);
    if (kind !== 0x00010000 && tagOf(buf, base) !== 'true') throw new Error('not a TrueType font with outlines this writer can embed');
    const n = buf.readUInt16BE(base + 4);
    this.tables = {};
    for (let i = 0; i < n; i++) { const o = base + 12 + i * 16; this.tables[tagOf(buf, o)] = buf.subarray(buf.readUInt32BE(o + 8), buf.readUInt32BE(o + 8) + buf.readUInt32BE(o + 12)); }
    for (const t of ['head', 'hhea', 'maxp', 'hmtx', 'cmap', 'loca', 'glyf']) if (!this.tables[t]) throw new Error(`the font has no "${t}" table`);
    const { head, hhea, maxp } = this.tables;
    this.unitsPerEm = head.readUInt16BE(18);
    this.bbox = [head.readInt16BE(36), head.readInt16BE(38), head.readInt16BE(40), head.readInt16BE(42)];
    this.longLoca = head.readInt16BE(50) === 1;
    this.ascent = hhea.readInt16BE(4); this.descent = hhea.readInt16BE(6);
    this.numberOfHMetrics = hhea.readUInt16BE(34);
    this.numGlyphs = maxp.readUInt16BE(4);
    const os2 = this.tables['OS/2'];
    this.fsType = os2 && os2.length >= 10 ? os2.readUInt16BE(8) : 0;
    // "Restricted licence": the maker does not allow the font to be put inside documents.
    this.embeddable = (this.fsType & 0x000f) !== 0x0002 && !(this.fsType & 0x0200);
    this.capHeight = os2 && os2.length >= 90 && os2.readUInt16BE(0) >= 2 ? os2.readInt16BE(88) : Math.round(this.ascent * 0.7);
    if (os2 && os2.length >= 72 && os2.readInt16BE(68) > 0) { this.typoAscent = os2.readInt16BE(68); this.typoDescent = os2.readInt16BE(70); }
    const post = this.tables.post;
    this.italicAngle = post && post.length >= 8 ? post.readInt32BE(4) / 65536 : 0;
    this.psName = this.readName() || 'EmbeddedFont';
    this.readCmap();
    this.cache = new Map();
  }

  readName() {
    const t = this.tables.name; if (!t) return '';
    const count = t.readUInt16BE(2); const strings = t.readUInt16BE(4);
    for (let i = 0; i < count; i++) {
      const o = 6 + i * 12;
      if (t.readUInt16BE(o + 6) !== 6) continue;
      const platform = t.readUInt16BE(o); const raw = t.subarray(strings + t.readUInt16BE(o + 10), strings + t.readUInt16BE(o + 10) + t.readUInt16BE(o + 8));
      const s = platform === 1 ? raw.toString('latin1') : Buffer.from(raw).swap16().toString('utf16le');
      const clean = s.replace(/[^A-Za-z0-9-]/g, '');
      if (clean) return clean;
    }
    return '';
  }

  readCmap() {
    const t = this.tables.cmap; const n = t.readUInt16BE(2);
    let best = null; let bestScore = -1;
    for (let i = 0; i < n; i++) {
      const platform = t.readUInt16BE(4 + i * 8); const enc = t.readUInt16BE(6 + i * 8); const off = t.readUInt32BE(8 + i * 8);
      const format = t.readUInt16BE(off);
      const score = format === 12 && ((platform === 3 && enc === 10) || platform === 0) ? 4 : format === 4 && ((platform === 3 && enc === 1) || platform === 0) ? 2 : -1;
      if (score > bestScore) { bestScore = score; best = { off, format }; }
    }
    if (!best) throw new Error('the font has no character table this writer can read');
    this.cmap = best;
    if (best.format === 4) {
      const o = best.off; const segs = t.readUInt16BE(o + 6) / 2;
      this.seg = { n: segs, end: o + 14, start: o + 16 + segs * 2, delta: o + 16 + segs * 4, range: o + 16 + segs * 6 };
    } else this.groups = { n: t.readUInt32BE(best.off + 12), at: best.off + 16 };
  }

  // The glyph (the drawing) of a character in this font, or 0 when the font does not have it.
  glyph(cp) {
    const hit = this.cache.get(cp); if (hit !== undefined) return hit;
    const t = this.tables.cmap; let g = 0;
    if (this.cmap.format === 4) {
      if (cp <= 0xffff) {
        const s = this.seg; let lo = 0; let hi = s.n - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (t.readUInt16BE(s.end + mid * 2) < cp) lo = mid + 1; else hi = mid; }
        const start = t.readUInt16BE(s.start + lo * 2);
        if (start <= cp && cp <= t.readUInt16BE(s.end + lo * 2)) {
          const delta = t.readUInt16BE(s.delta + lo * 2); const ro = t.readUInt16BE(s.range + lo * 2);
          if (ro === 0) g = (cp + delta) & 0xffff;
          else { const at = s.range + lo * 2 + ro + (cp - start) * 2; if (at + 1 < t.length) { g = t.readUInt16BE(at); if (g) g = (g + delta) & 0xffff; } }
        }
      }
    } else {
      let lo = 0; let hi = this.groups.n - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1; const o = this.groups.at + mid * 12;
        if (cp < t.readUInt32BE(o)) hi = mid - 1; else if (cp > t.readUInt32BE(o + 4)) lo = mid + 1; else { g = t.readUInt32BE(o + 8) + (cp - t.readUInt32BE(o)); break; }
      }
    }
    if (g >= this.numGlyphs || g > 0xffff) g = 0;
    this.cache.set(cp, g);
    return g;
  }

  // The width of a glyph, in thousandths of the type size.
  advance(g) {
    const i = Math.min(g, this.numberOfHMetrics - 1);
    return (this.tables.hmtx.readUInt16BE(i * 4) * 1000) / this.unitsPerEm;
  }

  glyphRange(g) {
    const l = this.tables.loca;
    const a = this.longLoca ? l.readUInt32BE(g * 4) : l.readUInt16BE(g * 2) * 2;
    const b = this.longLoca ? l.readUInt32BE(g * 4 + 4) : l.readUInt16BE(g * 2 + 2) * 2;
    return [a, Math.max(a, b)];
  }

  // The font again as a file, holding only the glyphs in `used` (and the ones those are built from). Glyph numbers
  // stay as they are, so the text in the PDF needs no translation table of its own.
  subset(used) {
    const keep = new Set([0]);
    const glyf = this.tables.glyf;
    const add = (g, depth = 0) => {
      if (g >= this.numGlyphs || keep.has(g) && g !== 0) return;
      keep.add(g);
      const [a, b] = this.glyphRange(g);
      if (b - a < 10 || depth > 8 || glyf.readInt16BE(a) >= 0) return;
      let o = a + 10; // a glyph put together from others
      for (;;) {
        if (o + 4 > b) break;
        const flags = glyf.readUInt16BE(o); add(glyf.readUInt16BE(o + 2), depth + 1);
        o += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
        if (!(flags & 0x20)) break;
      }
    };
    for (const g of used) add(g);
    const pieces = []; const loca = Buffer.alloc((this.numGlyphs + 1) * 4); let at = 0;
    for (let g = 0; g < this.numGlyphs; g++) {
      loca.writeUInt32BE(at, g * 4);
      if (!keep.has(g)) continue;
      const [a, b] = this.glyphRange(g); if (b <= a) continue;
      const len = b - a; const padded = (len + 3) & ~3;
      const piece = Buffer.alloc(padded); glyf.copy(piece, 0, a, b); pieces.push(piece); at += padded;
    }
    loca.writeUInt32BE(at, this.numGlyphs * 4);
    const hmtx = Buffer.from(this.tables.hmtx);
    for (let g = 0; g < this.numberOfHMetrics - 1; g++) if (!keep.has(g)) hmtx.writeUInt32BE(0, g * 4); // (the last width also stands for every glyph after it)
    const head = Buffer.from(this.tables.head); head.writeUInt32BE(0, 8); head.writeInt16BE(1, 50);
    const out = { head, hhea: this.tables.hhea, maxp: this.tables.maxp, loca, glyf: Buffer.concat(pieces), hmtx };
    for (const t of ['cvt ', 'fpgm', 'prep']) if (this.tables[t]) out[t] = this.tables[t];
    return writeFont(out);
  }
}

function checksum(b) {
  let sum = 0; const n = b.length & ~3;
  for (let i = 0; i < n; i += 4) sum = (sum + b.readUInt32BE(i)) >>> 0;
  if (b.length & 3) { const last = Buffer.alloc(4); b.copy(last, 0, n); sum = (sum + last.readUInt32BE(0)) >>> 0; }
  return sum;
}

function writeFont(tables) {
  const tags = Object.keys(tables).sort();
  const n = tags.length; const pow = 2 ** Math.floor(Math.log2(n));
  const header = Buffer.alloc(12 + n * 16);
  header.writeUInt32BE(0x00010000, 0); header.writeUInt16BE(n, 4); header.writeUInt16BE(pow * 16, 6); header.writeUInt16BE(Math.log2(pow), 8); header.writeUInt16BE(n * 16 - pow * 16, 10);
  let offset = header.length; const bodies = []; let headAt = 0;
  tags.forEach((tag, i) => {
    const data = tables[tag]; const padded = Buffer.alloc((data.length + 3) & ~3); data.copy(padded);
    const o = 12 + i * 16;
    header.write(tag, o, 'latin1'); header.writeUInt32BE(checksum(padded), o + 4); header.writeUInt32BE(offset, o + 8); header.writeUInt32BE(data.length, o + 12);
    if (tag === 'head') headAt = offset;
    bodies.push(padded); offset += padded.length;
  });
  const file = Buffer.concat([header, ...bodies]);
  file.writeUInt32BE((0xb1b0afba - checksum(file)) >>> 0, headAt + 8);
  return file;
}

// The fonts of a list that exist on this computer and may be put inside a document, in the order given.
export function loadFonts(files) {
  const out = []; const skipped = [];
  for (const f of files) {
    if (!f || !fs.existsSync(f)) continue;
    try { const font = new Font(f); if (out.some((x) => x.psName === font.psName)) continue; if (font.embeddable) out.push(font); else skipped.push(`${f}: its maker does not allow it inside documents`); } catch (e) { skipped.push(`${f}: ${e.message}`); }
  }
  return { fonts: out, skipped };
}
