// Stands in for the Mail application in the tests (MAILFILES_MAIL_CMD). The connector calls it exactly as it would
// call the system's script runner: with the path of one of its scripts and that script's arguments. It then does to
// the made-up store what Mail would do (it is "Mail" here, so it may write to that store), and notes every request.
// It never sends anything anywhere: it has no means to.
//   FAKE_MAIL_STATE   a JSON file: { running, mode, failAfter, index, vdir, accounts: [[id, name, enabled, address]], numbers }
//                     numbers: { "101": 301 } makes this "Mail" keep, under the number 101, the message that the
//                     index calls 301: the case in which Mail's numbers and the index do not agree
//                     givesId: { "101": "<x@y>" } makes this "Mail" answer the Message-ID of message 101 with that
//                     one instead of its own: what the real Mail does for some forwards written in Outlook (1.1.1,
//                     finding 26). The message's own header still holds its own, unless headerIds: { "101": "<z@y>" }
//                     says what the header of message 101 holds
//                     mode: "ok", "busy" (does not answer), "denied" (macOS has not allowed it), "slow" (answers late),
//                     "stuck" (answers the small opening question and then nothing more)
//                     backgroundRefused: true makes this "Mail" refuse to say how much background work it has, with
//                     an error of its own, as Mail on macOS 27.2 does (finding 13 of the tests on real mail)
//                     ui: what System Events sees of Mail's windows, and how Mail's window "New Mailbox" behaves
//                     (rc.11): { switch: "on", "off" or "unknown" (System Events gives no answer), viewers, others, hidden, minimised, elsewhere, newOpen,
//                     menuEnabled, fault, clickMs, form, windowMs, settleMs, closeViewerAt, moreViewersAt, textsMs } (rc.12: form "sheet" shows "New Mailbox" as a sheet on
//                     the main window; windowMs: it comes that long after the click; settleMs: a main window that has
//                     just been opened has its menu item enabled only after that long). What has been done in that window is kept between requests in
//                     the file FAKE_MAIL_STATE with ".ui" at its end.
//                     (1.2.0) fault also: "folder-named-as-account" (a folder at the top level of an account that has
//                     the account's name, as on an Exchange account on 10 December 2026), "no-account-item" (the list holds no
//                     section for the account), "click-not-taken-once" and "click-not-taken" (a click on an item of the
//                     list that Mail does not take: the list stays open), "select-none", "select-two", "select-other",
//                     "select-deeper" (the selection read back is not the mailbox asked for), "selection-ignored"
//                     ("New Mailbox" opens with Location "On My Mac" although a mailbox is selected), "line-inside"
//                     (the line of "New Mailbox" says "inside" where the top level was chosen).
//                     insideAsOne: true makes this Mail take a name with its path as one piece (November 2026), and
//                     insideRefused: true makes it refuse to make a mailbox inside a mailbox.
//                     What Mail has made by its scripting is kept in FAKE_MAIL_STATE with ".made" at its end: Mail shows
//                     it at once, also while its index does not list it yet (mailboxLate).
//                     (1.3.0) Deleting a mailbox through Mail's menu "Delete Mailbox…": ui.question "sheet" (as seen
//                     in the trial of 11 December 2026) or "window"; ui.fault also: "no-question" (Mail does not ask),
//                     "question-other" (the question names another mailbox), "question-plain" (it names none),
//                     "question-no-cancel" (no button "Cancel"), "delete-disabled" (the menu item is not enabled),
//                     "sheet-open" (a sheet is open on the main window before anything is clicked), "delete-click-hangs",
//                     "delete-press-hangs", "sheet-stays" (the question stays after "Delete"), "delete-stays" (Mail
//                     keeps the mailbox), "takes-sibling" (Mail removes a mailbox beside it as well), "mail-counts-message"
//                     and "mail-counts-mailbox" (Mail's scripting counts one more than the index holds). deleteLate: true
//                     keeps the deleted mailbox in Mail's index for a while, although Mail no longer shows it. What Mail
//                     no longer shows is kept in FAKE_MAIL_STATE with ".deleted" at its end.
//                     rules: { "mailbox name": n } how many of this Mail's rules name a mailbox
//                     renameStays, renameNewRow: a Mail that accepts a rename and keeps the old name, or makes a new row
//   FAKE_MAIL_CALLS   every request is added here as one line of JSON: { at, script, args }; and to the same name
//                     with ".all" at its end, which a test never clears: the kinds of request of the whole run. The
//                     harmless question about the switch goes to the same name with ".switch" at its end instead: it
//                     is put to System Events, not to Mail.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const state = JSON.parse(fs.readFileSync(process.env.FAKE_MAIL_STATE, 'utf8'));
const [first, ...args] = process.argv.slice(2);
if (first === 'running') { process.stdout.write(state.running ? 'yes\n' : 'no\n'); process.exit(0); }
const script = path.basename(first, '.applescript');
const source = fs.readFileSync(first, 'utf8'); // the script must exist in the connector under test
if (/\bsend\b/i.test(source)) { process.stderr.write('the script holds a request to send\n'); process.exit(9); }
if (/\bkeystroke\b|\bkey code\b/i.test(source)) { process.stderr.write('the script types\n'); process.exit(9); }
const calls = process.env.FAKE_MAIL_CALLS;
const UI = { switch: 'off', viewers: 1, others: 0, hidden: 1, minimised: false, elsewhere: false, newOpen: false, menuEnabled: true, fault: '', clickMs: 300, form: 'window', windowMs: 0, settleMs: 0, ...(state.ui || {}) };
if (script === 'ui-switch') {
  if (calls) fs.appendFileSync(`${calls}.switch`, `${JSON.stringify({ at: Date.now(), script })}\n`);
  if (UI.switch === 'unknown') { process.stderr.write('System Events got an error: a made-up answer that tells nothing. (-10000)\n'); process.exit(1); }
  process.stdout.write(`${UI.switch === 'on' ? 'on' : 'off'}\n`); process.exit(0);
}
const before = calls && fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
if (calls) { fs.appendFileSync(calls, `${JSON.stringify({ at: Date.now(), script, args })}\n`); fs.appendFileSync(`${calls}.all`, `${JSON.stringify({ script })}\n`); } // the second file is never cleared by a test: every request of the whole run
const fail = (text) => { process.stderr.write(`${first}: execution error: ${text}\n`); process.exit(1); };

if (!state.running) fail('Mail got an error: Application isn’t running. (-600)');
if (state.mode === 'denied') fail('Not authorized to send Apple events to Mail. (-1743)');
if (state.mode === 'busy') await new Promise((r) => setTimeout(r, 120_000));
if (state.mode === 'slow') await new Promise((r) => setTimeout(r, 1500));
if (script === 'probe' && state.backgroundRefused) {
  // This "Mail" answers how many accounts it has and fails the question about its background work. A script that
  // asks that question unguarded fails as a whole, as it did on a real Mac; one that guards it goes on, with a
  // question mark in the place of the number.
  const asks = source.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  if (!/\btry\b[\s\S]*background activity count[\s\S]*\bend try\b/.test(asks)) fail('Mail got an error: AppleEvent handler failed. (-10000)');
  process.stdout.write(`ok\t${state.accounts.length}\t?\n`); process.exit(0);
}
{
  // A script that uses, as a name of its own, a word that AppleScript itself takes for a property: inside the block
  // that speaks to Mail the real Mail is then asked to set that property, and refuses. So does this "Mail", with the
  // words seen on a real Mac (finding 14 of the tests on real mail: "kind" and "rest" in the scripts for drafts).
  const TAKEN = ['kind', 'rest', 'name', 'id', 'class', 'contents', 'length', 'reverse', 'version', 'number', 'text', 'size', 'font', 'color', 'index', 'visible', 'properties'];
  const lines = source.split('\n').map((l) => l.replace(/--.*$/, ''));
  const hit = lines.map((l) => (/^\s*(?:.*\bthen )?set (\w+) to\b/.exec(l) || [])[1]).find((w) => w && TAKEN.includes(w.toLowerCase()));
  if (hit) fail(`Mail got an error: Can’t set ${hit} of outgoing message id 4 to "to". (-10006)`);
}
if (script === 'probe') { process.stdout.write(`ok\t${state.accounts.length}\t${state.background || 0}\n`); process.exit(0); } // (background: how many pieces of background work this "Mail" says it has under way)
if (state.mode === 'stuck') await new Promise((r) => setTimeout(r, 120_000)); // answers the small opening question, then nothing more
if (state.failAfter != null && before.filter((c) => c.script !== 'probe').length >= state.failAfter) fail('Mail got an error: a failure made up for the test. (-10000)');

const db = new DatabaseSync(state.index);
db.exec('PRAGMA busy_timeout = 3000');

// ---- System Events, about Mail's windows, and Mail's window "New Mailbox" (rc.11) ----------------------------------
const uiFile = `${process.env.FAKE_MAIL_STATE}.ui`;
const uiRead = () => { try { return JSON.parse(fs.readFileSync(uiFile, 'utf8')); } catch { return { viewers: UI.viewers, others: UI.others, win: UI.newOpen ? { location: 'On My Mac', listOpen: false, name: '' } : null, extra: 0 }; } };
// ("New Mailbox" that comes some time after the click is there from its time on.)
// (1.2.0) "New Mailbox" opens with Location set to the mailbox selected in the sidebar, if any.
const fresh = (u) => (u.selected && UI.fault !== 'selection-ignored' ? { location: u.selected.path[u.selected.path.length - 1], place: u.selected, listOpen: false, name: '' } : { location: 'On My Mac', place: null, listOpen: false, name: '' });
const uiNow = () => { const u = uiRead(); if (u.winAt && Date.now() >= u.winAt) { u.win = fresh(u); u.winAt = 0; } return u; };
const uiSave = (u) => { const t = `${uiFile}.${process.pid}`; fs.writeFileSync(t, JSON.stringify(u)); fs.renameSync(t, uiFile); };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const MENU = 'New Mailbox\u2026';
// What System Events sees on this desktop, front first: the window "New Mailbox", windows that have just come, the
// main windows (the first of them minimised when asked), the other windows.
// "New Mailbox" as a sheet is no window of its own: the first main window has it, and is marked.
const sheet = UI.form === 'sheet';
const seenWindows = (u) => [...(u.win && !sheet ? [{ kind: 'AXDialog', mark: true }] : []), ...Array.from({ length: u.extra || 0 }, () => ({ kind: 'AXDialog' })), ...Array.from({ length: u.viewers }, (_, i) => ({ kind: 'AXStandardWindow', small: UI.minimised && i === 0, mark: Boolean(u.win && sheet && i === 0), sheets: u.win && sheet && i === 0 ? 1 : 0 })), ...Array.from({ length: u.others }, () => ({ kind: 'AXStandardWindow' }))];
const places = () => ['On My Mac', ...state.accounts.map((a) => a[1])];
const accName = (id) => (state.accounts.find((a) => String(a[0]).toUpperCase() === String(id).toUpperCase()) || [])[1] || '';
// (1.2.0) Where "New Mailbox" would make the mailbox: { account, path } (path [] for the top level), or null for "On
// My Mac". The line in Mail's own words.
const lineOf = (w) => {
  const loc = w.location; const pl = w.place;
  if (UI.fault === 'no-line') return '';
  if (UI.fault === 'line-on-my-mac' || !pl) return 'Enter name for new local mailbox to be created at the top level of the \u201cOn My Mac\u201d section.';
  if (UI.fault === 'line-inside' && !pl.path.length) return `Enter name for new mailbox to be created inside \u201c${loc}\u201d in account \u201c${accName(pl.account)}\u201d.`;
  if (UI.fault === 'line-no-account') return pl.path.length ? `Enter name for new mailbox to be created inside \u201c${loc}\u201d.` : 'Enter name for new mailbox to be created at the top level.';
  return pl.path.length ? `Enter name for new mailbox to be created inside \u201c${loc}\u201d in account \u201c${accName(pl.account)}\u201d.` : `Enter name for new mailbox to be created at the top level in account \u201c${accName(pl.account)}\u201d.`;
};
// (1.2.0) The list "Location" as the trial connector read it on 10 December 2026: "On My Mac", then for each account a
// separator, the account, and its mailboxes at the top level.
const topOf = (id) => [...new Set(db.prepare('SELECT url FROM mailboxes').all().map((r) => /^[a-z]+:\/\/([^/]*)\/([^/]*)/.exec(r.url)).filter((m) => m && m[1].toUpperCase() === String(id).toUpperCase()).map((m) => decodeURIComponent(m[2])))];
const listItems = () => {
  const items = [{ name: 'On My Mac', place: null }];
  for (const a of state.accounts) {
    items.push({ name: '', place: null });
    if (UI.fault !== 'no-account-item') items.push({ name: a[1], place: { account: a[0], path: [] } });
    const tops = topOf(a[0]); if (UI.fault === 'folder-named-as-account') tops.unshift(a[1]);
    for (const t of tops) items.push({ name: t, place: { account: a[0], path: [t] } });
  }
  return items;
};
const madeFile = `${process.env.FAKE_MAIL_STATE}.made`;
const madeList = () => { try { return JSON.parse(fs.readFileSync(madeFile, 'utf8')); } catch { return []; } };
const noteMade = (account, full) => fs.writeFileSync(madeFile, JSON.stringify([...madeList(), `${String(account).toUpperCase()}/${full}`]));
const inIndex = (account, full) => db.prepare('SELECT url FROM mailboxes').all().some((r) => { const m = /^[a-z]+:\/\/([^/]*)\/(.*)$/.exec(r.url); return m && m[1].toUpperCase() === String(account).toUpperCase() && JSON.stringify(m[2].split('/').map(decodeURIComponent)) === JSON.stringify(full.split('/')); });
const deletedFile = `${process.env.FAKE_MAIL_STATE}.deleted`;
const deletedList = () => { try { return JSON.parse(fs.readFileSync(deletedFile, 'utf8')); } catch { return []; } };
const shows = (account, full) => (inIndex(account, full) || madeList().includes(`${String(account).toUpperCase()}/${full}`)) && !(state.unlisted || []).includes(full) && !deletedList().includes(`${String(account).toUpperCase()}/${full}`);
// (1.3.0) The mailboxes this Mail shows directly inside a place (the account, or the mailbox at segs).
const pathsOf = (account) => [...new Set([...db.prepare('SELECT url FROM mailboxes').all().map((r) => /^[a-z]+:\/\/([^/]*)\/(.*)$/.exec(r.url)).filter((m) => m && m[1].toUpperCase() === String(account).toUpperCase()).map((m) => m[2].split('/').map(decodeURIComponent).join('/')), ...madeList().filter((x) => x.startsWith(`${String(account).toUpperCase()}/`)).map((x) => x.slice(String(account).length + 1))])];
const childrenOf = (account, segs) => pathsOf(account).map((x) => x.split('/')).filter((x) => x.length === segs.length + 1 && segs.every((y, i) => x[i] === y)).map((x) => x[x.length - 1]).filter((n) => shows(account, [...segs, n].join('/')));
// (1.3.0) Mail deletes a mailbox: it no longer shows it, and its row leaves the index (at once, or later with deleteLate).
const removeBox = (account, full) => {
  fs.writeFileSync(deletedFile, JSON.stringify([...deletedList(), `${String(account).toUpperCase()}/${full}`]));
  if (state.deleteLate) return;
  const row = db.prepare('SELECT ROWID AS id, url FROM mailboxes').all().find((r) => { const m = /^[a-z]+:\/\/([^/]*)\/(.*)$/.exec(r.url); return m && m[1].toUpperCase() === String(account).toUpperCase() && m[2].split('/').map(decodeURIComponent).join('/') === full; });
  if (!row) return;
  db.prepare('DELETE FROM mailboxes WHERE ROWID = ?').run(row.id);
  try { db.prepare('DELETE FROM ews_folders WHERE mailbox_id = ?').run(row.id); } catch { /* an index without that table */ }
};
if (script.startsWith('ui-')) {
  if (UI.switch !== 'on' || UI.fault === 'denied-ui') fail('System Events got an error: osascript is not allowed assistive access. (-25211)');
  const u = uiNow();
  const formKind = sheet ? 'sheet' : 'window';
  const winArg = () => { if (!u.win || args[0] !== formKind || args[1] !== '1') fail(`System Events got an error: Can\u2019t get ${args[0] === 'sheet' ? 'sheet 1 of ' : ''}window ${args[1]} of process "Mail". Invalid index. (-1719)`); return u.win; };
  const out = (lines) => { process.stdout.write(`${lines.join('\n')}\n`); };
  if (script === 'ui-windows') {
    // (1.2.0, finding 1) closeViewerAt: n closes the main windows just before the n-th look at Mail's windows, as
    // when the user closes Mail's main window while the window on the Mac waits for an answer.
    u.looks = (u.looks || 0) + 1; if (Number(UI.closeViewerAt) === u.looks) u.viewers = 0; uiSave(u);
    const list = seenWindows(u);
    const settled = !u.openedAt || Date.now() - u.openedAt >= (Number(UI.settleMs) || 0);
    out([`windows\t${list.length}`, ...list.map((w, i) => `window\t${i + 1}\t${w.kind}\t${w.mark ? 'yes' : 'no'}\t${w.sheets || 0}\t${w.small ? 'yes' : 'no'}`), `item\t${MENU}`, `enabled\t${UI.menuEnabled && u.viewers > 0 && !UI.minimised && settled ? 'yes' : 'no'}`]);
  } else if (script === 'ui-click-new') {
    if (args[0] !== MENU) fail(`System Events got an error: Can\u2019t get menu item "${args[0]}". (-1728)`);
    if (UI.fault === 'click-hangs') await pause(120_000);
    await pause(Number(UI.clickMs) || 0);
    if (UI.fault !== 'no-window') { if (UI.fault === 'late-window') { await pause(400); } if (Number(UI.windowMs) > 0) uiSave({ ...uiNow(), winAt: Date.now() + Number(UI.windowMs) }); else { const v = uiNow(); uiSave({ ...v, win: fresh(v) }); } }
    out(['clicked']);
  } else if (script === 'ui-find-window') {
    const until = Date.now() + Number(args[0]) * 1000 * (UI.fault === 'late-window' ? 0 : 1);
    for (;;) { if (uiNow().win) { out([`${sheet ? 'sheet' : 'window'}\t1`]); break; } if (Date.now() > until) { out(['none']); break; } await pause(100); }
  } else if (script === 'ui-popup-state') {
    const w = winArg(); const n = w.listOpen ? (UI.fault === 'two-items' ? 2 : UI.fault === 'no-item' ? 0 : places().filter((p) => p === args[2]).length) : 0;
    out(['pop up buttons\t1', `value\t${w.location}`, `list open\t${w.listOpen ? 'yes' : 'no'}`, `exact matches\t${n}`]);
  } else if (script === 'ui-click-popup') {
    const w = winArg(); if (UI.fault !== 'list-wont-open') w.listOpen = true; uiSave(u); out(['clicked']);
  } else if (script === 'ui-click-popup-item') {
    const w = winArg();
    if (!w.listOpen) out(['list not open']);
    else { const n = UI.fault === 'two-items' ? 2 : places().filter((p) => p === args[2]).length; if (n !== 1) out([`matches\t${n}`]); else { if (UI.fault !== 'location-sticks') { w.location = args[2]; w.place = (listItems().find((x) => x.name === args[2]) || {}).place || null; } w.listOpen = UI.fault === 'list-stays-open'; uiSave(u); out(['clicked']); } }
  } else if (script === 'ui-location-items') {
    const w = winArg(); if (!w.listOpen) out(['list not open']); else out(listItems().map((x, i) => `item\t${i + 1}\t${x.name}\t${x.name ? 'yes' : 'no'}`));
  } else if (script === 'ui-click-popup-number') {
    // (1.2.0) The item by its number, only if its name is the one given. A click Mail does not take leaves the list open.
    const w = winArg(); const items = listItems(); const it = items[Number(args[2]) - 1];
    if (!w.listOpen) out(['list not open']);
    else if (!it) out(['no such item']);
    else if (it.name !== args[3]) out(['another name']);
    else {
      const missed = UI.fault === 'click-not-taken' || (UI.fault === 'click-not-taken-once' && !u.missedOnce);
      if (missed) { u.missedOnce = true; uiSave(u); out(['clicked']); process.exit(0); }
      if (UI.fault !== 'location-sticks') { w.location = it.name; w.place = it.place; }
      w.listOpen = UI.fault === 'list-stays-open'; uiSave(u); out(['clicked']);
    }
  } else if (script === 'ui-close-popup') {
    const w = winArg(); w.listOpen = false; uiSave(u); out(['closed']);
  } else if (script === 'ui-location') {
    const w = winArg(); const moved = UI.fault === 'location-moves-late' && w.name; const v = moved ? { location: 'On My Mac', place: null } : w; out([`value\t${v.location}`, `list open\t${w.listOpen ? 'yes' : 'no'}`, `line\t${lineOf(v)}`]);
  } else if (script === 'ui-set-name') {
    const w = winArg(); w.name = UI.fault === 'name-differs' ? args[2].slice(0, -1) : args[2]; uiSave(u);
    const v = UI.fault === 'location-moves' ? { location: 'On My Mac', place: null } : w;
    out(['text fields\t1', `name\t${w.name}`, `OK enabled\t${UI.fault === 'ok-disabled' || !w.name ? 'no' : 'yes'}`, `location\t${v.location}`, `line\t${lineOf(v)}`]);
  } else if (script === 'ui-press') {
    if (!u.win || args[0] !== formKind || args[1] !== '1') { out(['no window']); process.exit(0); }
    if (!['OK', 'Cancel'].includes(args[2])) { out(['no button']); process.exit(0); }
    if (args[2] === 'OK') {
      if (UI.fault === 'press-hangs') await pause(120_000);
      if (UI.fault === 'ok-stays') { out(['clicked']); process.exit(0); }
      // (1.2.0) Made where Location says: at the top level of the account, or inside the mailbox chosen or selected.
      const pl = u.win.place;
      if (pl && UI.fault !== 'not-made') {
        const scheme = (db.prepare('SELECT url FROM mailboxes WHERE url LIKE ?').get(`%://${pl.account}/%`) || { url: 'imap://' }).url.split(':')[0];
        const id = Number(db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(`${scheme}://${pl.account}/${[...pl.path, u.win.name].map(encodeURIComponent).join('/')}`).lastInsertRowid);
        if (scheme === 'ews' && UI.fault !== 'no-server-id') try { db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(`AAMkAG+made/up+${id}=`, id, 'made-up-sync-state'); } catch { /* an index without that table */ }
      }
      if (UI.fault === 'extra-window') u.extra = 1;
    }
    u.win = null; u.winAt = 0; uiSave(u); out(['clicked']);
  } else if (script === 'ui-delete-windows') {
    // (1.3.0) Mail's windows with Mail's question after "Delete Mailbox…" as a sheet on the first main window, or as a
    // dialog in front; and the menu item, enabled while one main window shows and a mailbox is selected.
    // (1.3.0-rc.2) closeViewerAt: n closes the main windows just before the n-th look, as for "New Mailbox";
    // moreViewersAt: n shows a second main window from the n-th look on. (1.3.0-rc.3) settleMs: as for "New Mailbox",
    // a main window that has just been opened has the menu item enabled only after that long.
    u.looks = (u.looks || 0) + 1; if (Number(UI.closeViewerAt) === u.looks) u.viewers = 0; if (Number(UI.moreViewersAt) === u.looks) u.viewers = 2; uiSave(u);
    const settledDel = !u.openedAt || Date.now() - u.openedAt >= (Number(UI.settleMs) || 0);
    const q = u.question; const asWindow = UI.question === 'window';
    const list = [...(q && asWindow ? [{ kind: 'AXDialog', sheets: 0 }] : []), ...Array.from({ length: u.viewers }, (_, i) => ({ kind: 'AXStandardWindow', small: UI.minimised && i === 0, sheets: i === 0 && ((q && !asWindow) || UI.fault === 'sheet-open') ? 1 : 0 })), ...Array.from({ length: u.others }, () => ({ kind: 'AXStandardWindow', sheets: 0 }))];
    out([`windows\t${list.length}`, ...list.map((w, i) => `window\t${i + 1}\t${w.kind}\t${w.sheets}\t${w.small ? 'yes' : 'no'}`), 'item\tDelete Mailbox\u2026', `enabled\t${u.viewers > 0 && u.selected && settledDel && !UI.minimised && UI.fault !== 'delete-disabled' ? 'yes' : 'no'}`]);
  } else if (script === 'ui-click-delete') {
    if (!String(args[0]).startsWith('Delete Mailbox')) { out(['refused: not the item Delete Mailbox']); process.exit(0); }
    if (args[0] !== 'Delete Mailbox\u2026') fail(`System Events got an error: Can\u2019t get menu item "${args[0]}". (-1728)`);
    if (UI.fault === 'delete-click-hangs') await pause(120_000);
    await pause(Number(UI.clickMs) || 0);
    if (UI.fault !== 'no-question' && u.selected) { u.question = { ...u.selected }; uiSave(u); }
    out(['clicked']);
  } else if (script === 'ui-find-question') {
    const until = Date.now() + Number(args[0]) * 1000;
    for (;;) { const v = uiNow(); if (v.question || UI.fault === 'sheet-open') { out([`${UI.question === 'window' && v.question ? 'window' : 'sheet'}\t1`]); break; } if (Date.now() > until) { out(['none']); break; } await pause(100); }
  } else if (script === 'ui-question-texts' || script === 'ui-press-delete') {
    const q = u.question; const kindNow = UI.question === 'window' ? 'window' : 'sheet';
    if (!q || args[0] !== kindNow || args[1] !== '1') { out(['no window']); process.exit(0); }
    const name = q.path[q.path.length - 1];
    if (script === 'ui-question-texts') {
      await pause(Number(UI.textsMs) || 0); // (1.3.0-rc.2) textsMs: Mail's question read that slowly
      const said = UI.fault === 'question-other' ? 'Another mailbox' : name;
      out([UI.fault === 'question-plain' ? 'text\tDelete the selected mailbox?' : `text\tDelete the mailbox \u201c${said}\u201d?`, 'text\tDeleting a mailbox permanently removes it and any messages it contains. This action cannot be undone.', ...(UI.fault === 'question-no-cancel' ? [] : ['button\tCancel']), 'button\tDelete']);
    } else {
      if (args[2] !== 'Delete' && args[2] !== 'Cancel') { out(['refused: not Delete or Cancel']); process.exit(0); }
      if (args[2] === 'Delete') {
        if (UI.fault === 'delete-press-hangs') await pause(120_000);
        if (UI.fault !== 'delete-stays') {
          removeBox(q.account, q.path.join('/'));
          if (UI.fault === 'takes-sibling') { const other = childrenOf(q.account, q.path.slice(0, -1)).sort((x, y) => Number(/^Fault/.test(y)) - Number(/^Fault/.test(x))).find((n) => n !== name); if (other) removeBox(q.account, [...q.path.slice(0, -1), other].join('/')); }
        }
        (u.pressed = u.pressed || []).push(q.path.join('/'));
      }
      if (UI.fault !== 'sheet-stays' || args[2] === 'Cancel') u.question = null;
      uiSave(u); out(['clicked']);
    }
  } else if (script === 'ui-window-texts') {
    out(['text\tThe mailbox could not be created. (made up)', 'button\tOK']);
  } else fail(`System Events got an error: a script this stand-in does not know: ${script}`);
  db.close(); process.exit(0);
}
// (1.5.0) The titles of the windows this Mail has open (state.titles).
if (script === 'draft-windows') { process.stdout.write(`${(state.titles || []).map((t) => `window\t${t}`).join('\n') || 'none'}\n`); process.exit(0); }
if (script === 'visible-windows') {
  const u = uiNow(); const list = seenWindows(u);
  const small = list.filter((w) => w.small).length;
  process.stdout.write(`${list.length - small + (UI.elsewhere ? 1 : 0)}\t${small}\t${Math.max(0, u.viewers - small)}\n`); db.close(); process.exit(0);
}
if (script === 'open-viewer') { const u = uiNow(); if (UI.fault !== 'viewer-fails') { u.viewers += 1; u.openedAt = Date.now(); } uiSave(u); process.stdout.write('opened\n'); db.close(); process.exit(0); }
if (script === 'rules-naming') { process.stdout.write(`${(state.rules || {})[args[1]] || 0}\n`); db.close(); process.exit(0); }
const boxOf = (account, boxPath) => {
  const rows = db.prepare('SELECT ROWID AS id, url FROM mailboxes').all();
  const hit = rows.find((r) => { const m = /^[a-z]+:\/\/([^/]*)\/(.*)$/.exec(r.url); return m && m[1].toUpperCase() === String(account).toUpperCase() && decodeURIComponent(m[2]) === boxPath; });
  if (!hit) fail(`Mail got an error: Can’t get mailbox "${boxPath}" of account id "${account}". (-1728)`);
  return hit;
};
if (script === 'select-mailbox') {
  // (1.2.0) The sidebar route: Mail's scripting selects the mailbox, and is asked what is selected.
  const u = uiNow(); const [account, ...segs] = args;
  if (u.viewers !== 1) { process.stdout.write(`message viewers\t${u.viewers}\n`); db.close(); process.exit(0); }
  boxOf(account, segs.join('/'));
  u.selected = { account, path: segs }; uiSave(u);
  const f = UI.fault;
  const name = f === 'select-other' ? 'Another mailbox' : segs[segs.length - 1];
  const above = [...(f === 'select-deeper' ? [['container', 'Somewhere else']] : []), ...segs.slice(0, -1).reverse().map((x) => ['container', x]), ['account', accName(account)]];
  const lines = [`selected\t${f === 'select-none' ? 0 : f === 'select-two' ? 2 : 1}`, ...(f === 'select-none' ? [] : [`name\t${name}`, `account\t${accName(account)}`, `account id\t${account}`, ...above.map(([c, n]) => `container\t${c}\t${n}`)])];
  process.stdout.write(`${lines.join('\n')}\n`); db.close(); process.exit(0);
}
if (script === 'empty-state') {
  // (1.3.0) By Mail's scripting: the place, the mailboxes inside it, and the mailbox with its counts.
  const [account, n, ...rest] = args; const segs = rest.slice(0, Number(n)); const name = rest[Number(n)];
  const placeThere = segs.length ? shows(account, segs.join('/')) : pathsOf(account).length > 0;
  if (!placeThere) { process.stdout.write('parent\tfalse\n'); db.close(); process.exit(0); }
  const full = [...segs, name].join('/'); const lines = ['parent\ttrue', `in place\t${childrenOf(account, segs).length}`];
  if (shows(account, full)) {
    const row = db.prepare('SELECT ROWID AS id, url FROM mailboxes').all().find((r) => { const m = /^[a-z]+:\/\/([^/]*)\/(.*)$/.exec(r.url); return m && m[1].toUpperCase() === String(account).toUpperCase() && m[2].split('/').map(decodeURIComponent).join('/') === full; });
    const msgs = (row ? Number(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE mailbox = ?').get(row.id).n) : 0) + (UI.fault === 'mail-counts-message' ? 1 : 0);
    lines.push('box\ttrue', `messages\t${msgs}`, `mailboxes\t${childrenOf(account, [...segs, name]).length + (UI.fault === 'mail-counts-mailbox' ? 1 : 0)}`);
  } else lines.push('box\tfalse');
  process.stdout.write(`${lines.join('\n')}\n`); db.close(); process.exit(0);
}
// A script that confirms the message before it acts carries this word, and takes three more arguments after the
// number: the Message-ID the connector expects, the subject, and how many seconds ago the message was received.
const CONFIRMS = source.includes('MAILFILES-NOT-SAME');
const bare = (s) => String(s || '').trim().replace(/^<|>$/g, '');
const messageIn = (account, boxPath, number, want = null) => {
  const box = boxOf(account, boxPath);
  const real = state.numbers && state.numbers[number] != null ? Number(state.numbers[number]) : Number(number); // what THIS Mail keeps under that number
  const m = db.prepare("SELECT m.ROWID AS id, COALESCE(m.subject_prefix, '') || s.subject AS subject, m.read AS isRead, m.flagged AS isFlagged, m.mailbox AS mailbox, m.date_received AS received, g.message_id_header AS messageId FROM messages m JOIN subjects s ON s.ROWID = m.subject LEFT JOIN message_global_data g ON g.ROWID = m.global_message_id WHERE m.ROWID = ? AND m.mailbox = ?").get(real, box.id);
  if (!m) fail(`Mail got an error: Can’t get message id ${number} of mailbox "${boxPath}" of account id "${account}". (-1728)`);
  if (CONFIRMS && want) { // what the script itself does in the real Mail
    const [wantId, wantSubject, secondsAgo] = want;
    const gotId = state.givesId && state.givesId[number] != null ? String(state.givesId[number]) : m.messageId; // what THIS Mail answers for its Message-ID
    const near = m.subject === wantSubject && Math.abs((Date.now() / 1000 - Number(m.received)) - Number(secondsAgo)) <= 120;
    let same = bare(wantId) ? bare(gotId) === bare(wantId) : near;
    // (1.1.1, finding 26) A script that knows Mail's fault reads, when Mail's answer differs, the Message-ID in the
    // message's own header, and takes the message when that one is the expected one; it says so on its second
    // channel. (As the script's own lines say: without its comparison of the header's value, any header would do.)
    const header = state.headerIds && state.headerIds[number] != null ? String(state.headerIds[number]) : m.messageId;
    const headerSays = !/\(my bare\(fromHeader\)\) is \(my bare\(wantId\)\)/.test(source) || bare(header) === bare(wantId);
    if (!same && bare(wantId) && /log "MAILFILES-SAME-BY-HEADER"/.test(source) && /set gotId to fromHeader/.test(source) && headerSays) { same = true; process.stderr.write(`MAILFILES-SAME-BY-HEADER\t${gotId}\n`); }
    m.messageId = gotId;
    // (1.1.1) A script that returns what Mail gave (point 3) does so after the word, as the real one does:
    // the number Mail gives the message it found, its Message-ID, its subject, and the seconds since it was received.
    if (!same && /error "MAILFILES-NOT-SAME" & my gave\(/.test(source)) fail(`Mail got an error: MAILFILES-NOT-SAME\t${number}\t${m.messageId || ''}\t${m.subject}\t${Math.round(Date.now() / 1000 - Number(m.received))} (9001)`);
    if (!same) fail('Mail got an error: MAILFILES-NOT-SAME (9001)');
  }
  return { ...m, box };
};
// The arguments of a script that names a message: account, mailbox, number, then (when the script confirms the
// message) the three that say which message is meant, then the rest.
const named = () => { const want = CONFIRMS ? args.slice(3, 6) : null; return { m: messageIn(args[0], args[1], args[2], want), rest: args.slice(CONFIRMS ? 6 : 3) }; };
const shard = (id) => (Math.floor(id / 1000) > 0 ? String(Math.floor(id / 1000)).split('').reverse() : []);
const dataDir = (box) => { const m = /^[a-z]+:\/\/([^/]*)\/(.*)$/.exec(box.url); return path.join(state.vdir, m[1], ...m[2].split('/').map((s) => `${decodeURIComponent(s)}.mbox`), `5E0D1A7A-0000-4000-8000-${String(box.id).padStart(12, '0')}`, 'Data'); };
const nextId = () => Number(db.prepare('SELECT MAX(ROWID) AS n FROM messages').get().n) + 1;
// A mailbox that Mail itself keeps on an Exchange account is on the server, and Mail holds the server's identifier of it.
const onServer = (box) => { try { if (box.url.startsWith('ews://')) db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(`AAMkAG-made-up-${box.id}`, box.id, 'made-up-sync-state'); } catch { /* an index without that table */ } };

if (script === 'accounts') {
  // (The fifth field is Mail's account type. When a test gives none, it is what Mail gives: "unknown" for an
  // Exchange account, as on a real Mac on 29 November 2026, "imap" for the others.)
  const typeOf = (a) => { if (a[4]) return a[4]; const u = (db.prepare('SELECT url FROM mailboxes WHERE url LIKE ?').get(`%://${a[0]}/%`) || { url: '' }).url; return u.startsWith('ews://') ? 'unknown' : 'imap'; };
  // (The sixth, since 1.4.0: the full name set in Mail for the account; none unless a test gives one. Since 1.5.0 the script
  // says before it whether Mail gave it; `null` in the sixth place: this "Mail" fails that question.)
  const shownTypes = /account type/.test(source);
  process.stdout.write(state.accounts.map((a) => `${a[0]}\t${a[1]}\t${a[2]}\t${a[3] || ''}${shownTypes ? `\t${typeOf(a)}` : ''}${/nameGiven/.test(source) ? `\t${a[5] === null ? 'not-given' : 'given'}` : ''}${/full name of/.test(source) ? `\t${a[5] || ''}` : ''}`).join('\n') + '\n');
}
else if (script === 'mailbox-listed') { const [account, ...names] = args; process.stdout.write(names.map((n) => `${n}\t${shows(account, n)}`).join('\n') + '\n'); } // (1.1.0) unlisted: the names this "Mail" does not show; (1.2.0) one it has made shows at once
else if (script === 'inside-listed') {
  // (1.2.0) Whether Mail shows mailboxes inside one mailbox.
  const [account, n, ...rest] = args; const segs = rest.slice(0, Number(n)); const names = rest.slice(Number(n));
  const parentThere = shows(account, segs.join('/'));
  process.stdout.write([`parent\t${parentThere}`, ...names.map((x) => `${x}\t${parentThere && shows(account, [...segs, x].join('/'))}`)].join('\n') + '\n');
} else if (script === 'make-inside') {
  // (1.2.0) A mailbox inside a mailbox, by Mail's scripting, the name given with its path.
  if (state.insideRefused) fail('Mail got an error: AppleEvent handler failed. (-10000)');
  boxOf(args[0], args[1]);
  const scheme = (db.prepare('SELECT url FROM mailboxes WHERE url LIKE ?').get(`%://${args[0]}/%`) || { url: 'imap://' }).url.split(':')[0];
  const full = state.insideAsOne ? `${args[1]}/${args[2]}`.replace(/\//g, '\u2215') : `${args[1]}/${args[2]}`;
  const url = state.insideAsOne ? `${scheme}://${args[0]}/${encodeURIComponent(`${args[1]}/${args[2]}`)}` : `${scheme}://${args[0]}/${full.split('/').map(encodeURIComponent).join('/')}`;
  if (!state.mailboxLate) db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(url);
  noteMade(args[0], full);
  process.stdout.write('done\n');
}
else if (script === 'check-message') { const { m } = named(); process.stdout.write(`${m.subject}\n${Boolean(m.isRead)}\t${Boolean(m.isFlagged)}\n`); }
else if (script === 'set-status') {
  const { m, rest } = named();
  const sql = { read: 'read = 1', unread: 'read = 0', flag: 'flagged = 1', unflag: 'flagged = 0' }[rest[0]];
  if (!sql) fail(`unknown request: ${rest[0]}`);
  db.prepare(`UPDATE messages SET ${sql} WHERE ROWID = ?`).run(m.id);
  process.stdout.write('done\n');
} else if (script === 'move') {
  const { m, rest } = named(); const dest = boxOf(rest[0], rest[1]);
  // What the real Mail was seen to do with a mailbox that the server did not have (finding 19 of the tests on real
  // mail): it accepted the move, reported no error, and afterwards showed the message nowhere (moveVanishes). And
  // a Mail that accepts the move and leaves the message where it was (moveStays).
  if (state.moveSlowMs) await new Promise((r) => setTimeout(r, Number(state.moveSlowMs))); // a Mail that takes its time over each move
  if (state.moveStays) { process.stdout.write('done\n'); process.exit(0); }
  if (state.moveVanishes) { db.prepare('DELETE FROM messages WHERE ROWID = ?').run(m.id); process.stdout.write('done\n'); process.exit(0); }
  const id = nextId(); // a moved message gets a new number, as in Mail
  db.exec('BEGIN');
  db.prepare('UPDATE messages SET ROWID = ?, mailbox = ? WHERE ROWID = ?').run(id, dest.id, m.id);
  db.prepare('UPDATE recipients SET message = ? WHERE message = ?').run(id, m.id);
  db.prepare('UPDATE attachments SET message = ? WHERE message = ?').run(id, m.id);
  db.exec('COMMIT');
  for (const kind of ['', '.partial']) {
    const from = path.join(dataDir(m.box), ...shard(m.id), 'Messages', `${m.id}${kind}.emlx`);
    if (!fs.existsSync(from)) continue;
    const to = path.join(dataDir(dest), ...shard(id), 'Messages', `${id}${kind}.emlx`);
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to);
    const att = path.join(dataDir(m.box), ...shard(m.id), 'Attachments', String(m.id));
    if (fs.existsSync(att)) { const toAtt = path.join(dataDir(dest), ...shard(id), 'Attachments', String(id)); fs.mkdirSync(path.dirname(toAtt), { recursive: true }); fs.renameSync(att, toAtt); }
  }
  process.stdout.write('done\n');
} else if (script === 'rename-mailbox') {
  const box = boxOf(args[0], args[1]);
  const scheme = box.url.split(':')[0];
  const newPath = [...String(args[1]).split('/').slice(0, -1), args[2]].map(encodeURIComponent).join('/'); // (1.1.0) inside a mailbox it keeps its place
  if (state.renameNewRow) db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(`${scheme}://${args[0]}/${newPath}`);
  else if (!state.renameStays) db.prepare('UPDATE mailboxes SET url = ? WHERE ROWID = ?').run(`${scheme}://${args[0]}/${newPath}`, box.id);
  process.stdout.write('done\n');
} else if (script === 'make-mailbox') {
  if (state.makeSlowMs) await new Promise((r) => setTimeout(r, Number(state.makeSlowMs))); // (1.4.0: a long series on iCloud and Google)
  const scheme = (db.prepare('SELECT url FROM mailboxes WHERE url LIKE ?').get(`%://${args[0]}/%`) || { url: 'imap://' }).url.split(':')[0];
  // (mailboxLate: the real Mail writes a new, empty mailbox into its index only some minutes later. Finding d of the tests on real mail.)
  if (!state.mailboxLate) db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(`${scheme}://${args[0]}/${args[1].split('/').map(encodeURIComponent).join('/')}`);
  noteMade(args[0], args[1]);
  process.stdout.write('done\n');
} else if (script === 'draft-new' || script === 'draft-reply') {
  // Mail would write the draft into Drafts. Here it is written as a message file the connector can read back, with
  // what was asked for noted in its headers (the typeface among them).
  const reply = script === 'draft-reply';
  const got = reply ? named() : null;
  const orig = reply ? got.m : null;
  const account = args[0];
  const tail = reply ? got.rest : args.slice(2); // reply: all-or-one, text file, typeface, size, entries. new: subject, text file, typeface, size, entries
  const bodyFile = tail[1];
  const [font, size] = [tail[2], tail[3]];
  const entries = tail.slice(4);
  const subject = reply ? (/^re:/i.test(orig.subject) ? orig.subject : `Re: ${orig.subject}`) : args[2];
  const findDrafts = () => db.prepare('SELECT ROWID AS id, url FROM mailboxes').all().find((r) => r.url.toUpperCase().includes(String(account).toUpperCase()) && /\/Drafts$/.test(r.url));
  let drafts = findDrafts();
  if (!drafts) { const any = db.prepare('SELECT url FROM mailboxes WHERE url LIKE ?').get(`%://${account}/%`); if (!any) fail(`Mail got an error: Can\u2019t get account id "${account}". (-1728)`); db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(`${any.url.split(':')[0]}://${account}/Drafts`); drafts = findDrafts(); onServer(drafts); } // an account always has a Drafts mailbox in Mail
  const body = fs.readFileSync(bodyFile, 'utf8');
  const who = (kind) => entries.filter((e) => e.startsWith(`${kind}:`)).map((e) => { const [a, n] = e.slice(kind.length + 1).split('\t'); return n ? `${n} <${a}>` : a; });
  const to = who('to'); if (reply) { const from = db.prepare('SELECT a.address AS address FROM messages m JOIN addresses a ON a.ROWID = m.sender WHERE m.ROWID = ?').get(orig.id); to.unshift(from.address); }
  let files = entries.filter((e) => e.startsWith('file:')).map((e) => e.slice(5));
  for (const f of files) if (!fs.existsSync(f)) fail(`Mail got an error: Can’t get file "${f}". (-43)`);
  // What the real Mail was seen to do (finding 15 of the tests on real mail, and the trials after it):
  //   quotedDrafts: it keeps the text in its "quoted" form: no plain-text part, and the formatted part inside its
  //     wrapper for things shared to it;
  //   draftDrops: it saves a draft without something it was handed (the last recipient, the files, the text) and
  //     reports no error;
  //   draftLate: the draft is not in its index yet when the connector looks.
  //   draftDropsUnlessWaited (1.1.0): it loses the files when the script saves the draft at once, without waiting for
  //     Mail to take them in (the losses of 30 November 2026 on the Exchange account).
  const spec = { account, subject, body, to: [...to], cc: who('cc'), bcc: who('bcc'), files: [...files], font, size, reply: reply ? orig.id : null };
  const drops = `${state.draftDrops || ''},${state.draftDropsUnlessWaited && !/\bmy holds\(/.test(source) ? 'file' : ''}`;
  if (drops.includes('recipient')) to.pop();
  if (drops.includes('file')) files = [];
  const id = nextId(); const now = Math.floor(Date.now() / 1000);
  const b64 = (s) => `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
  const head = [`From: stand-in@made-up.example`, `To: ${to.join(', ')}`, who('cc').length ? `Cc: ${who('cc').join(', ')}` : '', who('bcc').length ? `Bcc: ${who('bcc').join(', ')}` : '', `Subject: ${b64(subject)}`, `Message-ID: <draft${id}@made-up.example>`, reply ? `In-Reply-To: <reply-to-${orig.id}>` : '', `X-Stand-In-Font: ${font} ${size}`, `X-Stand-In-Request: ${script}${reply ? ` ${tail[0]}` : ''}`, 'MIME-Version: 1.0'].filter(Boolean);
  let message;
  const kept = drops.includes('text') ? '' : body;
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const text64 = (t, type = 'plain') => `Content-Type: text/${type}; charset=utf-8\nContent-Transfer-Encoding: base64\n\n${Buffer.from(t, 'utf8').toString('base64').replace(/(.{76})/g, '$1\n')}`;
  const wrapped = `<html aria-label="message body"><head></head><body dir="auto"><div class="Apple-Mail-URLShareUserContentTopClass"><br></div><div class="Apple-Mail-URLShareWrapperClass" style="position: relative !important;"><blockquote type="cite" style="border-left-style: none; color: inherit; padding: inherit; margin: inherit;">${kept.split('\n').map((l) => `<p style="margin: 0.0px 0.0px 0.0px 0.0px"><font face="${font}" size="4" style="font: ${size}.0px ${font}">${esc(l) || '<br>'}</font></p>`).join('\n')}</blockquote></div></body></html>`;
  const textPart = state.quotedDrafts ? `Content-Type: multipart/alternative; boundary="ALT"\n\n--ALT\n${text64('')}\n--ALT\n${text64(wrapped, 'html')}\n--ALT--` : text64(kept);
  if (state.quotedDrafts || files.length) {
    const parts = [textPart, ...files.map((f) => `Content-Type: application/octet-stream; name="${b64(path.basename(f))}"\nContent-Disposition: attachment; filename="${b64(path.basename(f))}"\nContent-Transfer-Encoding: base64\n\n${fs.readFileSync(f).toString('base64').replace(/(.{76})/g, '$1\n')}`)];
    message = `${head.join('\n')}\nContent-Type: multipart/mixed; boundary="DRAFT"\n\n${parts.map((p) => `--DRAFT\n${p}`).join('\n')}\n--DRAFT--\n`;
  } else message = `${head.join('\n')}\n${textPart}\n`;
  if (state.draftLate) { process.stdout.write(`draft\t0\t\t${reply ? subject : ''}\n`); process.exit(0); }
  const subj = Number(db.prepare('INSERT INTO subjects (subject) VALUES (?)').run(subject).lastInsertRowid);
  const sender = db.prepare('SELECT ROWID AS id FROM addresses LIMIT 1').get().id;
  db.prepare('INSERT INTO messages (ROWID, sender, subject_prefix, subject, date_sent, date_received, mailbox, read, flagged, deleted, size, conversation_id, global_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?, ?, 0)').run(id, sender, '', subj, now, now, drafts.id, message.length, 5000000 + id);
  const file = path.join(dataDir(drafts), ...shard(id), 'Messages', `${id}.emlx`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const bytes = Buffer.from(message, 'utf8');
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`${bytes.length}\n`), bytes, Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>flags</key><integer>1</integer></dict></plist>\n')]));
  process.stdout.write(`draft\t${id}\t\t${reply ? subject : ''}\n`);
} else if (script === 'fetch-message') {
  // (1.1.0) Mail is asked for a message's source, and so brings down from the server a message it had not
  // downloaded, and keeps it whole on this Mac (seen on 30 November 2026). Here a message file is written from Mail's
  // index, whole, in the place of none or of one kept in parts. state.fetch: not set (refuses: this stand-in
  // downloads nothing unless a test asks for it), "ok", "late" (the file comes state.fetchMs after the answer),
  // "never" (answers, and no file comes), "marks" (writes it, and the message turns read, which Mail must not do).
  const { m } = named();
  if (!state.fetch) fail('Mail got an error: a made-up refusal; this stand-in brings down nothing unless the test asks for it. (-10000)');
  if (state.fetchSlowMs) await new Promise((r) => setTimeout(r, Number(state.fetchSlowMs))); // (Mail takes its time over each message)
  // (1.1.1) fetchBusy: { number: n } makes this "Mail" give no answer in time the first n times it is asked for that
  // message (as #43863 at 01:43 on 1 December 2026), and answer as usual after that.
  if (state.fetchBusy && state.fetchBusy[m.id]) {
    const seen = `${process.env.FAKE_MAIL_STATE}.busy-${m.id}`; const n = fs.existsSync(seen) ? Number(fs.readFileSync(seen, 'utf8')) : 0;
    if (n < Number(state.fetchBusy[m.id])) { fs.writeFileSync(seen, String(n + 1)); await new Promise((r) => setTimeout(r, 120_000)); }
  }
  const readBefore = Boolean(m.isRead); const flagBefore = Boolean(m.isFlagged);
  if (state.fetch === 'marks') db.prepare('UPDATE messages SET read = 1 WHERE ROWID = ?').run(m.id);
  const readAfter = state.fetch === 'marks' ? true : readBefore;
  if (state.fetch !== 'never') {
    const dir = path.join(dataDir(m.box), ...shard(m.id), 'Messages');
    const from = db.prepare('SELECT a.address AS address, a.comment AS name FROM messages x JOIN addresses a ON a.ROWID = x.sender WHERE x.ROWID = ?').get(m.id) || { address: 'someone@made-up.example', name: '' };
    const names = db.prepare('SELECT name FROM attachments WHERE message = ?').all(m.id).map((r) => r.name);
    const b64 = (t) => `=?UTF-8?B?${Buffer.from(t, 'utf8').toString('base64')}?=`;
    const parts = [`Content-Type: text/plain; charset=utf-8\n\nBrought down by the stand-in for Mail. Keyword: FETCHEDWORD${m.id}.\n`, ...names.map((n, i) => `Content-Type: application/octet-stream; name="${b64(n)}"\nContent-Disposition: attachment; filename="${b64(n)}"\nContent-Transfer-Encoding: base64\n\n${Buffer.from(`%PDF-1.4 made-up attachment ${i + 1} of message ${m.id}`).toString('base64')}`)];
    const message = [`From: ${from.name ? `${from.name} <${from.address}>` : from.address}`, `Subject: ${b64(m.subject)}`, `Message-ID: ${m.messageId || `<fetched${m.id}@made-up.example>`}`, 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="FETCHED"', '', ...parts.map((x) => `--FETCHED\n${x}`), '--FETCHED--', ''].join('\n');
    const bytes = Buffer.from(message, 'utf8');
    const whole = Buffer.concat([Buffer.from(`${bytes.length}\n`), bytes, Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>flags</key><integer>1</integer></dict></plist>\n')]);
    const put = () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${m.id}.emlx`), whole); fs.rmSync(path.join(dir, `${m.id}.partial.emlx`), { force: true }); };
    if (state.fetch === 'late') {
      const tmp = path.join(path.dirname(process.env.FAKE_MAIL_STATE), `late-${m.id}.emlx`); fs.writeFileSync(tmp, whole); fs.mkdirSync(dir, { recursive: true });
      const { spawn } = await import('node:child_process');
      spawn('/bin/sh', ['-c', `sleep ${Number(state.fetchMs || 3000) / 1000}; mv "$0" "$1"; rm -f "$2"`, tmp, path.join(dir, `${m.id}.emlx`), path.join(dir, `${m.id}.partial.emlx`)], { detached: true, stdio: 'ignore' }).unref();
    } else put();
  }
  process.stdout.write(`fetched\t${4000 + m.id}\t${readBefore}\t${readAfter}\t${flagBefore}\t${flagBefore}\n`);
} else fail(`Mail got an error: a script this stand-in does not know: ${script}`);
db.close();
