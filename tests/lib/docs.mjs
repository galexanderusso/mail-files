// Material for suite 6 (words inside attachments): hostile documents built on purpose, damaged copies of good
// documents made with a fixed seed, and a way to add a message with several attachments to a made-up store.
// The good documents themselves come from the connector under test (preflight/make-docs.js) and, for documents
// written by real programs, from tests/fixtures/docs (made-up documents of the Tresorit Files test libraries).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { part } from './env.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const fixture = (name) => fs.readFileSync(path.join(HERE, '..', 'fixtures', 'docs', name));
export const standInThread = (name) => new URL(`./threads/${name}.mjs`, import.meta.url);
// (The makers of good documents belong to the connector under test. A build from before rc.5 has none: then the
// ones of the project's own connector are used, so that the suite can be seen to fail on such a build.)
export const makers = await part('preflight/make-docs.js').catch(() => import('../../connector/server/preflight/make-docs.js'));
const { makeZip, makePdf } = makers;

// Packed data that unpacks into `gigabytes` of one letter: a block of 64 MB packed once and repeated.
export function packedFlood(gigabytes, letter = 0x41) {
  const block = zlib.deflateRawSync(Buffer.alloc(64 * 1024 * 1024, letter), { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  return Buffer.concat([...Array(Math.round(gigabytes * 16)).fill(block), Buffer.from([0x03, 0x00])]);
}
// A Word file of a few megabytes whose text unpacks into gigabytes.
export function wordBomb(gigabytes = 3) {
  const head = zlib.deflateRawSync(Buffer.from('<w:document><w:body><w:p><w:r><w:t>BOMBWORD '), { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  return makeZip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: 'word/document.xml', packed: Buffer.concat([head, packedFlood(gigabytes)]), size: 100 }]);
}
// An Excel file whose list of texts unpacks into gigabytes.
export function sheetBomb(gigabytes = 3) {
  const head = zlib.deflateRawSync(Buffer.from('<sst><si><t>'), { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  return makeZip([{ name: 'xl/workbook.xml', data: '<workbook/>' }, { name: 'xl/sharedStrings.xml', packed: Buffer.concat([head, packedFlood(gigabytes)]), size: 7 }, { name: 'xl/worksheets/sheet1.xml', data: '<worksheet><sheetData><row><c t="s"><v>0</v></c></row></sheetData></worksheet>' }]);
}
// A PDF whose one page unpacks into gigabytes of blanks.
export function pdfBomb(gigabytes = 2) { return makePdf([{ packed: Buffer.concat([Buffer.from([0x78, 0x9c]), packedFlood(gigabytes, 0x20).subarray(0, -2), Buffer.from([0x03, 0x00, 0, 0, 0, 1])]) }]); }

// A PDF built to be slow: a page that draws a form twice, which draws the next form twice, and so on, `levels`
// deep. The last form writes one word. A reader that follows it writes that word two to the power of `levels`
// times: with 40 levels, a million million times.
export function slowPdf(levels = 40) {
  const objects = [];
  const add = (body) => { objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1')); return objects.length; };
  const stream = (dict, content) => `<< ${dict} /Length ${content.length} >>\nstream\n${content}\nendstream`;
  add('<< /Type /Catalog /Pages 2 0 R >>'); add('<< /Type /Pages /Kids [4 0 R] /Count 1 >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const first = 6;
  add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> /XObject << /X0 ${first} 0 R >> >> /Contents 5 0 R >>`);
  add(stream('', '/X0 Do'));
  for (let i = 0; i < levels; i++) {
    const last = i === levels - 1;
    add(stream(`/Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >>${last ? '' : ` /XObject << /X${i + 1} ${first + i + 1} 0 R >>`} >>`, last ? 'BT /F1 5 Tf 10 10 Td (slowword) Tj ET' : `/X${i + 1} Do /X${i + 1} Do`));
  }
  const out = [Buffer.from('%PDF-1.4\n')]; const offsets = []; let at = out[0].length;
  objects.forEach((body, i) => { const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]); offsets.push(at); out.push(b); at += b.length; });
  out.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(out);
}

// Damaged copies of a document, the same at every run (a fixed seed): bytes changed, a part cut off, a part
// repeated, a part blanked, noise put in, the halves changed round.
export function damaged(bytes, count, seed) {
  let x = (seed >>> 0) || 1;
  const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  const out = [];
  for (let i = 0; i < count; i++) {
    let b = Buffer.from(bytes); const n = b.length;
    switch (i % 6) {
      case 0: { const k = 1 + rnd(20); for (let j = 0; j < k; j++) b[rnd(n)] = rnd(256); break; }
      case 1: b = b.subarray(0, 1 + rnd(n - 1)); break;
      case 2: { const a = rnd(n); const l = 1 + rnd(Math.min(4000, n - a)); b = Buffer.concat([b.subarray(0, a), ...Array(2 + rnd(30)).fill(b.subarray(a, a + l)), b.subarray(a + l)]); break; }
      case 3: { const a = rnd(n); b.fill(0, a, Math.min(n, a + 1 + rnd(2000))); break; }
      case 4: { const a = rnd(n); const noise = Buffer.alloc(1 + rnd(3000)); for (let j = 0; j < noise.length; j++) noise[j] = rnd(256); b = Buffer.concat([b.subarray(0, a), noise, b.subarray(a)]); break; }
      default: { const a = rnd(n); b = Buffer.concat([b.subarray(a), b.subarray(0, a)]); if (rnd(2)) bytes.copy(b, 0, 0, Math.min(8, n)); }
    }
    out.push(b);
  }
  return out;
}

// Adds one message with attachments to a made-up store, in the inbox of the first account.
// attachments: [{ name, type, bytes }]. apart: the attachments (by position) that Mail keeps apart from the
// message; of those, absent: the ones whose file is not on this Mac. Returns where such a file belongs, so that a
// test can let it "arrive" later.
export async function addWith(made, { id, subject, text = 'See the attachment.', html = null, attachments, apart = [], absent = [], date = '2026-07-01T10:00:00Z' }) {
  const { buildMessage } = await part('preflight/make-store.js');
  const { DatabaseSync } = await import('node:sqlite');
  const from = ['Document Sender', 'documents@elsewhere.example'];
  const spec = { from, to: [['G Tester', made.facts.me.A]], subject, date, messageId: `m${id}@elsewhere.example`, text, attachments: attachments.map((a) => ({ name: a.name, type: a.type || 'application/octet-stream', bytes: a.bytes, inline: a.inline, cid: a.cid })) };
  if (html != null) spec.html = html;
  const stored = buildMessage(spec, new Set(apart));
  const db = new DatabaseSync(made.indexFile);
  const box = db.prepare("SELECT ROWID AS id FROM mailboxes WHERE url LIKE '%0001/INBOX'").get().id;
  const sender = Number(db.prepare('INSERT OR IGNORE INTO addresses (address, comment) VALUES (?, ?)').run(from[1], from[0]).lastInsertRowid) || db.prepare('SELECT ROWID AS id FROM addresses WHERE address = ? AND comment = ?').get(from[1], from[0]).id;
  const subj = Number(db.prepare('INSERT INTO subjects (subject) VALUES (?)').run(subject).lastInsertRowid);
  const global = Number(db.prepare('INSERT INTO message_global_data (message_id, message_id_header) VALUES (?, ?)').run(id, `<${spec.messageId}>`).lastInsertRowid);
  const when = Math.floor(Date.parse(date) / 1000);
  db.prepare('INSERT INTO messages (ROWID, sender, subject_prefix, subject, date_sent, date_received, mailbox, read, flagged, deleted, size, conversation_id, global_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?, ?, ?)').run(id, sender, '', subj, when, when, box, stored.length, 8800000 + id, global);
  attachments.forEach((a, i) => db.prepare('INSERT INTO attachments (message, attachment_id, name) VALUES (?, ?, ?)').run(id, String(i + 2), a.name));
  db.close();
  const data = path.join(made.vdir, made.facts.accounts.A, 'INBOX.mbox', `5E0D1A7A-0000-4000-8000-${String(box).padStart(12, '0')}`, 'Data', ...(Math.floor(id / 1000) > 0 ? String(Math.floor(id / 1000)).split('').reverse() : []));
  fs.mkdirSync(path.join(data, 'Messages'), { recursive: true });
  fs.writeFileSync(path.join(data, 'Messages', `${id}.${apart.length ? 'partial.' : ''}emlx`), Buffer.concat([Buffer.from(`${stored.length}\n`), stored, Buffer.from('<?xml version="1.0"?><plist version="1.0"><dict><key>flags</key><integer>1</integer></dict></plist>\n')]));
  const places = {};
  for (const i of apart) {
    const dir = path.join(data, 'Attachments', String(id), String(i + 2)); const file = path.join(dir, attachments[i].name);
    places[i] = { dir, file, arrive: () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, attachments[i].bytes); } };
    if (!absent.includes(i)) places[i].arrive();
  }
  return { id, places };
}

// Three small PDFs without readable text, each for another reason (rc.8: the status counts the kinds apart):
//   pictures: its one page is a picture and nothing else, as in a scan;
//   lettersOutside: its page holds Chinese text in a font whose table of letters is one of the standard ones that
//     are NOT inside the file ("UniGB-UCS2-H"), as PDFs from some programs in China, Japan and Korea have it;
//   noTable: its page holds text in a font that says nowhere which letter is which.
export function oddPdfs() {
  const pdf = (objs) => {
    let out = '%PDF-1.4\n'; const at = [];
    objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  };
  const stream = (body, dict = '') => `<< /Length ${body.length} ${dict} >>\nstream\n${body}\nendstream`;
  const page = (resources, content) => ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << ${resources} >> /Contents 4 0 R >>`, stream(content)];
  const descriptor = (name) => `<< /Type /FontDescriptor /FontName /${name} /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>`;
  return {
    pictures: pdf([...page('/XObject << /Im1 5 0 R >>', 'q 100 0 0 100 10 10 cm /Im1 Do Q'), stream('\xff\x00\x00', '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8')]),
    lettersOutside: pdf([...page('/Font << /F1 5 0 R >>', 'BT /F1 12 Tf 20 100 Td <4E2D6587> Tj ET'),
      '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] >>',
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 7 0 R /DW 1000 >>', descriptor('STSong-Light')]),
    noTable: pdf([...page('/Font << /F1 5 0 R >>', 'BT /F1 12 Tf 20 100 Td <00030004> Tj ET'),
      '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Unknown /Encoding /Identity-H /DescendantFonts [6 0 R] >>',
      '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /ABCDEF+Unknown /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /DW 1000 >>', descriptor('ABCDEF+Unknown')]),
  };
}

// A workbook with two sheets that have names of their own, listed in the workbook in another order than their
// files are numbered (rc.8: the tool that reads an attachment gives each sheet under its name).
export function twoSheetBook() {
  const M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'; const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const sheet = (rows) => `<?xml version="1.0" encoding="UTF-8"?><worksheet ${M}><sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => `<c r="${String.fromCharCode(65 + x)}${y + 1}" t="inlineStr"><is><t>${c}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  return makeZip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8"?><workbook ${M} ${R}><sheets><sheet name="Prices 2026" sheetId="1" r:id="rId7"/><sheet name="Notes &amp; terms" sheetId="2" r:id="rId3"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Type="x" Target="worksheets/sheet2.xml"/></Relationships>' },
    { name: 'xl/worksheets/sheet1.xml', data: sheet([['Payment', 'thirty days'], ['SHELDUCKWORD', 'net']]) },
    { name: 'xl/worksheets/sheet2.xml', data: sheet([['Item', 'Price'], ['GARGANEYWORD', '12.50']]) },
  ]);
}
