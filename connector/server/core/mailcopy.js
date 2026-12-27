// (1.5.2-rc.2, point 1 of the request, finding 1 of the trials of rc.1) Whether Mail's own copy of a draft on this Mac holds its files.
// On Exchange the server held a file of a draft Mail Files had placed, while Mail's copy on this Mac held the text only; a draft that
// Mail then saved anew was saved from that copy, without the file. Only Mail's copy is read here, as mail_list_attachments reads it:
// Mail is asked nothing, and nothing is changed.
// (1.5.2-rc.3, point 2) The warning also says not to send such a draft from Mail. Whether Mail would send it without the file was not tried.
// (1.5.2-rc.3, point 1) Mail needed up to two minutes in the trial of 22 December 2026: "within a minute or two", for every draft. `soon` false: Mail
// may not take the draft again by itself, or was not open (a larger draft without a recipient), so that is not said. (1.5.2-rc.4) `beside`: what is said of it
// then, and only while Mail's copy lacks a file or is not to be seen.
import { readContent } from '../lib/content.js';

const key = (n) => String(n || '').normalize('NFC').toLowerCase();

// The names among `names` that Mail's copy of the message `row` does not hold on this Mac (each name once for each time it is given).
// A copy that is not on this Mac, or cannot be read, holds none of them.
export function lackedByMail(ctx, row, names) {
  let atts = [];
  try { const l = row ? ctx.store.load(row) : null; atts = l && l.raw ? readContent(l.raw, { maxMs: 3000 }).attachments : []; } catch { atts = []; }
  const held = atts.filter((a) => a.onThisMac !== false).map((a) => key(a.name));
  const lacks = [];
  for (const n of names) { const i = held.indexOf(key(n)); if (i < 0) lacks.push(n); else held.splice(i, 1); }
  return lacks;
}

const them = (n) => (n === 1 ? 'it' : 'them');
const theFiles = (n) => (n === 1 ? 'that file' : 'those files');
// The line beside "Mail shows it as #n": what Mail's copy holds of the files. `id`: the number Mail shows the draft under, or null.
export function mailCopyLine(id, names, lacks, { soon = true, beside = '' } = {}) {
  if (!names.length) return '';
  if (id == null) return `When Mail shows it, look whether Mail's copy on this Mac holds ${names.length === 1 ? 'its file' : 'its files'} (mail_list_attachments with its number) before the draft is sent from Mail, or opened and saved there: a draft Mail saves while it does not hold a file is saved without it, and it may be sent without it. Until then, change it with mail_change_draft, not in Mail.${beside ? ` ${beside}` : ''}`;
  if (!lacks.length) return `Mail's copy on this Mac holds ${names.length === 1 ? 'its file' : `all ${names.length} of its files`}.`;
  return `MAIL DOES NOT HOLD ${lacks.length === names.length ? (names.length === 1 ? 'ITS FILE' : 'ITS FILES') : 'ALL ITS FILES'} ON THIS MAC YET: ${lacks.join('; ')}. Do not send this draft from Mail, and do not open and save it there, until it does: Mail may send or save it without ${theFiles(lacks.length)}. Change it with mail_change_draft instead. To see whether Mail holds ${them(lacks.length)} now: mail_list_attachments with #${id}.${soon ? ` Mail usually has ${lacks.length === 1 ? 'the file' : 'the files'} within a minute or two.` : ''}${beside ? ` ${beside}` : ''}`;
}
