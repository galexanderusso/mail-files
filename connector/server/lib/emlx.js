// Mail's message files (.emlx and .partial.emlx): taking the message out of the file, and putting a message that
// Mail stores in parts (the attachments kept apart) together again. Files are only ever read.
import fs from 'node:fs';
import path from 'node:path';
import { parseMessage, leaves, encodeBase64Lines, encodeQuotedPrintable, attachmentName } from './mime.js';

// The file is: a first line with the length of the message in bytes, the message, then Mail's own notes on it.
export function splitEmlx(buf) {
  const nl = buf.indexOf(0x0a);
  const first = nl < 0 ? '' : buf.toString('latin1', 0, nl).trim();
  if (nl < 0 || !/^\d+$/.test(first)) return { message: buf, notes: {}, plain: true }; // not in Mail's wrapping: taken as a bare message
  const start = nl + 1;
  let end = start + Number(first);
  const xml = Buffer.from('<?xml');
  // In some files the length is a byte or two off. The notes that follow the message say where it really ends.
  const fits = end <= buf.length && (end === buf.length || buf.subarray(end, end + 5).equals(xml));
  if (!fits) {
    const at = buf.lastIndexOf(xml);
    end = at > start ? at : Math.min(end, buf.length);
  }
  return { message: buf.subarray(start, end), notes: readNotes(buf.subarray(end).toString('utf8')), plain: false };
}

function readNotes(xml) {
  const notes = {};
  const rx = /<key>([^<]+)<\/key>\s*<(integer|real|string|date)>([^<]*)<\/\2>/g;
  let m;
  while ((m = rx.exec(xml))) notes[m[1]] = m[2] === 'integer' || m[2] === 'real' ? Number(m[3]) : m[3];
  return notes;
}

const variants = (name) => [...new Set([name, name.normalize('NFC'), name.normalize('NFD')])];

// The file of one attachment that Mail keeps apart from its message, or null when it is not on this Mac.
// `dir` is .../Attachments/<message number>; the files are in a folder named after the part (2, or 1.2).
export function findAttachmentFile(dir, part) {
  const folder = path.join(dir, part.number || '1');
  let names;
  try { names = fs.readdirSync(folder).filter((n) => n !== '.DS_Store' && !n.startsWith('._')); } catch { return null; }
  if (!names.length) return null;
  const wanted = part.filename ? variants(path.basename(part.filename.replace(/[\\/]/g, '_'))) : [];
  let hit = names.find((n) => wanted.includes(n)) || names.find((n) => wanted.some((w) => w.normalize('NFC').toLowerCase() === n.normalize('NFC').toLowerCase()));
  if (!hit && names.length === 1) hit = names[0]; // Mail saved it under a name of its own
  if (!hit) return null;
  const file = path.join(folder, hit);
  try { return fs.statSync(file).isFile() ? file : null; } catch { return null; }
}

// Puts a message stored in parts together again. Each attachment taken out by Mail is written back into its
// place, encoded the way its part says. Returns the complete message and the attachments that are not on this Mac
// (their parts stay empty, and the message is then not complete).
export function rebuild(message, attachmentsDir) {
  const root = parseMessage(message);
  const stripped = leaves(root).filter((p) => p.appleLength !== null);
  if (!stripped.length) return { message, restored: [], missing: [], wasPartial: false };
  const eol = message.subarray(0, Math.min(message.length, 4000)).includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
  const pieces = []; const restored = []; const missing = [];
  let pos = 0;
  for (const part of stripped) { // in the order of the message
    const file = attachmentsDir ? findAttachmentFile(attachmentsDir, part) : null;
    if (!file) { missing.push({ part: part.number, name: attachmentName(part) }); continue; }
    let bytes;
    try { bytes = fs.readFileSync(file); } catch { missing.push({ part: part.number, name: attachmentName(part) }); continue; }
    // The part's headers without the line Mail added.
    const head = message.toString('latin1', part.start, part.headerEnd).split(/(?<=\n)/);
    const kept = []; let dropping = false;
    for (const line of head) {
      if (/^x-apple-content-length\s*:/i.test(line)) { dropping = true; continue; }
      if (dropping && /^[ \t]/.test(line)) continue;
      dropping = false; kept.push(line);
    }
    let body;
    if (part.encoding === 'base64') body = encodeBase64Lines(bytes, eol).replace(/(\r?\n)$/, '');
    else if (part.encoding === 'quoted-printable') body = encodeQuotedPrintable(bytes, eol);
    else body = bytes.toString('latin1').replace(/(\r?\n)$/, '');
    // (A message that is one single part ends with a line break after its content; a part among others does not.)
    pieces.push(message.subarray(pos, part.start), Buffer.from(kept.join('') + eol + body + (part === root ? eol : ''), 'latin1'));
    pos = part.end;
    restored.push({ part: part.number, name: attachmentName(part), bytes: bytes.length, file });
  }
  pieces.push(message.subarray(pos));
  return { message: Buffer.concat(pieces), restored, missing, wasPartial: true };
}
