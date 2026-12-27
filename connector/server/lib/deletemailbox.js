// Deleting an empty mailbox through Mail's own menu item "Mailbox", "Delete Mailbox…" (1.3.0). Mail's scripting
// refuses to delete a mailbox on iCloud, Google and Exchange alike ("AppleEvent handler failed", -10000, on
// 11 December 2026). The menu route was seen to work on all three that night, with the trial connector "Mail Files
// trial delete" 0.0.1 (and the check of that trial): the mailbox selected in Mail's
// sidebar by Mail's scripting, "Delete Mailbox…" clicked, Mail's own question came as a sheet on the main window and
// named the mailbox in full ("Delete the mailbox "<name>"?"), "Delete" pressed, and the mailbox was gone from Mail
// about five seconds later; on Exchange it was gone from the server too, not moved to Deleted Items.
// Every step has its check, as in that trial (the mailboxes beside it are counted, not named), and one more that the check asked for: the selection is read back once more
// just before the click. Mail's question is the deciding guard: "Delete" is pressed only when it names this mailbox
// in full. Anything not as expected: "Cancel" (or nothing pressed at all), stop, and say so.
// It starts no program itself: every step goes through the one door, lib/mailapp.js. It never types. Nothing is
// pressed but the menu item that begins with "Delete Mailbox" and the button "Delete" or "Cancel" of Mail's question.
import { UserError } from './errors.js';
import { SwitchOff, CLICK_SECONDS } from './mailapp.js';
import { selectInSidebar } from './newmailbox.js';
import { mainWindowRules, settledAndEnabled, windowsForDelete as windows, settleLeft, SETTLE_SECONDS } from './mailwindows.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// How long Mail's question is waited for after the click (it came 3.2 s after the answer in the window, with the
// selection and the looks before the click, in the trial), at most.
const QUESTION_SECONDS = 10;
// "Delete" is pressed only when this much of the request's time is left; less: "Cancel".
const DELETE_NEEDS_SECONDS = 8;
// How long Mail's scripting is asked whether the mailbox is gone (about two seconds after "Delete" in the trial).
const GONE_SECONDS = 10;

// Nothing open in Mail but standard windows without a sheet, none minimised.
const calm = (w) => w.list.every((x) => x.kind === 'AXStandardWindow' && !x.sheets && !x.minimised);

// Mail's scripting about the mailbox and the place it lies in: whether the place is there, how many mailboxes lie in it
// (the mailbox itself included; a number only, so that no name of another mailbox is asked for), whether the mailbox
// is there, and what it holds. `segments`: the mailbox, from the top down.
export async function emptyState(mail, accountId, segments) {
  const place = segments.slice(0, -1);
  const lines = await mail.request('empty-state', [accountId, String(place.length), ...place, segments[segments.length - 1]], { seconds: 20 });
  const s = { place: false, inPlace: null, box: false, messages: null, mailboxes: null };
  for (const l of lines) {
    const f = l.split('\t');
    if (f[0] === 'parent') s.place = f[1] === 'true';
    if (f[0] === 'in place' && /^\d+$/.test(f[1])) s.inPlace = Number(f[1]);
    if (f[0] === 'box') s.box = f[1] === 'true';
    if (f[0] === 'messages' && /^\d+$/.test(f[1])) s.messages = Number(f[1]);
    if (f[0] === 'mailboxes' && /^\d+$/.test(f[1])) s.mailboxes = Number(f[1]);
  }
  return s;
}
// '' when Mail shows the mailbox, holding no message and no mailbox; otherwise why not.
export function notEmpty(s, label) {
  if (!s.place) return `Mail does not show the place "${label}" lies in.`;
  if (!s.box) return `Mail does not show "${label}".`;
  if (s.messages == null || s.mailboxes == null || s.inPlace == null) return `Mail did not say how many messages and mailboxes "${label}" holds, or how many lie beside it.`;
  if (s.messages) return `Mail says "${label}" holds ${s.messages === 1 ? '1 message' : `${s.messages} messages`}. Mail Files deletes only an empty mailbox.`;
  if (s.mailboxes) return `Mail says "${label}" holds ${s.mailboxes === 1 ? '1 mailbox' : `${s.mailboxes} mailboxes`}. Mail Files deletes only an empty mailbox.`;
  return '';
}
// Mail's question after "Delete Mailbox…": its texts must name the mailbox in full, in its quotation marks, and speak
// of deleting, and it must offer "Delete" and "Cancel". Mail's words, seen on 11 December 2026: "Delete the mailbox
// “<name>”?" and "Deleting a mailbox permanently removes it and any messages it contains. This action cannot be undone."
export function questionWrong(lines, name) {
  const texts = lines.filter((l) => l.startsWith('text\t')).map((l) => l.slice(5));
  const buttons = lines.filter((l) => l.startsWith('button\t')).map((l) => l.slice(7));
  const all = texts.join('\n').replace(/[“”]/g, '"');
  if (!texts.length) return "Mail's question holds no text that could be read.";
  if (!buttons.includes('Delete')) return 'Mail\'s question has no button "Delete".';
  if (!buttons.includes('Cancel')) return 'Mail\'s question has no button "Cancel".';
  if (!all.includes(`"${name}"`)) return `Mail's question does not name "${name}" (it reads "${texts.join(' ').slice(0, 200)}").`;
  if (all.split(`"${name}"`).join('').includes('"')) return 'Mail\'s question names something else as well.';
  if (!/\bdelet/i.test(all)) return "Mail's question does not speak of deleting.";
  return '';
}

// Before the window on the Mac, and again after it: Mail shows exactly one main window, on this desktop, not
// minimised, and nothing else but standard windows without a sheet. Throws a plain refusal otherwise.
// (1.3.0-rc.2, decided on 12 December 2026) With no main window, one is opened by Mail's scripting,
// as for making a mailbox (1.2.0), and left in the background; `openedAt` in the answer says when.
export function deleteWindowRules(mail) {
  return mainWindowRules(mail, {
    look: windows, open: true,
    last: (w) => {
      if (!calm(w)) throw new UserError('A window of Mail has a sheet or a dialog open (a question, or a window such as "New Mailbox"). Nothing was clicked. Close it in Mail and ask again.');
      if (!w.item) throw new UserError('Mail\'s menu Mailbox has no item "Delete Mailbox". Nothing was clicked.');
    },
  });
}

// Deletes one empty mailbox of the account through Mail's menu. `segments`: the mailbox, from the top down;
// `accountName`: the account as Mail names it; `label`: the mailbox as the replies name it; `deadline`: the time by which the request must have its reply.
// Returns { outcome, text, log, times }: 'deleted' when Mail no longer shows it and every mailbox beside it is still
// there; then the caller looks in Mail's index. Any other outcome means: stopped, with `text` saying what was done
// and seen.
export async function deleteByMenu(mail, { accountId, accountName, segments, label = segments.join('/'), deadline, openedAt = 0 }) {
  const name = segments[segments.length - 1];
  const times = {}; const t0 = Date.now();
  const left = () => deadline - Date.now();
  const nothing = (why, log) => ({ outcome: 'nothing', log: log || why, times, text: `${why} Nothing was clicked. Nothing was deleted.` });

  // 0. (1.3.0-rc.2) A main window Mail Files has just opened: nothing is selected until it has had its time to settle,
  // as for "New Mailbox" (finding 22), and only when the time to delete is still left after that.
  if (openedAt) {
    const wait = settleLeft(openedAt);
    if (wait > 0 && left() - wait < (QUESTION_SECONDS + DELETE_NEEDS_SECONDS + 2) * 1000) return { outcome: 'nothing', log: 'too little time left to let the new main window settle', times, text: `Too little of the time the Claude app gives one request was left to let Mail's new main window settle and then delete "${label}" safely. Nothing was clicked. Nothing was deleted. Ask again: Mail's main window is open now.` };
    if (wait > 0) await sleep(wait);
    times.settled = (Date.now() - openedAt) / 1000;
  }

  // 1. Empty, by Mail's own scripting, at this moment.
  let s0; try { s0 = await emptyState(mail, accountId, segments); } catch (e) { return nothing(`Mail could not be asked whether "${label}" is empty (${e.message}).`); }
  { const why = notEmpty(s0, label); if (why) return nothing(why); }

  // 2. Selected in Mail's sidebar and read back.
  { const why = await selectInSidebar(mail, { accountId, accountName, path: segments }); if (why) return nothing(why, `the selection in Mail's sidebar: ${why}`); }

  // 3. Mail's windows: nothing open but standard windows, the menu item there and enabled. (1.3.0-rc.3, point 1 of
  // the check of rc.2) After a main window Mail Files has just opened, the menu item is waited for until it is
  // enabled, as "New Mailbox" is (rc.12), within SETTLE_SECONDS + 5 of opening it and while the time to delete is left.
  let w;
  if (openedAt) {
    const full = openedAt + (SETTLE_SECONDS + 5) * 1000;
    const until = Math.min(full, deadline - (QUESTION_SECONDS + DELETE_NEEDS_SECONDS) * 1000);
    const s = await settledAndEnabled(mail, { look: windows, openedAt, until });
    times.settled = s.settled;
    if (!s.w) { if (s.error instanceof SwitchOff) throw s.error; return nothing(`Mail's windows could not be read (${s.error ? s.error.message : 'no answer'}).`); }
    w = s.w;
    // (1.4.0, Part 2 item 19) When the request's time ended the wait before its full length, the reply says so.
    if (calm(w) && w.item && !w.enabled && until < full) return nothing(`The item "${w.item}" of Mail's menu Mailbox was not yet enabled when the time the Claude app gives one request ran low, ${Math.max(0, Math.round((until - openedAt) / 1000))} seconds after opening the main window (it may be waited for up to ${SETTLE_SECONDS + 5}). Mail's main window is open now: ask again.`, 'the request\'s time ran low before the menu item was enabled');
    if (calm(w) && w.item && !w.enabled) return nothing(`The item "${w.item}" of Mail's menu Mailbox did not become enabled within ${SETTLE_SECONDS + 5} seconds of opening the main window.`);
  } else {
    try { w = await windows(mail); } catch (e) { if (e instanceof SwitchOff) throw e; return nothing(`Mail's windows could not be read (${e.message}).`); }
  }
  if (!calm(w)) return nothing('A window of Mail has a sheet or a dialog open.');
  if (!w.item || !w.enabled) return nothing(`The item "Delete Mailbox" of Mail's menu Mailbox is ${w.item ? 'not enabled' : 'not there'}.`);
  if (left() < (QUESTION_SECONDS + DELETE_NEEDS_SECONDS) * 1000) return { outcome: 'nothing', log: 'too little time left to click', times, text: `Too little of the time the Claude app gives one request was left to delete "${label}" safely. Nothing was clicked. Nothing was deleted.` };

  // 4. Once more, just before the click (remark 1 of the check of the trial): selected and read back.
  { const why = await selectInSidebar(mail, { accountId, accountName, path: segments }); if (why) return nothing(why, `the selection read back once more: ${why}`); }

  // 5. The click, waited for; Mail's question looked for meanwhile.
  const ended = async (job) => { const r = await job.done; if (r.error instanceof SwitchOff) throw r.error; return r; };
  const halted = (what) => ({ outcome: 'halted', log: `${what} did not end`, times, text: `The ${what} in Mail did not end within ${CLICK_SECONDS} seconds and was stopped. Nothing more was pressed. Look at Mail: if it asks whether to delete "${label}", answer "Cancel" there.` });
  const clickAt = Date.now();
  const click = mail.beside('ui-click-delete', [w.item]);
  let form = null; let lookErr = null;
  try { const [l] = await mail.request('ui-find-question', [String(QUESTION_SECONDS)], { seconds: QUESTION_SECONDS + 10 }); const m = /^(window|sheet)\t(\d+)$/.exec(l || ''); form = m ? { kind: m[1], n: m[2] } : null; } catch (e) { lookErr = e; }
  const c = await ended(click);
  if (c.killed) return halted(`click on "${w.item}"`);
  if (!c.ok || c.out !== 'clicked') {
    const why = c.ok ? c.out : (c.error && c.error.message) || 'refused';
    return { outcome: form ? 'unclear' : 'nothing', log: `the click on "${w.item}": ${why}`, times, text: `The click on "${w.item}" was not made as meant (${why}).${form ? ' Mail shows a question all the same: look at Mail, and answer "Cancel" there.' : ' Nothing was deleted.'}` };
  }
  if (!form) {
    let s; try { s = await emptyState(mail, accountId, segments); } catch { s = null; }
    const gone = s && s.place && !s.box;
    return { outcome: gone ? 'unclear' : 'nothing', log: `Mail's question did not come${gone ? '; Mail no longer shows the mailbox' : ''}`, times, text: `Mail's question after "${w.item}" did not come within ${QUESTION_SECONDS} seconds.${lookErr ? ` (${lookErr.message})` : ''} Nothing more was pressed.${gone ? ` Mail no longer shows "${label}" all the same. Look at Mail.` : ' Nothing was deleted.'}` };
  }
  times.asked = (Date.now() - clickAt) / 1000; times.form = form.kind;

  // 6. Mail's question read; "Cancel" unless it names this mailbox in full.
  const press = async (button, seconds) => {
    const job = mail.beside('ui-press-delete', [form.kind, form.n, button]);
    const until = Date.now() + seconds * 1000; let ww = null;
    for (;;) { try { ww = await windows(mail); if (calm(ww)) break; } catch (e) { if (e instanceof SwitchOff) throw e; } if (Date.now() > until) break; await sleep(300); }
    const r = await ended(job);
    if (r.killed) return { held: true };
    if (!ww || !calm(ww)) { try { ww = await windows(mail); } catch { /* the last one seen */ } }
    return { held: false, answer: r.ok ? r.out : (r.error && r.error.message) || 'refused', calm: Boolean(ww && calm(ww)) };
  };
  const cancel = async (why) => {
    const p = await press('Cancel', 5);
    if (p.held) return halted('press on "Cancel"');
    return { outcome: 'cancelled', log: why, times, text: `Nothing was deleted: ${why} Mail Files pressed "Cancel" in Mail's question${p.answer === 'clicked' && p.calm ? ', and it closed.' : '. IT MAY STILL BE OPEN: look at Mail, and answer "Cancel" there.'}` };
  };
  let texts; try { texts = await mail.request('ui-question-texts', [form.kind, form.n], { seconds: 20 }); } catch (e) { return cancel(`Mail's question could not be read (${e.message}).`); }
  { const why = questionWrong(texts, name); if (why) return cancel(why); }
  if (left() < DELETE_NEEDS_SECONDS * 1000) return cancel('the time the Claude app gives one request was running out before "Delete" could be pressed.');

  // 7. "Delete"; Mail's question must close.
  const d = await press('Delete', Math.max(1, Math.min(15, Math.floor(left() / 1000) - 4)));
  if (d.held) return halted('press on "Delete"');
  times.pressed = (Date.now() - t0) / 1000;
  if (d.answer !== 'clicked') return { outcome: 'nothing', log: `the press on "Delete": ${d.answer}`, times, text: `Mail Files could not press "Delete" in Mail's question (${d.answer}). Look at Mail, and answer "Cancel" there if it still asks. As far as Mail Files can tell, nothing was deleted.` };
  if (!d.calm) return { outcome: 'unclear', log: 'Delete pressed; a question or sheet of Mail is still open', times, text: `Mail Files pressed "Delete" in Mail's question for "${label}", and a question or sheet of Mail is still open after it. Nothing more was pressed. Look at Mail: whether the mailbox was deleted is not known.` };

  // 8. Gone, by Mail's scripting; and every other mailbox beside it still there.
  let s1 = null; const until = Date.now() + Math.min(GONE_SECONDS * 1000, Math.max(1000, left() - 3000));
  for (;;) { await sleep(700); try { s1 = await emptyState(mail, accountId, segments); if (s1.place && !s1.box) break; } catch { /* asked again */ } if (Date.now() > until) break; }
  times.gone = (Date.now() - t0) / 1000;
  if (!s1 || !s1.place || s1.box) return { outcome: 'unclear', log: `Delete pressed; Mail ${!s1 ? 'could not be asked afterwards' : !s1.place ? 'no longer shows the place it lay in' : 'still shows it'}`, times, text: `Mail Files pressed "Delete" in Mail's question for "${label}", and its question closed, but ${!s1 ? 'Mail could not be asked afterwards whether the mailbox is gone' : !s1.place ? 'Mail no longer shows the place it lay in' : 'Mail still shows the mailbox'}. Look at Mail before asking again.` };
  if (s1.inPlace !== s0.inPlace - 1) return { outcome: 'unclear', log: `Delete pressed; gone, but ${s1.inPlace == null ? 'the number of mailboxes beside it is not known' : `${s1.inPlace} mailboxes where it lay, not ${s0.inPlace - 1}`}`, times, text: `Mail no longer shows "${label}", but the mailboxes beside it are not as they were before: Mail counts ${s1.inPlace == null ? 'an unknown number' : s1.inPlace} where it lay, where ${s0.inPlace - 1} were expected (${s0.inPlace} with it, before). Nothing more was deleted. Look at Mail.` };
  return { outcome: 'deleted', log: 'Delete pressed; Mail no longer shows it; the mailboxes beside it as before', times, text: '' };
}

// What the access log keeps of the times, so that the first runs on the real Mail measure them.
export const showDeleteTimes = (t) => [t.settled !== undefined ? `the new main window given ${t.settled.toFixed(1)} s` : '', t.asked !== undefined ? `Mail's question as ${t.form === 'sheet' ? 'a sheet' : 'a window'} after ${t.asked.toFixed(1)} s` : '', t.pressed !== undefined ? `"Delete" pressed ${t.pressed.toFixed(1)} s after the start` : '', t.gone !== undefined ? `gone from Mail ${t.gone.toFixed(1)} s after the start` : ''].filter(Boolean).join(', ');
