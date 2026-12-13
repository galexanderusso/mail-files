// Which attachments are read for their words, and the reading of one: bytes in, text out. This runs inside the
// reading thread (see ../reader.js). It is given bytes and limits and nothing else: no name of a file, no folder.
import { PDF_PICTURES, PDF_LETTERS } from './why.js';
import { listZip, Unreadable } from './zip.js';
import { officeKind, wordText, sheetsText, slidesText } from './office.js';
import { rtfText } from './rtf.js';
import { pdfText } from './pdf.js';
import { htmlToText } from '../htmltext.js';
import { decodeBytes } from '../mime.js';

// The limits. They are set here, by the connector; nothing in a document can raise them.
export const LIMITS = { bytes: 30_000_000, seconds: 20, memory: 600_000_000, heapMb: 400, pages: 300, sheets: 40, slides: 400, chars: 400_000, piece: 40_000_000, unpacked: 80_000_000, pieces: 400 };

export const COVERED = 'PDF with text in it, Word, Excel and PowerPoint (.docx, .xlsx, .pptx), plain text, CSV, RTF and HTML';
export const NOT_COVERED = 'scanned PDFs and pictures (there is no text recognition), the older Office formats (.doc, .xls, .ppt), and archives';

const TEXT_ENDINGS = new Set(['txt', 'text', 'log', 'md', 'markdown', 'csv', 'tsv', 'tab']);
const HTML_ENDINGS = new Set(['html', 'htm', 'xhtml', 'shtml']);
const OFFICE_ENDINGS = new Set(['docx', 'docm', 'dotx', 'dotm', 'xlsx', 'xlsm', 'xltx', 'xltm', 'pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm']);

const ending = (name) => (/\.([A-Za-z0-9]{1,8})$/.exec(String(name || '').trim()) || ['', ''])[1].toLowerCase();

// Can an attachment be a document that is read, going by its name and declared type alone? (Asked before the
// attachment itself is fetched.)
export function mayBeDocument(name, type) {
  const e = ending(name); const t = String(type || '').toLowerCase();
  return e === 'pdf' || e === 'rtf' || TEXT_ENDINGS.has(e) || HTML_ENDINGS.has(e) || OFFICE_ENDINGS.has(e) || t === 'application/pdf' || t === 'application/rtf' || t === 'text/rtf' || t === 'text/html' || /^text\/(plain|csv|tab-separated-values|markdown)$/.test(t) || /^application\/vnd\.(openxmlformats-officedocument|ms-(word|excel|powerpoint)\.)/.test(t);
}

// What kind of document an attachment is, from the ending of its name, its declared type and its first bytes:
// 'pdf', 'office', 'rtf', 'html', 'text', 'locked' (a Word, Excel or PowerPoint file closed with a password), or ''
// for a kind that is not read. Decided before anything is read.
export function documentKind(name, type, head) {
  const e = ending(name);
  const h = head && head.length >= 5 ? head : Buffer.alloc(5);
  const start = h.toString('latin1', 0, Math.min(h.length, 1024));
  if (start.indexOf('%PDF-') >= 0 && start.indexOf('%PDF-') < 1000) return 'pdf';
  if (start.startsWith('{\\rtf')) return 'rtf';
  if (h[0] === 0x50 && h[1] === 0x4b) return OFFICE_ENDINGS.has(e) ? 'office' : '';
  if (h.readUInt32BE(0) === 0xd0cf11e0) return OFFICE_ENDINGS.has(e) ? 'locked' : ''; // a newer Office file closed with a password is kept in the container of the older formats; the older formats themselves are not read
  const binary = h.subarray(0, Math.min(h.length, 4096)).includes(0);
  if (binary) return '';
  if (HTML_ENDINGS.has(e) || String(type || '').toLowerCase() === 'text/html') return 'html';
  if (e === 'rtf') return 'rtf';
  if (TEXT_ENDINGS.has(e) || /^text\/(plain|csv|tab-separated-values|markdown)$/i.test(String(type || ''))) return 'text';
  return '';
}

// The text of one document. Throws Unreadable (why: password, damaged, large, empty) when there is none to give.
export async function readDocument(kind, buf, limits = LIMITS) {
  let text = ''; let note = ''; const info = {}; // info: what kind of document it is in words, and its pages, sheets or slides where known
  if (kind === 'locked') throw new Unreadable('password', 'the file is protected by a password');
  if (kind === 'pdf') { const r = await pdfText(buf, limits); text = r.text; info.what = 'PDF'; info.pages = r.pages; if (r.taken < r.pages) note = `the first ${r.taken} of ${r.pages} pages`; if (!/[\p{L}\p{N}]/u.test(text)) throw new Unreadable('empty', r.lettersMissing || r.hadText ? PDF_LETTERS : PDF_PICTURES); } else if (kind === 'office') {
    const entries = listZip(buf);
    const what = officeKind(entries);
    if (entries.some((e) => /^EncryptedPackage$/i.test(e.name))) throw new Unreadable('password', 'the file is protected by a password');
    if (!what) throw new Unreadable('damaged', 'the file is not the Word, Excel or PowerPoint file its name says');
    const r = await (what === 'docx' ? wordText : what === 'xlsx' ? sheetsText : slidesText)(buf, entries, limits);
    text = r.text; if (r.cut) note = 'the first part only (the document is very large)';
    info.what = what === 'docx' ? 'Word document' : what === 'xlsx' ? 'Excel workbook' : 'PowerPoint presentation';
    if (what === 'xlsx') { info.sheets = r.sheets; if (r.taken < r.sheets && !note) note = `the first ${r.taken} of ${r.sheets} sheets`; }
    if (what === 'pptx') info.slides = r.slides;
  } else if (kind === 'rtf') { text = rtfText(buf, limits.chars); info.what = 'RTF document'; } else if (kind === 'html') { text = htmlToText(decodeBytes(buf.subarray(0, 8_000_000), 'utf-8'), { maxMs: 5000 }); info.what = 'web page (HTML)'; if (buf.length > 8_000_000) note = 'the first part only (the page is very large)'; } else if (kind === 'text') { text = decodeBytes(buf.subarray(0, limits.chars * 4), 'utf-8'); info.what = 'plain text'; if (buf.length > limits.chars * 4) note = 'the first part only (the text is very long)'; } else throw new Unreadable('damaged', 'a kind of document that is not read');
  text = String(text || '').replace(/\u0000/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length > limits.chars) { text = text.slice(0, limits.chars); if (!note) note = `the first ${limits.chars.toLocaleString('en-GB')} characters`; }
  if (!text) throw new Unreadable('empty', 'the document holds no text');
  return { text, note, info };
}
