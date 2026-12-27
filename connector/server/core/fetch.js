// (1.1.0) Bringing down from the server a message that Mail has not downloaded, or not in full (the note
// for 1.1.0 on bringing down missing messages). Mail is asked for the message's source, after the same
// check as every request that it is the very message the connector means; Mail then keeps the whole message on this
// Mac, and the connector reads it from disk as always. Seen so on 30 November 2026, with the read mark and the flag
// as they were. Nothing in Mail changes, so there is no permission window; every fetch has a FETCH line in the log.
import { messageTarget, MailBusy, NotSame } from '../lib/mailapp.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
import { testSetting } from '../lib/config.js';
import { mailboxKind } from '../lib/store.js';
// What is left of the time the Claude app gives one request (55 s, as for making a folder), after the reply.
export const REQUEST_MS = (Number(testSetting('MAILFILES_REQUEST_SECONDS')) || 55) * 1000 - 5000;

// Is the message on this Mac in full (its file, and every attachment that Mail keeps apart)? 'whole', 'part',
// 'none', or 'unreadable' (its file is here but cannot be read: Mail has it, so fetching would not help).
export function onThisMac(ctx, m) {
  let at = null; try { at = ctx.store.fileOf(m); } catch { at = null; }
  if (!at) return 'none';
  let loaded = null; try { loaded = ctx.store.load(m); } catch { return 'unreadable'; }
  if (!loaded) return 'none';
  return loaded.missing.length ? 'part' : 'whole';
}

// Why Mail may not be asked to fetch this message, or '' when it may.
export function mayFetch(ctx, m) {
  const box = m.mailbox;
  if (ctx.scratch) return "this is the self-check's made-up store, which has no server";
  if (!box) return 'its mailbox is not known';
  if (box.account.off) return `the account "${box.account.name}" is switched off in Mail on this Mac`;
  if (box.noIndex) return `"${box.label}" is on the "do not index" list`;
  if (box.account.removed) return `the account "${box.account.name}" was removed from Mail on this Mac: its mail is in Mail's store only, and Mail cannot bring it down`;
  // (1.1.2-rc.2, point 4 of the check) A mailbox that Mail does not show, or one under it: Mail cannot bring down what it
  // does not have.
  if (box.listed === false) return `"${box.label}" is a mailbox left in Mail's index that Mail does not show${box.leftRoot && box.leftRoot !== box.path ? ` (it lies under "${box.account.name}/${box.leftRoot}", which Mail does not show)` : ''}: Mail cannot bring down what it does not have`;
  // (1.4.0-rc.4) A message scheduled with Send Later: Mail is asked nothing about it.
  if (mailboxKind(box.segments.slice(0, 1)) === 'scheduled') return 'it is scheduled with Send Later, and Mail Files leaves such a message alone (open it in Mail by hand)';
  const mark = ctx.acting();
  if (!mark || !(mark.accounts || []).includes(box.account.id)) return `the self-check with Mail has not passed for the account "${box.account.name}" (mail_preflight with with_mail set to true, while Mail is open)`;
  return '';
}

// Asks Mail to bring one message down, and waits for it to be on this Mac in full, until the deadline. Returns
// { done, state, ms, text, marks, trouble, notSame }: done when the message is on this Mac in full now; text says what
// happened, for the reply; marks says whether the read mark or the flag changed (it must not); notSame, that Mail keeps
// another message under that number (1.1.1).
export async function fetchOne(ctx, m, { deadline = Date.now() + REQUEST_MS, why = '' } = {}) {
  const started = Date.now();
  const label = `#${m.id} ${m.subject}`;
  const where = m.mailbox ? m.mailbox.label : '(unknown mailbox)';
  const before = onThisMac(ctx, m);
  if (before === 'whole') return { done: true, state: 'whole', ms: 0, text: '', marks: '' };
  if (before === 'unreadable') return { done: false, state: before, ms: 0, text: '', marks: '' };
  const no = mayFetch(ctx, m);
  if (no) return { done: false, state: before, ms: 0, text: `Mail Files did not ask Mail to download it: ${no}.`, marks: '', trouble: true };
  if (!(await ctx.mail.isRunning())) return { done: false, state: before, ms: 0, text: 'Mail is not open, so it could not be asked to download it (Mail Files never starts Mail). With Mail open, ask again.', marks: '', trouble: true };
  const left = () => deadline - Date.now();
  if (left() < 5000) return { done: false, state: before, ms: 0, text: 'There was too little time left in this request to ask Mail to download it. Ask again.', marks: '' };
  let answer = '';
  try {
    const lines = await ctx.mail.request('fetch-message', messageTarget(m), { seconds: Math.max(3, Math.min(45, Math.floor((left() - 2000) / 1000))) });
    answer = String(lines[0] || '');
  } catch (e) {
    const ms = Date.now() - started;
    const text = e instanceof NotSame ? 'Mail keeps another message under that number, so it was not asked for anything more (search again: Mail may have renumbered it).' : `Mail was asked to download it and answered with an error: ${e.message}`;
    ctx.log('FETCH', label, `${where}; NOT fetched: ${e instanceof NotSame ? 'Mail keeps another message under that number' : String(e.message).slice(0, 200)}; ${(ms / 1000).toFixed(1)} s${why ? `; for ${why}` : ''}`);
    if (e instanceof MailBusy) throw e;
    return { done: false, state: before, ms, text, marks: '', trouble: true, notSame: e instanceof NotSame };
  }
  const [word, , r1, r2, f1, f2] = answer.split('\t');
  const marks = word === 'fetched' && (r1 !== r2 || f1 !== f2) ? `Mail CHANGED ${r1 !== r2 ? `the read mark (from ${r1 === 'true' ? 'read' : 'unread'} to ${r2 === 'true' ? 'read' : 'unread'})` : ''}${r1 !== r2 && f1 !== f2 ? ' and ' : ''}${f1 !== f2 ? 'the flag' : ''} while it downloaded the message.` : '';
  // The file: Mail writes it a moment after it answers.
  let state = onThisMac(ctx, m);
  while (state !== 'whole' && left() > 600) { await sleep(300); state = onThisMac(ctx, m); }
  const ms = Date.now() - started;
  ctx.log('FETCH', label, `${where}; ${state === 'whole' ? 'fetched' : state === 'part' ? 'asked of Mail; on this Mac only in part when Mail Files stopped waiting' : 'asked of Mail; NOT on this Mac when Mail Files stopped waiting'}; ${(ms / 1000).toFixed(1)} s${marks ? `; ${marks}` : ''}${why ? `; for ${why}` : ''}`);
  if (word !== 'fetched') return { done: state === 'whole', state, ms, text: `Mail gave an answer Mail Files does not understand (${answer.slice(0, 80)}).`, marks, trouble: true };
  if (state === 'whole') return { done: true, state, ms, text: `It was not on this Mac: Mail Files asked Mail to download it (by asking Mail for the message's source, which changes nothing), and read it once it was here (${(ms / 1000).toFixed(1)} s).${marks ? ` ${marks}` : ''}`, marks };
  return { done: false, state, ms, text: `Mail was asked to download it and has not finished${state === 'part' ? ' (the message is here, some of its attachments not yet)' : ''}. Ask again in a minute.${marks ? ` ${marks}` : ''}`, marks };
}

// For a tool that needs one message in full: fetched if need be. Returns the note for the reply ('' when it was here).
export async function needWhole(ctx, m, why, deadline) {
  const r = await fetchOne(ctx, m, { deadline, why });
  if (r.state === 'whole' && !r.text) return '';
  return r.text;
}

// For a tool that needs several messages in full: each one that is not on this Mac in full is fetched in turn, as
// long as the time of the request lasts. Returns a Map: number of the message -> the note for the reply.
export async function fetchMissing(ctx, rows, why) {
  const deadline = Date.now() + REQUEST_MS; const notes = new Map();
  for (const m of rows) {
    if (!['none', 'part'].includes(onThisMac(ctx, m))) continue;
    const r = await fetchOne(ctx, m, { deadline, why });
    if (r.text) notes.set(m.id, r.text);
  }
  return notes;
}
