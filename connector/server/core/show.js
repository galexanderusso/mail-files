// How messages are shown in the replies, and how what the user asks for (dates, lists of people) is read.
import crypto from 'node:crypto';
import { UserError } from '../lib/errors.js';
import { oneLine } from '../lib/content.js';
import { showSize } from '../lib/content.js';

// The marker of a reply. Whatever a reply holds of a message was written by somebody else, who may make his text
// look like a further message, like a note of the connector, or like an instruction. So every line that is the
// connector's own, around and between such texts, carries a few letters in square brackets that are drawn afresh
// for each reply and occur nowhere in the texts of that reply. A sender cannot know them, so he cannot write such
// a line. (If what was drawn happens to stand in one of the texts, another is drawn.)
const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const fresh = () => Array.from(crypto.randomBytes(5), (b) => LETTERS[b % LETTERS.length]).join('');
export function drawMarker(texts = [], make = fresh) {
  for (let i = 0; i < 100; i++) { const m = make(); if (!texts.some((t) => String(t ?? '').includes(m))) return m; }
  return crypto.randomBytes(12).toString('hex'); // (never reached with texts of any real size)
}

const two = (n) => String(n).padStart(2, '0');
const real = (d) => d instanceof Date && !Number.isNaN(d.getTime()); // a date that is one
export const showDate = (d) => (real(d) ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}` : 'no date');
export const showDay = (d) => (real(d) ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` : 'no date');
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

// "2026-03-01", "2026-03-01 14:30" or a full date with its time zone. A day alone is read in this Mac's own time.
export function readDate(value, what, { endOfDay = false } = {}) {
  if (value == null || String(value).trim() === '') return null;
  const s = String(value).trim();
  let d;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) { d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (endOfDay ? 1 : 0)); } else {
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/.exec(s);
    d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) : new Date(s);
  }
  if (Number.isNaN(d.getTime())) throw new UserError(`"${s}" is not a date this connector can read (${what}). Write it as 2026-03-01.`);
  return d;
}

// One person or several: a list, or names separated by ";" or ",".
export function readPeople(value) {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : String(value).split(/[;,]/);
  return list.map((x) => String(x).trim()).filter(Boolean);
}

export function readIds(value, max, what = 'messages') {
  const list = (Array.isArray(value) ? value : value == null ? [] : [value]).map((x) => Number(String(x).replace(/^#/, '')));
  if (!list.length) throw new UserError('No message number was given. Message numbers come from mail_search and the other lists.');
  const bad = list.find((n) => !Number.isSafeInteger(n) || n <= 0);
  if (bad !== undefined) throw new UserError(`"${bad}" is not a message number.`);
  const unique = [...new Set(list)];
  if (unique.length > max) throw new UserError(`${unique.length} ${what} were asked for in one request; the most is ${max}. Ask in several requests.`);
  return unique;
}

const person = (name, address) => (name && address && name.toLowerCase() !== address.toLowerCase() ? `${name} <${address}>` : address || name || '(unknown)');

// One message in a list: number, date, sender, subject, and a line of particulars.
export function showMessage(m, { recipients = [], files = null, passage = '', inFiles = [], indent = '' } = {}) {
  const to = recipients.filter((r) => r.type === 'to').map((r) => r.name || r.address);
  const cc = recipients.filter((r) => r.type !== 'to').map((r) => r.name || r.address);
  const short = (l) => (l.length > 4 ? `${l.slice(0, 4).join(', ')} and ${l.length - 4} more` : l.join(', '));
  const marks = [m.isScheduled ? 'scheduled' : m.isDraft ? 'draft' : m.isSent ? 'sent' : 'received', m.mailboxLabel];
  if (!m.read && !m.isSent) marks.push('unread');
  if (m.flagged) marks.push('flagged');
  if (m.deleted) marks.push('marked as deleted');
  // (1.5.3, point 1) The files first, the pictures inside the text after them, as a number (core/ownfiles.js, shownFiles).
  const f = files || { files: [], pictures: 0, matched: [], own: false }; const pictures = f.pictures ? plural(f.pictures, 'picture inside the text', 'pictures inside the text') : '';
  if (f.files.length) marks.push(`${plural(f.files.length, 'attachment')}: ${f.files.slice(0, 5).join(', ')}${f.files.length > 5 ? ', ...' : ''}${pictures ? ` (and ${pictures})` : ''}`);
  else if (pictures) marks.push(pictures);
  else if (!f.own && m.attachments) marks.push(plural(m.attachments, 'attachment'));
  if (f.matched.length) marks.push(`found by the name ${f.matched.slice(0, 3).map((n) => `"${n}"`).join(', ')}${f.matched.length > 3 ? ', ...' : ''}`);
  const lines = [`${indent}#${m.id}  ${showDate(m.received)}  ${person(m.fromName, m.fromAddress)}`, `${indent}    ${m.subject || '(no subject)'}`];
  if (to.length || cc.length) lines.push(`${indent}    to ${short(to) || '(nobody named)'}${cc.length ? `; cc ${short(cc)}` : ''}`);
  lines.push(`${indent}    ${marks.join(' | ')}`);
  if (passage) lines.push(`${indent}    "${passage}"`);
  // The attachments in which the words asked for were found. Their names and words are the sender's: on one line.
  for (const f of inFiles) lines.push(`${indent}    in the attachment "${oneLine(f.name)}": "${oneLine(f.passage).slice(0, 400)}"`);
  return lines.join('\n');
}

// One line on what the connector takes up: the memory it has in use at this moment, the number of messages in the
// store, and the size of the search index on disk. (For a first look at the real mailboxes.)
export function showInUse(ctx) {
  const mb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  let messages = 'not known'; try { messages = ctx.store.counts().messages.toLocaleString('en-GB'); } catch { /* the store cannot be read */ }
  let index = 'not known'; try { index = showSize(ctx.index.stats().bytes); } catch { /* no index yet */ }
  return `In use now: ${mb.toLocaleString('en-GB')} MB of memory; ${messages} messages in the store; search index ${index}.`;
}

export function showAttachment(a) {
  return `part ${a.part}: ${oneLine(a.name)}  (${a.onThisMac ? showSize(a.size) : 'NOT ON THIS MAC'}, ${a.type}${a.inline || a.place === 'picture' ? ', shown inside the message' : ''})`;
}

// What a request left out because of the settings, said once at the end of a reply.
export function showLeftOut(scope) {
  const out = [];
  if (scope && scope.left.off) out.push('Mailboxes of accounts that are switched off in Mail on this Mac were left out.');
  if (scope && scope.left.noIndex) out.push('Mailboxes on the "do not index" list were left out.');
  if (scope && scope.note) out.push(`The mailbox was ${scope.note}.`);
  return out;
}
