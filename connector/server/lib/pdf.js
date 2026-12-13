// A small PDF writer for the export of messages: pages of text in the fonts of this computer, with the letters
// used carried inside the file. Nothing is fetched from anywhere, and no other program is asked to draw the page.
import zlib from 'node:zlib';
import { loadFonts } from './ttf.js';
import { hasRtl, shapeArabic, levelsOf, visualLine, LETTER_OF } from './bidi.js';

// At the head of a line that wrap() gives back: the line belongs to a paragraph that runs from right to left, and
// is set against the right edge. (A sign from the range kept for private use; taken out of any text that holds it.)
const RTL_LINE = '\ue000';
// The Arabic sign for lam with alef stands for two letters: so that text copied out of the PDF holds both. They are
// named with the alef first: a program that reads such text out of a PDF turns the run round letter by letter,
// and the two then come out as they are written, lam and alef.
const TWO_LETTERS = new Map([[0xfef5, [0x622, 0x644]], [0xfef6, [0x622, 0x644]], [0xfef7, [0x623, 0x644]], [0xfef8, [0x623, 0x644]], [0xfef9, [0x625, 0x644]], [0xfefa, [0x625, 0x644]], [0xfefb, [0x627, 0x644]], [0xfefc, [0x627, 0x644]]]);
const said = (cp) => TWO_LETTERS.get(cp) || LETTER_OF.get(cp) || cp; // what a drawn sign stands for, for copying text out

const A4 = [595.28, 841.89];
const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');
const num = (n) => (Math.round(n * 100) / 100).toString();
function pdfText(s) { // a text of the document's own (title, bookmark) in the form every reader understands
  let h = 'FEFF';
  for (const ch of String(s)) { const cp = ch.codePointAt(0); if (cp > 0xffff) { const v = cp - 0x10000; h += hex4(0xd800 + (v >> 10)) + hex4(0xdc00 + (v & 0x3ff)); } else h += hex4(cp); }
  return `<${h}>`;
}
// Characters that take no room or cannot be drawn: left out, so that they do not show as empty boxes.
const INVISIBLE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\u{1f3fb}-\u{1f3ff}\u{e0100}-\u{e01ef}]/gu;
export function cleanText(s) { return String(s ?? '').normalize('NFC').replace(/\t/g, '    ').replace(/\u00a0/g, ' ').replace(INVISIBLE, ''); }

// A weight (regular or bold) made of several fonts: the first that has a character draws it.
class Face {
  constructor(fonts, key) { this.fonts = fonts; this.key = key; this.cache = new Map(); this.missing = new Set(); }
  char(cp) {
    let c = this.cache.get(cp); if (c) return c;
    for (let i = 0; i < this.fonts.length; i++) { const g = this.fonts[i].glyph(cp); if (g) { c = { f: i, g, w: this.fonts[i].advance(g), cp }; break; } }
    if (!c) { this.missing.add(cp); c = cp === 0x25a1 || cp === 0x3f ? { f: 0, g: 0, w: 500, cp } : { ...this.char(this.fonts.some((f) => f.glyph(0x25a1)) ? 0x25a1 : 0x3f), cp }; }
    this.cache.set(cp, c);
    return c;
  }
  width(text, size) { let w = 0; for (const ch of text) w += this.char(ch.codePointAt(0)).w; return (w * size) / 1000; }
  has(cp) { return this.fonts.some((f) => f.glyph(cp)); }
}
// When this computer has no font that can be used: the PDF's own built-in Courier, Western European letters only.
class PlainFace {
  constructor(bold) { this.bold = bold; this.missing = new Set(); this.plain = true; }
  code(cp) { if (cp >= 0x20 && cp <= 0x7e) return cp; if (cp >= 0xa1 && cp <= 0xff) return cp; const map = { 0x20ac: 0x80, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2026: 0x85 }; if (map[cp]) return map[cp]; this.missing.add(cp); return 0x3f; }
  width(text, size) { let n = 0; for (const ch of text) { this.code(ch.codePointAt(0)); n++; } return n * 0.6 * size; }
  has() { return false; }
}

export class Pdf {
  constructor({ regular = [], bold = [], title = '', margin = 54 } = {}) {
    const r = loadFonts(regular); const b = loadFonts(bold);
    this.fontNotes = [...r.skipped, ...b.skipped];
    this.embedded = r.fonts.length > 0;
    if (this.embedded) {
      const all = []; const idx = (f) => { let i = all.findIndex((x) => x.file === f.file); if (i < 0) { all.push(f); i = all.length - 1; } return i; };
      // Bold falls back on the regular fonts for the characters the bold font lacks.
      const boldList = [...b.fonts, ...r.fonts];
      this.fonts = all; this.used = [];
      this.faces = { regular: new Face(r.fonts, 'regular'), bold: new Face(boldList, 'bold') };
      this.faces.regular.map = r.fonts.map(idx); this.faces.bold.map = boldList.map(idx);
      for (let i = 0; i < all.length; i++) this.used.push(new Map()); // glyph -> character, for copying text out of the PDF
    } else this.faces = { regular: new PlainFace(false), bold: new PlainFace(true) };
    this.title = title; this.margin = margin; this.size = A4;
    this.pages = []; this.outline = []; this.page = null; this.y = 0;
    this.images = []; // the pictures of the document, each once however often it is shown
    this.newPage();
  }
  get width() { return this.size[0] - 2 * this.margin; }
  get bottom() { return this.margin + 22; }
  newPage() { this.page = { ops: [], images: new Set() }; this.pages.push(this.page); this.y = this.size[1] - this.margin; }
  ensure(height) { if (this.y - height < this.bottom) this.newPage(); }
  bookmark(title) { this.outline.push({ title, page: this.pages.length - 1, y: this.y }); }

  // One line of text at a place on the current page.
  draw(text, x, y, { face = 'regular', size = 10, color = 0 } = {}) {
    const F = this.faces[face]; const ops = this.page.ops;
    if (!text) return;
    ops.push(`BT ${num(color)} g`);
    if (F.plain) {
      let s = ''; for (const ch of text) { const c = F.code(ch.codePointAt(0)); s += c === 0x28 || c === 0x29 || c === 0x5c ? `\\${String.fromCharCode(c)}` : c > 0x7e ? `\\${c.toString(8)}` : String.fromCharCode(c); }
      ops.push(`/${F.bold ? 'CB' : 'CR'} ${num(size)} Tf ${num(x)} ${num(y)} Td (${s}) Tj ET`);
      return;
    }
    let cur = -1; let run = ''; let first = true;
    const flush = () => { if (!run) return; ops.push(`/F${cur + 1} ${num(size)} Tf${first ? ` ${num(x)} ${num(y)} Td` : ''} <${run}> Tj`); first = false; run = ''; };
    for (const ch of text) {
      const c = F.char(ch.codePointAt(0)); const fi = F.map[c.f];
      if (fi !== cur) { flush(); cur = fi; }
      run += hex4(c.g); if (c.g && !this.used[fi].has(c.g)) this.used[fi].set(c.g, said(c.cp)); else if (!c.g) this.used[fi].set(0, 0xfffd);
    }
    flush(); ops.push('ET');
  }
  // A picture (as lib/picture.js gives it), no wider than the page and no taller than `maxHeight`, turned the way
  // it says it is to be shown. A picture drawn at 96 dots to the inch keeps its size; a larger one is made to fit.
  imageSize(pic, { indent = 0, maxHeight = 0 } = {}) {
    const side = pic.turn === 90 || pic.turn === 270;
    const pw = (side ? pic.height : pic.width) * 0.75; const ph = (side ? pic.width : pic.height) * 0.75;
    const room = this.size[1] - this.margin - this.bottom - 20;
    const k = Math.min(1, (this.width - indent) / pw, Math.min(maxHeight || room, room) / ph);
    return { width: pw * k, height: ph * k };
  }
  image(pic, { indent = 0, maxHeight = 0 } = {}) {
    let n = this.images.findIndex((x) => x.key === pic.key);
    if (n < 0) { this.images.push(pic); n = this.images.length - 1; }
    const { width: w, height: h } = this.imageSize(pic, { indent, maxHeight });
    this.ensure(h + 2);
    this.y -= h;
    const x = this.margin + indent; const y = this.y;
    const m = pic.turn === 90 ? `0 ${num(-h)} ${num(w)} 0 ${num(x)} ${num(y + h)}` : pic.turn === 180 ? `${num(-w)} 0 0 ${num(-h)} ${num(x + w)} ${num(y + h)}` : pic.turn === 270 ? `0 ${num(h)} ${num(-w)} 0 ${num(x + w)} ${num(y)}` : `${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)}`;
    this.page.ops.push(`q ${m} cm /Im${n + 1} Do Q`);
    this.page.images.add(n);
    this.y -= 2;
    return { width: w, height: h };
  }
  rule(gap = 6, grey = 0.6) { this.ensure(gap * 2); this.y -= gap; this.page.ops.push(`${num(grey)} G 0.5 w ${num(this.margin)} ${num(this.y)} m ${num(this.size[0] - this.margin)} ${num(this.y)} l S`); this.y -= gap; }
  space(h) { this.y -= h; }

  // Breaks a text into lines that fit a width. Words stay whole when they can; a word longer than a line (a web
  // address, a run of Chinese or Japanese) is cut where the line ends.
  wrap(text, width, { face = 'regular', size = 10 } = {}) {
    const F = this.faces[face]; const lines = [];
    for (const para of cleanText(text).split(RTL_LINE).join('').split('\n')) {
      if (!para.trim()) { lines.push(''); continue; }
      if (hasRtl(para)) { lines.push(...this.wrapRtl(para, width, F, size)); continue; }
      let line = ''; let lineW = 0;
      for (const tok of para.split(/( +)/)) {
        if (!tok) continue;
        const w = F.width(tok, size);
        if (lineW + w <= width) { line += tok; lineW += w; continue; }
        if (/^ +$/.test(tok)) { lines.push(line.trimEnd()); line = ''; lineW = 0; continue; }
        if (w <= width) { lines.push(line.trimEnd()); line = tok; lineW = w; continue; }
        for (const ch of tok) { // too long for any line
          const cw = F.width(ch, size);
          if (lineW + cw > width && line) { lines.push(line); line = ''; lineW = 0; }
          line += ch; lineW += cw;
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }

  // A paragraph that holds text running from right to left (Hebrew, Arabic), on its own or mixed with other
  // text. It is broken into lines in the order it is read, with every Arabic letter in the shape its place asks
  // for; then each line is put into the order it stands on the page (lib/bidi.js). A number, a date or a Latin word
  // inside it keeps its own order. The lines of a paragraph that itself runs right to left begin with RTL_LINE.
  wrapRtl(para, width, F, size) {
    const cps = shapeArabic([...para].map((ch) => ch.codePointAt(0)), (cp) => F.has(cp));
    const info = levelsOf(cps); const n = cps.length; const out = [];
    const widthOf = (a, b) => F.width(String.fromCodePoint(...cps.slice(a, b)), size);
    const give = (a, b) => { while (b > a && cps[b - 1] === 0x20) b--; out.push(b > a ? (info.base ? RTL_LINE : '') + visualLine(cps, info, a, b) : ''); };
    let from = 0; let lineW = 0; let i = 0;
    while (i < n) {
      const blank = cps[i] === 0x20; let j = i; while (j < n && (cps[j] === 0x20) === blank) j++;
      const w = widthOf(i, j);
      if (lineW + w <= width) { lineW += w; i = j; continue; }
      if (blank) { give(from, i); from = j; lineW = 0; i = j; continue; }
      if (w <= width) { give(from, i); from = i; lineW = w; i = j; continue; }
      for (let k = i; k < j; k++) { // a word longer than any line
        const cw = widthOf(k, k + 1);
        if (lineW + cw > width && k > from) { give(from, k); from = k; lineW = 0; }
        lineW += cw;
      }
      i = j;
    }
    give(from, n);
    return out;
  }
  // One line of text as it stands on the page (for a place that is not wrapped: the foot of the page).
  inPageOrder(text, face = 'regular') {
    if (!hasRtl(text)) return text;
    const cps = shapeArabic([...text.split(RTL_LINE).join('')].map((ch) => ch.codePointAt(0)), (cp) => this.faces[face].has(cp));
    return visualLine(cps, levelsOf(cps));
  }

  // A paragraph: wrapped, and carried over to the next page when the page is full.
  paragraph(text, { face = 'regular', size = 10, color = 0, indent = 0, leading = 1.38, after = 0, quote = true } = {}) {
    const lh = size * leading;
    for (let line of this.wrap(text, this.width - indent, { face, size })) {
      this.ensure(lh);
      this.y -= lh;
      const rtl = line.startsWith(RTL_LINE); if (rtl) line = line.slice(1);
      // (A line of a paragraph that runs right to left stands against the right edge. Its quote sign stands at its
      // right end, turned round as all such signs are.)
      const x = rtl ? this.margin + indent + Math.max(0, this.width - indent - this.faces[face].width(line, size)) : this.margin + indent;
      if (line) this.draw(line, x, this.y + lh * 0.24, { face, size, color: quote && (rtl ? /<\s*$/ : /^\s*>/).test(line) ? 0.42 : color });
    }
    this.y -= after;
  }
  // "Label: value", the label in bold and the value wrapped beside it.
  field(label, value, { size = 10, labelWidth = 62 } = {}) {
    const lh = size * 1.38; const lines = this.wrap(value, this.width - labelWidth, { size }).map((l) => (l.startsWith(RTL_LINE) ? l.slice(1) : l)); // (beside its label, also when it runs right to left)
    lines.forEach((line, i) => { this.ensure(lh); this.y -= lh; if (i === 0) this.draw(label, this.margin, this.y + lh * 0.24, { face: 'bold', size }); this.draw(line, this.margin + labelWidth, this.y + lh * 0.24, { size }); });
  }

  // Characters asked for that no font of this computer could draw (they show as a small square or a question mark).
  missingCharacters() { const all = new Set([...this.faces.regular.missing, ...this.faces.bold.missing]); return [...all]; }

  toBuffer({ footer = '' } = {}) {
    const total = this.pages.length;
    this.pages.forEach((p, i) => {
      this.page = p;
      const label = `Page ${i + 1} of ${total}`;
      const y = this.margin - 4;
      p.ops.push(`0.6 G 0.5 w ${num(this.margin)} ${num(y + 12)} m ${num(this.size[0] - this.margin)} ${num(y + 12)} l S`);
      this.draw(label, this.size[0] - this.margin - this.faces.regular.width(label, 8), y, { size: 8, color: 0.35 });
      if (footer) { let f = this.inPageOrder(cleanText(footer).replace(/\n/g, ' ')); const max = this.width - 90; while (f.length > 4 && this.faces.regular.width(f, 8) > max) f = `${f.slice(0, -5)}...`; this.draw(f, this.margin, y, { size: 8, color: 0.35 }); }
    });
    const objs = []; // object number = index + 1
    const add = (body) => { objs.push(body); return objs.length; };
    const stream = (dict, data) => { const z = zlib.deflateSync(data, { level: 9 }); return Buffer.concat([Buffer.from(`<< ${dict} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, 'latin1'), z, Buffer.from('\nendstream', 'latin1')]); };
    const catalog = add(''); const pagesObj = add('');
    let fontRes = '';
    if (this.embedded) {
      this.fonts.forEach((font, i) => {
        const used = this.used[i]; if (!used.size) return;
        const file = font.subset(new Set(used.keys()));
        const fileObj = add(stream(`/Length1 ${file.length}`, file));
        const k = 1000 / font.unitsPerEm; const tag = String.fromCharCode(...[0, 1, 2, 3, 4, 5].map((j) => 65 + ((i * 7 + j * 3 + used.size) % 26)));
        const name = `${tag}+${font.psName}`;
        const desc = add(`<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${font.bbox.map((v) => Math.round(v * k)).join(' ')}] /ItalicAngle ${num(font.italicAngle)} /Ascent ${Math.round((font.typoAscent || font.ascent) * k)} /Descent ${Math.round((font.typoDescent || font.descent) * k)} /CapHeight ${Math.round(font.capHeight * k)} /StemV 80 /FontFile2 ${fileObj} 0 R >>`);
        const gids = [...used.keys()].sort((a, b) => a - b);
        const widths = gids.map((g) => `${g} [${Math.round(font.advance(g))}]`).join(' ');
        const cid = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /DW 1000 /W [${widths}] /CIDToGIDMap /Identity >>`);
        const one = (cp) => (cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp));
        const u16 = (v) => (Array.isArray(v) ? v.map(one).join('') : one(v)); // (one sign may stand for two letters)
        let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
        for (let j = 0; j < gids.length; j += 100) { const part = gids.slice(j, j + 100); cmap += `${part.length} beginbfchar\n${part.map((g) => `<${hex4(g)}> <${u16(used.get(g))}>`).join('\n')}\nendbfchar\n`; }
        cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
        const uni = add(stream('', Buffer.from(cmap, 'latin1')));
        const fontObj = add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${uni} 0 R >>`);
        fontRes += `/F${i + 1} ${fontObj} 0 R `;
      });
    } else {
      const cr = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
      const cb = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');
      fontRes = `/CR ${cr} 0 R /CB ${cb} 0 R `;
    }
    // The pictures. A JPEG goes in as it is; a PNG in the connector's own packing, with its see-through part beside it.
    const packed = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]);
    const imageIds = this.images.map((pic) => {
      const head = `/Type /XObject /Subtype /Image /Width ${pic.width} /Height ${pic.height}`;
      if (pic.kind === 'jpeg') return add(packed(`${head} /ColorSpace /${pic.colors === 1 ? 'DeviceGray' : pic.colors === 4 ? 'DeviceCMYK' : 'DeviceRGB'} /BitsPerComponent 8${pic.inverted ? ' /Decode [1 0 1 0 1 0 1 0]' : ''} /Filter /DCTDecode`, pic.data));
      const space = pic.palette ? `[/Indexed /DeviceRGB ${pic.palette.length / 3 - 1} <${pic.palette.toString('hex')}>]` : pic.colors === 1 ? '/DeviceGray' : '/DeviceRGB';
      const mask = pic.alpha ? add(packed(`${head} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, pic.alpha)) : 0;
      return add(packed(`${head} /ColorSpace ${space} /BitsPerComponent ${pic.bits} /Filter /FlateDecode${pic.rows ? ` /DecodeParms << /Predictor 15 /Colors ${pic.colors} /BitsPerComponent ${pic.bits} /Columns ${pic.width} >>` : ''}${mask ? ` /SMask ${mask} 0 R` : ''}`, pic.data));
    });
    const pageIds = [];
    for (const p of this.pages) {
      const content = add(stream('', Buffer.from(p.ops.join('\n'), 'latin1')));
      const xobjects = p.images.size ? ` /XObject << ${[...p.images].map((n) => `/Im${n + 1} ${imageIds[n]} 0 R`).join(' ')} >>` : '';
      pageIds.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${num(this.size[0])} ${num(this.size[1])}] /Resources << /Font << ${fontRes}>>${xobjects} >> /Contents ${content} 0 R >>`));
    }
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
    let outlines = '';
    if (this.outline.length > 1) {
      const root = add(''); const first = objs.length + 1;
      this.outline.forEach((o, i) => add(`<< /Title ${pdfText(o.title)} /Parent ${root} 0 R${i ? ` /Prev ${first + i - 1} 0 R` : ''}${i < this.outline.length - 1 ? ` /Next ${first + i + 1} 0 R` : ''} /Dest [${pageIds[o.page]} 0 R /XYZ 0 ${num(Math.min(this.size[1], o.y + 20))} null] >>`));
      objs[root - 1] = `<< /Type /Outlines /First ${first} 0 R /Last ${first + this.outline.length - 1} 0 R /Count ${this.outline.length} >>`;
      outlines = ` /Outlines ${root} 0 R /PageMode /UseOutlines`;
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R${outlines} >>`;
    const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
    const info = add(`<< /Title ${pdfText(this.title)} /Producer (Mail Files) /Creator (Mail Files) /CreationDate (D:${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z) >>`);
    const chunks = [Buffer.from('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; const offsets = []; let at = chunks[0].length;
    objs.forEach((body, i) => {
      const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'), Buffer.from('\nendobj\n', 'latin1')]);
      offsets.push(at); at += b.length; chunks.push(b);
    });
    const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${at}\n%%EOF\n`;
    chunks.push(Buffer.from(xref, 'latin1'));
    return Buffer.concat(chunks);
  }
}
