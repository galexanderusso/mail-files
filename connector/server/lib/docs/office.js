// The text of Word, Excel and PowerPoint files (.docx, .xlsx, .pptx and their kin). Each is an archive of XML
// pieces. The pieces that hold text are unpacked, within limits, and gone through once.
import { readEntry } from './zip.js';
import { walk, attribute } from './xml.js';
import { decodeEntities } from '../htmltext.js';

const byNumber = (a, b) => (parseInt((/(\d+)\.xml$/.exec(a.name) || [0, 0])[1], 10) - parseInt((/(\d+)\.xml$/.exec(b.name) || [0, 0])[1], 10)) || (a.name < b.name ? -1 : 1);

// Collects text up to a limit of characters.
function collector(limit) {
  const parts = []; let length = 0;
  return { push(t) { if (!t || length >= limit) return; parts.push(t); length += t.length; }, full: () => length >= limit, text: () => parts.join('').slice(0, limit) };
}

// Which kind of Office file an archive is, by the pieces it holds: 'docx', 'xlsx', 'pptx' or ''.
export function officeKind(entries) {
  const names = new Set(entries.map((e) => e.name.toLowerCase()));
  if (names.has('word/document.xml')) return 'docx';
  if (names.has('xl/workbook.xml')) return 'xlsx';
  if (names.has('ppt/presentation.xml')) return 'pptx';
  return '';
}

// Opens the pieces of one document, within the limits: so much for one piece, so much for the document, so many
// pieces. A piece that is larger is read up to the limit and the rest is left; `open.cut` then says so.
function opener(buf, limits) {
  let total = 0; let pieces = 0;
  const open = async (entry) => {
    if (++pieces > limits.pieces || total >= limits.unpacked) { open.cut = true; return ''; }
    const { data, cut } = await readEntry(buf, entry, Math.min(limits.piece, limits.unpacked - total));
    total += data.length;
    if (cut) open.cut = true;
    return data[0] === 0xff && data[1] === 0xfe ? data.toString('utf16le', 2) : data.toString('utf8');
  };
  open.cut = false;
  return open;
}
const result = (out, open, limits) => ({ text: out.text(), cut: open.cut || out.full(), limits });

// Text of the kind Word and PowerPoint write: runs of text in <t>, paragraphs, tabs and line breaks.
function runs(xml, out, { cell = '\t' } = {}) {
  let inText = 0; let skip = 0;
  walk(xml, {
    open(name) { if (name === 'Fallback' || name === 'pPr') skip++; else if (skip) return; else if (name === 't') inText++; else if (name === 'tab') out.push('\t'); else if (name === 'br' || name === 'cr') out.push('\n'); },
    close(name) { if (name === 'Fallback' || name === 'pPr') skip = Math.max(0, skip - 1); else if (skip) return; else if (name === 't') inText = Math.max(0, inText - 1); else if (name === 'p') out.push('\n'); else if (name === 'tc') out.push(cell); },
    text(t) { if (inText && !skip) out.push(decodeEntities(t)); },
    done: () => out.full(),
  });
}

export async function wordText(buf, entries, limits) {
  const open = opener(buf, limits); const out = collector(limits.chars);
  const pick = (rx) => entries.filter((e) => rx.test(e.name));
  for (const e of pick(/^word\/document\.xml$/i).slice(0, 1)) runs(await open(e), out);
  for (const [rx, label] of [[/^word\/footnotes\.xml$/i, 'Footnotes'], [/^word\/endnotes\.xml$/i, 'Endnotes'], [/^word\/comments\.xml$/i, 'Comments']]) for (const e of pick(rx).slice(0, 1)) { if (out.full()) break; out.push(`\n--- ${label} ---\n`); runs(await open(e), out); }
  for (const e of pick(/^word\/(header|footer)\d*\.xml$/i).sort(byNumber).slice(0, 12)) { if (out.full()) break; out.push('\n'); runs(await open(e), out); }
  return result(out, open, limits);
}

export async function slidesText(buf, entries, limits) {
  const open = opener(buf, limits); const out = collector(limits.chars);
  const slides = entries.filter((e) => /^ppt\/slides\/[^/]+\.xml$/i.test(e.name)).sort(byNumber).slice(0, limits.slides);
  const notes = new Map(entries.filter((e) => /^ppt\/notesSlides\/[^/]+\.xml$/i.test(e.name)).map((e) => [parseInt((/(\d+)\.xml$/.exec(e.name) || [0, 0])[1], 10), e]));
  for (let i = 0; i < slides.length && !out.full(); i++) {
    const e = slides[i];
    out.push(`\n--- Slide ${i + 1} ---\n`); runs(await open(e), out);
    const n = notes.get(parseInt((/(\d+)\.xml$/.exec(e.name) || [0, 0])[1], 10));
    if (n && !out.full()) { out.push('\n(notes) '); runs(await open(n), out); }
  }
  return { ...result(out, open, limits), slides: entries.filter((e) => /^ppt\/slides\/[^/]+\.xml$/i.test(e.name)).length };
}

export async function sheetsText(buf, entries, limits) {
  const open = opener(buf, limits); const out = collector(limits.chars);
  // The texts of a workbook are kept once, in a list, and the cells point into it.
  const strings = [];
  const shared = entries.find((e) => /^xl\/sharedStrings\.xml$/i.test(e.name));
  if (shared) {
    let cur = null; let inText = 0; let skip = 0; let kept = 0;
    walk(await open(shared), {
      open(name) { if (name === 'si') cur = []; else if (name === 'rPh') skip++; else if (name === 't' && !skip) inText++; },
      close(name) { if (name === 'si') { const s = cur ? cur.join('') : ''; strings.push(s); kept += s.length; cur = null; } else if (name === 'rPh') skip = Math.max(0, skip - 1); else if (name === 't') inText = Math.max(0, inText - 1); },
      text(t) { if (cur && inText && !skip) cur.push(decodeEntities(t)); },
      done: () => kept > limits.chars * 4 || strings.length > 400_000,
    });
  }
  const allSheets = entries.filter((e) => /^xl\/worksheets\/[^/]+\.xml$/i.test(e.name)).sort(byNumber);
  const sheets = allSheets.slice(0, limits.sheets);
  // The names of the sheets. The workbook lists each sheet with its name and a key; a second piece says which file
  // belongs to which key. Where that second piece is missing, the sheets are taken in the order of the list.
  const listed = []; const byKey = new Map(); const nameOf = new Map();
  const tidy = (t) => decodeEntities(String(t || '')).replace(/\s+/g, ' ').trim().slice(0, 120);
  const book = entries.find((e) => /^xl\/workbook\.xml$/i.test(e.name));
  if (book) walk(await open(book), { open(name, tag) { if (name === 'sheet' && listed.length < 2000) { const t = tidy(attribute(tag, 'name')); listed.push(t); const k = attribute(tag, 'id'); if (k) byKey.set(k, t); } }, close() {}, text() {} });
  const links = entries.find((e) => /^xl\/_rels\/workbook\.xml\.rels$/i.test(e.name));
  if (links && byKey.size) walk(await open(links), { open(name, tag) { if (name !== 'Relationship') return; const t = byKey.get(attribute(tag, 'Id')); const target = attribute(tag, 'Target'); if (t != null && target) nameOf.set(`xl/${target.replace(/^\/?(xl\/)?/i, '')}`.toLowerCase(), t); }, close() {}, text() {} });
  for (let i = 0; i < sheets.length && !out.full(); i++) {
    const e = sheets[i];
    const title = nameOf.size ? nameOf.get(e.name.toLowerCase()) || '' : listed[i] || '';
    out.push(`\n--- Sheet ${i + 1}${title ? `: ${title}` : ''} ---\n`);
    let kind = ''; let inValue = false; let inInline = 0; let value = []; let rowHas = false;
    walk(await open(e), {
      open(name, tag) { if (name === 'c') { kind = attribute(tag, 't'); value = []; } else if (name === 'v') inValue = true; else if (name === 'is') inInline++; else if (name === 'row') rowHas = false; },
      close(name) {
        if (name === 'v') inValue = false; else if (name === 'is') inInline = Math.max(0, inInline - 1);
        else if (name === 'c') { let t = value.join(''); if (kind === 's') t = strings[Number(t)] || ''; else t = decodeEntities(t); if (t) { out.push(rowHas ? `\t${t}` : t); rowHas = true; } value = []; kind = ''; }
        else if (name === 'row' && rowHas) out.push('\n');
      },
      text(t) { if (inValue || inInline) value.push(t); },
      done: () => out.full(),
    });
  }
  return { ...result(out, open, limits), sheets: allSheets.length, taken: sheets.length };
}
