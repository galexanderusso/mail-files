// Making a mailbox on an Exchange account through Mail's own "New Mailbox" (rc.11, rc.12). A mailbox that Mail's
// scripting makes on an Exchange account exists on this Mac only and never reaches the server (findings 18, 19
// and 21 of the tests on real mail). One made in Mail's own "New Mailbox" reaches it, as one made by hand does: the
// menu test 0.0.4 made "Mail Files trial K" so on 29 November 2026, and Mail's index held the server's identifier
// for it at once. This part fills it in as that test did, with every check it had.
// "New Mailbox" comes in two forms (the menu test 0.0.8, 29 November 2026): a window of its own while Mail is in
// the background, and a sheet on Mail's main window while Mail is in front. Both are recognised, and every step
// works on whichever it is. Mail Files never brings Mail to the front itself.
// A main window that Mail Files has just opened is given time to settle before "New Mailbox…" is clicked (finding
// 22: rc.11 clicked at once, and "New Mailbox" came only after Mail Files had stopped waiting for it).
// The whole request is kept within the time the Claude app gives one request (it was seen to end one after 60
// seconds): Mail Files waits for "New Mailbox" only as long as leaves time to fill it in, and a "New Mailbox" that
// comes later is cancelled, never left open.
// It starts no program itself: every step goes through the one door, lib/mailapp.js. It never types: the name is
// set as the value of the name field. Nothing is pressed but the menu item "New Mailbox", the list "Location" and
// the account's own item in it (for a mailbox at the top level only), and "OK" or "Cancel". For a mailbox inside a
// mailbox, that mailbox is selected in Mail's sidebar by Mail's scripting first (1.2.0). Anything not as expected:
// "Cancel", stop, and say so.
import { UserError } from './errors.js';
import { SwitchOff, CLICK_SECONDS, CLICK_SET } from './mailapp.js';
import { testSetting } from './config.js';
import { mainWindowRules, settledAndEnabled, windowsForNew as seen, reported, ELSEWHERE, SETTLE_SECONDS } from './mailwindows.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pairs = (lines) => Object.fromEntries(lines.map((l) => { const i = l.indexOf('\t'); return i < 0 ? [l, ''] : [l.slice(0, i), l.slice(i + 1)]; }));
// The time for the whole request, from its start: the Claude app was seen to end a request after 60 seconds, and
// the reply must be back before that. 55 leaves 5 for the reply itself.
export const REQUEST_SECONDS = Number(testSetting('MAILFILES_REQUEST_SECONDS')) || 55;
// What filling in "New Mailbox" needs once it is there, kept free when Mail Files waits for it: about 14 small
// requests (Location opened, its one item chosen and read back, the name set and read back, both read once more,
// "OK" and the form gone), each with the pause of 0.4 s between requests, came to about 8 seconds in the trials;
// 15 keeps a margin. What is left after "OK" goes to the look in Mail's index for the server's identifier.
export const FILL_SECONDS = 15;
// The least time worth waiting for "New Mailbox" after the click (it came within a second in the trials once the
// main window had settled). Less than this left: nothing is clicked.
const LEAST_WAIT_SECONDS = 3;
// The look once more for a "New Mailbox" that comes after Mail Files has stopped waiting for it.
const LATE_LOOK_SECONDS = 3;
// "OK" is pressed only when this much time is left; less: "Cancel".
const OK_NEEDS_SECONDS = 5;

// The form of "New Mailbox" as ui-find-window gives it: "window" or "sheet", and the number of Mail's window.
const formOf = (line) => { const m = /^(window|sheet)\t(\d+)$/.exec(line || ''); return m ? { kind: m[1], n: m[2] } : null; };
const formArgs = (form) => [form.kind, form.n];

// Mail's window, before anything is clicked (section 5 of the check for rc.11). Mail must show exactly one main window,
// on this desktop, not minimised; with none, one is opened by Mail's scripting when `open` is set, and left in the
// background (Mail is not brought to the front). No "New Mailbox" may be open already, in either form. The menu
// item must be there, and enabled unless a main window has just been opened (`settling`: it is given time first).
// Throws, with what to do, otherwise. Returns when a main window was opened.
export function windowRules(mail, { open = false, settling = false } = {}) {
  return mainWindowRules(mail, {
    look: seen, open,
    first: (w) => { if (w.list.some((x) => x.newMailbox)) throw new UserError('Mail\'s "New Mailbox" is open already (as a window, or as a sheet on Mail\'s main window). Nothing was clicked. Close it in Mail and ask again.'); },
    last: (w, { openedAt }) => {
      if (!w.item) throw new UserError('Mail\'s menu Mailbox has no item "New Mailbox". Nothing was clicked.');
      if (!w.enabled && !openedAt && !settling) throw new UserError(`The item "${w.item}" of Mail's menu Mailbox is not enabled. Nothing was clicked. Click once into Mail's main window and ask again.`);
    },
  });
}

// (1.2.0) One mailbox selected in Mail's sidebar by Mail's scripting, and read back: exactly one mailbox selected, of
// the name asked for, of this account, with the folders above it as asked and then the account. `path`: the mailbox,
// one name each from the top down. Returns '' when it is so, or what was found instead (nothing has been clicked).
export async function selectInSidebar(mail, { accountId, accountName, path }) {
  const want = path[path.length - 1];
  let lines;
  try { lines = await mail.request('select-mailbox', [accountId, ...path], { seconds: 20 }); } catch (e) { return `Mail could not select "${path.join('/')}" in its sidebar (${e.message}).`; }
  const one = {}; const above = [];
  for (const l of lines) { const f = l.split('\t'); if (f[0] === 'container') above.push({ kind: f[1] || '', name: f[2] || '' }); else one[f[0]] = f.slice(1).join('\t'); }
  if (one['message viewers'] !== undefined) return `Mail shows ${one['message viewers']} main windows, not one.`;
  if (one.selected !== '1') return `${one.selected || 'No'} mailboxes are selected in Mail's sidebar, not exactly one.`;
  if (one.name !== want) return `The mailbox selected in Mail's sidebar is "${one.name || ''}", not "${want}".`;
  if (one['account id'] !== accountId) return `The mailbox selected in Mail's sidebar belongs to another account ("${one.account || ''}").`;
  const expected = [...path.slice(0, -1).reverse().map((x) => ({ name: x, account: false })), { name: accountName, account: true }];
  const fits = above.length === expected.length && expected.every((x, i) => above[i].name === x.name && /account/i.test(above[i].kind) === x.account);
  if (!fits) return `The folders above the mailbox selected in Mail's sidebar are not as expected (Mail names: ${above.map((x) => `${x.name} (${x.kind})`).join(', ') || 'none'}; expected: ${expected.map((x) => x.name).join(', ')}).`;
  return '';
}

// Fills in Mail's "New Mailbox" for a mailbox at the top level of the account named, as Mail names it. `deadline`
// is the time by which the request must have its reply; `openedAt` the time at which Mail Files opened Mail's main
// window, if it did; `firstLook` what the look before the window on the Mac found of Mail's main windows. Returns
// { outcome, text, log, times, looks }: 'pressed' when "OK" was pressed, "New Mailbox" went and
// no other window came; then the caller looks in Mail's index. Any other outcome means: stopped, with `text` saying
// what was done and seen.
// (1.2.0) `inside`: the path of the mailbox to make it in, one name each from the top down (none: at the top level),
// with `accountId`, the account's identifier for Mail's scripting. That mailbox is selected in Mail's sidebar first
// and read back, and "New Mailbox" then opens with it as Location (the sidebar route, trials A and B of the trial
// connector 0.0.3, 10 December 2026); the list "Location" is never opened for it.
export async function makeByWindow(mail, { accountName, accountId = '', inside = null, name, deadline, openedAt = 0, firstLook = '1' }) {
  const done = [];
  if (openedAt) done.push("Mail had no main window open; Mail Files opened Mail's main window by Mail's scripting, before asking in the window on the Mac, and left Mail in the background.");
  // (1.2.0, finding 1 of the Exchange trials) The look after the window on the Mac: a main window gone meanwhile is
  // opened again, as before the window, and given its time; 1.1.2 refused here.
  const rules = await windowRules(mail, { open: true, settling: Boolean(openedAt) });
  if (rules.opened) { openedAt = rules.openedAt; done.push("Mail's main window had gone by the time the window on the Mac was answered; Mail Files opened one again by Mail's scripting and left Mail in the background."); }
  const afterLook = rules.opened ? 'none (one opened again)' : `${rules.v.viewers}`;
  const looks = firstLook ? `Mail's main windows: ${firstLook} before the window on the Mac, ${rules.opened ? 'none after it (one opened again)' : `${rules.v.viewers} after it`}` : `Mail's main windows: ${afterLook}`;
  const parent = inside && inside.length ? inside : null;
  const want = parent ? parent[parent.length - 1] : accountName;
  const before = rules.w.list.length;
  const times = {};
  const left = () => deadline - Date.now();

  // 0. A main window just opened: held back until it has settled and the menu item is enabled.
  let item = rules.w.item; let enabled = rules.w.enabled;
  if (openedAt) {
    const full = openedAt + (SETTLE_SECONDS + 5) * 1000;
    const until = Math.min(full, deadline - FILL_SECONDS * 1000);
    const s = await settledAndEnabled(mail, { look: seen, openedAt, until, w: rules.w });
    ({ item, enabled } = s.w);
    times.settled = s.settled;
    if (!item) throw new UserError(`${done.join('\n')}\nMail's menu Mailbox has no item "New Mailbox". Nothing was clicked.`);
    // (1.4.0, Part 2 item 19) When the request's time ended the wait before its full length, the reply says so.
    if (!enabled && until < full) throw new UserError(`${done.join('\n')}\nThe item "${item}" of Mail's menu Mailbox was not yet enabled when the time the Claude app gives one request ran low, ${Math.max(0, Math.round((until - openedAt) / 1000))} seconds after opening the main window (it may be waited for up to ${SETTLE_SECONDS + 5}). Nothing was clicked. Mail's main window is open now: ask again.`);
    if (!enabled) throw new UserError(`${done.join('\n')}\nThe item "${item}" of Mail's menu Mailbox did not become enabled within ${SETTLE_SECONDS + 5} seconds of opening the main window. Nothing was clicked. Click once into Mail's main window and ask again.`);
    if (Date.now() < openedAt + SETTLE_SECONDS * 1000) throw new UserError(`${done.join('\n')}\nToo little of the time the Claude app gives one request was left to let the new main window settle. Nothing was clicked. Ask again: Mail's main window is open now.`);
  }

  // 0b. (1.2.0) The parent selected in Mail's sidebar by Mail's scripting, and read back: exactly one mailbox
  // selected, of the name asked for, of this account, with the folders above it as asked and then the account.
  // Anything else: nothing is clicked.
  if (parent) {
    const notMade = (why) => ({ outcome: 'nothing', log: `the selection in Mail's sidebar: ${why}`, times, looks, text: [...done, `${why} Nothing was clicked. Nothing was made.`].join('\n') });
    const why = await selectInSidebar(mail, { accountId, accountName, path: parent });
    if (why) return notMade(why);
    times.selected = true;
  }

  // How long "New Mailbox" can be waited for, with the time to fill it in kept free.
  const waitSeconds = Math.floor((left() - FILL_SECONDS * 1000) / 1000);
  if (waitSeconds < LEAST_WAIT_SECONDS) return { outcome: 'nothing', log: 'too little time left to click', times, looks, text: [...done, `Too little of the time the Claude app gives one request (${REQUEST_SECONDS} seconds) was left after the answer in the window on the Mac to make the folder safely: Mail Files needs about ${FILL_SECONDS + LEAST_WAIT_SECONDS} seconds. Nothing was clicked. Ask again, and answer the window on the Mac soon.`].join('\n') };

  // A click or press, waited for. `held` means its own program did not end in its time: nothing more is pressed.
  const ended = async (job) => { const r = await job.done; if (r.error instanceof SwitchOff) throw r.error; return r; };
  const halted = (what, seconds) => ({ outcome: 'halted', log: `${what} did not end`, times, looks, text: [...done, `The ${what} in Mail's window did not end within ${seconds} seconds and was stopped. Nothing more was pressed, "Cancel" neither. As far as Mail Files can tell, nothing was made. Look at Mail, and close "New Mailbox" by hand if it is open.`].join('\n') });
  const goneWithin = async (seconds) => { const until = Date.now() + seconds * 1000; let w; for (;;) { try { w = await seen(mail); if (!w.list.some((x) => x.newMailbox)) return { gone: true, w }; } catch { /* looked at again */ } if (Date.now() > until) return { gone: false, w }; await sleep(300); } };
  const press = async (form, button, seconds) => {
    const job = mail.beside('ui-press', [...formArgs(form), button]);
    const g = await goneWithin(seconds);
    const r = await ended(job);
    if (r.killed) return { held: true, ...g };
    const g2 = g.gone ? g : await goneWithin(1);
    return { held: false, answer: r.ok ? r.out : (r.error && r.error.message) || 'refused', ...g2 };
  };
  const cancel = async (form, why) => {
    const p = await press(form, 'Cancel', 5);
    if (p.held) return halted('press on "Cancel"', CLICK_SECONDS);
    return { outcome: 'cancelled', log: why, times, looks, text: [...done, `Nothing was made: ${why} Mail Files pressed "Cancel" in Mail's "New Mailbox"${p.gone ? ', and it closed.' : '. IT IS STILL OPEN: close it by hand in Mail.'}`].join('\n') };
  };

  // 1. The menu item, clicked; "New Mailbox" looked for meanwhile, in either form, as long as the time allows.
  const clickAt = Date.now();
  const clickSeconds = CLICK_SET || waitSeconds + 2;
  const click = mail.beside('ui-click-new', [item], clickSeconds);
  let form = null; let lookErr = null;
  try { const [l] = await mail.request('ui-find-window', [String(waitSeconds)], { seconds: waitSeconds + 10 }); form = formOf(l); } catch (e) { lookErr = e; }
  const c = await ended(click);
  if (c.killed) return halted(`click on "${item}"`, clickSeconds);
  if (!form) {
    // Once more, for a "New Mailbox" that comes late: it is cancelled, never left open.
    try { const [l] = await mail.request('ui-find-window', [String(LATE_LOOK_SECONDS)], { seconds: LATE_LOOK_SECONDS + 10 }); form = formOf(l); } catch { /* none seen */ }
    if (form) return cancel(form, `Mail's "New Mailbox" came only after Mail Files had stopped waiting for it (${waitSeconds} seconds, all the time the request allowed).`);
    const why = c.ok ? (lookErr ? lookErr.message : '') : (c.error && c.error.message) || '';
    return { outcome: 'nothing', log: 'New Mailbox did not open', times, looks, text: [...done, `Mail's "New Mailbox" did not open within ${waitSeconds} seconds of the click on "${item}". Nothing was made.${why ? ` (${why})` : ''}`].join('\n') };
  }
  times.came = (Date.now() - clickAt) / 1000; times.form = form.kind;
  const fillFrom = Date.now();

  // 2. Location. Inside a mailbox (1.2.0): it must read the mailbox selected, and the list is not opened. At the top
  // level: the list opened, the account's own item chosen, read back. (1.2.0, findings 2 and 3 of the trials of
  // 10 December 2026) The list holds a section for each place: a separator, the place, then its mailboxes at the top
  // level. The account is the first item of its section; a folder of the same name further down (an account
  // may hold one) is never taken for it. The item is chosen by its number, only if its name is still the
  // account's. A click that Mail does not take (the list stays open, seen twice on 10 December) is made once more,
  // after the list has been read again; then "Cancel".
  const state = async () => pairs(await mail.request('ui-popup-state', [...formArgs(form), accountName], { seconds: 20 }));
  const back = async () => pairs(await mail.request('ui-location', formArgs(form), { seconds: 20 }));
  const placeWrong = (loc, line) => {
    if (loc !== want) return `Mail's "Location" does not read "${want}" (it reads "${loc || ''}").`;
    if (!line) return 'The line of Mail\'s "New Mailbox" that says where the mailbox will be made was not found.';
    if (/On My Mac/i.test(line)) return 'Mail\'s "New Mailbox" says the mailbox would be made "On My Mac", which never reaches the server.';
    // Mail's words, seen on 29 November and 10 December 2026: "... to be created at the top level in account "A"."
    // and "... to be created inside "P" in account "A".", with curly quotation marks. Read with the marks made plain
    // and the new name, in its marks, taken out (the check of the trial 0.0.3, remark 2).
    const rest = line.replace(/[\u201c\u201d]/g, '"').split(`"${name}"`).join('');
    if (!rest.includes(`"${accountName}"`)) return `The line of Mail's "New Mailbox" that says where the mailbox will be made does not name "${accountName}".`;
    // Inside a mailbox: "inside "P"" exactly. At the top level: a folder named as the account is not the top level.
    if (parent) { if (!rest.includes(`inside "${want}"`)) return `The line of Mail's "New Mailbox" does not say that the mailbox would be made inside "${want}" in "${accountName}" (it reads "${line}").`; }
    else if (/\binside\b/i.test(rest) || !/\btop level\b/i.test(rest)) return `The line of Mail's "New Mailbox" does not say that the mailbox would be made at the top level of "${accountName}" (it reads "${line}").`;
    return '';
  };
  let r = {};
  if (parent) {
    // (1.2.0) Location must already read the parent selected; the list is never opened for it.
    try { r = await back(); } catch (e) { return cancel(form, `Mail's "Location" could not be read (${e.message}).`); }
  } else {
    let s0; try { s0 = await state(); } catch (e) { return cancel(form, `Mail's list "Location" could not be read (${e.message}).`); }
    if (s0['pop up buttons'] !== '1') return cancel(form, `Mail's "New Mailbox" does not hold exactly one list "Location" (it holds ${s0['pop up buttons'] || 'none'}).`);
    const opening = mail.beside('ui-click-popup', formArgs(form));
    let s1 = {}; { const until = Date.now() + 5000; for (;;) { try { s1 = await state(); if (s1['list open'] === 'yes') break; } catch { /* looked at again */ } if (Date.now() > until) break; await sleep(200); } }
    if ((await ended(opening)).killed) return halted('click on the list "Location"', CLICK_SECONDS);
    try { s1 = await state(); } catch { /* the last one seen */ }
    if (s1['list open'] !== 'yes') return cancel(form, 'Mail\'s list "Location" did not open.');
    const closeList = () => mail.request('ui-close-popup', formArgs(form), { seconds: 20 }).catch(() => []);
    const heads = async () => {
      const lines = await mail.request('ui-location-items', formArgs(form), { seconds: 20 });
      const items = lines.filter((l) => l.startsWith('item\t')).map((l) => { const f = l.split('\t'); return { k: Number(f[1]), name: f[2] || '' }; });
      return items.filter((x, i) => x.name === accountName && (i === 0 || items[i - 1].name === ''));
    };
    for (let attempt = 1; ; attempt++) {
      let h; try { h = await heads(); } catch (e) { await closeList(); return cancel(form, `Mail's list "Location" could not be read (${e.message}). Nothing was chosen.`); }
      if (h.length !== 1) { await closeList(); return cancel(form, `Mail's list "Location" does not hold exactly one section that begins with the account "${accountName}" (it holds ${h.length}). Nothing was chosen.`); }
      const pick = mail.beside('ui-click-popup-number', [...formArgs(form), String(h[0].k), accountName]);
      { const until = Date.now() + 5000; for (;;) { try { r = await back(); if (r.value === accountName && r['list open'] === 'no') break; } catch { /* looked at again */ } if (Date.now() > until) break; await sleep(200); } }
      const picked = await ended(pick);
      if (picked.killed) return halted(`click on "${accountName}" in the list "Location"`, CLICK_SECONDS);
      if (picked.ok && picked.out !== 'clicked') { await closeList(); return cancel(form, `Mail's list "Location" changed before the click on "${accountName}" (${picked.out}). Nothing was chosen.`); }
      try { r = await back(); } catch (e) { return cancel(form, `Mail's list "Location" could not be read back (${e.message}).`); }
      if (r['list open'] === 'yes' && attempt === 1) { times.again = true; continue; }
      break;
    }
  }
  if (r['list open'] !== 'no') return cancel(form, 'Mail\'s list "Location" did not close.');
  { const wrong = placeWrong(r.value, r.line); if (wrong) return cancel(form, wrong); }

  // 3. The name: set as the value of the one name field, never typed; read back with "OK", Location and the line.
  let n; try { n = pairs(await mail.request('ui-set-name', [...formArgs(form), name], { seconds: 20 })); } catch (e) { return cancel(form, `The name could not be put into Mail's "New Mailbox" (${e.message}).`); }
  if (n['text fields'] !== '1') return cancel(form, `Mail's "New Mailbox" does not hold exactly one name field (it holds ${n['text fields'] || 'none'}).`);
  if (n.name !== name) return cancel(form, `Mail's name field does not read back exactly "${name}".`);
  if (n['OK enabled'] !== 'yes') return cancel(form, '"OK" in Mail\'s "New Mailbox" is not enabled.');
  { const wrong = placeWrong(n.location, n.line); if (wrong) return cancel(form, wrong); }
  // Once more, just before "OK".
  try { r = await back(); } catch (e) { return cancel(form, `Mail's "New Mailbox" could not be read once more before "OK" (${e.message}).`); }
  { const wrong = r['list open'] !== 'no' ? 'Mail\'s list "Location" is open again.' : placeWrong(r.value, r.line); if (wrong) return cancel(form, wrong); }
  if (left() < OK_NEEDS_SECONDS * 1000) return cancel(form, 'the time the Claude app gives one request was running out before "OK" could be pressed.');

  // 4. "OK"; "New Mailbox" must go within 15 seconds (or the time left), and no other window come.
  const ok = await press(form, 'OK', Math.max(1, Math.min(15, Math.floor(left() / 1000) - 2)));
  times.filled = (Date.now() - fillFrom) / 1000;
  if (ok.held) return halted('press on "OK"', CLICK_SECONDS);
  const extra = ok.w ? ok.w.list.length - before : 0;
  if (ok.gone && extra <= 0) return { outcome: 'pressed', log: 'OK pressed, New Mailbox closed', times, looks, text: done.join('\n') };
  // (A window that has just come stands in front, so it has the lowest numbers.)
  const look = ok.w ? ok.w.list.filter((x) => x.newMailbox || x.n <= extra) : [];
  const says = [];
  for (const x of look) {
    try { const t = await mail.request('ui-window-texts', [String(x.n)], { seconds: 20 }); says.push(`  A window of Mail says: ${t.map((l) => l.replace('\t', ': ')).join(' | ').slice(0, 400)}`); } catch { /* not readable */ }
  }
  return { outcome: 'unclear', log: ok.gone ? 'OK pressed; another window came' : 'OK pressed; New Mailbox stayed open', times, looks, text: [...done, ok.gone ? `Mail Files pressed "OK" in Mail's "New Mailbox", and it closed, but another window of Mail came.` : 'Mail Files pressed "OK" in Mail\'s "New Mailbox", and it is STILL OPEN after that.', ...says, 'Nothing more was pressed. Look at Mail: whether the mailbox was made is not known.'].join('\n') };
}

// What the access log keeps of the times, so that the first runs on the real Mail measure them.
export const showTimes = (t) => [t.settled !== undefined ? `the new main window given ${t.settled.toFixed(1)} s` : '', t.came !== undefined ? `"New Mailbox" as ${t.form === 'sheet' ? 'a sheet' : 'a window'} after ${t.came.toFixed(1)} s` : '', t.selected ? 'the parent selected in Mail\'s sidebar and read back' : '', t.again ? 'the account clicked twice in the list "Location" (Mail did not take the first click)' : '', t.filled !== undefined ? `filled in ${t.filled.toFixed(1)} s` : ''].filter(Boolean).join(', ');
