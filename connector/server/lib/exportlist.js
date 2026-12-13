// The list of its contents that goes with every export: one line per message, as a CSV file that Excel and Numbers
// open, and as the first pages of a combined PDF. Whoever is handed the folder can see from it what the folder holds.
import { showPeople } from './content.js';

const two = (n) => String(n).padStart(2, '0');
const real = (d) => d instanceof Date && !Number.isNaN(d.getTime());
export const listStamp = (d) => (real(d) ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}` : '');
export const WHAT_THE_EML_IS = { stored: 'the file exactly as Mail stored it', together: 'put together from the parts Mail keeps apart', incomplete: 'put together from the parts Mail keeps apart, INCOMPLETE' };

// What the list says of one message. `rec` is filled in by the export as it goes:
// { m, c, eml, pdf, attachments: [names], how, notes: [] }
export function listEntry(rec, n) {
  const { m, c } = rec;
  return {
    n, when: listStamp([m.received, m.sent, c && c.dated].find(real)), // the time the lists show: received
    from: c && c.from.length ? showPeople(c.from) : (m.fromName && m.fromAddress ? `${m.fromName} <${m.fromAddress}>` : m.fromAddress || m.fromName || ''),
    to: c ? showPeople(c.to) : (rec.recipients || []).filter((r) => r.type === 'to').map((r) => (r.name ? `${r.name} <${r.address}>` : r.address)).join(', '),
    cc: c ? showPeople(c.cc) : (rec.recipients || []).filter((r) => r.type === 'cc').map((r) => (r.name ? `${r.name} <${r.address}>` : r.address)).join(', '),
    subject: (c && c.subject) || m.subject || '', eml: rec.eml || '', pdf: rec.pdf || '', attachments: (rec.attachments || []).join('; '),
    number: String(m.id), mailbox: m.mailboxLabel || '', what: rec.eml && rec.how ? WHAT_THE_EML_IS[rec.how] : '', note: (rec.notes || []).join('; '),
    // The fingerprint (SHA-256) of each file as it lies in the folder: whoever holds the list can show later that a
    // file is the one that was exported and has not been changed.
    emlSha: rec.emlSha || '', pdfSha: rec.pdfSha || '', attachmentShas: (rec.attachments || []).map((n, i) => `${n}: ${(rec.attachmentShas || [])[i] || ''}`).join('; '),
  };
}

const HEADINGS = [['n', 'No.'], ['when', 'Date and time'], ['from', 'From'], ['to', 'To'], ['cc', 'Cc'], ['subject', 'Subject'], ['eml', 'Message file (.eml)'], ['pdf', 'PDF'], ['attachments', 'Attachments saved beside it'], ['number', 'Message number'], ['mailbox', 'Mailbox'], ['what', 'The .eml is'], ['note', 'Note'], ['emlSha', 'SHA-256 of the .eml'], ['pdfSha', 'SHA-256 of the PDF'], ['attachmentShas', 'SHA-256 of each attachment']];

// One cell. Subjects and names are the sender's words: they are data here and must stay data. A cell that begins
// with =, +, - or @ (or a tab or a line break before one) would be taken for a formula by a spreadsheet, so it is
// given an apostrophe in front, which makes it text. Every cell stands in quote signs, so that a comma, a quote
// sign or a line break inside it cannot break the row.
function cell(value) {
  let s = String(value ?? '').replace(/\r\n?|\n/g, ' ');
  if (/^[\s]*[=+\-@]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

// The whole list as the bytes of a CSV file: UTF-8 with the mark that tells Excel so, rows ended as Excel ends them.
export function csvOf(entries) {
  const rows = [HEADINGS.map(([, title]) => cell(title)).join(','), ...entries.map((e) => HEADINGS.map(([key]) => cell(e[key])).join(','))];
  return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`${rows.join('\r\n')}\r\n`, 'utf8')]);
}
