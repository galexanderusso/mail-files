// Messages as a PDF: for each message a header block (subject, from, to, cc, date), the text, the pictures that
// are inside the message (JPEG and PNG, within limits), and the list of its attachments. One PDF per message, or a whole correspondence in one PDF in date order.
import { Pdf } from './pdf.js';
import { showPeople, showSize } from './content.js';
import { listEntry } from './exportlist.js';
import { partBytes } from './mime.js';
import { oneLine, remotePictures } from './content.js';
import { isPicture, readPicture, PictureError, PICTURE_LIMITS } from './picture.js';

// The pictures of one message for its PDF: those that are inside the message itself (shown in it, or attached).
// `budget` is kept for one PDF: { shown, bytes, seen }. Returns { list, tiny, remote }: in `list` every picture
// with what the PDF needs to show it (pic), or the reason why it is not shown (why). Pictures a message only
// points to on the internet are counted, never loaded.
export const newPictureBudget = () => ({ shown: 0, bytes: 0, seen: new Map() });
export function gatherPictures(c, raw, budget, limits = PICTURE_LIMITS) {
  const out = { list: [], tiny: 0, remote: remotePictures(raw) }; let mine = 0;
  for (const a of c.attachments.filter((x) => isPicture(x.name, x.type))) {
    const entry = { name: oneLine(a.name), inline: a.inline, pic: null, why: '' };
    try {
      if (!a.onThisMac) throw new PictureError('it is not on this Mac');
      if (mine >= limits.perMessage) throw new PictureError(`a message's first ${limits.perMessage} pictures are shown`);
      const bytes = partBytes(raw, a.node);
      const pic = readPicture(a.name, bytes, limits);
      if (pic.width <= limits.tiny && pic.height <= limits.tiny) { out.tiny++; continue; }
      const had = budget.seen.get(pic.key);
      if (!had && (budget.shown >= limits.perDocument || budget.bytes + pic.size > limits.documentBytes)) throw new PictureError('the limit for the pictures of one PDF was reached');
      if (!had) { budget.seen.set(pic.key, pic); budget.shown++; budget.bytes += pic.size; }
      entry.pic = had || pic; mine++;
    } catch (e) { entry.why = e instanceof PictureError ? e.message : 'it could not be read'; }
    out.list.push(entry);
  }
  return out;
}

const longDate = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const showLongDate = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? longDate.format(d).replace(' at ', ', ') : '');
// The date of a message for the reader: the one Mail's index holds, or, when that is no date, the one the message
// itself carries, said to be so.
export const dateLine = (m, c) => showLongDate(m.sent || m.received) || (c && c.date ? `${c.date} (as the message itself gives it; Mail's index holds no usable date for it)` : "not known (Mail's index holds no usable date for it)");

// items: [{ msg (the entry of the index), content (what readContent gives), mailboxLabel }]
export function messagesToPdf(items, { fonts, title = '', cover = null } = {}) {
  const pdf = new Pdf({ regular: fonts.regular, bold: fonts.bold, title: title || (items[0] ? items[0].content.subject || items[0].msg.subject : 'Messages') });
  let started = false;
  if (cover) {
    pdf.paragraph(cover.title, { face: 'bold', size: 15, after: 6 });
    for (const line of cover.lines) pdf.paragraph(line, { size: 10 });
    pdf.space(8);
    pdf.paragraph('Messages in this document', { face: 'bold', size: 11, after: 2 });
    // The list of the export, as the CSV file beside the messages gives it: one entry per message.
    items.forEach((it, i) => {
      const e = listEntry(it.rec || { m: it.msg, c: it.content }, i + 1);
      pdf.paragraph(`${e.n}.  ${e.when || 'no date'}   ${e.from}`, { face: 'bold', size: 8.5, quote: false });
      pdf.paragraph(e.subject || '(no subject)', { size: 8.5, indent: 16, quote: false });
      pdf.paragraph(`To: ${e.to || '(nobody named)'}${e.cc ? `   Cc: ${e.cc}` : ''}`, { size: 8, indent: 16, color: 0.25, quote: false });
      pdf.paragraph([`#${e.number}, ${e.mailbox}`, e.eml ? `.eml: ${e.eml} (${e.what})` : '', e.attachments ? `attachments: ${e.attachments}` : '', e.note].filter(Boolean).join('.   '), { size: 8, indent: 16, color: 0.25, after: e.emlSha ? 0 : 3, quote: false });
      if (e.emlSha) pdf.paragraph(`SHA-256 of the .eml: ${e.emlSha}${e.attachmentShas ? `.   Of the attachments: ${e.attachmentShas}` : ''}`, { size: 7, indent: 16, color: 0.25, after: 3, quote: false });
    });
    started = true;
  }
  const failed = []; let pictures = 0;
  items.forEach((it, i) => {
    if (started) pdf.newPage();
    try {
    started = true;
    const c = it.content; const m = it.msg;
    const subject = c.subject || m.subject || '(no subject)';
    pdf.bookmark(`${m.received ? shortDate.format(m.received) : ''}  ${m.fromName || m.fromAddress}: ${subject}`);
    if (items.length > 1) pdf.paragraph(`Message ${i + 1} of ${items.length}`, { size: 8, color: 0.4, after: 2 });
    pdf.paragraph(subject, { face: 'bold', size: 13, after: 5, quote: false });
    pdf.field('From:', showPeople(c.from) || `${m.fromName} <${m.fromAddress}>`);
    if (c.to.length) pdf.field('To:', showPeople(c.to));
    if (c.cc.length) pdf.field('Cc:', showPeople(c.cc));
    if (c.bcc.length) pdf.field('Bcc:', showPeople(c.bcc));
    pdf.field('Date:', dateLine(m, c));
    if (it.mailboxLabel) pdf.field('Mailbox:', it.mailboxLabel);
    if (c.attachments.length) pdf.field('Attached:', `${c.attachments.length} file${c.attachments.length === 1 ? '' : 's'} (listed after the text)`);
    pdf.rule(7);
    pdf.paragraph(c.text || '(This message has no text.)', { size: 10 });
    if (it.note) { pdf.space(6); pdf.paragraph(it.note, { size: 9, color: 0.35, quote: false }); }
    const P = it.pictures;
    if (P && (P.list.length || P.tiny || P.remote)) {
      const shown = P.list.filter((x) => x.pic); const not = P.list.length - shown.length;
      pdf.rule(8);
      pdf.paragraph(`Pictures in this message (${shown.length} shown${not ? `, ${not} not shown` : ''})`, { face: 'bold', size: 10, after: 3 });
      for (const x of P.list) {
        if (!x.pic) { pdf.paragraph(`${x.name}: NOT SHOWN, because ${x.why}. It is in the .eml of the message.`, { size: 8.5, color: 0.3, indent: 10, quote: false }); continue; }
        const box = { indent: 10, maxHeight: 400 };
        pdf.ensure(16 + pdf.imageSize(x.pic, box).height); // the name stays with its picture
        pdf.paragraph(`${x.name}   (${x.inline ? 'shown inside the message' : 'attached'}, ${x.pic.width} x ${x.pic.height} pixels)`, { size: 8.5, color: 0.3, indent: 10, quote: false });
        // A picture that the PDF writer cannot place is left out and said to be: it never costs the message its page.
        try { pdf.image(x.pic, box); pictures++; } catch { pdf.paragraph('(this picture could not be placed)', { size: 8.5, color: 0.3, indent: 10, quote: false }); }
        pdf.space(6);
      }
      if (P.tiny) pdf.paragraph(`${P.tiny} very small picture${P.tiny === 1 ? '' : 's'} (of the kind used as a spacer, or to see whether a message was opened) ${P.tiny === 1 ? 'is' : 'are'} not shown.`, { size: 8.5, color: 0.3, indent: 10, quote: false });
      if (P.remote) pdf.paragraph(`This message also points to ${P.remote} picture${P.remote === 1 ? '' : 's'} on the internet. ${P.remote === 1 ? 'It was' : 'They were'} not loaded and ${P.remote === 1 ? 'is' : 'are'} not shown: nothing is ever loaded from the internet for this document.`, { size: 8.5, color: 0.3, indent: 10, quote: false });
    }
    if (c.attachments.length) {
      pdf.rule(8);
      pdf.paragraph(`Attachments (${c.attachments.length})`, { face: 'bold', size: 10, after: 2 });
      for (const a of c.attachments) pdf.paragraph(`${a.name}   ${a.onThisMac ? showSize(a.size) : 'not on this Mac'}${a.inline ? '   (shown inside the message)' : ''}`, { size: 9.5, indent: 10, quote: false });
    }
    } catch (e) {
      // One message that cannot be laid out does not cost the others their place in the document.
      failed.push({ id: it.msg.id, why: String(e && e.message || e) });
      try { pdf.space(8); pdf.paragraph(`Message #${it.msg.id} could not be put into this document (${String(e && e.message || e)}).`, { size: 10, quote: false }); } catch { /* the page stays as far as it got */ }
    }
  });
  const footer = items.length === 1 ? `${items[0].content.subject || items[0].msg.subject || ''}` : (cover ? cover.title : title);
  return { failed, pictures, bytes: pdf.toBuffer({ footer }), pages: pdf.pages.length, embedded: pdf.embedded, missing: pdf.missingCharacters(), fontNotes: pdf.fontNotes };
}
