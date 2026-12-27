// What a reader sees of a message: who it is from and to, its text, and the files that came with it.
import { parseMessage, describe, leaves, partText, partBytes, headerText, header, parseAddresses, attachmentName } from './mime.js';
import { htmlToText, decodeEntities } from './htmltext.js';

const MAX_TEXT = 2_000_000; // characters of text taken from one message

// A subject, a name, an address or the name of an attachment as it is shown: on one line. These are the sender's
// words; with a line break in them they could pass for a line of the connector's own in a list or a reply.
export const oneLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();

// (1.5.3, point 1) What an attachment is to the reader: 'file'; 'picture', one that has its place inside the formatted text (the text names it:
// logos, signatures, pictures between the lines); 'signature', the proof that goes with a signed message (.p7s, .asc); 'invitation', a meeting
// without a file name of its own. Only a 'file' makes a message one "with an attachment". A picture marked "inline" that the text does not name is
// a file: a photo sent with a letter often comes so. So is a PDF marked "inline".
// (1.5.3-rc.2) Some programs send the picture of a signature marked "inline" with no other place for it than its file name between angle brackets in the
// text ("<logo.png>", in formatted text "&lt;logo.png&gt;"): such a picture has its place inside the text too.
const PICTURE_NAME = /\.(png|jpe?g|gif|bmp|tiff?|webp|heic|svg)$/i;
const HTML_MOST = 5_000_000; // characters of formatted text gone through for the pictures it names
function placesNamed(raw, root) {
  const named = new Set(); const plain = (s) => { let t = String(s).replace(/&amp;/gi, '&'); try { t = decodeURIComponent(t); } catch { /* as it stands */ } return t.trim().toLowerCase(); };
  for (const p of leaves(root)) {
    if (p.mime !== 'text/html') continue;
    for (const m of partText(raw, p).slice(0, HTML_MOST).matchAll(/\bcid:([^"'\s<>)\\]+)|\b(?:src|background)\s*=\s*["']?([^"'\s<>]+)/gi)) named.add(plain(String(m[1] !== undefined ? m[1] : m[2]).replace(/^cid:/i, '')));
  }
  return named;
}
// The text of the message, plain and formatted, as one line to look for "<name>" in. (Formatted text: the tags go first, so that only a "<" that is
// shown to the reader is left. A tag is taken to end before the next "<": the time grows in step with the size, whatever the text holds.)
const flatName = (s) => oneLine(s).normalize('NFC').toLowerCase();
const textOnce = (raw, d) => flatName([...d.plain.map((p) => partText(raw, p).slice(0, HTML_MOST)), ...d.html.map((p) => decodeEntities(partText(raw, p).slice(0, HTML_MOST).replace(/<[^<>]*>/g, '')))].join('\n'));
function placeOf(p, named, text) {
  if (/^application\/(x-)?pkcs7-signature$|^application\/pgp-signature$/.test(p.mime) || /\.(p7s|asc)$/i.test(p.filename)) return 'signature';
  if ((p.mime === 'text/calendar' || p.mime === 'application/ics') && !p.filename) return 'invitation';
  if (p.type !== 'image' && !(p.mime === 'application/octet-stream' && PICTURE_NAME.test(p.filename))) return 'file';
  const at = [p.contentId, header(p, 'content-location')].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  if (at.some((x) => named().has(x))) return 'picture';
  return p.disposition === 'inline' && p.filename && text().includes(`<${flatName(p.filename)}>`) ? 'picture' : 'file';
}

// The attachments of a message, without its text being converted.
export function attachmentsOf(raw, root = parseMessage(raw), d = describe(root)) {
  let names = null; const named = () => (names || (names = placesNamed(raw, root))); let flat = null; const text = () => (flat === null ? (flat = textOnce(raw, d)) : flat); // (the text is gone through only when a picture asks for it)
  return d.attachments.map((p) => {
    const stripped = p.appleLength !== null; // Mail keeps the content apart and it could not be put back
    return { part: p.number || '1', name: attachmentName(p), named: Boolean(p.filename), type: p.mime, inline: p.disposition === 'inline' || (Boolean(p.contentId) && p.disposition !== 'attachment'), onThisMac: !stripped, size: stripped ? null : partBytes(raw, p).length, place: placeOf(p, named, text), node: p };
  });
}

// maxMs: the longest the conversion of formatted text may take (0: no limit). Used when messages are read in the
// background, so that no single message can hold the reading up; the text is then cut where the time ran out.
export function readContent(raw, { maxMs = 0 } = {}) {
  const root = parseMessage(raw);
  const d = describe(root);
  const people = (name) => parseAddresses(header(root, name));
  let text = d.plain.map((p) => partText(raw, p)).join('\n').replace(/\r\n?/g, '\n');
  let fromHtml = false;
  if (!text.trim() && d.html.length) { text = d.html.map((p) => htmlToText(partText(raw, p), { maxMs })).join('\n'); fromHtml = true; }
  if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT);
  const attachments = attachmentsOf(raw, root, d);
  // The date the message itself carries, when it is a real one (for a message whose date in Mail's index is none).
  const said = new Date(headerText(root, 'date'));
  const dated = !Number.isNaN(said.getTime()) && said.getTime() > 0 && said.getTime() < 4102444800000 ? said : null;
  return {
    root, dated,
    subject: oneLine(headerText(root, 'subject')), date: oneLine(headerText(root, 'date')), messageId: oneLine(headerText(root, 'message-id')),
    from: people('from'), to: people('to'), cc: people('cc'), bcc: people('bcc'), replyTo: people('reply-to'),
    text: text.replace(/\n{3,}/g, '\n\n').trim(), fromHtml, hasHtml: d.html.length > 0, attachments,
  };
}

// Is the text of this message kept in Mail's "quoted" form? Mail on current versions of macOS keeps text that a
// script hands it inside the wrapper it uses for things shared to it: a block marked as a quotation, with the look
// of a quotation switched off. It sends such a message with ">" before every line of its plain-text part. Told
// from the formatted part: the wrapper is there, or everything written lies inside one such block.
// (1.1.0) Does the text of a draft begin with an empty line? Mail puts one above text that a script hands it: an
// empty block before its "quoted" wrapper (seen in the drafts of 30 November 2026; the note of that day). The
// plain-text part is looked at too, when it holds anything.
export function firstLineEmpty(raw) {
  try {
    const d = describe(parseMessage(raw));
    for (const p of d.plain) { const t = partText(raw, p); if (/\S/.test(t)) return /^[ \t\u00a0]*\r?\n/.test(t); }
    for (const p of d.html) {
      const html = partText(raw, p).slice(0, 2_000_000);
      const at = html.search(/<body[^>]*>/i); if (at < 0) continue;
      const inner = html.slice(at).replace(/^<body[^>]*>/i, '');
      if (/^\s*(<(div|p)[^>]*>\s*(<br\s*\/?>|&nbsp;|\u00a0|\s)*<\/(div|p)>|<br\s*\/?>)/i.test(inner)) return true;
      if (/\S/.test(inner.replace(/<[^>]*>/g, ''))) return false;
    }
  } catch { /* a message that cannot be gone through is not said to begin so */ }
  return false;
}

export function quotedForm(raw) {
  try {
    for (const p of describe(parseMessage(raw)).html) {
      const html = partText(raw, p).slice(0, 2_000_000).toLowerCase();
      if (html.includes('apple-mail-urlsharewrapperclass')) return true;
      const from = html.search(/<blockquote[^>]*type\s*=\s*["']?cite/); const to = html.lastIndexOf('</blockquote>');
      if (from < 0 || to < from) continue;
      const outside = `${html.slice(Math.max(0, html.search(/<body[^>]*>/)), from)} ${html.slice(to + 13)}`.replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ');
      if (!/\S/.test(outside)) return true;
    }
  } catch { /* a message that cannot be gone through is not said to be in that form */ }
  return false;
}

// How many pictures a message only points to on the internet (in its formatted version). They are never loaded;
// the count is there so that a PDF of the message can say so. Gone through once, at most 2 MB of each part.
export function remotePictures(raw) {
  let n = 0;
  try {
    for (const p of describe(parseMessage(raw)).html) {
      const html = partText(raw, p).slice(0, 2_000_000).toLowerCase();
      for (let at = html.indexOf('<img'); at >= 0 && n < 500; at = html.indexOf('<img', at + 4)) {
        const end = html.indexOf('>', at); const tag = html.slice(at, end < 0 ? at + 2000 : Math.min(end, at + 2000));
        const src = tag.indexOf('src'); if (src < 0) continue;
        const value = tag.slice(src + 3, src + 40).replace(/[\s="']/g, '');
        if (value.startsWith('http:') || value.startsWith('https:') || value.startsWith('//')) n++;
      }
    }
  } catch { /* a message that cannot be gone through points to nothing that is counted */ }
  return n;
}

export const showPerson = (p) => oneLine(p.name && p.address ? `${p.name} <${p.address}>` : p.address || p.name);
export const showPeople = (list) => list.map(showPerson).join(', ');

export function showSize(n) {
  if (n == null) return '';
  if (n < 1000) return `${n} bytes`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} KB`;
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)} MB`;
}
