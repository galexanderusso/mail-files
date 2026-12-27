// Mail's windows: one routine for every tool that works Mail's windows or menus (1.3.0-rc.2, point 3 of the check
// of 1.3.0-rc.1, decided on 12 December 2026). Making a mailbox on an Exchange account (rc.11) and
// deleting a mailbox (1.3.0) both go through it: the look at Mail's windows before the window on the Mac, the main
// window opened when none is there (finding 1 of 1.2.0), the time it is given to settle (finding 22), and the look
// again after the window on the Mac. An improvement here reaches every such tool at once. Mail's windows are read only
// here: tools/check.mjs refuses any other file that asks Mail for 'visible-windows', 'open-viewer', 'ui-windows' or
// 'ui-delete-windows'.
// It starts no program itself: every request goes through the one door, lib/mailapp.js. A main window is opened by
// Mail's scripting and left in the background: Mail is never brought to the front.
import { UserError } from './errors.js';
import { testSetting } from './config.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const ELSEWHERE = "Bring Mail's main window to this desktop and ask again.";
// A main window that Mail Files has opened gets this long before anything is clicked or selected in it. The menu test
// 0.0.8 clicked about 7 and 8 seconds after opening one, and "New Mailbox" came at once; rc.11 clicked at once, and it
// did not come in time (finding 22). The check asked for at least 5 with a margin; 7 is the shortest seen to work.
export const SETTLE_SECONDS = Number(testSetting('MAILFILES_SETTLE_SECONDS')) || 7;

// Mail's windows as System Events sees them on this desktop, front first, with the menu item a tool needs: for
// making a mailbox ('ui-windows') whether a window is "New Mailbox" or has it as a sheet; for deleting one
// ('ui-delete-windows') the item "Delete Mailbox…". No title of a window is read.
const parseWindows = (lines, withNew) => {
  const list = []; let item = ''; let enabled = false;
  for (const l of lines) {
    const f = l.split('\t');
    if (f[0] === 'window') list.push(withNew ? { n: Number(f[1]), kind: f[2] || '', newMailbox: f[3] === 'yes', sheets: Number(f[4]) || 0, minimised: f[5] === 'yes' } : { n: Number(f[1]), kind: f[2] || '', sheets: Number(f[3]) || 0, minimised: f[4] === 'yes' });
    if (f[0] === 'item') item = f[1] || '';
    if (f[0] === 'enabled') enabled = f[1] === 'yes';
  }
  return { list, item, enabled };
};
export async function windowsForNew(mail) { return parseWindows(await mail.request('ui-windows', [], { seconds: 20 }), true); }
export async function windowsForDelete(mail) { return parseWindows(await mail.request('ui-delete-windows', [], { seconds: 20 }), false); }

// Mail's windows by Mail's own scripting, which also counts windows on other desktops: shown, minimised, and the
// shown main windows. (Windows Mail keeps without showing them, such as "iCloud Mail Cleanup", are not counted.)
export async function reported(mail) {
  const [line] = await mail.request('visible-windows', [], { seconds: 20 });
  const [shown, small, viewers] = String(line || '').split('\t').map((x) => (/^\d+$/.test(x) ? Number(x) : NaN));
  if ([shown, small, viewers].some(Number.isNaN)) throw new UserError(`Mail's answer about its windows was not understood ("${String(line || '').slice(0, 60)}"). Nothing was clicked.`);
  return { shown, small, viewers };
}

// The rules, before anything is clicked: Mail must show exactly one main window, on this desktop, not minimised.
// With none, one is opened by Mail's scripting when `open` is set, and left in the background. `look` reads Mail's
// windows for the tool in hand; `first` and `last` are the tool's own rules, looked at before and after the main
// windows are counted (each throws when it is not so). Throws, with what to do, otherwise. Returns what was seen, and
// when a main window was opened (`openedAt`, 0 when none was).
export async function mainWindowRules(mail, { look, open = false, first = null, last = null }) {
  let openedAt = 0;
  for (let round = 0; ; round++) {
    const w = await look(mail);
    const v = await reported(mail);
    if (w.list.some((x) => x.minimised) || v.small > 0) throw new UserError(`A window of Mail is minimised. Nothing was clicked. ${ELSEWHERE}`);
    if (v.shown > w.list.length) throw new UserError(`A window of Mail is on another desktop. Nothing was clicked. ${ELSEWHERE}`);
    if (first) first(w);
    if (v.viewers > 1) throw new UserError(`Mail shows ${v.viewers} main windows. Nothing was clicked. Close all but one and ask again.`);
    if (v.viewers === 0) {
      if (!open) throw new UserError('Mail shows no main window. Nothing was clicked. Open one in Mail (menu File, New Viewer Window) and ask again.');
      if (round > 0) throw new UserError('Mail Files asked Mail to open a main window, and none came. Nothing was clicked. Open one in Mail (menu File, New Viewer Window) and ask again.');
      await mail.request('open-viewer', [], { seconds: 15 });
      openedAt = Date.now();
      const until = Date.now() + 5000;
      for (;;) { await sleep(300); const again = await reported(mail); if (again.viewers > 0 || Date.now() > until) break; }
      continue;
    }
    if (last) last(w, { openedAt });
    return { w, v, opened: Boolean(openedAt), openedAt };
  }
}

// How long a main window opened at `openedAt` still needs to settle, in milliseconds (0: it has had its time).
export const settleLeft = (openedAt) => (openedAt ? Math.max(0, openedAt + SETTLE_SECONDS * 1000 - Date.now()) : 0);

// After a main window Mail Files opened at `openedAt`: waits until it has had its SETTLE_SECONDS and the menu item the
// tool needs is enabled, looking at Mail's windows again with `look` every 0.3 s, but not past `until` (a time). `w`:
// what was last seen (looked at first when there is none, whatever the time). A look that fails is made again. Returns the last look
// (null when none could be made), the error of the last look that failed, and how long after opening the wait ended,
// in seconds; the caller judges what it sees (rc.12 for making a mailbox; 1.3.0-rc.3 shared with deleting one).
export async function settledAndEnabled(mail, { look, openedAt, until, w = null }) {
  let error = null;
  // (1.3.0-rc.4, the check of rc.3) Given no look, one is always made first, before the time is looked at: `until`
  // may have passed already when the window on the Mac was answered slowly, and rc.3 then made none at all.
  if (!w) { try { w = await look(mail); } catch (e) { error = e; } }
  for (;;) {
    if (w && w.enabled && Date.now() >= openedAt + SETTLE_SECONDS * 1000) break;
    if (Date.now() > until) break;
    await sleep(300);
    try { w = await look(mail); error = null; } catch (e) { error = e; }
  }
  return { w, error, settled: (Date.now() - openedAt) / 1000 };
}

// (1.5.0) Whether a draft with this subject is open in a window of Mail. A window in which a draft is written has its
// subject as the title ("New Message" while it has none, in the language of the Mac: that cannot be told by its title).
// Read by Mail's own scripting, also for windows that are minimised or on another desktop; nothing is clicked.
// (1.5.0-rc.2, point 2 of the check of rc.1, as decided on 18 December 2026) For a draft without a subject: 'unknown' while Mail shows any
// window but its main windows, minimised ones and those on another desktop included, for any of them may be that draft.
// (1.5.3, point 3) `also`: other titles the same draft may be open under (otherTitles in core/draftchange.js): `exact` must fit exactly.
// (1.5.3-rc.2, point 4) `marked`: the subject the draft had while its files went up, when the server holds the real one: a window with exactly that
// title gives 'marked', for what Mail holds there may be the draft without its files.
export async function draftOpen(mail, subject, also = {}) {
  const flat = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  const want = flat(subject);
  const others = new Set((also.exact || []).map(flat).filter(Boolean)); const begins = flat(also.begins);
  const cannotTell = async () => { const v = await reported(mail); return v.small > 0 || v.shown > v.viewers ? 'unknown' : false; };
  const marked = flat(also.marked); const titles = async () => (await mail.request('draft-windows', [], { seconds: 15 })).filter((l) => l.startsWith('window\t')).map((l) => flat(l.slice(7)));
  if (!want) { const v = await cannotTell(); return v && marked && (await titles()).includes(marked) ? 'marked' : v; }
  const shown = await titles(); if (marked && shown.includes(marked)) return 'marked';
  // (A longer title that holds the subject counts too: Mail may add a word of its own to it.)
  const open = shown.some((t) => t === want || (want.length >= 8 && t.includes(want)) || others.has(t) || (begins && t.startsWith(begins)));
  return open || (also.noSubject ? cannotTell() : false);
}
