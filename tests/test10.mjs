// Suite 10: deleting an empty mailbox (1.3.0), through the real connector, against the stand-in for the Mail
// application and System Events and the stand-in for the permission window. The route is the one the trial connector
// "Mail Files trial delete" 0.0.1 was seen to take on iCloud, Google and Exchange on 11 December 2026: empty by Mail's
// index and by Mail's scripting, selected in Mail's sidebar by Mail's scripting and read back (twice), Mail's own menu
// item "Delete Mailbox…", Mail's own question read, "Delete" only when it names that mailbox, and "Deleted" only when
// Mail no longer shows it. What this suite proves is the connector's side; how the real Mail answers is proven only on
// a Mac, with someone at it.
import fs from 'node:fs';
import { freshStore, start, judge, addPlain, sleep } from './lib/env.mjs';

const { ok, done } = judge('test10');
const { DatabaseSync } = await import('node:sqlite');
const made = freshStore('t10');
const A = made.facts.accounts.A; const B = made.facts.accounts.B;
const GG = 'D1B2C3D4-5555-4EEE-8EEE-000000000005'; const IC = 'E1B2C3D4-6666-4FFF-8FFF-000000000006';
const url = (acc, scheme, p) => `${scheme}://${acc}/${p.split('/').map(encodeURIComponent).join('/')}`;
const boxRow = (acc, scheme, p) => { const db = new DatabaseSync(made.indexFile); try { const r = db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url = ?').get(url(acc, scheme, p)); return r ? r.id : null; } finally { db.close(); } };
{
  const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
  const add = (acc, scheme, p, { server = scheme === 'ews', total = 0 } = {}) => { const id = Number(db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, ?, 0)').run(url(acc, scheme, p), total).lastInsertRowid); if (server) db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(`AAMkAG-made-up-t10-${id}`, id, 'made-up-sync-state'); return id; };
  for (const p of ['Old projects', 'Clients', 'Clients/Done', 'Holding', 'Counted', 'Deleted Items/Kept apart', 'Series 1', 'Series 2', 'Series 3', 'Series 4', 'Series 5', 'Series 6', 'Fault 1', 'Fault 2', 'Fault 3', 'Fault 4', 'Fault 5', 'Fault 6', 'Fault 7', 'Fault 8', 'Fault 9', 'Fault 10', 'Fault 11', 'Fault 12', 'Window 1', 'Window 2', 'Window 3', 'Window 4', 'Window 5', 'Window 6', 'Time 1', 'Time 2', 'Time 3']) add(B, 'ews', p, { total: p === 'Counted' ? 2 : 0 });
  add(B, 'ews', 'Only here', { server: false });
  for (const p of ['INBOX', '[Gmail]/All Mail', '[Gmail]/Sent Mail', 'Trial G', 'Trial G/Inner 1', 'Trial G/Inner 2']) add(GG, 'imap', p);
  for (const p of ['INBOX', 'Sent Messages', 'Trial Q', 'Trial Q/Inner', 'Trial gone']) add(IC, 'imap', p);
  add('D1B2C3D4-4444-4DDD-8DDD-000000000004', 'local', 'Kept things', { server: false });
  db.close();
  const adb = new DatabaseSync(made.accountsFile);
  adb.exec(`INSERT INTO ZACCOUNT VALUES (5, 1, NULL, 7, '${GG}', 'Gmail made up', 'g.tester@gmail.example'); INSERT INTO ZACCOUNT VALUES (6, 1, NULL, 7, '${IC}', 'iCloud made up', 'g.tester@icloud.example'); INSERT INTO Z_2ENABLEDDATACLASSES VALUES (5, 2), (6, 2);`);
  adb.close();
}
// A message in "Holding", by Mail's index; and one in the inbox of the Google and the iCloud account each, so that
// the self-check with Mail recognises them.
await addPlain(made, { id: 9801, subject: 'Kept in Holding', text: 'A made-up message.' });
await addPlain(made, { account: GG, id: 9802, subject: 'In the Google inbox', text: 'A made-up message.' });
await addPlain(made, { account: IC, id: 9803, subject: 'In the iCloud inbox', text: 'A made-up message.' });
{ const db = new DatabaseSync(made.indexFile); db.prepare('UPDATE messages SET mailbox = ? WHERE ROWID = 9801').run(boxRow(B, 'ews', 'Holding')); db.close(); }

let s = await start(made);
const si = made.standIns;
const call = (...x) => s.call(...x);
const tokenOf = (t) => (/confirm_token "([0-9a-f]+)"/.exec(String(t)) || [])[1] || '';
const contOf = (t) => (/continue_token "([0-9a-f]+)"/.exec(String(t)) || [])[1] || '';
const go = async (args) => call('mail_delete_mailbox', { ...args, confirm_token: tokenOf(await call('mail_delete_mailbox', args)) });
const asked = () => si.calls().map((c) => c.script).filter((n) => n !== 'probe');
const kinds = [[A, 'Alder Works', true, 'x', 'imap'], [B, 'Personal', true, 'y', 'unknown'], [made.facts.accounts.C, 'Old ERP', false, 'z', 'imap'], [GG, 'Gmail made up', true, 'g', 'imap'], [IC, 'iCloud made up', true, 'i', 'iCloud']];

console.log('A. Switched off until the self-check with Mail has passed; refused before Mail is asked');
{
  si.mail({ accounts: kinds });
  const off = await call('mail_delete_mailbox', { account: 'Personal', name: 'Old projects' });
  ok(off.isError && /switched off: the self-check with Mail has not passed/.test(off) && si.calls().length === 0, 'before the self-check with Mail: refused, and Mail is asked nothing', off);
  si.mail({ unlisted: ['Trial gone'] });
  const pf = await call('mail_preflight', { with_mail: true });
  ok(/^RESULT: PASSED\./m.test(pf), 'the self-check with Mail passes on the made-up store', pf.split('\n').slice(0, 3).join(' / '));
  await s.stop(); s = await start(made); si.forget(); si.windowsOfMail({ switch: 'on' }); si.answer('yes');
  const tries = [
    [{ account: 'On My Mac', name: 'Kept things' }, /Mail Files does not delete a mailbox "On My Mac"/, '"On My Mac"'],
    [{ account: 'Personal', name: 'INBOX' }, /is one of the account's standard mailboxes, which are never deleted/, 'the Inbox'],
    [{ account: 'Personal', name: 'Deleted Items' }, /is one of the account's standard mailboxes, which are never deleted/, 'the Trash (Deleted Items)'],
    [{ account: 'Gmail made up', name: '[Gmail]/All Mail' }, /is one of the account's standard mailboxes, which are never deleted/, "Google's own All Mail"],
    [{ account: 'Personal', name: 'Deleted Items/Kept apart' }, /lies inside the account's Trash, Junk, Drafts or Outbox\. Mail Files deletes nothing there/, 'a mailbox inside the Trash'],
    [{ account: 'Personal', name: 'Holding' }, /holds 1 message, by Mail's index\. Mail Files deletes only an empty mailbox/, 'a mailbox that holds a message'],
    [{ account: 'Personal', name: 'Counted' }, /holds 2 messages, by Mail's index\. Mail Files deletes only an empty mailbox/, 'a mailbox Mail counts messages in that are not on this Mac'],
    [{ account: 'Personal', name: 'Clients' }, /holds mailboxes of its own \(Done\)\. Mail Files deletes only an empty mailbox\. To delete them all, name the mailboxes inside it too: they are deleted first/, 'a mailbox that holds a mailbox'],
    [{ account: 'Personal', name: 'Only here' }, /Mail holds no identifier of the Exchange server for "Personal\/Only here": it is a mailbox Mail made on this Mac only\. Mail Files does not delete it; remove it by hand in Mail/, 'on Exchange, a mailbox without the server\'s identifier'],
    [{ account: 'iCloud made up', name: 'Trial gone' }, /Mail does not show "iCloud made up\/Trial gone": it is an entry left in Mail's index/, 'an entry left in Mail\'s index'],
    [{ account: 'Alder Works', name: 'Clients/Açaí Projekt' }, /Mail Files deletes mailboxes on iCloud, Google and Exchange accounts only \(on another IMAP account it has not been tried\)\. Delete it by hand in Mail/, 'another IMAP account'],
    [{ account: 'Personal', names: Array.from({ length: 11 }, (_, i) => `Fault ${i + 1}`) }, /At most 10 mailboxes are deleted in one request; 11 were given/, 'more than ten'],
    [{ account: 'Personal', names: ['Old projects', 'old projects'] }, /is given twice/, 'the same mailbox twice'],
    [{ account: 'Personal', name: 'Old projects', names: ['Clients'] }, /Give either name or names, not both/, 'name and names together'],
    [{ account: 'Personal', name: 'Nowhere' }, /has no mailbox named "Nowhere"/, 'a mailbox that does not exist'],
  ];
  for (const [args, want, what] of tries) {
    const r = await call('mail_delete_mailbox', args);
    ok(r.isError && want.test(r) && /Nothing was asked of Mail|has no mailbox named/.test(r) && asked().length === 0, `refused, Mail asked nothing: ${what}`, r);
  }
}

console.log('B. The preview');
{
  si.mail({ rules: { 'Old projects': 2 } }); si.forget();
  const pv = await call('mail_delete_mailbox', { account: 'Personal', name: 'Old projects' });
  ok(/^PREVIEW\. Nothing has been deleted yet\./.test(pv) && /This empty mailbox would be deleted from the account Personal \(Exchange\): Old projects/.test(pv) && /THIS CANNOT BE UNDONE\./.test(pv) && /On the Exchange account the folder is deleted on the server too; it does not go to Deleted Items\./.test(pv),
    'the preview names the mailbox and the account, and says plainly that it cannot be undone (on Exchange: not into Deleted Items either)', pv);
  ok(/Mail Files selects it in Mail's sidebar by Mail's own scripting, then uses Mail's own menu item "Mailbox", "Delete Mailbox…"\. Mail then asks itself, naming the mailbox; Mail Files answers "Delete" only when Mail's question names exactly this mailbox, and "Cancel" otherwise\./.test(pv) && /"Claude Helper \(Plugin\)"/.test(pv),
    'the preview says how: the sidebar, Mail\'s own menu, Mail\'s own question as the guard, and the switch it needs', pv);
  ok(/2 of Mail's rules on this Mac move or copy messages into this mailbox/.test(pv) && asked().join() === 'rules-naming', 'the preview counts Mail\'s rules that name the mailbox, and asks Mail nothing else', `${asked().join()} / ${pv}`);
  si.forget();
  const pv2 = await call('mail_delete_mailbox', { account: 'Personal', names: ['Clients', 'Clients/Done'] });
  ok(/2 empty mailboxes would be deleted from the account Personal \(Exchange\), one after another, deepest first, in this order:\n {2}Clients\/Done\n {2}Clients\n/.test(pv2) && /The first that cannot be deleted stops the rest; what was deleted stays deleted\./.test(pv2) && /Only a few \(about two to four\) fit in the time one request is given/.test(pv2),
    'several: a mailbox and the one inside it are allowed together, deepest first; the series rule and the time are said', pv2);
  const pvG = await call('mail_delete_mailbox', { account: 'Gmail made up', name: 'Trial G/Inner 2' });
  ok(/\(Google\): Trial G\/Inner 2/.test(pvG) && /THIS CANNOT BE UNDONE\./.test(pvG) && !/Deleted Items/.test(pvG), 'Google: the same preview, without the line about Exchange', pvG);
}

console.log('C. Deleting, on Exchange, iCloud and Google');
{
  si.forget(); si.windowsOfMail({ switch: 'on' }); si.answer('yes');
  const yes = await go({ account: 'Personal', name: 'Old projects' });
  const seq = asked();
  ok(/^Deleted: Personal\/Old projects, approved in the window on the Mac\. Mail no longer shows it, and Mail's index has lost it\. On the Exchange account the server no longer has it either: a deleted folder does not go to Deleted Items\. This cannot be undone\.$/.test(yes) && boxRow(B, 'ews', 'Old projects') === null,
    'Exchange: "Deleted" once Mail no longer shows it and Mail\'s index has lost it', yes);
  const from = seq.indexOf('empty-state');
  ok(from > 0 && ['empty-state', 'select-mailbox', 'ui-delete-windows', 'select-mailbox', 'ui-click-delete', 'ui-find-question', 'ui-question-texts', 'ui-press-delete'].every((n, i) => seq[from + i] === n) && seq.slice(seq.indexOf('ui-press-delete') + 1).includes('empty-state'),
    'in this order: empty by Mail\'s scripting, selected and read back, Mail\'s windows, selected and read back once more just before the click, the click, Mail\'s question looked for and read, "Delete", gone by Mail\'s scripting', seq.join(', '));
  ok(si.calls().filter((c) => c.script === 'ui-press-delete').map((c) => c.args[2]).join() === 'Delete' && si.calls().filter((c) => c.script === 'select-mailbox').every((c) => c.args.join('|') === `${B}|Old projects`) && !seq.some((n) => /^(ui-click-new|ui-press|make-|rename-|move)$/.test(n)),
    'nothing pressed but "Delete Mailbox…" and "Delete"; nothing but this mailbox selected', seq.join(', '));
  const win = si.windows()[0] || {};
  ok(/^Delete this empty mailbox\?\n\nPersonal\/Old projects\n\n/.test(win.message || '') && /THIS CANNOT BE UNDONE\./.test(win.message || '') && /Mail then asks itself, and Mail Files answers "Delete" only when Mail's question names that mailbox\. Do not type or click in Mail until it is done\./.test(win.message || '') && win.keep === 'Keep' && win.action === 'Delete',
    'the window on the Mac names the mailbox, says it cannot be undone, and offers "Keep" and "Delete"', JSON.stringify(win));
  si.forget();
  const ic = await go({ account: 'iCloud made up', name: 'Trial Q/Inner' });
  ok(/^Deleted: iCloud made up\/Trial Q\/Inner, approved in the window on the Mac\. Mail no longer shows it, and Mail's index has lost it\. This cannot be undone\.$/.test(ic) && si.calls().find((c) => c.script === 'select-mailbox').args.join('|') === `${IC}|Trial Q|Inner` && boxRow(IC, 'imap', 'Trial Q/Inner') === null,
    'iCloud: a mailbox inside a mailbox, selected by its path, deleted', ic);
  si.mail({ deleteLate: true }); si.forget();
  const gg = await go({ account: 'Gmail made up', name: 'Trial G/Inner 1' });
  ok(/^Deleted: Gmail made up\/Trial G\/Inner 1, approved in the window on the Mac\. Mail no longer shows it\. Mail's index still lists it for a while; Mail Files does not use it meanwhile\. This cannot be undone\.$/.test(gg) && boxRow(GG, 'imap', 'Trial G/Inner 1') !== null,
    'Google, with Mail\'s index late: "Deleted" when Mail no longer shows it, and the index lag said plainly', gg);
  const after = await call('mail_create_mailbox', { account: 'Gmail made up', parent: 'Trial G/Inner 1', name: 'Again' });
  ok(after.isError && /"Gmail made up\/Trial G\/Inner 1" was deleted through Mail Files less than a minute ago\. Mail's index still lists it for a while; Mail Files does not use it\./.test(after),
    'a mailbox just deleted that Mail\'s index still lists is not used by another tool meanwhile', after);
  si.forget();
  const ex = await go({ account: 'Personal', name: 'Fault 10' });
  ok(ex.isError && /^Error: Mail no longer shows "Personal\/Fault 10" \(approved in the window on the Mac\), but Mail's index still lists it with the Exchange server's identifier, so whether the server has deleted it is not known yet\./.test(ex) && !/^Deleted/m.test(ex),
    'Exchange, with Mail\'s index late: not called deleted while the index still lists the folder with the server\'s identifier', ex);
  si.mail({ deleteLate: false });
  const log = String(await call('mail_access_log', { lines: 40 }));
  ok(/MAILBOX\s*\|\s*Personal\/Old projects\s*\|\s*deleted through Mail's menu; Mail no longer shows it; Mail's index has lost it; approved in the window on the Mac; Mail's question as a sheet after [\d.]+ s/.test(log) && /PREVIEW\s*\|\s*delete mailbox Personal\/Old projects/.test(log),
    'the access log keeps the preview and each deletion, with what was seen and the times', log.split('\n').filter((l) => /delete/i.test(l)).slice(-3).join(' / '));
}

console.log('D. Every guard: anything not as expected, and nothing is deleted');
{
  si.answer('no'); si.forget();
  const no = await go({ account: 'Personal', name: 'Fault 1' });
  ok(no.isError && /The user chose "Keep" in the window on the Mac\. Nothing was changed\./.test(no) && !asked().includes('ui-click-delete') && !asked().includes('select-mailbox') && boxRow(B, 'ews', 'Fault 1') !== null, 'a "Keep" in the window: nothing selected, nothing clicked', `${no} / ${asked().join()}`);
  si.answer('yes');
  si.windowsOfMail({ switch: 'off' }); si.forget();
  const sw = await go({ account: 'Personal', name: 'Fault 1' });
  { const until = Date.now() + 4000; while (!si.windows().length && Date.now() < until) await sleep(100); await sleep(300); } // (the reminder is shown beside the reply)
  ok(sw.isError && /Deleting a mailbox needs Claude Helper \(Plugin\) switched on/.test(sw) && !asked().some((n) => /^ui-click|^ui-press/.test(n)) && si.windows().length === 1 && si.windows()[0].message === 'Deleting a mailbox needs Claude Helper (Plugin) switched on: System Settings > Privacy & Security > Device Control and Data Access. Switch it on, then ask Claude again. Nothing was done.' && si.windows()[0].keep === 'OK' && !si.windows()[0].action, 'the switch off: refused before the window on the Mac, nothing clicked, and a reminder shown on the Mac', sw);
  const cases = [
    [{ fault: 'mail-counts-message' }, /Mail says "Personal\/Fault 1" holds 1 message\. Mail Files deletes only an empty mailbox\./, 'Mail\'s scripting counts a message the index does not hold', false],
    [{ fault: 'mail-counts-mailbox' }, /Mail says "Personal\/Fault 1" holds 1 mailbox\. Mail Files deletes only an empty mailbox\./, 'Mail\'s scripting counts a mailbox inside it', false],
    [{ fault: 'select-other' }, /The mailbox selected in Mail's sidebar is "Another mailbox", not "Fault 1"/, 'another mailbox selected, read back', false],
    [{ fault: 'select-two' }, /2 mailboxes are selected in Mail's sidebar, not exactly one/, 'two selected', false],
    [{ fault: 'select-deeper' }, /The folders above the mailbox selected in Mail's sidebar are not as expected/, 'a mailbox of the same name elsewhere selected', false],
    [{ fault: 'delete-disabled' }, /The item "Delete Mailbox" of Mail's menu Mailbox is not enabled/, 'the menu item not enabled', false],
    [{ fault: 'no-question' }, /Mail's question after "Delete Mailbox…" did not come within 10 seconds\. Nothing more was pressed\. Nothing was deleted\./, 'Mail does not ask', true],
    [{ fault: 'question-other' }, /Nothing was deleted: Mail's question does not name "Fault 1" \(it reads "Delete the mailbox “Another mailbox”\?/, 'Mail\'s question names another mailbox: "Cancel"', true],
    [{ fault: 'question-plain' }, /Nothing was deleted: Mail's question does not name "Fault 1"/, 'Mail\'s question names no mailbox: "Cancel"', true],
  ];
  for (const [ui, want, what, clicked] of cases) {
    si.windowsOfMail({ switch: 'on', ...ui }); si.forget();
    const r = await go({ account: 'Personal', name: 'Fault 1' });
    const presses = si.calls().filter((c) => c.script === 'ui-press-delete').map((c) => c.args[2]);
    ok(r.isError && want.test(r) && boxRow(B, 'ews', 'Fault 1') !== null && asked().includes('ui-click-delete') === clicked && !presses.includes('Delete') && (/question/.test(what) && /Cancel/.test(what) ? presses.join() === 'Cancel' : true) && (!clicked ? /Nothing was clicked\./.test(r) : true),
      `${what}: ${clicked ? 'nothing deleted' : 'nothing clicked, nothing deleted'}`, `${r} / ${asked().join()}`);
  }
  for (const [ui, want, what] of [
    [{ fault: 'sheet-open' }, /A window of Mail has a sheet or a dialog open/, 'a sheet open in Mail before anything is clicked'],
    [{ viewers: 2 }, /Mail shows 2 main windows\. Nothing was clicked\. Close all but one/, 'two main windows'],
    [{ viewers: 0, fault: 'viewer-fails' }, /Mail Files asked Mail to open a main window, and none came\. Nothing was clicked\./, 'no main window, and none comes when Mail Files asks for one (1.3.0-rc.2)'],
  ]) {
    si.windowsOfMail({ switch: 'on', ...ui }); si.forget();
    const r = await go({ account: 'Personal', name: 'Fault 1' });
    ok(r.isError && want.test(r) && si.windows().length === 0 && !asked().includes('ui-click-delete') && boxRow(B, 'ews', 'Fault 1') !== null, `${what}: refused before the window on the Mac`, r);
  }
  // (1.3.0-rc.2, the decision of 12 December 2026, 03:17, after the iCloud trial was refused for want of a main
  // window) No main window: Mail Files opens one by Mail's scripting BEFORE the window on the Mac, as making a mailbox
  // does, says so in the window and the reply, and selects nothing until the new window has had its time to settle.
  const atOf = (name) => (si.calls().find((c) => c.script === name) || {}).at || 0;
  si.windowsOfMail({ switch: 'on', viewers: 0 }); si.forget();
  const opened = await go({ account: 'Personal', name: 'Window 1' });
  const held = atOf('select-mailbox') - atOf('open-viewer');
  const shownW = si.windows().map((w) => w.message).join(' / ');
  ok(/^Mail had no main window open; Mail Files opened Mail's main window by Mail's scripting, before asking in the window on the Mac, and left Mail in the background\.\nDeleted: Personal\/Window 1, approved in the window on the Mac\./.test(opened) && asked().filter((n) => n === 'open-viewer').length === 1 && si.windows().length === 1 && /Mail Files opened Mail's main window \(Mail had none open\)\. Leave it open\./.test(shownW) && boxRow(B, 'ews', 'Window 1') === null,
    'no main window: Mail Files opens one by Mail\'s scripting before the window on the Mac, the window and the reply say so, and the mailbox is deleted', `${opened} / ${shownW.slice(0, 300)}`);
  ok(atOf('open-viewer') > 0 && atOf('open-viewer') < atOf('select-mailbox') && held >= 7000, `... and the mailbox is selected only once the new main window has had its 7 seconds (${(held / 1000).toFixed(1)} s after opening it)`, String(held));
  // A main window there before the window on the Mac and gone after it: opened again, given its time, and deleted.
  si.windowsOfMail({ switch: 'on', closeViewerAt: 2 }); si.forget();
  const reopened = await go({ account: 'Personal', name: 'Window 2' });
  const reheld = atOf('select-mailbox') - atOf('open-viewer');
  ok(/^Mail's main window had gone by the time the window on the Mac was answered; Mail Files opened one again by Mail's scripting and left Mail in the background\.\nDeleted: Personal\/Window 2/.test(reopened) && asked().filter((n) => n === 'open-viewer').length === 1 && reheld >= 7000 && boxRow(B, 'ews', 'Window 2') === null,
    `no main window at the look after the window on the Mac: one is opened again, given its 7 seconds (${(reheld / 1000).toFixed(1)} s), and the mailbox deleted`, reopened);
  // Every other rule about Mail's windows stays: after the window on the Mac as well (two main windows then: refused).
  si.windowsOfMail({ switch: 'on', moreViewersAt: 2 }); si.forget();
  const twoAfter = await go({ account: 'Personal', name: 'Window 3' });
  ok(twoAfter.isError && /Mail shows 2 main windows\. Nothing was clicked\. Close all but one/.test(twoAfter) && si.windows().length === 1 && !asked().includes('ui-click-delete') && !asked().includes('open-viewer') && boxRow(B, 'ews', 'Window 3') !== null,
    'two main windows at the look after the window on the Mac: refused, nothing clicked', twoAfter);
  // (1.3.0-rc.3, point 1 of the check of rc.2) After a new main window, "Delete Mailbox…" is waited for until it is
  // enabled, as "New Mailbox…" is (suite 4): one that becomes enabled only later is clicked then, and one that does
  // not become enabled is not clicked.
  si.windowsOfMail({ switch: 'on', viewers: 0, settleMs: 9000 }); si.forget();
  const waited = await go({ account: 'Personal', name: 'Window 4' });
  const heldLonger = atOf('ui-click-delete') - atOf('open-viewer');
  ok(/Deleted: Personal\/Window 4/.test(waited) && atOf('open-viewer') > 0 && heldLonger >= 9000 && boxRow(B, 'ews', 'Window 4') === null,
    `a menu item that becomes enabled only later after a new main window: the click waits for it (${(heldLonger / 1000).toFixed(1)} s after opening it), and the mailbox is deleted`, waited);
  si.windowsOfMail({ switch: 'on', viewers: 0, settleMs: 60000 }); si.forget();
  const never = await go({ account: 'Personal', name: 'Window 5' });
  ok(never.isError && /did not become enabled within 12 seconds of opening the main window\. Nothing was clicked\. Nothing was deleted\./.test(never) && !asked().includes('ui-click-delete') && boxRow(B, 'ews', 'Window 5') !== null,
    '... and one that does not become enabled: nothing clicked, nothing deleted', never);
  // (1.4.0, Part 2 item 18) "Keep" after Mail Files had opened Mail's main window: the reply says it stays open.
  si.windowsOfMail({ switch: 'on', viewers: 0 }); si.forget(); si.answer('no');
  const keptOpen = await go({ account: 'Personal', name: 'Window 5' });
  ok(keptOpen.isError && /chose "Keep" in the window on the Mac\. Nothing was changed\. Mail Files had opened Mail's main window before asking \(Mail had none open\); that window stays open\./.test(keptOpen) && asked().includes('open-viewer') && !asked().includes('ui-click-delete') && boxRow(B, 'ews', 'Window 5') !== null,
    '"Keep" after Mail Files had opened Mail\'s main window: nothing deleted, and the reply says that window stays open (Part 2, item 18)', keptOpen);
  si.answer('yes');
  // (1.4.0, Part 2 item 19) The request's time ends the wait for the menu item before its 12 seconds: said so.
  await s.stop(); s = await start(made, { MAILFILES_REQUEST_SECONDS: '29' });
  si.windowsOfMail({ switch: 'on', viewers: 0, settleMs: 60000 }); si.forget();
  const cutShort = await go({ account: 'Personal', name: 'Window 5' });
  ok(cutShort.isError && /was not yet enabled when the time the Claude app gives one request ran low, \d+ seconds after opening the main window \(it may be waited for up to 12\)\. Mail's main window is open now: ask again\. Nothing was clicked\. Nothing was deleted\./.test(cutShort) && !asked().includes('ui-click-delete') && boxRow(B, 'ews', 'Window 5') !== null,
    '... and when the request\'s time ends that wait sooner, the reply says that the time ran low (Part 2, item 19)', cutShort);
  await s.stop(); s = await start(made);
  // (1.3.0-rc.4, point 2 of the check of rc.3) The window on the Mac answered more than 12 seconds after Mail Files
  // opened the main window, as a person reading it may: the wait for the menu item still makes its look, and the
  // mailbox is deleted. rc.3 made no look then and stopped with "Mail's windows could not be read".
  si.windowsOfMail({ switch: 'on', viewers: 0 }); si.forget(); si.answer('yes-after-14');
  const slow = await go({ account: 'Personal', name: 'Window 6' });
  si.answer('yes');
  const answeredAfter = ((si.windows()[0] || {}).at || 0) + 14000 - atOf('open-viewer');
  ok(/^Mail had no main window open; Mail Files opened Mail's main window by Mail's scripting, before asking in the window on the Mac, and left Mail in the background\.\nDeleted: Personal\/Window 6/.test(slow) && atOf('open-viewer') > 0 && answeredAfter > 12000 && asked().includes('ui-click-delete') && boxRow(B, 'ews', 'Window 6') === null,
    `no main window, and the window on the Mac answered ${(answeredAfter / 1000).toFixed(1)} s after the main window was opened: the menu item is still looked at, and the mailbox is deleted`, slow);
  si.windowsOfMail({ switch: 'on', fault: 'delete-stays' }); si.forget();
  const stays = await go({ account: 'Personal', name: 'Fault 2' });
  ok(stays.isError && /Mail Files pressed "Delete" in Mail's question for "Personal\/Fault 2", and its question closed, but Mail still shows the mailbox\. Look at Mail before asking again\./.test(stays) && !/^Deleted/m.test(stays), 'Mail still shows it after "Delete": not called deleted', stays);
  si.windowsOfMail({ switch: 'on', fault: 'sheet-stays' }); si.forget();
  const sheet = await go({ account: 'Personal', name: 'Fault 3' });
  ok(sheet.isError && /a question or sheet of Mail is still open after it\. Nothing more was pressed\. Look at Mail: whether the mailbox was deleted is not known\./.test(sheet), 'Mail\'s question stays open after "Delete": nothing more pressed, nothing claimed', sheet);
  si.windowsOfMail({ switch: 'on', fault: 'takes-sibling' }); si.forget();
  const sib = await go({ account: 'Personal', name: 'Fault 4' });
  ok(sib.isError && /Mail no longer shows "Personal\/Fault 4", but the mailboxes beside it are not as they were before: Mail counts (\d+) where it lay, where (\d+) were expected \(\d+ with it, before\)\. Nothing more was deleted\. Look at Mail\./.test(sib), 'another mailbox beside it gone as well: said, and not called a clean deletion', sib);
  await s.stop(); s = await start(made, { MAILFILES_CLICK_SECONDS: '2' });
  si.windowsOfMail({ switch: 'on', fault: 'delete-click-hangs' }); si.forget();
  const hang = await go({ account: 'Personal', name: 'Fault 6' });
  ok(hang.isError && /The click on "Delete Mailbox…" in Mail did not end within 2 seconds and was stopped\. Nothing more was pressed\./.test(hang) && !asked().includes('ui-press-delete') && boxRow(B, 'ews', 'Fault 6') !== null, 'a click that does not end: stopped, nothing more pressed', hang);
  si.windowsOfMail({ switch: 'on', fault: 'delete-press-hangs' }); si.forget();
  const hang2 = await go({ account: 'Personal', name: 'Fault 7' });
  ok(hang2.isError && /The press on "Delete" in Mail did not end within 2 seconds and was stopped\. Nothing more was pressed\./.test(hang2), 'a press on "Delete" that does not end: stopped, nothing more pressed', hang2);
  await s.stop(); s = await start(made);
  si.windowsOfMail({ switch: 'on', fault: 'question-other' }); si.forget();
  const ser = await go({ account: 'Personal', names: ['Fault 8', 'Fault 9'] });
  ok(ser.isError && /0 of 2 mailboxes deleted from the account Personal/.test(ser) && /Personal\/Fault 8: NOT deleted\./.test(ser) && /Personal\/Fault 9: not tried \(the series stopped\)\./.test(ser) && si.calls().filter((c) => c.script === 'ui-click-delete').length === 1, 'several: the first that cannot be deleted stops the rest', ser);
}

console.log('E. Several, and the time one request is given');
{
  si.windowsOfMail({ switch: 'on' }); si.forget();
  const two = await go({ account: 'Personal', names: ['Clients', 'Clients/Done'] });
  const order = si.calls().filter((c) => c.script === 'ui-click-delete').length;
  const sel = si.calls().filter((c) => c.script === 'select-mailbox').map((c) => c.args.slice(1).join('/'));
  ok(/^2 of 2 mailboxes deleted from the account Personal, approved in the window on the Mac:\n {2}Personal\/Clients\/Done: deleted\.\n {2}Personal\/Clients: deleted\./.test(two) && /This cannot be undone\./.test(two) && order === 2 && sel.join() === 'Clients/Done,Clients/Done,Clients,Clients' && boxRow(B, 'ews', 'Clients') === null && si.windows().length === 1,
    'a mailbox and the one inside it: one window, the inner one first, then the outer one', `${two} / ${sel.join()}`);
  await s.stop(); s = await start(made, { MAILFILES_REQUEST_SECONDS: '30' });
  si.windowsOfMail({ switch: 'on', clickMs: 3500 }); si.forget();
  const names = ['Series 1', 'Series 2', 'Series 3', 'Series 4'];
  const first = await go({ account: 'Personal', names });
  const cont = contOf(first);
  const doneFirst = (first.match(/: deleted\./g) || []).length;
  ok(doneFirst >= 1 && doneFirst < 4 && cont && /not deleted yet \(the time one request is given ran out\)/.test(first) && /To go on with the rest, call mail_delete_mailbox again with the same account, names \[.*\] and continue_token/.test(first),
    'more than the request\'s time allows: those deleted are said, and a token to go on with the rest', first);
  const rest = names.slice(doneFirst);
  const wrongNames = await call('mail_delete_mailbox', { account: 'Personal', names: ['Series 5'], continue_token: cont });
  ok(wrongNames.isError && /belongs to a different request/.test(wrongNames), 'the token is for the rest of those same names only', wrongNames);
  si.forget();
  let next = await call('mail_delete_mailbox', { account: 'Personal', names: rest, continue_token: cont });
  for (let i = 0; i < 3 && contOf(next); i++) { const left = names.filter((n) => boxRow(B, 'ews', n) !== null); next = await call('mail_delete_mailbox', { account: 'Personal', names: left, continue_token: contOf(next) }); }
  ok(!next.isError && names.every((n) => boxRow(B, 'ews', n) === null) && si.windows().length === 0 && /approved in the window on the Mac in an earlier request/.test(next), 'with the token the rest are deleted without a new window on the Mac', next);
  // (1.3.0-rc.2, change 2) The two time guards, reached with a short request time as suite 4 does for making one:
  // too little left before the click (it needs 18 seconds then): nothing clicked; too little left before "Delete"
  // (it needs 8 then), here because Mail's question is read slowly: "Cancel".
  await s.stop(); s = await start(made, { MAILFILES_REQUEST_SECONDS: '15' });
  si.windowsOfMail({ switch: 'on' }); si.forget();
  const short = await go({ account: 'Personal', name: 'Time 1' });
  ok(short.isError && /Too little of the time the Claude app gives one request was left to delete "Personal\/Time 1" safely\. Nothing was clicked\. Nothing was deleted\./.test(short) && asked().includes('select-mailbox') && !asked().includes('ui-click-delete') && boxRow(B, 'ews', 'Time 1') !== null,
    'too little of the request\'s time left before the click: nothing clicked, nothing deleted', `${short} / ${asked().join()}`);
  await s.stop(); s = await start(made, { MAILFILES_REQUEST_SECONDS: '24' });
  si.windowsOfMail({ switch: 'on', textsMs: 17000 }); si.forget();
  const late = await go({ account: 'Personal', name: 'Time 2' });
  const latePresses = si.calls().filter((c) => c.script === 'ui-press-delete').map((c) => c.args[2]);
  ok(late.isError && /Nothing was deleted: the time the Claude app gives one request was running out before "Delete" could be pressed\. Mail Files pressed "Cancel" in Mail's question, and it closed\./.test(late) && asked().includes('ui-click-delete') && latePresses.join() === 'Cancel' && boxRow(B, 'ews', 'Time 2') !== null,
    'too little of the request\'s time left before "Delete": "Cancel" pressed, nothing deleted', `${late} / ${latePresses.join()}`);
  // (1.3.0-rc.3, point 2 of the check of rc.2) A main window just opened, and too little of the request left to let
  // it settle and still delete (20 seconds then): nothing selected, nothing clicked, and the reply says that Mail's
  // main window is open now, so that asking again works at once.
  si.windowsOfMail({ switch: 'on', viewers: 0 }); si.forget();
  const unsettled = await go({ account: 'Personal', name: 'Time 3' });
  ok(unsettled.isError && /Too little of the time the Claude app gives one request was left to let Mail's new main window settle and then delete "Personal\/Time 3" safely\. Nothing was clicked\. Nothing was deleted\. Ask again: Mail's main window is open now\./.test(unsettled) && asked().includes('open-viewer') && !asked().includes('select-mailbox') && !asked().includes('ui-click-delete') && boxRow(B, 'ews', 'Time 3') !== null,
    'a main window just opened and too little of the request\'s time left to let it settle: nothing selected, nothing clicked, and the reply says the main window is open now', `${unsettled} / ${asked().join()}`);
  await s.stop(); s = await start(made);
}

console.log('F. What is said about it');
{
  const st = String(await call('mail_connector_status'));
  ok(/^ {2}deleting mailboxes: an empty one, or up to 10 at once, on iCloud, Google and Exchange accounts, through Mail's own menu item "Delete Mailbox…", or through Microsoft Graph on an Exchange account signed in to Microsoft in Mail Files; never a standard mailbox, never one that holds a message or a mailbox, never "On My Mac"\. It cannot be undone\.$/m.test(st), 'the status says what deleting a mailbox does and does not', (st.match(/^ {2}deleting.*$/m) || [''])[0]);
  const { tools } = await s.client.listTools();
  const t = tools.find((x) => x.name === 'mail_delete_mailbox');
  ok(t && /Deletes empty mailboxes/.test(t.description) && /cannot be undone/.test(t.description) && /Never answer it yourself through control of the screen/.test(t.description) && t.annotations && t.annotations.destructiveHint === true, 'the tool says it deletes only empty mailboxes, that it cannot be undone, and is marked as one that destroys', t ? t.description : 'no such tool');
  const all = [...new Set(fs.readFileSync(`${made.base}/mail-calls.jsonl.all`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).script))].sort();
  const meant = ['accounts', 'check-message', 'empty-state', 'mailbox-listed', 'open-viewer', 'probe', 'rules-naming', 'select-mailbox', 'ui-click-delete', 'ui-delete-windows', 'ui-find-question', 'ui-press-delete', 'ui-question-texts', 'visible-windows'];
  ok(all.every((n) => meant.includes(n)), 'in the whole run Mail was asked only questions and the steps of the menu route: nothing moved, made, renamed or deleted in another way', all.join(', '));
}

await s.stop();
done();
