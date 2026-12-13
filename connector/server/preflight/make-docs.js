// Made-up documents for the made-up store and for the tests: a PDF, a Word, an Excel and a PowerPoint file, and an
// RTF text, each written here from nothing, small, and holding the words it is given. They are real files of their
// kind, so that the self-check can show on this computer that the words inside attachments are found.
import zlib from 'node:zlib';

const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// An archive of the kind Office files are. entries: [{ name, data, store, packed, size, locked }]. `packed` with
// `size` puts in a piece that is already packed (the tests use it for a piece made to unpack into gigabytes).
export function makeZip(entries) {
  const locals = []; const central = []; let at = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'); const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data || '', 'utf8');
    const method = e.packed ? 8 : e.store ? 0 : 8;
    const packed = e.packed || (method === 8 ? zlib.deflateRawSync(data) : data);
    const size = e.packed ? (e.size >>> 0) : data.length; const crc = e.packed ? 0 : crc32(data);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(e.locked ? 1 : 0, 6); head.writeUInt16LE(method, 8); head.writeUInt32LE(crc, 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(size, 22); head.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(e.locked ? 1 : 0, 8); dir.writeUInt16LE(method, 10); dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(size, 24); dir.writeUInt16LE(name.length, 28); dir.writeUInt32LE(at, 42);
    locals.push(head, name, packed); central.push(dir, name);
    at += 30 + name.length + packed.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(dirBytes.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, dirBytes, end]);
}

const TYPES = (parts) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts}</Types>`;
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

// A Word file: one paragraph for each line given. `more`: further pieces of the archive, { name: text }.
export function makeDocx(paragraphs, { footnote = '', more = {} } = {}) {
  const body = paragraphs.map((p) => `<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${xml(p)}</w:t></w:r></w:p>`).join('');
  const entries = [
    { name: '[Content_Types].xml', data: TYPES('<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>') },
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>` },
  ];
  if (footnote) entries.push({ name: 'word/footnotes.xml', data: `<?xml version="1.0" encoding="UTF-8"?><w:footnotes ${W}><w:footnote w:id="1"><w:p><w:r><w:t>${xml(footnote)}</w:t></w:r></w:p></w:footnote></w:footnotes>` });
  for (const [name, data] of Object.entries(more)) entries.push({ name, data });
  return makeZip(entries);
}

// An Excel file: rows of cells. A text goes into the workbook's list of texts, a number stands in its cell.
export function makeXlsx(rows) {
  const strings = []; const at = new Map();
  const ref = (s) => { if (!at.has(s)) { at.set(s, strings.length); strings.push(s); } return at.get(s); };
  const col = (i) => String.fromCharCode(65 + (i % 26));
  const sheet = rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => (typeof c === 'number' ? `<c r="${col(x)}${y + 1}"><v>${c}</v></c>` : `<c r="${col(x)}${y + 1}" t="s"><v>${ref(String(c))}</v></c>`)).join('')}</row>`).join('');
  const M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  return makeZip([
    { name: '[Content_Types].xml', data: TYPES('<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>') },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8"?><workbook ${M}><sheets><sheet name="Sheet1" sheetId="1"/></sheets></workbook>` },
    { name: 'xl/sharedStrings.xml', data: `<?xml version="1.0" encoding="UTF-8"?><sst ${M} count="${strings.length}">${strings.map((s) => `<si><t>${xml(s)}</t></si>`).join('')}</sst>` },
    { name: 'xl/worksheets/sheet1.xml', data: `<?xml version="1.0" encoding="UTF-8"?><worksheet ${M}><sheetData>${sheet}</sheetData></worksheet>` },
  ]);
}

// A PowerPoint file: slides: [{ lines: [..], notes: '' }].
export function makePptx(slides) {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const entries = [
    { name: '[Content_Types].xml', data: TYPES('<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>') },
    { name: 'ppt/presentation.xml', data: `<?xml version="1.0" encoding="UTF-8"?><p:presentation ${A}/>` },
  ];
  slides.forEach((s, i) => {
    entries.push({ name: `ppt/slides/slide${i + 1}.xml`, data: `<?xml version="1.0" encoding="UTF-8"?><p:sld ${A}><p:cSld><p:spTree>${(s.lines || []).map((l) => `<p:sp><p:txBody><a:p><a:r><a:t>${xml(l)}</a:t></a:r></a:p></p:txBody></p:sp>`).join('')}</p:spTree></p:cSld></p:sld>` });
    if (s.notes) entries.push({ name: `ppt/notesSlides/notesSlide${i + 1}.xml`, data: `<?xml version="1.0" encoding="UTF-8"?><p:notes ${A}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${xml(s.notes)}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>` });
  });
  return makeZip(entries);
}

// A PDF: pages: [[line, line, ...], ...] in a typeface every PDF reader has (Western European letters only).
// A page given as { stream } gets that as its content, as it is (a page with no text is a scanned page to a
// reader; the tests also use it for a page made to be slow). `pack`: the content is packed, as most PDFs are.
export function makePdf(pages, { pack = false } = {}) {
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const text = (s) => Buffer.from(String(s).replace(/[\\()]/g, (c) => `\\${c}`), 'latin1');
  add(null); add(null); // 1: the catalogue, 2: the list of pages (filled in below)
  const font = add(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
  const kids = [];
  for (const p of pages) {
    let content = Array.isArray(p) ? Buffer.concat([Buffer.from('BT /F1 11 Tf 50 790 Td 14 TL\n'), ...p.flatMap((l) => [Buffer.from('('), text(l), Buffer.from(') Tj T*\n')]), Buffer.from('ET')]) : Buffer.isBuffer(p.stream) ? p.stream : Buffer.from(p.stream || '', 'latin1');
    let filter = '';
    if (p.packed) { filter = ' /Filter /FlateDecode'; content = p.packed; } else if (pack) { filter = ' /Filter /FlateDecode'; content = zlib.deflateSync(content); }
    const c = add(Buffer.concat([Buffer.from(`<< /Length ${content.length}${filter} >>\nstream\n`), content, Buffer.from('\nendstream')]));
    kids.push(add(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${c} 0 R >>`)));
  }
  objects[0] = Buffer.from('<< /Type /Catalog /Pages 2 0 R >>');
  objects[1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
  const out = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; const offsets = []; let at = out[0].length;
  objects.forEach((body, i) => { const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]); offsets.push(at); out.push(b); at += b.length; });
  out.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(out);
}

// A PNG picture of w by h points: four fields of colour. (For the made-up store: a real picture among the
// attachments, so that the self-check can show that pictures come into the PDF.)
export function makePicture(w = 48, h = 32) {
  const piece = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = y < h / 2 ? (x < w / 2 ? [220, 30, 30] : [30, 160, 60]) : (x < w / 2 ? [40, 70, 210] : [240, 200, 40]); raw.set(c, y * (w * 3 + 1) + 1 + x * 3); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), piece('IHDR', head), piece('IDAT', zlib.deflateSync(raw)), piece('IEND', Buffer.alloc(0))]);
}

// An RTF text: one paragraph for each line. Letters beyond plain ASCII are written the way RTF writes them.
export function makeRtf(paragraphs) {
  const esc = (s) => [...String(s)].map((ch) => { const c = ch.codePointAt(0); if (ch === '\\' || ch === '{' || ch === '}') return `\\${ch}`; if (c < 128) return ch; if (c < 256) return `\\'${c.toString(16).padStart(2, '0')}`; return c < 65536 ? `\\u${c > 32767 ? c - 65536 : c}?` : '?'; }).join('');
  return Buffer.from(`{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Helvetica;}{\\f1 Times New Roman;}}{\\colortbl;\\red0\\green0\\blue0;}{\\*\\generator Made up;}\\f0\\fs22 ${paragraphs.map(esc).join('\\par\n')}\\par}`, 'latin1');
}
