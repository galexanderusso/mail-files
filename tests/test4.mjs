// Suite 4: the acting half. Drafts, read and flag marks, moving, moving to the Trash and creating a mailbox, through
// the real connector, against a stand-in for the Mail application that does to the made-up store what Mail would do
// and notes every request. The permission window is a stand-in too, answered as each test says.
// What this suite proves is the connector's side: what it asks of Mail, in what order, how it is held back, and
// what it reports. How the real Mail answers those requests is proven only on a Mac, with someone at it.
import fs from 'node:fs';
import path from 'node:path';
import { BUNDLE, freshStore, start, judge, numbers, sha, sleep, part, addPlain } from './lib/env.mjs';

const { ok, done } = judge('test4');
const made = freshStore('t4');
const F = new Map(made.facts.messages.map((m) => [m.id, m]));
const A = made.facts.accounts.A; const B = made.facts.accounts.B;
let s = await start(made);
const si = made.standIns;
const call = (...x) => s.call(...x);
const tokenOf = (t) => (/confirm_token "([0-9a-f]+)"/.exec(String(t)) || [])[1] || '';
const go = async (tool, args) => call(tool, { ...args, confirm_token: tokenOf(await call(tool, args)) });
const asked = () => si.calls().filter((c) => c.script !== 'probe').map((c) => c.script);
const one = async (args) => numbers(await call('mail_search', { limit: 200, ...args })).sort((x, y) => x - y).join();
const total = async () => Number((/(\d+) messages in the index/.exec(await call('mail_connector_status')) || [0, 0])[1]);

console.log('A. Switched off until the self-check with Mail has passed');
{
  const tries = [['mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 'x', body: 'y' }], ['mail_create_draft', { kind: 'reply', message: 101, body: 'y' }], ['mail_set_status', { ids: [101], read: true }], ['mail_move_messages', { ids: [101], archive: true }], ['mail_delete_messages', { ids: [101] }], ['mail_create_mailbox', { account: 'Alder Works', name: 'New' }]];
  const r = []; for (const [n, a] of tries) r.push(await call(n, a));
  ok(r.every((t) => t.isError && /switched off: the self-check with Mail has not passed on this Mac/.test(t) && /with_mail set to true/.test(t)) && si.calls().length === 0, 'freshly installed: every draft and change is refused, with the way to switch them on, and Mail is asked nothing', r.find((t) => !/switched off/.test(t)));
  const plain = await call('mail_preflight');
  ok(/^RESULT: PASSED\. (\d+) of \1 checks passed/m.test(plain) && /Drafts and changes are still switched OFF\. To switch them on, run this self-check again with with_mail set to true/.test(plain) && /the Mail application was not contacted/.test(plain) && si.calls().length === 0, 'the self-check without Mail passes for reading, leaves drafts and changes off, and does not contact Mail', plain.split('\n').slice(1, 4).join(' / '));
  ok((await call('mail_set_status', { ids: [101], read: true })).isError && /switched OFF: the self-check with Mail has not passed/.test(await call('mail_connector_status')), 'still refused after it; the status says they are off');
  si.mail({ running: false });
  const closed = await call('mail_preflight', { with_mail: true });
  ok(/^RESULT: PASSED FOR READING, NOT PASSED FOR MAIL\./m.test(closed) && /FAIL {2}Mail is open, and answers a small question within a few seconds\n {8}stopped with: Mail is not open/.test(closed) && /Drafts and changes stay switched OFF/.test(closed) && si.calls().length === 0, 'with Mail closed the Mail part fails, reading stays passed, and Mail is not started', closed.split('\n').slice(1, 4).join(' / '));
  { // (seen in the tests on real mail: the log called such a run "passed: 74 of 75 checks")
    const line = String(await call('mail_access_log', { lines: 3 })).split('\n').filter((l) => /\| CHECK +\| with Mail \|/.test(l)).pop() || '';
    ok(/\| CHECK +\| with Mail \| passed for reading, NOT passed for Mail: \d+ of \d+ checks; drafts and changes off$/.test(line), 'the access log says of such a run that it passed for reading and did NOT pass for Mail', line);
  }
  si.mail({ running: true, mode: 'denied' });
  const denied = await call('mail_preflight', { with_mail: true });
  ok(/macOS has not allowed Claude to control Mail\. Allow it in System Settings, Privacy & Security, Automation/.test(denied) && /NOT PASSED FOR MAIL/.test(denied), 'when macOS has not allowed Claude to control Mail, the report says where to allow it');
  si.mail({ mode: 'ok', accounts: [[A, 'Alder Works', true, 'x'], [B, 'Personal', false, 'y'], [made.facts.accounts.C, 'Old ERP', true, 'z']] }); si.forget();
  const differ = await call('mail_preflight', { with_mail: true });
  ok(/FAIL {2}Mail and the connector agree on which accounts are switched on\n {8}Old ERP: Mail says it is switched on, the connector leaves it out; Personal: Mail says it is switched off, the connector covers it|FAIL {2}Mail and the connector agree[^\n]*\n {8}Personal: Mail says it is switched off, the connector covers it; Old ERP: Mail says it is switched on/.test(differ) && /NOT PASSED FOR MAIL/.test(differ), 'when Mail and the connector disagree on which accounts are switched on, the check fails and names them', differ.split('\n').filter((l) => /agree|Mail says/.test(l)).join(' / '));
  si.mail({ accounts: [[A, 'Alder Works', true, 'x'], [B, 'Personal', true, 'y'], [made.facts.accounts.C, 'Old ERP', false, 'z']] }); si.forget();
  const good = await call('mail_preflight', { with_mail: true });
  ok(/^RESULT: PASSED\. (\d+) of \1 checks passed/m.test(good) && /Drafts and changes are now switched ON for: Alder Works, Personal\./.test(good) && /Mail was only asked questions/.test(good), 'with Mail open and in agreement the check passes and switches drafts and changes on, for the accounts checked', good.split('\n').slice(1, 4).join(' / '));
  const scripts = [...new Set(si.calls().map((c) => c.script))].sort().join();
  ok(scripts === 'accounts,check-message,mailbox-listed,probe' && si.calls().length <= 12, `the self-check asked Mail only questions, and few of them (1.1.2: with one question for each account, which of its mailboxes Mail shows) (${si.calls().length}: ${scripts})`);
  const tried = si.calls().filter((c) => c.script === 'check-message').map((c) => `${c.args[0] === A ? 'A' : 'B'}/${c.args[1]}`).sort().join(' ');
  ok(tried === 'A/Archive A/Clients/Açaí Projekt A/INBOX A/Sent Messages B/INBOX B/Sent Items', 'in each account it tried a message from the inbox, from sent mail, from the archive and from a mailbox of the user\'s own (finding 2)', tried);
  // Finding 13, from the tests on real mail: Mail on macOS 27.2 answers how many accounts it has and refuses to
  // say how much background work it has under way ("AppleEvent handler failed", -10000). In rc.5 that failed the
  // small opening question as a whole, and with it everything that goes through Mail.
  si.mail({ backgroundRefused: true }); si.forget();
  const good13 = await call('mail_preflight', { with_mail: true });
  ok(/^RESULT: PASSED\. (\d+) of \1 checks passed/m.test(good13) && /Drafts and changes are now switched ON for: Alder Works, Personal\./.test(good13), 'a Mail that does not say how much background work it has (as Mail on macOS 27.2 does): the self-check with Mail passes all the same (finding 13)', (good13.match(/^FAIL[^\n]*\n[^\n]*/m) || [good13.split('\n')[1]])[0]);
  ok(/Mail: open and answering; it knows 3 account\(s\); it does not say how much background work it has under way \(Mail on this version of macOS does not answer that question\)/.test(good13), '... and the report says that Mail did not give that number', (good13.match(/^ *Mail: open[^\n]*/m) || [''])[0]);
  ok(si.calls().filter((c) => c.script === 'probe').length === 1, '... with one small opening question, as before: nothing more is asked of Mail because of it');
  si.mail({ backgroundRefused: false }); si.forget();
  si.mail({ numbers: { 6403: 6366 } }); si.forget(); // in this "Mail" the number of the newest message in the inbox of Alder Works belongs to another message
  const oneOff = await call('mail_preflight', { with_mail: true });
  ok(/Drafts and changes are now switched ON for: Personal\./.test(oneOff) && /NOT available for Alder Works: /.test(oneOff) && /NOT available for Alder Works: in INBOX, Mail keeps another message under the number the connector has/.test(oneOff), 'one sample of an account that does not match is enough to keep drafts and changes off for that account; the other account is not affected', oneOff.split('\n').filter((l) => /Drafts and changes|NOT available/.test(l)).join(' / '));
  ok((await call('mail_set_status', { ids: [301], read: true })).isError && /not available for the account "Alder Works"/.test(await call('mail_set_status', { ids: [301], read: true })), '... and a change in that account is then refused');
  si.mail({ numbers: {} }); si.forget();
  ok(/switched ON for: Alder Works, Personal\./.test(await call('mail_preflight', { with_mail: true })), 'with the numbers in agreement again, both accounts are on');
  ok(/switched ON since the self-check with Mail of .*, for: Alder Works, Personal/.test(await call('mail_connector_status')), 'the status shows for which accounts they are on');
  const again = await call('mail_preflight');
  ok(/Drafts and changes stay switched on, as the earlier self-check with Mail left them/.test(again), 'a later self-check without Mail keeps them on');
  const mark = path.join(made.data, 'preflight-passed.json'); const m = JSON.parse(fs.readFileSync(mark, 'utf8'));
  fs.writeFileSync(mark, JSON.stringify({ ...m, system: '99.0.0' })); const afterOs = await call('mail_set_status', { ids: [101], read: true });
  fs.writeFileSync(mark, JSON.stringify({ ...m, version: '0.0.1' })); const afterUpdate = await call('mail_set_status', { ids: [101], read: true });
  ok(afterOs.isError && /or macOS has been updated since/.test(afterOs) && afterUpdate.isError, 'after an update of macOS, or of the connector, they are off again until the self-check has passed anew');
  fs.writeFileSync(mark, JSON.stringify(m));
  si.forget();
}

console.log('B. Drafts');
{
  fs.writeFileSync(path.join(made.home, 'Downloads', 'Orçamento final.pdf'), 'PDF-BYTES-OF-THE-QUOTE');
  fs.writeFileSync(path.join(made.home, 'Desktop', '見積書.xlsx'), 'XLSX-BYTES');
  const before = await total();
  const t = await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: ['Marta Lindqvist <marta@lindqvist-law.example>', 'jonas.aberg@lindqvist-law.example'], cc: 'p.raman@harbour-legal.example', subject: 'Reunião de março: ordem do dia', body: 'Dear Marta,\n\nPlease find the agenda attached.\nAté breve.', attachments: ['Orçamento final.pdf', 'Desktop/見積書.xlsx'] });
  const id = Number((/as message #(\d+)/.exec(t) || [])[1]);
  ok(/^New draft created in Mail on the account "Alder Works" and left in Drafts\. It has NOT been sent: the connector cannot send\./.test(t) && id > 0, 'a new draft: created, left in Drafts, and the reply says plainly that it was not sent', t);
  // Finding 14 of the tests on real mail: the two scripts for drafts used "kind" and "rest" as names of their own.
  // AppleScript takes both for properties, so the real Mail was asked to set a "kind" on the new message and refused.
  // The stand-in refuses such a script with the words seen on a real Mac.
  ok(!/Can.t set \w+ of outgoing message/.test(t) && ['draft-new', 'draft-reply'].every((n) => !/^\s*(?:.*\bthen )?set (kind|rest) to\b/m.test(fs.readFileSync(path.join(BUNDLE, 'server', 'mailapp', `${n}.applescript`), 'utf8'))), 'a draft with recipients is made by a "Mail" that, like the real one, takes "kind" and "rest" for words of its own: the scripts for drafts use neither as a name', String(t).slice(0, 200));
  const c = si.calls().filter((x) => x.script === 'draft-new')[0];
  ok(asked().join() === 'draft-new' && c.args[0] === A && c.args[4] === 'Tahoma' && c.args[5] === '15', 'it was one request to Mail, on the account named, with the typeface Tahoma in size 15 (rc.5, part I: the standard for drafts)');
  { const d = (await s.client.listTools()).tools.find((x) => x.name === 'mail_create_draft').description; const readme = fs.readFileSync(path.join(BUNDLE, 'README.md'), 'utf8'); ok(/Tahoma,? (in )?size 15|Tahoma 15/.test(d) && /Tahoma 15/.test(readme) && /Typeface: Tahoma 15\./.test(t), 'the description of the tool, the README and the reply name Tahoma 15'); }
  const m = await call('mail_read_message', { id });
  ok(/Mailbox: draft \| Alder Works\/Drafts/.test(m) && /To: Marta Lindqvist <marta@lindqvist-law\.example>, jonas\.aberg@lindqvist-law\.example\nCc: p\.raman@harbour-legal\.example/.test(m) && /^#\d+ {2}Reunião de março: ordem do dia$/m.test(m), 'the draft is in Drafts of that account, with its subject (accents kept) and its recipients', m);
  ok(/----- text of message #\d+ \[[a-z0-9]{5}\] -----\nDear Marta,\n\nPlease find the agenda attached\.\nAté breve\.\n----- end of text \[[a-z0-9]{5}\] -----$/.test(m), 'its text is the text given and nothing more: no signature block was added');
  await call('mail_save_attachments', { ids: [id], to: 'Documents', new_folder: 'from draft' });
  const back = path.join(made.home, 'Documents', 'from draft');
  ok(fs.readdirSync(back).map((n) => n.normalize('NFC')).sort().join() === 'Orçamento final.pdf,見積書.xlsx' && fs.readFileSync(path.join(back, 'Orçamento final.pdf'), 'utf8') === 'PDF-BYTES-OF-THE-QUOTE', 'both files are attached, under their names with accents and Japanese, unchanged');
  ok(await total() === before + 1 && await one({ direction: 'sent' }) === '102,202', 'one message more in the index, in Drafts; nothing new in any Sent mailbox');
  si.forget();

  const r = await call('mail_create_draft', { kind: 'reply', message: 1204, body: 'Thank you, Marta. Clause 4 is fine now.' });
  const rid = Number((/as message #(\d+)/.exec(r) || [])[1]); const rc = si.calls().filter((x) => x.script === 'draft-reply')[0];
  ok(/^Reply draft created in Mail on the account "Alder Works"/.test(r) && /In reply to: #1204/.test(r) && [rc.args[0], rc.args[1], rc.args[2], rc.args[6]].join('|') === `${A}|INBOX|1204|one`, 'a reply: Mail is asked to reply to that very message (so that it stays in its thread), to the sender only', r);
  const rm = await call('mail_read_message', { id: rid });
  ok(/^#\d+ {2}Re: Draft settlement terms$/m.test(rm) && /To: marta@lindqvist-law\.example/.test(rm) && /----- text of message #\d+ \[[a-z0-9]{5}\] -----\nThank you, Marta\. Clause 4 is fine now\.\n\nOn Tuesday, 3 March 2026, 08:05 UTC, Marta Lindqvist wrote:\n\n> Revised draft attached\. HERON-CHARLIE\.\n----- end of text \[[a-z0-9]{5}\] -----$/.test(rm), 'the reply keeps the original, quoted below the text, with who wrote it and when', rm);
  si.forget();
  const ra = await call('mail_create_draft', { kind: 'reply_all', message: 102, body: 'One more point.', cc: 'clerks@uk.harbour-legal.example' });
  const rac = si.calls().filter((x) => x.script === 'draft-reply')[0];
  ok(rac.args[6] === 'all' && rac.args.includes('cc:clerks@uk.harbour-legal.example') && /Reply-to-all draft/.test(ra) && /> > Please find our first draft/.test(fs.readFileSync(rac.args[7], 'utf8')), 'reply to all, with a further recipient; text already quoted in the original is quoted one level deeper');
  si.forget();

  const f = await call('mail_create_draft', { kind: 'forward', message: 15021, to: 'p.raman@harbour-legal.example', body: 'Priya, for your file.' });
  const fid = Number((/as message #(\d+)/.exec(f) || [])[1]);
  // (1.5.0) The replies made just before lie in Drafts beside it, so the first lines name them; the forward itself is not among them.
  ok(/^\d+ OTHER DRAFTS ARE IN DRAFTS FOR THE SAME CONVERSATION OR THE SAME SUBJECT, /.test(f) && /\(a reply\) R[Ee]: Draft settlement terms/.test(f) && /\n\nForward draft created/.test(f) && f.split('\n\nForward draft created')[0].includes(`#${rid} `) && !f.split('\n\nForward draft created')[0].includes(`#${fid} `) && /Subject: Fwd: RE: Draft settlement terms/.test(f) && /Attached: Relatório ação\.pdf \(9\.1 KB, from the original\)/.test(f) && !/logo\.png/.test(f), 'a forward: subject with Fwd, the original attachment attached, the logo inside the message left out; the replies to the same letter in Drafts named first, each called a reply (point 3 of the check of rc.1)', f);
  const fm = await call('mail_read_message', { id: fid });
  ok(/Priya, for your file\.\n\nBegin forwarded message:\n\nFrom: Jonas Åberg <jonas\.aberg@lindqvist-law\.example>\nSubject: RE: Draft settlement terms\nDate: Wednesday, 4 March 2026, 16:22 UTC\nTo: G Tester <g\.tester@alderworks\.example>\nCc: Marta Lindqvist <marta@lindqvist-law\.example>\n\nTwo documents attached, stored apart by Mail\. HERON-DELTA\.\n----- end of text \[[a-z0-9]{5}\] -----$/.test(fm), 'the forward carries the header block and the text of the original', fm);
  await call('mail_save_attachments', { ids: [fid], to: 'Documents', new_folder: 'from forward' });
  ok(sha(fs.readFileSync(path.join(made.home, 'Documents', 'from forward', fs.readdirSync(path.join(made.home, 'Documents', 'from forward'))[0]))) === F.get(15021).attachments[0].sha, 'the forwarded attachment is byte for byte the original one (which Mail stores apart from its message)');
  const f2 = await call('mail_create_draft', { kind: 'forward', message: 402, to: 'a@b.example', body: 'x' });
  ok(/Attached: present\.pdf/.test(f2) && /NOT attached, because not on this Mac: absent\.pdf/.test(f2), 'forwarding a message with an attachment that is not on this Mac: the others are attached and the missing one is named');
  const f3 = await call('mail_create_draft', { kind: 'forward', message: 1204, to: 'a@b.example', body: 'x', original_attachments: false, account: 'Personal' });
  ok(/on the account "Personal"/.test(f3) && !/Attached:/.test(f3), 'a forward from another account, without the attachments, when asked');
  ok(asked().every((x) => x === 'draft-new' || x === 'draft-reply' || x === 'fetch-message'), 'for all these drafts Mail was asked for nothing but drafts (and, since 1.1.0, to bring down an original that is not on this Mac)');
  si.forget();

  const bad = [[{ kind: 'new', account: 'Alder Works', subject: 's', body: 'b' }, /needs at least one recipient/], [{ kind: 'new', to: 'a@b.example', subject: 's', body: 'b' }, /Name the account to write from/], [{ kind: 'new', account: 'Alder Works', to: 'a@b.example', body: 'b' }, /needs a subject/], [{ kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: '  ' }, /has no text/],
    [{ kind: 'new', account: 'Alder Works', to: 'Marta', subject: 's', body: 'b' }, /"Marta" \(to\) is not an e-mail address/], [{ kind: 'new', account: 'Nowhere', to: 'a@b.example', subject: 's', body: 'b' }, /No account named "Nowhere"/], [{ kind: 'new', account: 'Old ERP', to: 'a@b.example', subject: 's', body: 'b' }, /switched off in Mail/],
    [{ kind: 'reply', body: 'b' }, /Give the number of the message to reply to/], [{ kind: 'reply', message: 401, body: 'b' }, /NOT ON THIS MAC/], [{ kind: 'reply', message: 702, body: 'b' }, /switched off in Mail/], [{ kind: 'forward', message: 101, body: 'b' }, /A forward needs at least one recipient/],
    [{ kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: 'b', attachments: ['Tresors/Vault/Closed to Mail Files/x.pdf'] }, /a folder of Tresorit that is closed to Mail Files/], [{ kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: 'b', attachments: ['missing.pdf'] }, /there is no such file in Downloads/],
    [{ kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: 'b', attachments: [path.join(made.vdir, 'MailData', 'Envelope Index')] }, /Mail's own folder/], [{ kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: 'b', attachments: ['Library/Preferences'] }, /Library folder/], [{ kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 's', body: 'b', attachments: ['~/Documents'] }, /a folder, not a file/]];
  fs.writeFileSync(path.join(made.home, 'Tresors', 'Vault', 'Closed to Mail Files', 'x.pdf'), 'x');
  const out = []; for (const [args, rx] of bad) { const x = await call('mail_create_draft', args); out.push(x.isError && rx.test(x) ? '' : `${JSON.stringify(args).slice(0, 80)} -> ${String(x).slice(0, 120)}`); }
  ok(out.every((x) => !x) && si.calls().every((c) => c.script === 'fetch-message') && si.calls().length <= 1, `${bad.length} drafts that must not be made (no recipient, no account, no text, a name instead of an address, a switched-off account, a message not on this Mac, a file in a folder of Tresorit that is closed, in the Library, in Mail's folder, or missing) are each refused with the reason, and Mail is asked nothing (since 1.1.0: but to bring down the message that is not on this Mac, which this stand-in refuses)`, out.filter(Boolean).join(' || '));
}


console.log('B2. What Mail had saved of a draft when the connector looked (finding 15 of the tests on real mail, rc.8)');
{
  const draft = (extra = {}) => call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: ['Marta Lindqvist <marta@lindqvist-law.example>', 'jonas.aberg@lindqvist-law.example'], cc: 'p.raman@harbour-legal.example', subject: `Looked at ${Math.random().toString(36).slice(2, 8)}`, body: 'Dear Marta,\n\nThe first line of the letter: HERONLINE.\nSecond line.', attachments: ['Orçamento final.pdf'], ...extra });
  const part = (t) => { const all = String(t); const at = all.indexOf('What Mail had saved'); return at < 0 ? '' : all.slice(at); };
  // A draft kept as it was handed over.
  si.mail({ quotedDrafts: false, draftDrops: '', draftLate: false }); si.forget();
  const plain = await draft(); const p1 = part(plain);
  ok(/^What Mail had saved when the connector looked/m.test(plain) && /Recipients: all 3 there/.test(p1) && /Attached files: all there \(1\)/.test(p1) && /Text: there/.test(p1) && /Form: ordinary text/.test(p1) && !/QUOTED/.test(plain) && si.calls().filter((c) => c.script !== 'probe').length === 1,
    'after saving, the connector reads its own draft back and says what Mail had saved: recipients, files, text, and the form of the text; nothing more is asked of Mail for it', p1 || String(plain).slice(0, 300));
  // The real Mail keeps the text in its "quoted" form (and sends it so).
  si.mail({ quotedDrafts: true }); si.forget();
  const quoted = await draft(); const p2 = part(quoted);
  ok(/Recipients: all 3 there/.test(p2) && /Text: there/.test(p2) && /Form: IN MAIL'S "QUOTED" FORM/.test(p2) && /every line begins with ">"/.test(quoted) && /paste the text into a new message in Mail/.test(quoted) && /^New draft created in Mail/.test(quoted) && /It has NOT been sent/.test(quoted),
    'a draft that Mail keeps in its "quoted" form: the reply says so in plain words, what it means for the reader of the letter, and what to do for a letter that must arrive clean', p2 || String(quoted).slice(0, 300));
  ok(/First line: the text begins on it\./.test(p1) && /First line: EMPTY\. Mail puts an empty line above the text it was handed/.test(p2) && /Delete it in Mail before the draft is sent\./.test(p2),
    '(1.1.0) the read-back says whether the draft begins with an empty line, as Mail\'s "quoted" form makes it, and to delete it before sending (the note of 30 November 2026)', `${(p1.match(/^.*First line.*$/m) || [''])[0]} / ${(p2.match(/^.*First line.*$/m) || [''])[0]}`);
  const rp = await call('mail_create_draft', { kind: 'reply', message: 102, body: 'A reply: EGRETLINE.' }); const p2r = part(rp);
  ok(/Text: there/.test(p2r) && /Form: IN MAIL'S "QUOTED" FORM/.test(p2r), 'the same for a reply', p2r || String(rp).slice(0, 300));
  // The quieter fault: Mail saves a draft without something it was handed, and reports no error.
  si.mail({ quotedDrafts: false, draftDrops: 'recipient,file' }); const d1 = await draft(); const p3 = part(d1);
  si.mail({ draftDrops: 'text', quotedDrafts: true }); const d2 = await draft(); const p4 = part(d2);
  ok(/Recipients: NOT ALL THERE\. Missing: jonas\.aberg@lindqvist-law\.example\./.test(p3) && /Attached files: NOT ALL THERE\. Missing: Orçamento final\.pdf/.test(p3) && /Text: there/.test(p3) && /^LOOK AT THIS DRAFT IN MAIL BEFORE IT IS USED/m.test(d1)
    && /Text: NOT THERE/.test(p4) && /Recipients: all 3 there/.test(p4) && /^LOOK AT THIS DRAFT IN MAIL BEFORE IT IS USED/m.test(d2),
    'when Mail has saved a draft without a recipient, a file or the text it was handed, the reply says which, at its head and in the list', `${p3}\n${p4}`);
  // (1.1.0) What Mail lost on 30 November 2026: files of drafts saved at once, before Mail had taken them in.
  si.mail({ draftDrops: '', quotedDrafts: false, draftDropsUnlessWaited: true }); si.forget();
  const w1 = await draft(); const pw = part(w1);
  ok(/Attached files: all there \(1\)/.test(pw) && /Recipients: all 3 there/.test(pw) && !/LOOK AT THIS DRAFT/.test(w1) && !si.calls().some((c) => c.script === 'draft-add'),
    'the scripts for drafts wait for Mail to take in every file and recipient before the draft is saved: a Mail that loses what is saved at once loses nothing', pw || String(w1).slice(0, 300));
  si.mail({ draftDropsUnlessWaited: false }); si.forget();
  // A draft that is not in Mail's index yet.
  si.mail({ draftDrops: '', quotedDrafts: false, draftLate: true }); const d3 = await draft();
  ok(/could not look at the draft/.test(d3) && !/^What Mail had saved/m.test(d3) && /Look at it in Mail/.test(d3), 'when the draft is not in Mail\'s index yet, the reply says that the connector could not look at it, and claims nothing', String(d3).split('\n').slice(-3).join(' / '));
  si.mail({ draftLate: false, quotedDrafts: false, draftDrops: '' }); si.forget();
  // No promise the connector cannot keep: wherever a draft is said to be set in Tahoma 15, the sentence about Mail's
  // "quoted" form stands beside it (a point of the check).
  { const d = (await s.client.listTools()).tools.find((x) => x.name === 'mail_create_draft').description; const ins = s.client.getInstructions(); const readme = fs.readFileSync(path.join(BUNDLE, 'README.md'), 'utf8');
    const near = (text) => /Tahoma 15[^\n]{0,400}"quoted" form/.test(text.replace(/\n(?!\n)/g, ' '));
    ok(near(d) && /reads the draft back/.test(d) && /"quoted" form/.test(ins) && /mail_create_draft says/.test(ins) && near(readme) && /paste the text into a new message/.test(readme.replace(/\s+/g, ' ')),
      'the description of the tool, the instructions and the README say, beside "Tahoma 15", that Mail keeps such text in its "quoted" form, and that the reply says so for each draft', `${near(d)} ${/"quoted" form/.test(ins)} ${near(readme)}`); }
  const log = String(await call('mail_access_log', { lines: 30 }));
  ok(/\| DRAFT +\| Looked at \w+ \| new draft on Alder Works[^\n]*; as Mail had saved it: recipients 2 of 3, files 0 of 1, text there, ordinary text/.test(log) && /as Mail had saved it: recipients 3 of 3, files 1 of 1, text there, in Mail's quoted form/.test(log) && !/HERONLINE/.test(log),
    'the access log holds what the connector found of each draft, and never its text', (log.match(/^.*as Mail had saved it.*$/gm) || []).slice(0, 3).join(' / '));
}


console.log('B3. Attaching a file from Tresorit to a draft (rc.8, revision 3 of the brief)');
{
  // Before, a file inside Tresorit was refused as an attachment: it had to be copied out first, which left a copy
  // outside Tresorit. Now a file inside a tresor can be named exactly and attached, with guards.
  const T = path.join(made.home, 'Tresors'); const vault = path.join(T, 'Vault'); const w = (p, bytes) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, bytes); return p; };
  const offer = w(path.join(vault, 'Offers', 'Offer 12 - Açaí.pdf'), Buffer.from('%PDF-1.4 the offer OFFERBYTES'));
  w(path.join(vault, 'Offers', 'Terms.docx'), Buffer.from('terms')); w(path.join(T, 'Second Tresor', 'Price list.xlsx'), Buffer.from('prices'));
  w(path.join(vault, 'Patents', 'IP_quarantine 2026', 'claims.pdf'), 'x'); w(path.join(vault, 'a', 'b', 'my ip_QUARANTINE notes', 'deep', 'draft.pdf'), 'x'); w(path.join(T, 'loose.pdf'), 'x'); w(path.join(vault, 'Offers', '.hidden.pdf'), 'x');
  w(path.join(T, 'Second Tresor', 'Keys', 'key.txt'), 'x'); w(path.join(made.home, 'Library', 'CloudStorage', 'Tresorit-made-up', 'Vault', 'view.pdf'), 'x'); w(path.join(made.home, 'Documents', 'outside.pdf'), 'x');
  fs.symlinkSync(path.join(made.home, 'Documents', 'outside.pdf'), path.join(vault, 'Offers', 'link out.pdf')); fs.symlinkSync(path.join(vault, 'Patents', 'IP_quarantine 2026', 'claims.pdf'), path.join(vault, 'Offers', 'link to claims.pdf'));
  const before = { bytes: fs.readFileSync(offer), stat: fs.statSync(offer) }; const treeOf = () => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(`${path.relative(T, p)}:${fs.lstatSync(p).size}:${Math.round(fs.lstatSync(p).mtimeMs)}`); } }; walk(T); return out.sort().join('\n'); };
  const tree = treeOf();
  const base = { kind: 'new', account: 'Alder Works', to: 'a@b.example', body: 'Please find the offer attached.' };
  si.mail({ quotedDrafts: false, draftDrops: '', draftLate: false }); si.forget();
  const t = String(await call('mail_create_draft', { ...base, subject: 'With files from Tresorit', attachments: ['Vault/Offers/Offer 12 - Açaí.pdf', path.join(vault, 'Offers', 'Terms.docx'), 'Tresorit: Second Tresor/Price list.xlsx'] }));
  const sent = si.calls().filter((c) => c.script === 'draft-new')[0]; const handed = sent ? sent.args.filter((x) => String(x).startsWith('file:')).map((x) => String(x).slice(5).normalize('NFC')) : [];
  ok(/^New draft created in Mail/.test(t) && /From Tresorit \(3 files\)\. Before the draft is sent, see that each is the file that is meant:\n {2}Vault\/Offers\/Offer 12 - Açaí\.pdf {2}\(\d+ bytes\)\n {2}Vault\/Offers\/Terms\.docx {2}\(5 bytes\)\n {2}Second Tresor\/Price list\.xlsx {2}\(6 bytes\)/.test(t.normalize('NFC')) && /Attached files: all there \(3\)/.test(t)
    && handed.length === 3 && handed[0].endsWith('/Tresors/Vault/Offers/Offer 12 - Açaí.pdf') && handed[2].endsWith('/Tresors/Second Tresor/Price list.xlsx'),
    'a draft with files from a tresor: named as Tresorit Files gives it, as a full path and as "Tresorit: ..."; Mail is handed the files where they lie; the reply lists each with its place inside Tresorit and its size, and the check of the draft counts them', t.slice(0, 500));
  const after = fs.statSync(offer);
  ok(fs.readFileSync(offer).equals(before.bytes) && after.mtimeMs === before.stat.mtimeMs && after.birthtimeMs === before.stat.birthtimeMs && after.size === before.stat.size && after.ino === before.stat.ino && treeOf() === tree, 'the file in the tresor is byte for byte as before, with its dates unchanged, and nothing else in Tresorit was touched');
  const log = String(await call('mail_access_log', { lines: 12 }));
  ok((log.match(/\| ATTACH +\| With files from Tresorit \| from Tresorit: /g) || []).length === 3 && /ATTACH +\| With files from Tresorit \| from Tresorit: Vault\/Offers\/Terms\.docx \(5 bytes\), to the new draft on Alder Works/.test(log), 'the access log holds one ATTACH line for each file, with its place inside Tresorit', (log.match(/^.*ATTACH.*$/gm) || []).join(' / ').slice(0, 300));
  si.forget();
  const refused = [['Tresors/Vault/Closed to Mail Files/x.pdf', /a folder of Tresorit that is closed to Mail Files/], ['Second Tresor/Keys/key.txt', /closed to Mail Files/],
    ['Vault/Patents/IP_quarantine 2026/claims.pdf', /a folder with "IP_quarantine" in its name\. Such folders hold patent material before filing[^.]*\. If you do mean to send this file, attach it by hand in Mail/], ['Vault/a/b/my ip_QUARANTINE notes/deep/draft.pdf', /"my ip_QUARANTINE notes", a folder with "IP_quarantine" in its name/], ['Vault/Offers/link to claims.pdf', /"IP_quarantine" in its name/],
    ['Tresors/loose.pdf', /at the top level of Tresorit, beside the tresors, and not inside a tresor/], ['Library/CloudStorage/Tresorit-made-up/Vault/view.pdf', /other view of Tresorit, under Library\/CloudStorage/], ['Vault/Offers', /it is a folder, not a file/], ['Vault/Offers/.hidden.pdf', /it is hidden/],
    ['Vault/Offers/link out.pdf', /a link on the way leads out of Tresorit/], ['Tresors/Vault/Offers/../../../Documents/outside.pdf', /uses "\.\." to step out/], ['Vault/Offers/No such file.pdf', /there is no such file in Tresorit\. The connector does not search Tresorit/]];
  const wrong = []; const sentences = new Set();
  for (const [file, rx] of refused) { const x = String(await call('mail_create_draft', { ...base, subject: 'Must not be made', attachments: [file] })); const line = (/cannot be attached: (.*)$/m.exec(x) || ['', ''])[1]; sentences.add(line.replace(/"[^"]*"/g, '').slice(0, 60)); if (!/^Error/.test(x) && !x.isError || !rx.test(x)) wrong.push(`${file}: ${x.slice(0, 140)}`); }
  ok(wrong.length === 0 && sentences.size >= 9 && si.calls().filter((c) => c.script !== 'probe').length === 0 && treeOf() === tree,
    'refused, each with its own plain sentence, and no draft is made: a closed folder, a folder with "IP_quarantine" in its name at any depth (also through a link), the top level of Tresorit, the view under Library/CloudStorage, a folder, a hidden file, a link out of the tresor, a path with "..", a file that is not there', wrong.join(' | ') || `${sentences.size} sentences`);
  { // The protection must not hang on one character (found on rc.8): "IP Quarantine", "IP-quarantine" and
    // "IPquarantine" were attached. Now: the letters "ip", any run of blanks, underscores, hyphens or dots, or none,
    // then "quarantine", whatever the capitals. And the status says how many such folders it sees in Tresorit.
    const spellings = ['IP Quarantine', 'IP-quarantine', 'IPquarantine', 'ip . quarantine', '07 Ip__Quarantine old'];
    for (const n of spellings) w(path.join(vault, 'Spelled', n, 'claims.pdf'), 'x');
    w(path.join(vault, 'Closed to Mail Files', 'IP_quarantine in a closed folder', 'claims.pdf'), 'x'); w(path.join(vault, 'Spelled', 'Shipping quarantine rules', 'ok.pdf'), 'x');
    const r = []; for (const n of spellings) r.push(await call('mail_create_draft', { ...base, subject: 'Spelling', attachments: [`Vault/Spelled/${n}/claims.pdf`] }));
    ok(r.every((t) => t.isError && /a folder with "IP_quarantine" in its name/.test(t)), 'a quarantine folder spelled with a blank, a hyphen, dots, two underscores or nothing between the two words: nothing is attached from it', r.map((t, i) => `${spellings[i]}: ${t.isError ? 'refused' : 'ATTACHED'}`).join(', '));
    const stQ = (String(await call('mail_connector_status')).match(/^ {2}Tresorit, folders with "IP_quarantine" in their name.*$/m) || [''])[0];
    ok(/: 7 seen \(/.test(stQ) && /Vault\/Patents\/IP_quarantine 2026/.test(stQ) && /Vault\/Spelled\/IPquarantine/.test(stQ) && !/closed folder/.test(stQ) && /from which nothing is ever attached/.test(stQ),
      'the status says how many such folders it sees in Tresorit and names them, without looking into a folder that is closed to it', stQ);
    { // Seen on a real Tresorit folder (the round on rc.9): "Not all of Tresorit was looked through (5,614 folders
      // were)", and not which limit had ended the count: the number of folders, the depth or the time.
      let deep = path.join(vault, 'Deep'); for (let i = 1; i <= 11; i++) deep = path.join(deep, `level ${i}`);
      w(path.join(deep, 'x.pdf'), 'x');
      const stD = (String(await call('mail_connector_status')).match(/^.*from which nothing is ever attached.*$/m) || [''])[0];
      ok(/Not all of Tresorit was looked through \(\d+ folders were\): folders more than 10 levels deep were not gone into; the guard itself looks at the path of each file named and misses none$/.test(stD),
        'when the count of such folders does not cover all of Tresorit, the status says which limit ended it: here the depth', stD.slice(-260));
      const { makePlaces } = await part('lib/places.js');
      const pl = makePlaces({ home: made.home, dataDir: made.data, mailFolder: made.mailFolder, closed: ['Vault/Closed to Mail Files', 'Second Tresor/Keys'] });
      const few = pl.quarantineFolders({ most: 3, depth: 40 }); const noTime = pl.quarantineFolders({ ms: -1000, depth: 40 }); const all = pl.quarantineFolders({ depth: 40 });
      const home2 = path.join(path.dirname(made.home), 'home2'); for (const c of ['a', 'b']) w(path.join(home2, 'Tresors', 'T', `${c}1`, `${c}2`, `${c}3`, 'x.pdf'), 'x');
      const two = makePlaces({ home: home2, dataDir: made.data, mailFolder: made.mailFolder }).quarantineFolders({ most: 3, depth: 2 });
      ok(few.complete === false && few.why === 'the count stopped at its limit of 3 folders' && noTime.complete === false && /^the count stopped at its limit of time \(/.test(String(noTime.why)) && all.complete === true && all.why === '' && all.found.length > 0 && all.looked > 3,
        '... the number of folders and the time are named in the same way, and a count that covers everything names no limit', `${few.why} | ${noTime.why} | ${all.why}`);
      ok(String(two.why) === 'the count stopped at its limit of 3 folders; folders more than 2 levels deep were not gone into', '... and two limits that both held are both named', String(two.why));
      fs.rmSync(path.join(vault, 'Deep'), { recursive: true, force: true });
    }
  }
  { // The form Tresorit Files gives ("Vault/x.pdf") when a file of the same path lies in the home folder too: the
    // home file was attached without a word (found on rc.8). It is the wrong file going into a letter.
    w(path.join(made.home, 'Vault', 'twin.pdf'), 'the one in the home folder'); w(path.join(vault, 'twin.pdf'), 'the one in Tresorit');
    si.forget();
    const both = await call('mail_create_draft', { ...base, subject: 'Twin', attachments: ['Vault/twin.pdf'] });
    ok(both.isError && /"Vault\/twin\.pdf" cannot be attached: two files fit that name, one in the home folder \(~\/Vault\/twin\.pdf\) and one in Tresorit \(Tresorit: Vault\/twin\.pdf\)/.test(both) && /Name the one that is meant exactly, in one of those two forms/.test(both) && si.calls().every((c) => c.script !== 'draft-new'),
      'a name that fits a file in the home folder and a file in Tresorit: refused, with both places, and no draft is made', both);
    const home1 = String(await call('mail_create_draft', { ...base, subject: 'Twin from home', attachments: ['~/Vault/twin.pdf'] })); const tres1 = String(await call('mail_create_draft', { ...base, subject: 'Twin from Tresorit', attachments: ['Tresorit: Vault/twin.pdf'] }));
    ok(/Attached: twin\.pdf \(26 bytes\)/.test(home1) && !/From Tresorit/.test(home1) && /Attached: twin\.pdf \(19 bytes\)/.test(tres1) && /From Tresorit \(1 file\)/.test(tres1), 'named exactly, each of the two is attached', `${home1.slice(0, 200)} | ${tres1.slice(0, 200)}`);
    si.forget();
  }
  { // Small finding e of the tests on real mail: the reply listed every recipient in one line headed "To:", also
    // the one asked for as a copy and the one asked for as a blind copy. The draft itself was right.
    const d = String(await call('mail_create_draft', { ...base, subject: 'Who gets what', cc: 'copy@b.example; second.copy@b.example', bcc: 'blind@b.example' }));
    ok(/^To: a@b\.example$/m.test(d) && /^Cc: copy@b\.example, second\.copy@b\.example$/m.test(d) && /^Bcc \(blind copy\): blind@b\.example$/m.test(d) && /Recipients: all 4 there/.test(d), 'the reply says which recipient is "to", which a copy and which a blind copy', d.slice(0, 400));
    const inbox = Number((await one({ account: 'Alder Works', mailbox: 'INBOX' })).split(',')[0]);
    const r = String(await call('mail_create_draft', { kind: 'reply', message: inbox, body: 'Thank you.', cc: 'copy@b.example', bcc: 'blind@b.example' }));
    ok(/^Added recipients: cc copy@b\.example; bcc \(blind copy\) blind@b\.example$/m.test(r), '... for a reply as well, where they are added to the ones Mail fills in', r.slice(0, 400));
    si.forget();
  }
  const many = []; for (let i = 1; i <= 11; i++) many.push(w(path.join(vault, 'Many', `file ${i}.txt`), `n${i}`)); const big = []; for (let i = 1; i <= 3; i++) big.push(w(path.join(vault, 'Big', `big ${i}.bin`), Buffer.alloc(9_000_000, 65)));
  const eleven = String(await call('mail_create_draft', { ...base, subject: 'Eleven', attachments: many })); const heavy = String(await call('mail_create_draft', { ...base, subject: 'Heavy', attachments: big })); const ten = String(await call('mail_create_draft', { ...base, subject: 'Ten', attachments: many.slice(0, 10) }));
  ok(/^Error: 11 files from Tresorit were named for this draft\. At most 10 are attached in one draft, so nothing was attached and no draft was made\./.test(eleven) && /^Error: The files from Tresorit named for this draft are [\d.]+ MB together\. At most 25 MB/.test(heavy) && /^New draft created/.test(ten) && /From Tresorit \(10 files\)/.test(ten) && si.calls().filter((c) => c.script === 'draft-new').length === 1,
    'eleven files from Tresorit, and files of more than 25 MB together: refused, and no draft is made; ten files are attached', `${eleven.slice(0, 90)} | ${heavy.slice(0, 90)}`);
  { const d = (await s.client.listTools()).tools.find((x) => x.name === 'mail_create_draft'); const ins = s.client.getInstructions(); const readme = fs.readFileSync(path.join(BUNDLE, 'README.md'), 'utf8').replace(/\s+/g, ' ');
    ok(/A file inside a tresor of Tresorit can be attached/.test(JSON.stringify(d.inputSchema)) && /IP_quarantine/.test(JSON.stringify(d.inputSchema)) && /attached to a draft straight from its tresor/.test(ins) && /IP_quarantine/.test(ins) && !/only after Tresorit Files has copied it out/.test(ins) && /Attaching a file from Tresorit/.test(readme) && /the log of Tresorit Files does not see/i.test(readme),
      'the description of the tool, the instructions and the README say how a file from Tresorit is attached, what is never attached, and that the log is that of Mail Files'); }
  for (const d of ['Many', 'Big']) fs.rmSync(path.join(vault, d), { recursive: true, force: true });
}

console.log('C. Read and flag marks');
{
  si.forget();
  const t = await call('mail_set_status', { ids: [101, 301, 302], read: true });
  ok(/^3 messages marked as read\. Mail's index shows the change\./.test(t) && si.windows().length === 0, 'three messages marked as read, confirmed from the index, without a window', t.split('\n')[0]);
  ok((await call('mail_read_message', { id: 101 })).includes('Mailbox: received | Alder Works/INBOX\n') && !(await one({ unread: true, account: 'Alder Works' })).split(',').includes('101'), 'the messages now show as read, and are gone from the unread list');
  const c = si.calls().filter((x) => x.script === 'set-status');
  ok(c.map((x) => `${x.args.slice(0, 3).join('/')}/${x.args[6]}`).join(' ') === `${A}/INBOX/101/read ${A}/INBOX/301/read ${A}/INBOX/302/read`, 'one small request per message, in the order given, each naming the account, the mailbox and the number');
  const gaps = c.slice(1).map((x, i) => x.at - c[i].at);
  ok(gaps.every((g) => g >= 110), `a pause between the requests (gaps of ${gaps.join(' and ')} ms; the pause is set to 120 ms for the tests)`);
  const u = await call('mail_set_status', { ids: [101], read: false, flagged: true });
  ok(/^1 message marked as unread and flagged\./.test(u) && /unread \| flagged/.test(await call('mail_read_message', { id: 101 })) && await one({ flagged: true }) === '101,1204', 'unread again and flagged, in one request to the connector (two to Mail)');
  await call('mail_set_status', { ids: [101, 1204], flagged: false });
  ok(await one({ flagged: true }) === '', 'flags cleared');
  ok((await call('mail_set_status', { ids: [101] })).isError && (await call('mail_set_status', { ids: [], read: true })).isError && (await call('mail_set_status', { ids: [999999], read: true })).isError && /the most is 50/.test(await call('mail_set_status', { ids: Array.from({ length: 51 }, (_, i) => 2000 + i * 37), read: true })), 'nothing to change, no message, an unknown number, more than 50: refused');
  si.forget();
}

console.log('D. Moving');
{
  const p = await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive' }); const tk = tokenOf(p);
  ok(/^PREVIEW\. Nothing has been moved yet\.\n\n3 messages would be moved\.\nFrom: Alder Works\/INBOX; Alder Works\/Sent Messages\nTo: {3}Alder Works\/Archive\n\n#101 2026-03-02 09:15 Marta Lindqvist: Draft settlement terms\n#102 /.test(p) && /A window will then open on the Mac; tell the user to expect it\. Only a click on "Move" there moves the messages\./.test(p) && tk, 'the first call is a preview: how many, from where, to where, sender and subject of each, and what happens next', p);
  ok(si.calls().length === 0 && si.windows().length === 0 && await one({ mailbox: 'Alder Works/Archive' }) === '159566', 'after the preview nothing has been asked of Mail, no window has opened, nothing has moved');
  si.answer('no');
  const no = await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive', confirm_token: tk });
  const w = si.windows()[0];
  ok(no.isError && /The user chose "Do not move" in the window on the Mac\. Nothing was changed\./.test(no) && asked().length === 0 && await one({ mailbox: 'Alder Works/Archive' }) === '159566', 'a "no" in the window: nothing is asked of Mail and nothing moves');
  ok(w && w.message === 'Move 3 messages?\n\nFrom: Alder Works/INBOX; Alder Works/Sent Messages\nTo:   Alder Works/Archive\n\n- 2026-03-02  Marta Lindqvist: Draft settlement terms\n- 2026-03-02  G Tester: Re: Draft settlement terms\n- 2026-03-03  Marta Lindqvist: Re: Draft settlement terms\n\nClaude has asked the connector to do this. Mail will move them; they can be moved back.\n\nThis window closes by itself after 45 seconds. If you have stopped the request in Claude, choose "Do not move".' && w.keep === 'Do not move' && w.action === 'Move', 'the window shows the same preview, word for word, with the line on how it closes at its end, and its first (default) button is the one that changes nothing', w && w.message);
  ok((await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive', confirm_token: tk })).isError && si.windows().length === 1, 'the token of a refused request cannot be used again (no second window)');
  si.answer(''); si.forget();
  const tk2 = tokenOf(await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive' }));
  const un = await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive', confirm_token: tk2 });
  ok(un.isError && /There was no answer in the window on the Mac within 45 seconds, or the window was closed\. Nothing was changed\. \(It can only be answered at the Mac itself\./.test(un) && asked().length === 0, 'a window that is closed or not answered: nothing moves');
  si.answer('yes'); si.forget();
  const tk3 = tokenOf(await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive' }));
  for (const [args, name] of [[{ ids: [101, 102], to_mailbox: 'Archive' }, 'fewer messages'], [{ ids: [101, 102, 1204, 301], to_mailbox: 'Archive' }, 'one message more'], [{ ids: [101, 102, 1204], to_mailbox: 'Clients/Açaí Projekt' }, 'another mailbox'], [{ ids: [1204, 102, 101], to_mailbox: 'Archive' }, 'another order']]) { const x = await call('mail_move_messages', { ...args, confirm_token: tk3 }); ok(x.isError && /token/.test(x) && si.windows().length === 0 && asked().length === 0, `a token is not accepted for ${name} than it was given for`, x); }
  ok((await call('mail_delete_messages', { ids: [101, 102, 1204], confirm_token: tk3 })).isError && (await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive', confirm_token: 'abcdef123456' })).isError && asked().length === 0, 'nor for deleting instead of moving; and a made-up token is worth nothing');
  const tk4 = tokenOf(await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive' }));
  const before = await total();
  const yes = await call('mail_move_messages', { ids: [101, 102, 1204], to_mailbox: 'Archive', confirm_token: tk4 });
  const now = [...String(yes).matchAll(/it is now message #(\d+)/g)].map((m) => Number(m[1]));
  ok(/^3 messages moved, approved in the window on the Mac\./.test(yes) && now.length === 3 && /A moved message has a new number/.test(yes), 'a "yes" in the window: three messages moved, and the reply gives their new numbers', yes);
  ok(si.calls().filter((c) => c.script === 'move').map((c) => `${c.args.slice(0, 3).join('/')}/${c.args.slice(6).join('/')}`).join(' ') === `${A}/INBOX/101/${A}/Archive ${A}/Sent Messages/102/${A}/Archive ${A}/INBOX/1204/${A}/Archive` && si.windows().length === 1, 'Mail was asked once per message, each from its own mailbox to the one shown; one window for the lot');
  ok(await one({ mailbox: 'Alder Works/Archive' }) === [159566, ...now].sort((x, y) => x - y).join() && await total() === before && /HERON-CHARLIE/.test(await call('mail_read_message', { id: now[2] })) && (await call('mail_read_message', { id: 1204 })).isError, 'they are in Archive under their new numbers and can be read there; the old number is gone; the number of messages is the same');
  ok(sha(fs.readFileSync(path.join(made.home, 'Downloads', (await call('mail_export_messages', { ids: [now[2]], format: 'eml' }), fs.readdirSync(path.join(made.home, 'Downloads')).find((n) => /Re Draft settlement terms\.eml$/.test(n)))))) === F.get(1204).sha, 'a moved message exports as the same bytes as before');
  si.forget();
  const refusals = [[{ ids: [now[0]], to_mailbox: 'Archive' }, /already in Alder Works\/Archive/], [{ ids: [301], to_mailbox: 'No Such Box' }, /has no mailbox named "No Such Box"\.( The closest names: [^\n]*\.)? mail_list_accounts shows all of them\./], [{ ids: [301] }, /Name the mailbox to move to/], [{ ids: [201], archive: true }, /The account "Personal" has no Archive mailbox the connector can tell/], [{ ids: [702], archive: true }, /switched off in Mail/], [{ ids: Array.from({ length: 51 }, (_, i) => 2000 + i * 37), to_mailbox: 'Archive' }, /the most is 50/]];
  const bad = []; for (const [args, rx] of refusals) { const x = await call('mail_move_messages', args); if (!(x.isError && rx.test(x))) bad.push(String(x).slice(0, 150)); }
  ok(!bad.length && si.calls().length === 0 && si.windows().length === 0, 'already there, an unknown mailbox, no mailbox named, no archive in that account, a switched-off account, more than 50: refused before any preview', bad.join(' || '));
  const two = await call('mail_move_messages', { ids: [301, 201], to_mailbox: 'INBOX' });
  ok(two.isError && /already in/.test(two), 'messages of two accounts: each stays in its own account');
}

console.log('E. Deleting: a move to the Trash, never more');
{
  si.forget(); si.answer('');
  const before = await total();
  const p = await call('mail_delete_messages', { ids: [303, 203] }); const tk = tokenOf(p);
  ok(/^PREVIEW\. Nothing has been changed yet\.\n\n2 messages would be moved to the Trash\.\nFrom: Alder Works\/INBOX; Personal\/INBOX\nTo: {3}Alder Works\/Deleted Messages; Personal\/Deleted Items/.test(p) && /Nothing is erased: they stay in the Trash\./.test(p) && si.calls().length === 0, 'the preview names the Trash mailbox of each account the messages would go to', p);
  const un = await call('mail_delete_messages', { ids: [303, 203], confirm_token: tk });
  ok(un.isError && /Nothing was changed/.test(un) && asked().length === 0 && await one({ subject: 'Договор' }) === '303', 'without a click in the window nothing is moved');
  si.answer('yes'); si.forget();
  const yes = await call('mail_delete_messages', { ids: [303, 203], confirm_token: tokenOf(await call('mail_delete_messages', { ids: [303, 203] })) });
  const w = si.windows()[0];
  ok(/^2 messages moved to the Trash, approved in the window on the Mac\. Nothing was erased\./.test(yes) && w.keep === 'Keep' && w.action === 'Move to Trash' && /^Move 2 messages to the Trash\?/.test(w.message) && /can be taken back from there\. Nothing is erased\.\n\nThis window closes by itself after 45 seconds\. If you have stopped the request in Claude, choose Keep\.$/.test(w.message), 'after a click on "Move to Trash" the two messages are moved, and window and reply both say that nothing is erased', yes);
  ok(asked().join() === 'move,move' && si.calls().filter((c) => c.script === 'move').map((c) => `${c.args[6]}/${c.args[7]}`).join(' ') === `${A}/Deleted Messages ${B}/Deleted Items`, 'what Mail was asked is a move into the Trash mailbox of each account: Mail\'s own delete command is never used');
  const inTrash = numbers(await call('mail_search', { mailbox: 'Alder Works/Deleted Messages' }));
  ok(await total() === before && inTrash.length === 2 && await one({ subject: 'Договор' }) === '' && /BEREZA/.test(await call('mail_read_message', { id: Math.max(...inTrash) })), 'the messages are in the Trash, whole and readable; no message has gone from the index; a search no longer shows them unless Trash is asked for');
  si.forget();
  const again = await call('mail_delete_messages', { ids: inTrash });
  ok(again.isError && /already in the Trash/.test(again) && /The connector never removes anything from the Trash: that would erase it for good/.test(again) && si.calls().length === 0, 'a message in the Trash cannot be "deleted" again: the connector never removes anything from the Trash');
  const backTk = tokenOf(await call('mail_move_messages', { ids: [Math.max(...inTrash)], to_mailbox: 'INBOX' }));
  const back = await call('mail_move_messages', { ids: [Math.max(...inTrash)], to_mailbox: 'INBOX', confirm_token: backTk });
  ok(/^1 message moved/.test(back) && (await one({ subject: 'Договор' })).length > 0, 'a message can be taken back out of the Trash with a move');
  ok((await call('mail_delete_messages', { ids: [] })).isError && (await call('mail_delete_messages', { ids: [702] })).isError && /the most is 50/.test(await call('mail_delete_messages', { ids: Array.from({ length: 51 }, (_, i) => 2000 + i * 37) })), 'no message, a switched-off account, more than 50: refused');
  const names = fs.readdirSync(path.join(BUNDLE, 'server', 'mailapp')).join(' ');
  // (1.3.0) The decision of 11 December 2026: an empty mailbox may be deleted, through Mail's own menu item
  // "Delete Mailbox…" and Mail's own question. The scripts for it may carry "delete" or "empty" in their names and name
  // Mail's item and button in quotation marks; none uses a command of its own that sends, deletes or erases.
  const named = names.split(' ').filter((n) => /delete|erase|empty|send/.test(n)).sort().join();
  ok(named === 'empty-state.applescript,ui-click-delete.applescript,ui-delete-windows.applescript,ui-press-delete.applescript' && fs.readdirSync(path.join(BUNDLE, 'server', 'mailapp')).every((n) => !/\b(send|delete|erase)\b/i.test(fs.readFileSync(path.join(BUNDLE, 'server', 'mailapp', n), 'utf8').replace(/^\s*--.*$/gm, '').replace(/"[^"\n]*"/g, '""'))), 'among the scripts for Mail there is none that sends, deletes or empties by a command of its own; only the four for deleting an empty mailbox through Mail\'s menu carry "delete" or "empty" in their names', named);
}

console.log('F. A new mailbox: never "On My Mac"; a name with "/" refused, a parent given apart (rc.11, 1.2.0)');
{
  // Findings 18 and 19 of the tests on real mail, and the trials of 29 November 2026: a mailbox made by Mail's
  // scripting reached the server on iCloud and Google, never on Exchange; one made in Mail's own window "New
  // Mailbox" reached the Exchange server. So: by scripting on iCloud, Google and other IMAP accounts, through that
  // window on Exchange (block F2b), and never "On My Mac" or inside a mailbox.
  si.forget(); si.answer('yes');
  { const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
    db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run('local://D1B2C3D4-4444-4DDD-8DDD-000000000004/Kept%20things');
    db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(`imap://${A}/Clients/Lindqvist%202026`);
    db.close(); await sleep(1700); } // (the connector looks for a change of the index at most every 1.5 seconds)
  const onMac = await call('mail_create_mailbox', { account: 'On My Mac', name: 'Kept' });
  ok(onMac.isError && /does not make a mailbox "On My Mac": such a mailbox lives on this Mac only and never reaches a server/.test(onMac) && /by hand in Mail/.test(onMac) && !/confirm_token/.test(onMac), '"On My Mac": refused before any preview, with the way to do it by hand', onMac);
  const inside = await call('mail_create_mailbox', { account: 'Alder Works', name: 'Clients/Lindqvist: 2026' });
  ok(inside.isError && /"Clients\/Lindqvist 2026" holds "\/": each new mailbox is given as one name, and the mailbox to make it in as parent \(here parent "Clients" and name "Lindqvist 2026"\)/.test(inside) && /Nothing was asked of Mail\./.test(inside), 'a name with "/": refused, on every account, with the parent and the name to give instead (1.2.0)', inside);
  const onEwsInside = await call('mail_create_mailbox', { account: 'Personal', name: 'A/B' });
  const named = await call('mail_create_mailbox', { account: 'Alder Works', name: 'on my mac' });
  const there = await call('mail_create_mailbox', { account: 'Alder Works', name: 'archive' });
  ok(onEwsInside.isError && /holds "\/"/.test(onEwsInside) && named.isError && /A mailbox named "On My Mac" is not made/.test(named) && there.isError && /already has a mailbox named "archive"/.test(there), '... also on an Exchange account; a mailbox named "On My Mac", or a name that exists: refused', [onEwsInside, named, there].join(' / '));
  ok((await call('mail_create_mailbox', { account: 'Alder Works', name: ' / ' })).isError && (await call('mail_create_mailbox', { account: 'Old ERP', name: 'X' })).isError, 'an empty name, a switched-off account: refused');
  ok(si.calls().length === 0 && si.windows().length === 0, '... and for none of these was Mail asked anything or a window opened');
  // An other IMAP account (Mail's type "imap" without the [Gmail] mailboxes): by Mail's own scripting.
  const pv = await call('mail_create_mailbox', { account: 'Alder Works', name: 'Kept' });
  ok(/^PREVIEW\. Nothing has been created yet\./.test(pv) && /at the top level of the account Alder Works \(other IMAP\): Kept/.test(pv) && /How: by Mail's own scripting\./.test(pv) && si.calls().length === 0, 'the preview names the account, its kind, the name and how it will be made, and asks Mail nothing', pv);
  si.answer('no');
  const no = await call('mail_create_mailbox', { account: 'Alder Works', name: 'Kept', confirm_token: tokenOf(pv) });
  ok(no.isError && /The user chose "Do not create"/.test(no) && asked().length === 0 && si.windows().length === 1 && /^Create a new mailbox\?\n\nAlder Works\/Kept/.test(si.windows()[0].message || si.windows()[0].text || JSON.stringify(si.windows()[0])), 'a "no" in the window: nothing is asked of Mail', no);
  si.forget(); si.answer('yes');
  const yes = await go('mail_create_mailbox', { account: 'Alder Works', name: 'Kept' });
  ok(/^Created: Alder Works\/Kept, approved in the window on the Mac\. Mail's index shows it\./.test(yes) && /This is the first mailbox Mail Files has made on this account: ask the user to look once in the webmail of Alder Works whether "Kept" is there\./.test(yes) && asked().join() === 'make-mailbox' && si.calls().find((c) => c.script === 'make-mailbox').args.join('|') === `${A}|Kept`,
    'after a "yes": one request to Mail\'s scripting, on that account, with that name; "Created" only once Mail\'s index shows it; the first one on an other IMAP account asks for one look in the webmail', yes);
  si.forget();
  const second = await go('mail_create_mailbox', { account: 'Alder Works', name: 'Kept too' });
  ok(/^Created: Alder Works\/Kept too/.test(second) && !/webmail/.test(second), '... the second one there does not ask again', second);
  si.mail({ mailboxLate: true }); si.forget();
  const late = await go('mail_create_mailbox', { account: 'Alder Works', name: 'Kept late' });
  ok(/^Mail has been asked to make it: Alder Works\/Kept late, approved in the window on the Mac\. It is not in Mail's index yet\. Nothing can be moved into it until it is\./.test(late) && !/^Created/.test(late), 'not in Mail\'s index within 10 seconds: not called "created", and the reply says what that means', late);
  const again = await call('mail_create_mailbox', { account: 'Alder Works', name: 'Kept late' });
  const into = await call('mail_move_messages', { ids: [159566], to_mailbox: 'Kept late' });
  ok(again.isError && /was created through the connector less than a minute ago/.test(again) && /need not be created again/.test(again) && into.isError && /Mail has not written it into its index yet/.test(into),
    'a mailbox just made that Mail has not yet written into its index: not made a second time, and a move into it says to wait', `${again} / ${into}`);
  si.mail({ mailboxLate: false }); si.forget();
  // A mailbox the user has made by hand in Mail is in Mail's index like any other.
  const tk = tokenOf(await call('mail_move_messages', { ids: [159566], to_mailbox: 'Clients/Lindqvist 2026' }));
  ok(/^1 message moved/.test(await call('mail_move_messages', { ids: [159566], to_mailbox: 'Clients/Lindqvist 2026', confirm_token: tk })) && (await one({ mailbox: 'Clients/Lindqvist 2026' })).length > 0, 'into a mailbox made by hand in Mail, messages are moved as into any other');
  ok(si.calls().every((c) => c.script !== 'make-mailbox'), '... and Mail was not asked to make a mailbox for that');
}

console.log('F2. On an Exchange account, nothing is moved into a mailbox the server does not have');
{
  // What told the true mailbox from the three false ones on a real Mac: Mail keeps, for every folder of an
  // Exchange account, a row with the server's own identifier of that folder. The mailbox made by hand had one. The
  // three made by the script had none, and they were the only ones of 349 without.
  si.forget(); si.answer('yes');
  { const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
    const ins = db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)');
    ins.run(`ews://${B}/Made%20by%20a%20script`);
    const byHand = Number(ins.run(`ews://${B}/Made%20by%20hand`).lastInsertRowid);
    const noId = Number(ins.run(`ews://${B}/Row%20without%20identifier`).lastInsertRowid);
    db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run('AAMkAG-made-up-identifier-of-the-server', byHand, 'made-up-sync-state');
    db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run('', noId, null);
    db.close(); await sleep(1700); }
  const inB = (await one({ account: 'Personal', mailbox: 'INBOX' })).split(',').map(Number);
  const no = await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Made by a script' });
  ok(no.isError && /Nothing is moved into "Personal\/Made by a script"/.test(no) && /holds no identifier of the Exchange server for it/.test(no) && /by hand in Mail/.test(no) && /Nothing was asked of Mail/.test(no) && !/confirm_token/.test(no),
    'a mailbox of an Exchange account for which Mail holds no identifier of the server: a move into it is refused before any preview', no);
  const no2 = await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Row without identifier' });
  ok(no2.isError && /holds no identifier of the Exchange server for it/.test(no2), '... also when the row is there and the identifier in it is empty', no2);
  const mixed = await call('mail_move_messages', { ids: [inB[0], inB[1]], to_mailbox: 'Made by a script' });
  ok(mixed.isError && si.calls().length === 0 && si.windows().length === 0 && (await one({ account: 'Personal', mailbox: 'INBOX' })) === inB.join(), '... Mail is asked nothing, no window opens, and the messages are where they were');
  const pv = await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Made by hand' });
  const mv = await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Made by hand', confirm_token: tokenOf(pv) });
  ok(/^PREVIEW\./.test(pv) && /^1 message moved/.test(mv) && (await one({ account: 'Personal', mailbox: 'Made by hand' })).length > 0, 'a mailbox for which Mail holds the server\'s identifier (one made by hand in Mail): moved as before', mv);
  const stF = String(await call('mail_connector_status'));
  ok(/^ {4}Personal: 2 mailboxes for which Mail's index holds no identifier of the Exchange server \(nothing is moved into them\): Made by a script; Row without identifier\. Each is either a mailbox made on this Mac only, which Mail shows and which can make Mail crash when Account Info is opened \(finding 21\): remove it by hand in Mail and do not open Account Info meanwhile; or an entry left in Mail's index after the folder was deleted on the server, which Mail no longer shows: then there is nothing to do\. The self-check with Mail \(mail_preflight with with_mail set to true\) tells them apart\.$/m.test(stF) && !/Alder Works: \d+ mailbox(es)? for which/.test(stF),
    'the status names the mailboxes of an Exchange account for which Mail holds no identifier of the server; before Mail has been asked, it says what each may be (finding 23)', (stF.match(/^.*holds no identifier of the Exchange server.*$/m) || [''])[0]);
  const listF = String(await call('mail_list_accounts', {}));
  ok(/^ {4}Made by a script +0 messages +\[no identifier of the Exchange server: nothing is moved into it\]$/m.test(listF) && /^ {4}Row without identifier +0 messages +\[no identifier of the Exchange server/m.test(listF) && /^ {4}Made by hand +\d+ messages?$/m.test(listF),
    'the list of accounts marks those mailboxes as well (1.4.0, Part 2 item 8)', (listF.match(/^.*(Made by|Row without).*$/gm) || []).join(' | '));
  const tr = await call('mail_delete_messages', { ids: [inB[1]] });
  ok(/^PREVIEW\./.test(tr) && /Personal\/Deleted Items/.test(tr), 'the Trash of an Exchange account, which the server has: offered as before', tr);
  { // An identifier that is made of blanks only is no identifier (found on rc.9): blanks are taken off first.
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
    const blanks = Number(db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(`ews://${B}/Row%20of%20blanks`).lastInsertRowid);
    db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run('  \t \n', blanks, null);
    db.close(); await sleep(1700);
    si.forget();
    const no3 = await call('mail_move_messages', { ids: [inB[1]], to_mailbox: 'Row of blanks' });
    ok(no3.isError && /holds no identifier of the Exchange server for it/.test(no3) && /Nothing was asked of Mail/.test(no3) && !/confirm_token/.test(no3) && si.calls().length === 0 && si.windows().length === 0,
      'an identifier of the server that is made of blanks only does not count: a move into such a mailbox is refused before any preview', no3);
    const st3 = String(await call('mail_connector_status'));
    ok(/^ {4}Personal: 3 mailboxes for which Mail's index holds no identifier of the Exchange server [^\n]*: Made by a script; Row of blanks; Row without identifier\. Each is either/m.test(st3), '... and the status names that mailbox among those the server does not have', (st3.match(/^.*holds no identifier of the Exchange server.*$/m) || [''])[0]);
    // (1.1.0, finding 23) The self-check with Mail asks Mail, by name, whether it shows each of them: a mailbox made on
    // this Mac only is shown; an entry left in Mail's index after the folder was deleted on the server is not.
    si.mail({ unlisted: ['Row without identifier'] }); si.forget();
    const pf = await call('mail_preflight', { with_mail: true });
    const asked = si.calls().filter((c) => c.script === 'mailbox-listed');
    const askedB = asked.filter((c) => c.args[0] === B);
    ok(/^RESULT: PASSED\./m.test(pf) && askedB.length === 1 && ['Made by a script', 'Row of blanks', 'Row without identifier'].every((n) => askedB[0].args.slice(1).includes(n)) && /Mailboxes of Exchange accounts for which Mail's index holds no identifier of the server: 2 shown by Mail \(made on this Mac only\), 1 not shown by Mail \(left in its index after the folder was deleted on the server\)/.test(pf),
      'the self-check with Mail asks Mail once for the Exchange account, by the names, whether it shows each of its mailboxes without the server\'s identifier (1.1.2: in the one question that also asks for the mailboxes of the samples); its report gives the counts', `${JSON.stringify(asked)} / ${(pf.match(/^.*Mailboxes of Exchange accounts.*$/m) || [''])[0]}`);
    const st4 = String(await call('mail_connector_status'));
    ok(/^ {4}Personal: 2 mailboxes that Mail shows on this Mac and the Exchange server does not have \(nothing is moved into them\): Made by a script; Row of blanks\. Such a mailbox can make Mail crash when Account Info is opened in Mail \(finding 21\): remove them by hand in Mail at once, and do not open Account Info meanwhile\.$/m.test(st4)
      && /^ {4}Personal: 1 entry left in Mail's index after the folder was deleted on the Exchange server \(Mail did not show it when the self-check with Mail of \d{4}-\d\d-\d\d asked\): Row without identifier\. There is nothing to remove in Mail, and nothing is moved into it\. Until this is known to be harmless, do not open Account Info in Mail while it is in Mail's index\.$/m.test(st4)
      && !/holds no identifier of the Exchange server \(nothing/.test(st4), 'after it, the status tells the two apart: shown by Mail, remove by hand; not shown, nothing to do', (st4.match(/^ {4}Personal: .*$/gm) || []).join(' | '));
    // (1.5.0, point 2 of the list) The name of such an entry is refused as what it is: a left-over, not a mailbox that exists.
    si.forget(); const left4 = await call('mail_create_mailbox', { account: 'Personal', name: 'Row without identifier' });
    const false4 = await call('mail_create_mailbox', { account: 'Personal', name: 'Made by a script' });
    ok(left4.isError && /has no mailbox "Row without identifier" any more, but its name is still taken in Mail's index\. "Personal\/Row without identifier" in Mail's index is only a left-over: Mail did not show it when the self-check with Mail asked\. There is nothing to remove in Mail\..*Signed in to Microsoft \(mail_set_credential\), Mail Files makes it on the server all the same/.test(left4) && /^Error: The account "Personal" already has a mailbox named "Made by a script"\./.test(false4) && !si.calls().length,
      'a new mailbox whose name only a left-over entry holds: refused as that, with what can be done; a mailbox that Mail shows is still "already there"', `${left4} / ${false4}`);
    const no4 = await call('mail_move_messages', { ids: [inB[1]], to_mailbox: 'Row without identifier' });
    const sid4 = await call('mail_mailbox_server_id', { account: 'Personal', mailbox: 'Row without identifier' });
    ok(no4.isError && /it is an entry left in Mail's index after the folder was deleted on the Exchange server/.test(no4) && /Nothing was asked of Mail/.test(no4) && !/confirm_token/.test(no4) && /it is an entry left in Mail's index after the folder was deleted on the server/.test(sid4) && /There is nothing to remove in Mail/.test(sid4),
      'a move into such an entry is refused, and the reply and the identifier tool say what it is', `${no4} / ${sid4}`);
    si.mail({ unlisted: [] }); si.forget();
  }
}

console.log('F2b. A new mailbox on the Exchange account, through Mail\'s own "New Mailbox" (rc.11, rc.12)');
{
  // The way the menu test 0.0.4 made "Mail Files trial K" on 29 November 2026, with the server's identifier in
  // Mail's index at once. The stand-in plays System Events and Mail's window, with each fault the connector must
  // catch. Nothing is ever typed; every click is waited for; anything not as expected: "Cancel", stop, say so.
  const { DatabaseSync } = await import('node:sqlite');
  const rowOf = (name) => { const db = new DatabaseSync(made.indexFile); try { const r = db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url = ?').get(`ews://${B}/${encodeURIComponent(name)}`); return r ? r.id : null; } finally { db.close(); } };
  const uiAsked = () => si.calls().map((c) => c.script).filter((n) => n !== 'probe');
  const SW_LINE = 'Claude Helper (Plugin) is switched on: programs can press buttons in this window. Switch it off in Privacy & Security > Device Control and Data Access when you are not making folders on the Exchange account or deleting mailboxes.';
  si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes');
  const pv = await call('mail_create_mailbox', { account: 'Personal', name: 'Trial by window' });
  ok(/at the top level of the account Personal \(Exchange\): Trial by window/.test(pv) && /through Mail's own "New Mailbox"/.test(pv) && /should not type or click in Mail until the reply is back/.test(pv) && /If Mail shows no main window, Mail Files opens one first, before the window on the Mac\./.test(pv) && /"Claude Helper \(Plugin\)"/.test(pv), 'the preview says that Mail\'s own window "New Mailbox" will be used, that Mail comes to the front, and what that needs', pv);
  // The reminder on the Mac when the switch is off (rc.12, as asked for): one button "OK", nothing approved.
  const NOTICE = 'Making a folder on the Exchange account needs Claude Helper (Plugin) switched on: System Settings > Privacy & Security > Device Control and Data Access. Switch it on, then ask Claude again. Nothing was done.';
  const notices = async (n) => { const until = Date.now() + 4000; while (si.windows().length < n && Date.now() < until) await sleep(100); await sleep(300); return si.windows(); };
  const off = await call('mail_create_mailbox', { account: 'Personal', name: 'Trial by window', confirm_token: tokenOf(pv) });
  const offW = await notices(1);
  ok(off.isError && /^Error: Making folders on the Exchange account needs Claude Helper \(Plugin\) switched on under Privacy & Security > Device Control and Data Access\. It is off\. Nothing was done\. Mail Files has also said so in a window on the Mac\.$/.test(off) && uiAsked().length === 0 && rowOf('Trial by window') === null,
    'with the switch for Claude Helper (Plugin) off: refused in those words, before the window on the Mac, and nothing is asked of Mail or System Events', off);
  ok(offW.length === 1 && offW[0].message === NOTICE && offW[0].keep === 'OK' && !offW[0].action,
    '... and a reminder window on the Mac says so, with the one button "OK" and no button that approves anything', JSON.stringify(offW.map((x) => [x.message, x.keep, x.action])));
  si.windowsOfMail({ switch: 'on', fault: 'denied-ui' }); si.forget();
  const den = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial by window' });
  const denW = await notices(2);
  ok(den.isError && /needs Claude Helper \(Plugin\) switched on/.test(den) && /It is off\. Nothing was done\. Mail Files has also said so in a window on the Mac\./.test(den) && denW.length === 1 && denW[0].message === NOTICE && !uiAsked().includes('ui-click-new'), '... and when the switch reads on but macOS refuses the first look at Mail\'s windows: the same words, the same reminder window, nothing clicked', `${den} / ${denW.length}`);
  si.windowsOfMail({ switch: 'unknown' }); si.forget();
  const unk = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial by window' });
  const unkW = await notices(1);
  ok(unk.isError && /could not find out whether the switch "Claude Helper \(Plugin\)" is on/.test(unk) && !/said so in a window/.test(unk) && unkW.length === 0 && uiAsked().length === 0, '... and when the switch cannot be read: refused, said so, and no reminder window', unk);
  // Mail's window first (section 5 of the check): exactly one main window, on this desktop, not minimised.
  for (const [ui, want, what] of [[{ minimised: true }, /A window of Mail is minimised\. Nothing was clicked\. Bring Mail's main window to this desktop and ask again\./, 'a main window minimised'], [{ elsewhere: true }, /A window of Mail is on another desktop\. Nothing was clicked\. Bring Mail's main window to this desktop and ask again\./, 'a window on another desktop'], [{ viewers: 2 }, /Mail shows 2 main windows\. Nothing was clicked\. Close all but one/, 'two main windows'], [{ newOpen: true }, /Mail's "New Mailbox" is open already \(as a window, or as a sheet on Mail's main window\)\. Nothing was clicked\. Close it in Mail and ask again\./, 'a window "New Mailbox" open already'], [{ newOpen: true, form: 'sheet' }, /Mail's "New Mailbox" is open already \(as a window, or as a sheet on Mail's main window\)\. Nothing was clicked\. Close it in Mail and ask again\./, 'a sheet "New Mailbox" open already on Mail\'s main window'], [{ menuEnabled: false }, /is not enabled\. Nothing was clicked/, 'the menu item not enabled']]) {
    si.windowsOfMail({ switch: 'on', ...ui }); si.forget();
    const r = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial by window' });
    ok(r.isError && want.test(r) && si.windows().length === 0 && !uiAsked().some((n) => /^ui-(click|press|set)/.test(n)) && rowOf('Trial by window') === null, `${what}: stopped before the window on the Mac, nothing clicked, nothing made`, r);
  }
  // The way it was proven.
  si.windowsOfMail({ switch: 'on' }); si.forget();
  const yes = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial by window' });
  const seq = uiAsked();
  ok(/^Created: Personal\/Trial by window, approved in the window on the Mac\. Mail's index has it, with the Exchange server's identifier for it, so the server has it\.$/.test(yes) && rowOf('Trial by window') !== null,
    '"Created" when Mail\'s index has the mailbox under that account and Mail holds the server\'s identifier for it', yes);
  ok(seq[0] === 'ui-windows' && seq.includes('ui-click-new') && seq.indexOf('ui-click-popup') < seq.indexOf('ui-location-items') && seq.indexOf('ui-location-items') < seq.indexOf('ui-click-popup-number') && seq.indexOf('ui-click-popup-number') < seq.indexOf('ui-set-name') && seq.lastIndexOf('ui-location') > seq.indexOf('ui-set-name') && seq.indexOf('ui-press') > seq.lastIndexOf('ui-location') && !seq.includes('make-mailbox') && !seq.includes('ui-close-popup'),
    'in order: Mail\'s windows looked at, the menu item clicked, Location opened, read, and the account\'s own item chosen, the name set, Location and the line read once more, then "OK"; never Mail\'s scripting for the mailbox', seq.join(', '));
  const press = si.calls().filter((c) => c.script === 'ui-press').map((c) => c.args[2]);
  const headAt = (() => { const its = si.calls().find((c) => c.script === 'ui-click-popup-number'); return its ? its.args : []; })();
  ok(press.join() === 'OK' && headAt[3] === 'Personal' && /^\d+$/.test(headAt[2]) && si.calls().find((c) => c.script === 'ui-set-name').args[2] === 'Trial by window' && si.calls().find((c) => c.script === 'ui-click-new').args[0] === 'New Mailbox…' && si.calls().filter((c) => /^ui-(popup|click-popup|location|set|press)/.test(c.script)).every((c) => c.args[0] === 'window' && c.args[1] === '1'),
    'the one press is "OK"; the place chosen is the account as Mail names it; the name is handed over as it is; every step on "New Mailbox" as the window it came as', JSON.stringify(si.calls().filter((c) => /^ui-(press|click|set)/.test(c.script)).map((c) => [c.script, ...c.args])));
  ok(si.windows().length === 1 && si.windows()[0].message.includes(SW_LINE) && /Mail's own "New Mailbox" will open, and Mail Files fills it in and presses OK\. Do not type or click in Mail until it is done\./.test(si.windows()[0].message), 'the window on the Mac says what will happen, and carries the line about the switch, which is on', si.windows()[0] && si.windows()[0].message);
  const scripts = fs.readdirSync(path.join(BUNDLE, 'server', 'mailapp')).filter((n) => n.startsWith('ui-')).map((n) => fs.readFileSync(path.join(BUNDLE, 'server', 'mailapp', n), 'utf8').replace(/--.*$/gm, '')).join('\n');
  ok(!/\bkeystroke\b|\bkey code\b|ignoring application responses/i.test(scripts) && /set value of item 1 of fields to newName/.test(scripts), 'nothing is typed: the name is set as the value of the field; and no click is sent without waiting for it', '');
  // "New Mailbox" as a sheet on Mail's main window (the menu test 0.0.8: so while Mail is in front): the same steps.
  si.windowsOfMail({ switch: 'on', form: 'sheet' }); si.forget();
  const asSheet = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial by sheet' });
  const sheetSteps = si.calls().filter((c) => /^ui-(popup|click-popup|location|set|press)/.test(c.script));
  ok(/^Created: Personal\/Trial by sheet, approved in the window on the Mac\. Mail's index has it, with the Exchange server's identifier for it/.test(asSheet) && rowOf('Trial by sheet') !== null && sheetSteps.length > 5 && sheetSteps.every((c) => c.args[0] === 'sheet' && c.args[1] === '1') && sheetSteps.filter((c) => c.script === 'ui-press').map((c) => c.args[2]).join() === 'OK',
    '"New Mailbox" as a sheet on Mail\'s main window: recognised, every step on the sheet, "Created" with the server\'s identifier', `${asSheet} / ${sheetSteps.map((c) => `${c.script} ${c.args.slice(0, 2).join(' ')}`).join(', ')}`);
  si.windowsOfMail({ switch: 'on', form: 'sheet', fault: 'line-on-my-mac' }); si.forget();
  const sheetWrong = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial cancelled' });
  ok(sheetWrong.isError && /would be made "On My Mac"/.test(sheetWrong) && /pressed "Cancel" in Mail's "New Mailbox", and it closed\./.test(sheetWrong) && si.calls().filter((c) => c.script === 'ui-press').map((c) => `${c.args[0]} ${c.args[2]}`).join() === 'sheet Cancel' && rowOf('Trial cancelled') === null,
    '... and the checks are the same for the sheet: "Cancel" on the sheet, nothing made', sheetWrong);
  // No main window: one is opened by Mail's scripting BEFORE the window on the Mac, Mail left in the background, and
  // "New Mailbox…" clicked only once it has settled (rc.12, finding 22: rc.11 clicked at once).
  si.windowsOfMail({ switch: 'on', viewers: 0 }); si.forget();
  const opened = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial with a viewer' });
  const atOf = (name) => (si.calls().find((c) => c.script === name) || {}).at || 0;
  const heldBack = atOf('ui-click-new') - atOf('open-viewer');
  ok(/^Mail had no main window open; Mail Files opened Mail's main window by Mail's scripting, before asking in the window on the Mac, and left Mail in the background\.\nCreated: Personal\/Trial with a viewer/.test(opened) && uiAsked().filter((n) => n === 'open-viewer').length === 1 && si.windows().length === 1 && /Mail Files opened Mail's main window \(Mail had none open\)\. Leave it open\./.test(si.windows()[0].message) && si.windows()[0].at > atOf('open-viewer'),
    'no main window: Mail Files opens one by Mail\'s scripting before the window on the Mac, and the window and the reply say so', `${opened} / ${si.windows().map((w) => w.message.slice(0, 200)).join(' / ')}`);
  ok(heldBack >= 7000 && atOf('open-viewer') > 0, `... and "New Mailbox…" is clicked only once the new main window has had its 7 seconds (${(heldBack / 1000).toFixed(1)} s after opening it)`, String(heldBack));
  const anyFront = fs.readdirSync(path.join(BUNDLE, 'server', 'mailapp')).map((n) => fs.readFileSync(path.join(BUNDLE, 'server', 'mailapp', n), 'utf8').replace(/--.*$/gm, '')).join('\n');
  ok(!/\bactivate\b|\bfrontmost\b|AXRaise|AXMain\b/.test(anyFront), '... and no script brings Mail to the front, raises its window or makes it the main one', '');
  si.windowsOfMail({ switch: 'on', viewers: 0, settleMs: 9000 }); si.forget();
  const waited = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial after the menu' });
  const heldLonger = atOf('ui-click-new') - atOf('open-viewer');
  ok(/Created: Personal\/Trial after the menu/.test(waited) && heldLonger >= 9000, `a menu item that becomes enabled only later: the click waits for it as well (${(heldLonger / 1000).toFixed(1)} s)`, waited);
  si.windowsOfMail({ switch: 'on', viewers: 0, settleMs: 60000 }); si.forget();
  const never = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial never' });
  ok(never.isError && /did not become enabled within 12 seconds of opening the main window\. Nothing was clicked\./.test(never) && !uiAsked().includes('ui-click-new') && rowOf('Trial never') === null, '... and one that does not become enabled: stopped, nothing clicked', never);
  // (1.4.0, Part 2 item 19) The request's time ends that wait before its 12 seconds: the reply says that the time ran low.
  await s.stop(); s = await start(made, { MAILFILES_REQUEST_SECONDS: '25' });
  si.windowsOfMail({ switch: 'on', viewers: 0, settleMs: 60000 }); si.forget(); si.answer('yes');
  const cutShort = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial cut short' });
  ok(cutShort.isError && /was not yet enabled when the time the Claude app gives one request ran low, \d+ seconds after opening the main window \(it may be waited for up to 12\)\. Nothing was clicked\. Mail's main window is open now: ask again\./.test(cutShort) && !/did not become enabled within 12 seconds/.test(cutShort) && !uiAsked().includes('ui-click-new') && rowOf('Trial cut short') === null,
    '... and when the request\'s time ends that wait sooner, the reply says that the time ran low (Part 2, item 19)', cutShort);
  // (1.4.0, Part 2 item 18) "Do not create" after Mail Files had opened Mail's main window: the reply says it stays open.
  await s.stop(); s = await start(made);
  si.windowsOfMail({ switch: 'on', viewers: 0 }); si.forget(); si.answer('no');
  const keptOpen = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial kept open' });
  ok(keptOpen.isError && /chose "Do not create" in the window on the Mac\. Nothing was changed\. Mail Files had opened Mail's main window before asking \(Mail had none open\); that window stays open\./.test(keptOpen) && uiAsked().includes('open-viewer') && rowOf('Trial kept open') === null,
    '"Do not create" after Mail Files had opened Mail\'s main window: nothing made, and the reply says that window stays open (Part 2, item 18)', keptOpen);
  si.answer('yes');
  si.windowsOfMail({ switch: 'on', viewers: 0, fault: 'viewer-fails' }); si.forget();
  const noViewer = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial with a viewer 2' });
  ok(noViewer.isError && /asked Mail to open a main window, and none came\. Nothing was clicked/.test(noViewer) && !uiAsked().includes('ui-click-new') && si.windows().length === 0, '... and when none comes: stopped before the window on the Mac, nothing clicked', noViewer);
  // (1.2.0, finding 1 of the Exchange trials) A main window there before the window on the Mac and gone after it (as
  // on 10 December 2026 at 17:28): one is opened again by Mail's scripting, given its time, and the folder made; the
  // log says what each look found.
  si.windowsOfMail({ switch: 'on', closeViewerAt: 2 }); si.forget();
  const reopened = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial reopened' });
  const reheld = atOf('ui-click-new') - atOf('open-viewer');
  ok(/^Mail's main window had gone by the time the window on the Mac was answered; Mail Files opened one again by Mail's scripting and left Mail in the background\.\nCreated: Personal\/Trial reopened/.test(reopened) && uiAsked().filter((n) => n === 'open-viewer').length === 1 && reheld >= 7000 && rowOf('Trial reopened') !== null,
    `no main window at the second look, after the window on the Mac: one is opened again, given its 7 seconds (${(reheld / 1000).toFixed(1)} s), and the folder made (it was refused in 1.1.2)`, reopened);
  // "New Mailbox" that comes late, but in the time the request allows: carried on, with every check (rc.12).
  si.windowsOfMail({ switch: 'on', windowMs: 16000 }); si.forget();
  const t0late = Date.now();
  const lateOk = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial late' });
  const tookLate = Date.now() - t0late;
  ok(/^Created: Personal\/Trial late, approved in the window on the Mac\. Mail's index has it, with the Exchange server's identifier/.test(lateOk) && tookLate >= 16000 && tookLate < 55000 && si.calls().filter((c) => c.script === 'ui-press').map((c) => c.args[2]).join() === 'OK',
    `"New Mailbox" that comes 16 seconds after the click (later than rc.11 waited): carried on, and made (${(tookLate / 1000).toFixed(1)} s in all)`, lateOk);
  // Each thing not as expected, once the window is open: "Cancel", stop, say so. Nothing made.
  const cases = [
    ['no-account-item', /does not hold exactly one section that begins with the account "Personal" \(it holds 0\)\. Nothing was chosen\./, 'no section that begins with the account in "Location" (1.2.0)'],
    ['line-inside', /does not say that the mailbox would be made at the top level of "Personal"/, 'the line says "inside" (1.2.0: a folder named as the account is not the top level)'],
    ['list-wont-open', /list "Location" did not open/, 'the list "Location" does not open'],
    ['location-sticks', /"Location" does not read "Personal" \(it reads "On My Mac"\)/, '"Location" does not take the account'],
    ['list-stays-open', /list "Location" did not close/, 'the list "Location" does not close'],
    ['line-on-my-mac', /would be made "On My Mac", which never reaches the server/, 'the line of the window names "On My Mac"'],
    ['line-no-account', /does not name "Personal"/, 'the line of the window does not name the account'],
    ['no-line', /line of Mail's "New Mailbox" that says where the mailbox will be made was not found/, 'no such line'],
    ['name-differs', /name field does not read back exactly "Trial cancelled"/, 'the name field does not read back the name'],
    ['ok-disabled', /"OK" in Mail's "New Mailbox" is not enabled/, '"OK" not enabled'],
    ['location-moves', /"Location" does not read "Personal" \(it reads "On My Mac"\)/, '"Location" changed after the name was put in'],
    ['location-moves-late', /"Location" does not read "Personal" \(it reads "On My Mac"\)/, '"Location" changed just before "OK" (it is read once more then)'],
  ];
  for (const [fault, want, what] of cases) {
    si.windowsOfMail({ switch: 'on', fault }); si.forget();
    const r = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial cancelled' });
    const pressed = si.calls().filter((c) => c.script === 'ui-press').map((c) => c.args[2]).join();
    ok(r.isError && /^Error: Nothing was made: /.test(r) && want.test(r) && /pressed "Cancel" in Mail's "New Mailbox", and it closed\./.test(r) && pressed === 'Cancel' && rowOf('Trial cancelled') === null, `${what}: "Cancel", nothing made, and the reply says why`, r);
  }
  // (1.2.0, findings 2 and 3 of the trials of 10 December 2026) A folder at the top level named as the account (as an
  // Exchange account in the trials held one): the account is the first item of its own section, and only that is chosen.
  si.windowsOfMail({ switch: 'on', fault: 'folder-named-as-account' }); si.forget();
  const beside = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial beside a namesake' });
  const clicks = si.calls().filter((c) => c.script === 'ui-click-popup-number');
  const listed = (() => { const r = si.calls().find((c) => c.script === 'ui-location-items'); return r; })();
  ok(/^Created: Personal\/Trial beside a namesake/.test(beside) && rowOf('Trial beside a namesake') !== null && clicks.length === 1 && clicks[0].args[3] === 'Personal' && listed,
    'a folder at the top level with the account\'s name: the account\'s own item is chosen, the folder never, and the mailbox is made at the top level (1.1.2 refused: "it holds 2")', `${beside} / ${clicks.map((c) => c.args.join(' ')).join(', ')}`);
  si.windowsOfMail({ switch: 'on', fault: 'click-not-taken-once' }); si.forget();
  const twice = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial clicked twice' });
  ok(/^Created: Personal\/Trial clicked twice/.test(twice) && si.calls().filter((c) => c.script === 'ui-click-popup-number').length === 2 && si.calls().filter((c) => c.script === 'ui-location-items').length === 2 && rowOf('Trial clicked twice') !== null,
    'a click on the account that Mail does not take (the list stays open, as twice on 10 December): the list is read again and the account clicked once more, and no more than that', twice);
  si.windowsOfMail({ switch: 'on', fault: 'click-not-taken' }); si.forget();
  const neverTaken = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial never taken' });
  ok(neverTaken.isError && /list "Location" did not close/.test(neverTaken) && si.calls().filter((c) => c.script === 'ui-click-popup-number').length === 2 && si.calls().filter((c) => c.script === 'ui-press').map((c) => c.args[2]).join() === 'Cancel' && rowOf('Trial never taken') === null,
    'a click on the account that Mail does not take, twice: no third click; "Cancel", nothing made', neverTaken);
  si.windowsOfMail({ switch: 'on', fault: 'late-window' }); si.forget();
  const lateW = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial cancelled' });
  ok(lateW.isError && /came only after Mail Files had stopped waiting for it/.test(lateW) && si.calls().filter((c) => c.script === 'ui-press').map((c) => c.args[2]).join() === 'Cancel' && si.calls().filter((c) => c.script === 'ui-find-window').length === 2 && rowOf('Trial cancelled') === null, 'a window that comes after the waiting is over: found by one more look, "Cancel", nothing made: never left open', lateW);
  si.windowsOfMail({ switch: 'on', form: 'sheet', fault: 'late-window' }); si.forget();
  const lateS = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial cancelled' });
  ok(lateS.isError && /came only after Mail Files had stopped waiting for it/.test(lateS) && si.calls().filter((c) => c.script === 'ui-press').map((c) => `${c.args[0]} ${c.args[2]}`).join() === 'sheet Cancel', '... and the same for a sheet that comes late', lateS);
  si.windowsOfMail({ switch: 'on', fault: 'extra-window' }); si.forget();
  const extraW = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial with another window' });
  ok(extraW.isError && /pressed "OK" in Mail's "New Mailbox", and it closed, but another window of Mail came/.test(extraW) && /A window of Mail says: text: The mailbox could not be created\. \(made up\)/.test(extraW) && /Nothing more was pressed\. Look at Mail: whether the mailbox was made is not known\./.test(extraW) && si.calls().filter((c) => c.script === 'ui-press').length === 1,
    'another window comes after "OK": nothing more is pressed, what it says is passed on, and nothing is called made', extraW);
  si.windowsOfMail({ switch: 'on', fault: 'no-server-id' }); si.forget();
  const noId = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial without the sign' });
  ok(!noId.isError && /^Mail has made it: Personal\/Trial without the sign, approved in the window on the Mac\. The server's sign is not in Mail's index yet, so nothing is moved into it until it is/.test(noId) && /do not open Account Info in Mail while it exists \(that can make Mail crash\)/.test(noId) && !/^Created/.test(noId),
    'in Mail\'s index, but without the server\'s identifier within 10 seconds: "Mail has made it; the server\'s sign is not in Mail\'s index yet", with finding 21\'s warning', noId);
  const stNo = String(await call('mail_connector_status'));
  ok(/Trial without the sign\. Each is either a mailbox made on this Mac only/.test(stNo), '... and the status lists it, with the same warning', (stNo.match(/^.*holds no identifier of the Exchange server.*$/m) || [''])[0]);
  const intoNo = await call('mail_move_messages', { ids: [(await one({ account: 'Personal', mailbox: 'INBOX' })).split(',')[0]], to_mailbox: 'Trial without the sign' });
  ok(intoNo.isError && /holds no identifier of the Exchange server for it/.test(intoNo), '... and nothing is moved into it', intoNo);
  si.windowsOfMail({ switch: 'on', fault: 'not-made' }); si.forget();
  const notMade = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial not in the index' });
  ok(/Mail's index did not show Personal\/Trial not in the index in the time the request allowed\. Mail has made it; the server's sign is not in Mail's index yet\./.test(notMade) && !/^Created/.test(notMade), 'the window closed after "OK", and the mailbox is not in Mail\'s index within 10 seconds: said so, not "created"', notMade);
  // (1.1.0, finding 24) A mailbox made through the connector and seen in Mail's index since, then gone from the index
  // (as after it was deleted on the server): reported as missing, not as one that Mail lists late.
  { const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000'); const gone = rowOf('Trial late'); db.prepare('DELETE FROM ews_folders WHERE mailbox_id = ?').run(gone); db.prepare('DELETE FROM mailboxes WHERE ROWID = ?').run(gone); db.close(); await sleep(1700); }
  const goneNow = await call('mail_mailbox_server_id', { account: 'Personal', mailbox: 'Trial late' });
  ok(goneNow.isError && /has no mailbox named "Trial late" in Mail's index any more\. It was made through the connector (less than a minute|\d+ minutes?) ago and Mail's index listed it afterwards; it has been removed or renamed since/.test(goneNow) && !/has not written it into its index yet/.test(goneNow),
    'a mailbox made through the connector and seen in Mail\'s index, gone from it since: said to be gone, not "Mail lists it late" (finding 24)', goneNow);
  const madeAgain = await call('mail_create_mailbox', { account: 'Personal', name: 'Trial late' });
  ok(!madeAgain.isError && /^PREVIEW\. Nothing has been created yet\./.test(madeAgain) && !/has not written it into its index yet/.test(madeAgain),
    '... and it may be made again: a preview, not "Mail has not written it into its index yet" (finding 24)', madeAgain);
  // A click or press whose own program does not end: nothing more is pressed, "Cancel" neither.
  await s.stop(); s = await start(made, { MAILFILES_CLICK_SECONDS: '2' });
  si.windowsOfMail({ switch: 'on', fault: 'press-hangs' }); si.forget(); si.answer('yes');
  const hung = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial held' });
  ok(hung.isError && /The press on "OK" in Mail's window did not end within 2 seconds and was stopped\. Nothing more was pressed, "Cancel" neither\./.test(hung) && /close "New Mailbox" by hand/.test(hung) && si.calls().filter((c) => c.script === 'ui-press').length === 1 && rowOf('Trial held') === null,
    'the press on "OK" does not end in its time: stopped, nothing more pressed, and the user is told to look', hung);
  si.windowsOfMail({ switch: 'on', fault: 'click-hangs' }); si.forget();
  const hung2 = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial held' });
  ok(hung2.isError && /The click on "New Mailbox…" in Mail's window did not end within 2 seconds/.test(hung2) && !si.calls().some((c) => c.script === 'ui-press'), '... the same for the click on the menu item', hung2);
  // The time the Claude app gives one request (rc.12): kept, with what filling in "New Mailbox" needs left free.
  await s.stop(); s = await start(made, { MAILFILES_REQUEST_SECONDS: '17' });
  si.windowsOfMail({ switch: 'on' }); si.forget(); si.answer('yes');
  const short = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial short' });
  ok(short.isError && /Too little of the time the Claude app gives one request \(17 seconds\) was left after the answer in the window on the Mac to make the folder safely/.test(short) && /Nothing was clicked\. Ask again, and answer the window on the Mac soon\./.test(short) && !uiAsked().includes('ui-click-new') && rowOf('Trial short') === null,
    'too little of the request\'s time left after the answer in the window on the Mac: nothing clicked, said so', short);
  await s.stop(); s = await start(made, { MAILFILES_REQUEST_SECONDS: '25' });
  si.windowsOfMail({ switch: 'on', fault: 'no-window' }); si.forget(); si.answer('yes');
  const t0dl = Date.now();
  const none = await go('mail_create_mailbox', { account: 'Personal', name: 'Trial none' });
  const tookDl = Date.now() - t0dl;
  const waitedFor = Number((si.calls().find((c) => c.script === 'ui-find-window') || { args: ['99'] }).args[0]);
  ok(none.isError && new RegExp(`did not open within ${waitedFor} seconds of the click`).test(none) && waitedFor >= 3 && waitedFor <= 10 && tookDl < 25000,
    `"New Mailbox" is waited for only as long as the request's time allows with the filling left free (${waitedFor} s of 25), and the reply comes within it (${(tookDl / 1000).toFixed(1)} s)`, none);
  await s.stop(); s = await start(made);
  si.windowsOfMail({ switch: 'off' }); si.forget();
  const log = String(await call('mail_access_log', { lines: 160 }));
  ok(/\| MAILBOX +\| Personal\/Trial by window \| created through Mail's window, with the server's identifier; approved in the window on the Mac; "New Mailbox" as a window after \d+\.\d s, filled in \d+\.\d s/.test(log) && /\| MAILBOX +\| Personal\/Trial with a viewer \| created [^\n]*; the new main window given \d+\.\d s, "New Mailbox" as a window after/.test(log) && /\| MAILBOX +\| Personal\/Trial by sheet \| created [^\n]*"New Mailbox" as a sheet after/.test(log) && /\| MAILBOX +\| Personal\/Trial cancelled \| NOT made through Mail's window: /.test(log) && /\| MAILBOX +\| Personal\/Trial without the sign \| made through Mail's window; the server's identifier NOT in Mail's index yet/.test(log)
    && /\| MAILBOX +\| Personal\/Trial clicked twice \| created [^\n]*the account clicked twice in the list "Location" \(Mail did not take the first click\)/.test(log)
    && /\| MAILBOX +\| Personal\/Trial reopened \| created [^\n]*; Mail's main windows: 1 before the window on the Mac, none after it \(one opened again\)/.test(log) && /\| MAILBOX +\| Personal\/Trial by window \| created [^\n]*; Mail's main windows: 1 before the window on the Mac, 1 after it/.test(log),
    'the access log says of each what was done and seen, with the times (how long the new main window was given, when "New Mailbox" came and in which form, how long filling it in took) and what each look at Mail\'s main windows found', (log.match(/^.*\| MAILBOX .*$/gm) || []).slice(-3).join(' / '));
}

console.log('F2c. Inside a mailbox and several at once on the Exchange account: the sidebar route (1.2.0)');
{
  // The way trials A and B of the trial connector 0.0.3 made folders inside folders on 10 December 2026: the parent
  // selected in Mail's sidebar by Mail's scripting and read back, then "New Mailbox", whose Location is then the
  // parent; never a click in the list "Location" for it. Several: one window, one after another; on Exchange only as
  // many as the request's time allows, and the rest with a token in the next request, without a new window.
  const { DatabaseSync } = await import('node:sqlite');
  const rowAt = (p) => { const db = new DatabaseSync(made.indexFile); try { const r = db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url = ?').get(`ews://${B}/${p.split('/').map(encodeURIComponent).join('/')}`); return r ? r.id : null; } finally { db.close(); } };
  const uiAsked = () => si.calls().map((c) => c.script).filter((n) => n !== 'probe');
  { const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
    for (const p of ['Clients', 'Clients/Lindqvist', 'Only here']) { const id = Number(db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)').run(`ews://${B}/${p.split('/').map(encodeURIComponent).join('/')}`).lastInsertRowid); if (p !== 'Only here') db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(`AAMkAG-made-up-parent-${id}`, id, 'made-up-sync-state'); }
    db.close(); await sleep(1700); }
  si.windowsOfMail({ switch: 'on' }); si.forget(); si.answer('yes');
  const pv = await call('mail_create_mailbox', { account: 'Personal', parent: 'Clients', name: 'Trial inside' });
  ok(/A new, empty mailbox would be created inside "Clients" in the account Personal \(Exchange\): Trial inside/.test(pv) && /In Mail's sidebar it will appear inside "Clients"\./.test(pv) && /Mail Files selects "Clients" in Mail's sidebar by Mail's own scripting, so that Mail's own "New Mailbox" opens with it as Location/.test(pv) && /it never chooses in the list "Location" for this/.test(pv) && /"Claude Helper \(Plugin\)"/.test(pv) && uiAsked().length === 0,
    'the preview names the parent, where the new mailbox will appear, and the sidebar route', pv);
  const yes = await call('mail_create_mailbox', { account: 'Personal', parent: 'Clients', name: 'Trial inside', confirm_token: tokenOf(pv) });
  const seq = uiAsked();
  const sel = si.calls().find((c) => c.script === 'select-mailbox');
  ok(/^Created: Personal\/Clients\/Trial inside, approved in the window on the Mac\. Mail's index has it, with the Exchange server's identifier for it, so the server has it\.$/.test(yes) && rowAt('Clients/Trial inside') !== null && sel && sel.args.join('|') === `${B}|Clients` && seq.indexOf('select-mailbox') < seq.indexOf('ui-click-new') && !seq.some((n) => /^ui-(click-popup|location-items|close-popup)/.test(n)) && si.calls().filter((c) => c.script === 'ui-press').map((c) => c.args[2]).join() === 'OK',
    'inside a mailbox on Exchange: the parent selected by Mail\'s scripting first, "New Mailbox" then opened with Location already the parent, nothing chosen in the list, "Created" with the server\'s identifier', `${yes} / ${seq.join(', ')}`);
  ok(/Mail Files selects "Clients" in Mail's sidebar, then Mail's own "New Mailbox" will open, and Mail Files fills it in and presses OK\./.test(si.windows()[0].message), '... and the window on the Mac says so', si.windows()[0].message);
  si.forget();
  const deep = await go('mail_create_mailbox', { account: 'Personal', parent: 'Clients/Lindqvist', name: 'Trial deeper' });
  ok(/^Created: Personal\/Clients\/Lindqvist\/Trial deeper/.test(deep) && rowAt('Clients/Lindqvist/Trial deeper') !== null && si.calls().find((c) => c.script === 'select-mailbox').args.join('|') === `${B}|Clients|Lindqvist`,
    'a parent deeper than the top level, which the list "Location" does not hold at all (finding 4): the same way', deep);
  // The selection read back not as asked: nothing is clicked.
  for (const [fault, want, what] of [
    ['select-none', /0 mailboxes are selected in Mail's sidebar, not exactly one/, 'no mailbox selected'],
    ['select-two', /2 mailboxes are selected in Mail's sidebar, not exactly one/, 'two selected'],
    ['select-other', /The mailbox selected in Mail's sidebar is "Another mailbox", not "Clients"/, 'another mailbox selected'],
    ['select-deeper', /The folders above the mailbox selected in Mail's sidebar are not as expected/, 'a mailbox of the same name elsewhere selected'],
  ]) {
    si.windowsOfMail({ switch: 'on', fault }); si.forget();
    const r = await go('mail_create_mailbox', { account: 'Personal', parent: 'Clients', name: 'Trial not made' });
    ok(r.isError && want.test(r) && /Nothing was clicked\./.test(r) && !uiAsked().includes('ui-click-new') && rowAt('Clients/Trial not made') === null, `${what}, read back: nothing clicked, nothing made`, r);
  }
  for (const [fault, want, what] of [
    ['selection-ignored', /"Location" does not read "Clients" \(it reads "On My Mac"\)/, '"New Mailbox" opens with another Location than the parent selected'],
    ['line-no-account', /does not name "Personal"/, 'the line does not name the account'],
    ['location-moves', /"Location" does not read "Clients" \(it reads "On My Mac"\)/, 'Location changes after the name is put in'],
  ]) {
    si.windowsOfMail({ switch: 'on', fault }); si.forget();
    const r = await go('mail_create_mailbox', { account: 'Personal', parent: 'Clients', name: 'Trial not made' });
    ok(r.isError && want.test(r) && /pressed "Cancel" in Mail's "New Mailbox", and it closed\./.test(r) && !uiAsked().some((n) => /^ui-(click-popup|location-items)/.test(n)) && si.calls().filter((c) => c.script === 'ui-press').map((c) => c.args[2]).join() === 'Cancel' && rowAt('Clients/Trial not made') === null,
      `${what}: "Cancel", never a choice in the list, nothing made`, r);
  }
  si.windowsOfMail({ switch: 'on' }); si.forget();
  const noSign = await call('mail_create_mailbox', { account: 'Personal', parent: 'Only here', name: 'X' });
  const inTrash = await call('mail_create_mailbox', { account: 'Personal', parent: 'trash', name: 'X' });
  ok(noSign.isError && /holds no identifier of the Exchange server for "[^"]*Only here", so it is not on the server, and nothing is made inside it\. Nothing was asked of Mail\./.test(noSign) && inTrash.isError && /it is one of the account's own mailboxes/.test(inTrash) && uiAsked().length === 0,
    'a parent without the server\'s identifier, or the Trash: refused before any preview', `${noSign} / ${inTrash}`);
  // Several at once: as many as the request's time allows, the rest with a token, without a new window.
  await s.stop(); s = await start(made, { MAILFILES_REQUEST_SECONDS: '28' });
  si.windowsOfMail({ switch: 'on' }); si.forget(); si.answer('yes');
  const four = ['Trial series 1', 'Trial series 2', 'Trial series 3', 'Trial series 4'];
  const pv4 = await call('mail_create_mailbox', { account: 'Personal', parent: 'Clients', names: four });
  ok(/4 new, empty mailboxes would be created inside "Clients" in the account Personal \(Exchange\), one after another/.test(pv4) && /only about four or five fit in the time one request is given\. The reply then says which were made, and gives a token with which Claude goes on with the rest of these same names in the next request, without a new window on the Mac \(within 10 minutes\)/.test(pv4),
    'the preview for several on Exchange says that the rest may follow in the next request, without a new window', pv4);
  let r4 = await call('mail_create_mailbox', { account: 'Personal', parent: 'Clients', names: four, confirm_token: tokenOf(pv4) });
  const firstPart = String(r4);
  const restOf = (t) => { const m = /names (\[[^\]]*\]) and continue_token "([0-9a-f]+)"/.exec(String(t)); return m ? { names: JSON.parse(m[1]), token: m[2] } : null; };
  let more = restOf(r4); const madeFirst = (firstPart.match(/: created; /g) || []).length;
  ok(!r4.isError && more && madeFirst >= 1 && madeFirst + more.names.length === 4 && more.names.join() === four.slice(madeFirst).join() && si.windows().length === 1 && /^Create 4 new mailboxes\?/.test(si.windows()[0].message) && /If they do not all fit in one request, Claude goes on with the rest of these same names without asking here again\./.test(si.windows()[0].message),
    `four on Exchange in a request of 28 seconds (at most two fit): one window; ${madeFirst} made, the rest named, with a token to go on`, firstPart);
  const wrongRest = more ? await call('mail_create_mailbox', { account: 'Personal', parent: 'Clients', names: [...more.names, 'Trial extra'], continue_token: more.token }) : { isError: false };
  ok(wrongRest.isError && /belongs to a different request/.test(wrongRest), '... the token is not taken for other names', wrongRest);
  let rounds = 0; const wentOn = []; const refusedAgain = [];
  while (more && rounds < 4) {
    rounds += 1; si.forget();
    r4 = await call('mail_create_mailbox', { account: 'Personal', parent: 'Clients', names: more.names, continue_token: more.token });
    wentOn.push(!r4.isError && /approved in the window on the Mac in an earlier request/.test(r4) && si.windows().length === 0 ? '' : String(r4));
    const again = await call('mail_create_mailbox', { account: 'Personal', parent: 'Clients', names: more.names, continue_token: more.token });
    refusedAgain.push(again.isError && /not valid \(any more\)|already has a mailbox named "Clients\/Trial series/.test(again) && si.windows().length === 0 ? '' : String(again));
    more = restOf(r4);
  }
  ok(rounds >= 1 && !more && wentOn.every((x) => !x), `... each next request goes on with the rest, without a new window (${rounds} more request(s))`, wentOn.filter(Boolean).join(' / '));
  ok(rounds >= 1 && refusedAgain.every((x) => !x), '... and the same request again is refused (its token is spent, or the folders it made exist now), without a window', refusedAgain.filter(Boolean).join(' / '));
  ok(four.every((n) => rowAt(`Clients/${n}`) !== null), 'in the end all four are made, in their parent', four.map((n) => `${n}: ${rowAt(`Clients/${n}`)}`).join(', '));
  const tokenOnImap = await call('mail_create_mailbox', { account: 'Alder Works', name: 'Trial X', continue_token: 'abcdef123456' });
  ok(tokenOnImap.isError && /This confirmation token is not valid \(any more\)/.test(tokenOnImap) && !/created/i.test(tokenOnImap), 'a continue_token Mail Files did not give: refused, nothing made (since 1.4.0 a series goes on with a token on every kind of account, Part 2 item 5)', tokenOnImap);
  // A failure in the middle of a series on Exchange: the rest is not tried, what was made stays made.
  await s.stop(); s = await start(made);
  si.windowsOfMail({ switch: 'on', fault: 'no-server-id' }); si.forget(); si.answer('yes');
  const two = await go('mail_create_mailbox', { account: 'Personal', parent: 'Clients', names: ['Trial unsigned 1', 'Trial unsigned 2'] });
  ok(two.isError && /^Error: 0 of 2 mailboxes created inside "Clients"/.test(two) && /Personal\/Clients\/Trial unsigned 1: made by Mail, but the server's identifier is not in Mail's index yet, so nothing more was made\./.test(two) && /Personal\/Clients\/Trial unsigned 2: not tried \(the series stopped\)\./.test(two) && si.calls().filter((c) => c.script === 'ui-click-new').length === 1,
    'the first of a series made without the server\'s identifier in time: said so, and the rest not tried', two);
  si.windowsOfMail({ switch: 'off' });
  const log = String(await call('mail_access_log', { lines: 200 }));
  ok(/\| MAILBOX +\| Personal\/Clients\/Trial inside \| created through Mail's window, with the server's identifier; approved in the window on the Mac/.test(log) && /\| MAILBOX +\| Personal\/Clients\/Trial series \d \| created through Mail's window, with the server's identifier; approved in the window on the Mac in an earlier request \(continued\)/.test(log) && /\| MAILBOX +\| Personal\/Clients\/Trial series [^|]*\| not made yet: the time one request is given ran out; a token to go on given/.test(log) && /\| MAILBOX +\| Personal\/Clients\/Trial not made \| NOT made through Mail's window: /.test(log),
    'the access log says of each what was done, and which were made in a later request on the first approval', (log.match(/^.*\| MAILBOX .*$/gm) || []).slice(-3).join(' / '));
}

console.log('F3. A move counts as moved only when the connector has seen the message in its new place');
{
  // Finding 19 of the tests on real mail: Mail accepted a move, reported no error, and the two messages were then
  // in no mailbox that Mail showed. The connector had said "2 messages moved". With 50 messages in one request,
  // 50 would have gone out of sight. Now: one message first, seen in its place, before the next is asked for.
  for (const [i, id] of [9401, 9402, 9403, 9404, 9405, 9406, 9407].entries()) await addPlain(made, { id, subject: `Made sure of, number ${i + 1}`, text: 'A made-up message for the moves.', date: `2026-09-0${i + 1}T10:00:00Z` });
  await sleep(1700);
  si.mail({ moveVanishes: true }); si.forget(); si.answer('yes');
  const lost = await go('mail_move_messages', { ids: [9401, 9402, 9403], to_mailbox: 'Archive' });
  ok(lost.isError && /^Error: LOOK FOR THIS MESSAGE BEFORE ANYTHING ELSE IS DONE/.test(lost) && /#9401/.test(lost) && /neither in Alder Works\/Archive nor in Alder Works\/INBOX/.test(lost) && /most likely still in Alder Works\/INBOX/.test(lost) && /in the browser/.test(lost),
    'a message that Mail accepted and that is then seen in neither place: the reply begins with a warning, names the message and says where it most likely still is on the server', lost);
  ok(/2 further messages were not touched/.test(lost) && !/messages? moved,/.test(lost) && si.calls().filter((c) => c.script === 'move').length === 1 && (await one({ account: 'Alder Works', mailbox: 'INBOX', subject: 'Made sure of' })) === '9402,9403,9404,9405,9406,9407',
    '... the series stops at that one message: the others are not asked for and are where they were, and nothing is called "moved"', lost);
  si.mail({ moveVanishes: false, moveStays: true }); si.forget();
  const stays = await go('mail_move_messages', { ids: [9402, 9403], to_mailbox: 'Archive' });
  ok(stays.isError && /NOT MOVED, although Mail accepted the request and reported no error/.test(stays) && /#9402[^\n]*\n {4}still in Alder Works\/INBOX/.test(stays) && /1 further message was not touched/.test(stays) && si.calls().filter((c) => c.script === 'move').length === 1,
    'a message that Mail accepted and that is still where it was: said so, and the series stops there as well', stays);
  si.mail({ moveStays: false }); si.forget();
  const fine = await go('mail_move_messages', { ids: [9402, 9403, 9404], to_mailbox: 'Archive' });
  ok(/^3 messages moved, approved in the window on the Mac\./.test(fine) && (fine.match(/it is now message #\d+/g) || []).length === 3 && si.calls().filter((c) => c.script === 'move').length === 3, 'when each is seen in its new place: all are moved, each with its new number', fine);
  { // The round on rc.9: three messages were moved and the three lines of the log carried the same second, so
    // nobody could read from outside that the first had been made sure of before the others were asked for.
    const rows = () => String(fs.readFileSync(path.join(made.data, 'logs', fs.readdirSync(path.join(made.data, 'logs')).filter((n) => /^access-/.test(n)).sort().pop()), 'utf8')).split('\n');
    const mine = rows().filter((l) => /\| MOVE +\| #940[234] Made sure of/.test(l) && /Alder Works\/INBOX -> Alder Works\/Archive/.test(l));
    ok(mine.length === 3 && /#9402 Made sure of, number 2 \| Alder Works\/INBOX -> Alder Works\/Archive \(now #\d+\); the first of 3, moved alone and seen in its new place before the others were asked for; approved in the window on the Mac$/.test(mine[0]) && /#9403/.test(mine[1]) && /#9404/.test(mine[2]) && !/the first of/.test(mine[1] + mine[2]),
      'the access log has one line for the first message of a move, saying that it was made sure of first, and it stands before the lines of the others', mine.join(' / '));
    for (const [i, id] of [9411, 9412, 9413].entries()) await addPlain(made, { id, subject: `First to the Trash, number ${i + 1}`, text: 'A made-up message for the Trash.', date: `2026-09-1${i + 1}T10:00:00Z` });
    await sleep(1700);
    si.mail({ moveSlowMs: 1100 }); si.forget();
    const slow = await go('mail_delete_messages', { ids: [9411, 9412, 9413] });
    si.mail({ moveSlowMs: 0 });
    const bin = rows().filter((l) => /\| DELETE +\| #941[123] First to the Trash/.test(l));
    const at = (l) => Date.parse(`${String(l).slice(0, 19).replace(' ', 'T')}Z`);
    ok(/^3 messages moved to the Trash/.test(slow) && bin.length === 3 && /#9411 First to the Trash, number 1 \| Alder Works\/INBOX -> Alder Works\/Deleted Messages \(the Trash\) \(now #\d+\); the first of 3, moved alone and seen in its new place before the others were asked for; approved in the window on the Mac$/.test(bin[0]) && at(bin[0]) < at(bin[1]) && at(bin[0]) < at(bin[2]),
      '... the same for the Trash; and with a Mail that takes a second over each move, the line of the first carries an earlier time than the lines of the others: it is written before they are asked for', bin.join(' / ') || slow);
  }
  si.mail({ moveVanishes: true }); si.forget();
  const lostT = await go('mail_delete_messages', { ids: [9405, 9406] });
  ok(lostT.isError && /^Error: LOOK FOR THIS MESSAGE BEFORE ANYTHING ELSE IS DONE/.test(lostT) && /neither in Alder Works\/Deleted Messages nor in Alder Works\/INBOX/.test(lostT) && /1 further message was not touched/.test(lostT) && si.calls().filter((c) => c.script === 'move').length === 1,
    'the same for a move to the Trash', lostT);
  si.mail({ moveVanishes: false }); si.forget();
  const logM = String(await call('mail_access_log', { lines: 40 }));
  ok(/\| MOVE +\| #9401 Made sure of, number 1 \| ASKED of Mail and NOT SEEN afterwards, neither in Alder Works\/Archive nor in Alder Works\/INBOX; approved in the window on the Mac/.test(logM) && /\| MOVE +\| #9402 Made sure of, number 2 \| asked of Mail, still in Alder Works\/INBOX: not moved/.test(logM),
    'the access log says of each what was seen, and calls neither of them moved', (logM.match(/^.*#940[12] Made sure.*$/gm) || []).join(' / '));
}

console.log('F4. The window and its request share one fate');
{
  // Finding 17 of the tests on real mail. The window waited 120 seconds, the Claude app 60: after a minute the app
  // ended the request and started the connector anew, and the window stood on the screen for another minute with
  // nothing behind it. And a request the user stopped in the app left its window live: a click then still moved.
  const s2 = await start(made, { MAILFILES_WINDOW_SECONDS: '2' });
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(Object.assign('NO ANSWER FROM THE CONNECTOR IN TIME', { isError: true, late: true })), ms))]);
  const shown = async () => { for (let i = 0; i < 60 && !si.windows().length; i++) await sleep(100); return si.windows()[0] || {}; };
  const ids = [9406, 9407];
  si.forget(); si.answer('wait');
  const t0 = Date.now();
  const quiet = await within(s2.call('mail_move_messages', { ids, to_mailbox: 'Archive', confirm_token: tokenOf(await s2.call('mail_move_messages', { ids, to_mailbox: 'Archive' })) }), 9000);
  const w1 = si.windows()[0] || {};
  ok(quiet.isError && !quiet.late && /There was no answer in the window on the Mac within 2 seconds/.test(quiet) && /Nothing was changed/.test(quiet) && Date.now() - t0 < 6000,
    'a window nobody answers: the connector itself answers when the window\'s time is over, and says that nothing was changed', quiet);
  await sleep(300);
  ok(w1.pid && !alive(w1.pid) && si.calls().every((c) => c.script !== 'move') && /\| REFUSED +\| mail_move_messages \| There was no answer in the window on the Mac within 2 seconds/.test(String(await s2.call('mail_access_log', { lines: 5 }))),
    '... the window is gone, Mail was not asked to move anything, and the access log has a line for it');
  { const src = fs.readFileSync(path.join(BUNDLE, 'server', 'lib', 'confirm.js'), 'utf8');
    ok(/Number\(testSetting\('MAILFILES_WINDOW_SECONDS'\)\) \|\| 45\b/.test(src) && /giving up after \$\{WINDOW_SECONDS\}/.test(src), 'on a real Mac the window waits 45 seconds, less than the minute the Claude app waits, and gives up by itself after that time'); }
  // A request that is stopped in the app while its window is open.
  si.forget(); si.answer('wait');
  const tk = tokenOf(await s2.call('mail_move_messages', { ids, to_mailbox: 'Archive' }));
  const stop = new AbortController();
  const running = s2.client.callTool({ name: 'mail_move_messages', arguments: { ids, to_mailbox: 'Archive', confirm_token: tk } }, undefined, { signal: stop.signal }).then(() => 'answered', () => 'stopped');
  const w2 = await shown();
  stop.abort(); const how = await running; await sleep(700);
  si.answer('yes'); // (whoever clicks now clicks on nothing)
  ok(how === 'stopped' && w2.pid && !alive(w2.pid) && si.calls().every((c) => c.script !== 'move') && (await one({ account: 'Alder Works', mailbox: 'INBOX', subject: 'Made sure of' })) === ids.join(),
    'a request stopped in the app while its window is open: the window is closed, and nothing is moved', `${how}, window ${w2.pid} ${w2.pid && alive(w2.pid) ? 'STILL OPEN' : 'gone'}`);
  ok(/\| REFUSED +\| mail_move_messages \| The request was stopped in the Claude app while the window was open\. The window was closed\. Nothing was changed\./.test(String(await s2.call('mail_access_log', { lines: 6 }))), '... and the access log says so');
  { // Finding 20 of the round on rc.9: in the Code tab of the desktop app a stop did not reach the connector, and
    // the window stayed live to the end of its time. Nothing the connector can do tells it of a stop the app does
    // not send. So: the window says so itself, and the log has a line for every notice of a cancelled request
    // that reaches the connector at all, so that some days of use show whether the app ever sends one.
    const logC = String(await s2.call('mail_access_log', { lines: 8 }));
    ok(/\| CANCEL +\| request \d+ \| a notice that this request was cancelled reached the connector; mail_move_messages was running/.test(logC), 'a notice of a cancelled request that reaches the connector is written to the access log, with the tool that was running', (logC.match(/^.*\| CANCEL .*$/gm) || []).join(' / ') || logC.split('\n').slice(-4).join(' / '));
    await s2.client.notification({ method: 'notifications/cancelled', params: { requestId: 987654, reason: 'a made-up\nreason' } }); await sleep(400);
    const logD = String(await s2.call('mail_access_log', { lines: 4 }));
    ok(/\| CANCEL +\| request 987654 \| a notice that this request was cancelled reached the connector; no request of that number was running here; reason given: a made-up reason$/m.test(logD), '... also when no request of that number is running: the line is written whatever becomes of the notice', (logD.match(/^.*\| CANCEL .*$/gm) || []).join(' / ') || logD.split('\n').slice(-3).join(' / '));
    ok(/\n\nThis window closes by itself after 2 seconds\. If you have stopped the request in Claude, choose "Do not move"\.$/.test(String(w1.message)) && /\n\nThis window closes by itself after 2 seconds\. If you have stopped the request in Claude, choose "Do not move"\.$/.test(String(w2.message)),
      'the window says at its end that it closes by itself after its time, and which button to choose when the request has been stopped in Claude', String(w1.message).split('\n').pop());
    si.forget(); si.answer('no');
    const kept = await s2.call('mail_delete_messages', { ids: [9407], confirm_token: tokenOf(await s2.call('mail_delete_messages', { ids: [9407] })) });
    const wT = si.windows()[0] || {};
    ok(kept.isError && /The user chose "Keep" in the window on the Mac/.test(kept) && /\n\nThis window closes by itself after 2 seconds\. If you have stopped the request in Claude, choose Keep\.$/.test(String(wT.message)),
      '... in the window for the Trash, whose button is "Keep", the line is word for word: "If you have stopped the request in Claude, choose Keep."', String(wT.message).split('\n').pop());
    const src = fs.readFileSync(path.join(BUNDLE, 'server', 'tools', 'act.js'), 'utf8');
    ok(/This window closes by itself after \$\{WINDOW_SECONDS\} seconds\./.test(src), '... the number of seconds in that line is the time the window really waits (45 on a real Mac)');
  }
  // The connector itself is ended while its window is open.
  si.forget(); si.answer('wait');
  const tk3 = tokenOf(await s2.call('mail_move_messages', { ids, to_mailbox: 'Archive' }));
  s2.client.callTool({ name: 'mail_move_messages', arguments: { ids, to_mailbox: 'Archive', confirm_token: tk3 } }).catch(() => {});
  const w3 = await shown();
  process.kill(s2.pid, 'SIGTERM'); await sleep(900);
  ok(w3.pid && !alive(w3.pid) && !alive(s2.pid) && si.calls().every((c) => c.script !== 'move'), 'the connector is ended while its window is open: the window does not outlive it', `window ${w3.pid} ${w3.pid && alive(w3.pid) ? 'STILL OPEN' : 'gone'}, connector ${alive(s2.pid) ? 'still running' : 'ended'}`);
  try { await s2.stop(); } catch { /* it is gone */ }
  if (w1.pid && alive(w1.pid)) process.kill(w1.pid, 'SIGKILL'); if (w2.pid && alive(w2.pid)) process.kill(w2.pid, 'SIGKILL'); if (w3.pid && alive(w3.pid)) process.kill(w3.pid, 'SIGKILL');
  si.forget(); si.answer('yes');
}

console.log('F5. The kind of each account (rc.11)');
{
  // Making and renaming a mailbox go a different way on each kind of account (the trials of 29 November 2026), so
  // the connector must know the kind: Mail's own account type, asked at the self-check with Mail and kept with its
  // mark, and the index. iCloud: type "iCloud". Google: type "imap" with the "[Gmail]" mailboxes. Exchange: its
  // mailboxes are Exchange mailboxes. Other IMAP: type "imap" without the Gmail mark.
  const mk = freshStore('t4k'); const { DatabaseSync } = await import('node:sqlite');
  const GG = 'D1B2C3D4-5555-4EEE-8EEE-000000000005'; const IC = 'E1B2C3D4-6666-4FFF-8FFF-000000000006';
  { const db = new DatabaseSync(mk.indexFile); const ins = db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)');
    for (const u of [`imap://${GG}/INBOX`, `imap://${GG}/%5BGmail%5D/All%20Mail`, `imap://${GG}/%5BGmail%5D/Sent%20Mail`, `imap://${IC}/INBOX`, `imap://${IC}/Sent%20Messages`]) ins.run(u);
    db.close();
    const adb = new DatabaseSync(mk.accountsFile);
    adb.exec(`INSERT INTO ZACCOUNT VALUES (5, 1, NULL, 7, '${GG}', 'Gmail made up', 'g.tester@gmail.example'); INSERT INTO ZACCOUNT VALUES (6, 1, NULL, 7, '${IC}', 'iCloud made up', 'g.tester@icloud.example'); INSERT INTO Z_2ENABLEDDATACLASSES VALUES (5, 2), (6, 2);`);
    adb.close(); }
  await addPlain(mk, { account: GG, id: 9701, subject: 'In the Google inbox', text: 'A made-up message.' });
  await addPlain(mk, { account: IC, id: 9702, subject: 'In the iCloud inbox', text: 'A made-up message.' });
  let sk = await start(mk);
  const A2 = mk.facts.accounts;
  mk.standIns.mail({ accounts: [[A2.A, 'Alder Works', true, 'x', 'imap'], [A2.B, 'Personal', true, 'y', 'unknown'], [A2.C, 'Old ERP', false, 'z', 'imap'], [GG, 'Gmail made up', true, 'g', 'imap'], [IC, 'iCloud made up', true, 'i', 'iCloud']] });
  const st0 = String(await sk.call('mail_connector_status'));
  ok(/^ {2}Personal: covered, \d+ mailboxes; kind: Exchange$/m.test(st0) && /^ {2}Alder Works: covered, \d+ mailboxes; kind: not known yet \(the self-check with Mail tells\)$/m.test(st0),
    'before the self-check with Mail: an Exchange account is known by its mailboxes; the others are not known yet', (st0.match(/^ {2}\S.*kind:.*$/gm) || []).join(' / '));
  const pf = String(await sk.call('mail_preflight', { with_mail: true }));
  ok(/^RESULT: PASSED\./m.test(pf) && /Kinds of account, from Mail's own account types and Mail's index: Alder Works: other IMAP \(Mail's type "imap"\); Gmail made up: Google \(Mail's type "imap", with the \[Gmail\] mailboxes\); iCloud made up: iCloud \(Mail's type "iCloud"\); Personal: Exchange \(Mail's type "unknown"\)/.test(pf),
    'the self-check with Mail asks Mail for each account\'s type, and its report names each account\'s kind', (pf.match(/^ {2}Kinds of account.*$/m) || [pf.match(/^RESULT.*$/m)])[0]);
  await sk.stop(); sk = await start(mk);
  const st = String(await sk.call('mail_connector_status'));
  ok(/^ {2}Alder Works: covered, \d+ mailboxes; kind: other IMAP$/m.test(st) && /^ {2}Gmail made up: covered, \d+ mailboxes; kind: Google$/m.test(st) && /^ {2}iCloud made up: covered, \d+ mailboxes; kind: iCloud$/m.test(st) && /^ {2}Personal: covered, \d+ mailboxes; kind: Exchange$/m.test(st),
    'the kinds are kept with the mark of the self-check, and the status shows each account\'s kind after a new start', (st.match(/^ {2}\S.*kind:.*$/gm) || []).join(' / '));
  ok(/^ {2}creating mailboxes: one, or up to 10 at once, at the top level of an account or inside a mailbox of it \(on other IMAP accounts at the top level only\): .*; never "On My Mac"\. Renaming: /m.test(st) && !/or inside a mailbox\. Renaming/.test(st),
    'the status says that mailboxes are made several at once and inside a mailbox (1.2.0)', (st.match(/^ {2}creating.*$/m) || [''])[0]);
  // Making and renaming on Google and iCloud: by Mail's scripting, as on 29 November 2026.
  const goK = async (tool, args) => sk.call(tool, { ...args, confirm_token: tokenOf(await sk.call(tool, args)) });
  const sk4 = mk.standIns; sk4.answer('yes');
  const pvG = await sk.call('mail_create_mailbox', { account: 'Gmail made up', name: 'Trial M' });
  ok(/\(Google\): Trial M/.test(pvG) && /Google takes the new mailbox at once, but Mail's index on this Mac was seen to show a new Google mailbox only after Mail had been quit and opened again/.test(pvG), 'Google: the preview says that Mail Files may only be able to use the new mailbox after Mail has been quit and opened again', pvG);
  sk4.mail({ mailboxLate: true }); sk4.forget();
  const lateG = await goK('mail_create_mailbox', { account: 'Gmail made up', name: 'Trial M' });
  const lateI = await goK('mail_create_mailbox', { account: 'iCloud made up', name: 'Trial L' });
  ok(/^Created at Google: Gmail made up\/Trial M, approved in the window on the Mac\. Mail Files can use it after Mail has been quit and opened again/.test(lateG) && /Mail Files never quits or starts Mail/.test(lateG) && /^Mail has been asked to make it: iCloud made up\/Trial L, approved in the window on the Mac\. It is not in Mail's index yet\. Nothing can be moved into it until it is\./.test(lateI) && !/webmail/.test(lateG + lateI),
    'not yet in Mail\'s index: on Google "created at Google", usable after Mail has been quit and opened again; on iCloud "Mail has been asked to make it"; no line about the webmail on either', `${lateG} / ${lateI}`);
  const underG = await sk.call('mail_create_mailbox', { account: 'Gmail made up', parent: 'Trial M', name: 'Inner' });
  const underI = await sk.call('mail_create_mailbox', { account: 'iCloud made up', parent: 'Trial L', name: 'Inner' });
  ok(underG.isError && /Mail's index was seen to show a new mailbox on a Google account only after Mail had been quit and opened again: quit Mail, open it again, and then ask again\./.test(underG) && !/few minutes/.test(underG) && underI.isError && /Try again in a few minutes\./.test(underI) && !/quit Mail/.test(underI),
    'a parent just made that is not in Mail\'s index yet: on Google the reply says to quit Mail and open it again, on iCloud to try again in a few minutes (1.2.0)', `${underG} / ${underI}`);
  sk4.mail({ mailboxLate: false }); sk4.forget();
  const madeG = await goK('mail_create_mailbox', { account: 'Gmail made up', name: 'Trial N' });
  const madeI = await goK('mail_create_mailbox', { account: 'iCloud made up', name: 'Trial O' });
  ok(/^Created: Gmail made up\/Trial N/.test(madeG) && /^Created: iCloud made up\/Trial O/.test(madeI) && sk4.calls().filter((c) => c.script === 'make-mailbox').map((c) => c.args[0]).join() === `${GG},${IC}`, 'seen in Mail\'s index: "Created", on each, by one request to Mail\'s scripting', `${madeG} / ${madeI}`);
  await sleep(1700);
  const renG = await goK('mail_rename_mailbox', { account: 'Gmail made up', mailbox: 'Trial N', new_name: 'Trial N renamed' });
  const renI = await goK('mail_rename_mailbox', { account: 'iCloud made up', mailbox: 'Trial O', new_name: 'Trial O renamed' });
  const stdG = await sk.call('mail_rename_mailbox', { account: 'Gmail made up', mailbox: '[Gmail]/All Mail', new_name: 'X' });
  // (1.2.0) Inside a mailbox and several at once, on iCloud and Google: by Mail's scripting, the name with its path
  // (the form that made every trial folder inside its parent on both on 10 December 2026); "created" when Mail's
  // scripting shows it inside the parent.
  { const db = new DatabaseSync(mk.indexFile); const ins = db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)'); for (const u of [`imap://${GG}/Projects`, `imap://${IC}/Projects`, `imap://${IC}/Projects/Old`]) ins.run(u); db.close(); await sleep(1700); }
  sk4.forget();
  const pvIn = await sk.call('mail_create_mailbox', { account: 'iCloud made up', parent: 'Projects', names: ['Alpha', 'Beta'] });
  ok(/^PREVIEW\. Nothing has been created yet\./.test(pvIn) && /2 new, empty mailboxes would be created inside "Projects" in the account iCloud made up \(iCloud\), one after another, in this order:\n {2}Alpha\n {2}Beta/.test(pvIn) && /In Mail's sidebar they will appear inside "Projects"\./.test(pvIn) && /giving Mail the name with its path/.test(pvIn) && /The first that cannot be made stops the rest; what was made stays made\./.test(pvIn) && /same account, parent and names and confirm_token/.test(pvIn) && sk4.calls().length === 0,
    'several inside a mailbox: the preview names the account, the parent, the names in their order, where they will appear, how, and that the first failure stops the rest; Mail is asked nothing', pvIn);
  const inI = await sk.call('mail_create_mailbox', { account: 'iCloud made up', parent: 'Projects', names: ['Alpha', 'Beta'], confirm_token: tokenOf(pvIn) });
  const mkIn = sk4.calls().filter((c) => c.script === 'make-inside').map((c) => c.args.join('|'));
  ok(/^2 of 2 mailboxes created inside "Projects" in the account iCloud made up, approved in the window on the Mac:\n {2}iCloud made up\/Projects\/Alpha: created; Mail's index shows it\.\n {2}iCloud made up\/Projects\/Beta: created; Mail's index shows it\.$/.test(inI) && mkIn.join() === `${IC}|Projects|Alpha,${IC}|Projects|Beta` && sk4.calls().filter((c) => c.script === 'inside-listed').length === 2 && !sk4.calls().some((c) => c.script === 'make-mailbox') && sk4.windows().length === 1 && /^Create 2 new mailboxes\?\n\niCloud made up\/Projects\/Alpha\niCloud made up\/Projects\/Beta\n/.test(sk4.windows()[0].message),
    'two inside a mailbox on iCloud: one window for both; each made by Mail\'s scripting with the parent and the name, asked of Mail\'s scripting whether it is inside the parent, then seen in Mail\'s index', `${inI} / ${mkIn.join(', ')}`);
  sk4.mail({ mailboxLate: true }); sk4.forget();
  const inG = await goK('mail_create_mailbox', { account: 'Gmail made up', parent: 'Projects', name: 'Gamma' });
  ok(/^Created at Google: Gmail made up\/Projects\/Gamma, approved in the window on the Mac\. Mail shows it\. Mail Files can use it after Mail has been quit and opened again/.test(inG), 'one inside a mailbox on Google, not in Mail\'s index yet: "created at Google" on the word of Mail\'s scripting (the note on trial 2)', inG);
  sk4.mail({ mailboxLate: false }); sk4.forget();
  const deep = await goK('mail_create_mailbox', { account: 'iCloud made up', parent: 'Projects/Old', name: 'Delta' });
  ok(/^Created: iCloud made up\/Projects\/Old\/Delta, approved in the window on the Mac\. Mail's index shows it\./.test(deep) && sk4.calls().some((c) => c.script === 'make-inside' && c.args[1] === 'Projects/Old') && sk4.calls().some((c) => c.script === 'inside-listed' && c.args.slice(1).join('|') === '2|Projects|Old|Delta'), 'a parent deeper than the top level: the same way, with its whole path', deep);
  // Mail takes the name with its path as one piece (as in November 2026), or refuses: not called made; the series stops.
  sk4.mail({ insideAsOne: true }); sk4.forget();
  const asOne = await goK('mail_create_mailbox', { account: 'iCloud made up', parent: 'Projects', names: ['Epsilon', 'Zeta'] });
  ok(asOne.isError && /^Error: 0 of 2 mailboxes created inside "Projects"/.test(asOne) && /iCloud made up\/Projects\/Epsilon: NOT made as asked\. Mail accepted the request to make iCloud made up\/Projects\/Epsilon \(approved in the window on the Mac\), but Mail does not show it inside "Projects"\./.test(asOne) && /iCloud made up\/Projects\/Zeta: not tried \(the series stopped\)\./.test(asOne) && sk4.calls().filter((c) => c.script === 'make-inside').length === 1,
    'Mail takes the name with its path as one piece: not called made, and the series stops at the first', asOne);
  sk4.mail({ insideAsOne: false, insideRefused: true }); sk4.forget();
  const refusedIn = await goK('mail_create_mailbox', { account: 'iCloud made up', parent: 'Projects', names: ['Eta', 'Theta'] });
  ok(refusedIn.isError && /^Error: 0 of 2 mailboxes created/.test(refusedIn) && /Projects\/Eta: NOT made\. /.test(refusedIn) && /Projects\/Theta: not tried \(the series stopped\)/.test(refusedIn) && sk4.calls().filter((c) => c.script === 'make-inside').length === 1, 'Mail refuses the first of a series: the rest is not tried', refusedIn);
  sk4.mail({ insideRefused: false }); sk4.forget();
  // (1.4.0, Part 2 item 5) A long series on iCloud keeps within the request's time; the rest goes on with a token,
  // without a new window on the Mac.
  await sk.stop(); sk = await start(mk, { MAILFILES_REQUEST_SECONDS: '25' });
  sk4.mail({ makeSlowMs: 6000 }); sk4.forget(); sk4.answer('yes');
  const longRun = await goK('mail_create_mailbox', { account: 'iCloud made up', names: ['Series 1', 'Series 2', 'Series 3'] });
  const goOn = (/continue_token "([0-9a-f]+)"/.exec(String(longRun)) || [])[1];
  const restNames = (/names (\[[^\]]*\]) and continue_token/.exec(String(longRun)) || [])[1];
  ok(!longRun.isError && /^1 of 3 mailboxes created at the top level of the account iCloud made up, approved in the window on the Mac:/.test(longRun) && /iCloud made up\/Series 2: not made yet \(the time one request is given ran out\)\./.test(longRun) && goOn && restNames === '["Series 2","Series 3"]' && sk4.calls().filter((c) => c.script === 'make-mailbox').length === 1,
    'a long series on iCloud stops while the request\'s time still holds the next name, and gives a token for the rest (Part 2, item 5)', longRun);
  const windowsBefore = sk4.windows().length;
  const goneOn = await sk.call('mail_create_mailbox', { account: 'iCloud made up', names: JSON.parse(restNames || '[]'), continue_token: goOn });
  ok(!goneOn.isError && /approved in the window on the Mac in an earlier request/.test(goneOn) && /Series 2: created/.test(goneOn) && sk4.windows().length === windowsBefore, '... and with the token it goes on without a new window on the Mac', goneOn);
  sk4.mail({ makeSlowMs: 0 }); sk4.forget();
  await sk.stop(); sk = await start(mk);
  // What is refused before any preview, with nothing asked of Mail and no window.
  const refusals = [
    [{ account: 'Gmail made up', parent: '[Gmail]/All Mail', name: 'X' }, /Nothing is made inside "Gmail made up\/\[Gmail\]\/All Mail": it is one of the account's own mailboxes/, 'inside one of Google\'s own mailboxes'],
    [{ account: 'iCloud made up', names: Array.from({ length: 11 }, (_, i) => `N${i}`) }, /At most 10 mailboxes are made in one request; 11 were given\./, 'more than 10 names'],
    [{ account: 'iCloud made up', names: ['Same', 'same'] }, /"same" is given twice\./, 'a name given twice'],
    [{ account: 'iCloud made up', name: 'Projects/Kappa' }, /"Projects\/Kappa" holds "\/": each new mailbox is given as one name, and the mailbox to make it in as parent \(here parent "Projects" and name "Kappa"\)/, 'a name with "/"'],
    [{ account: 'iCloud made up', name: 'X', names: ['Y'] }, /Give either name or names, not both\./, 'name and names together'],
    [{ account: 'iCloud made up', parent: 'Projects', name: 'Alpha' }, /already has a mailbox named "Projects\/Alpha"/, 'a name that exists inside the parent'],
    [{ account: 'iCloud made up', parent: 'Nowhere', name: 'X' }, /has no mailbox named "Nowhere"/, 'a parent that does not exist'],
    [{ account: 'Alder Works', parent: 'INBOX', name: 'X' }, /makes a mailbox inside a mailbox on iCloud, Google and Exchange accounts only \(on another IMAP account it has not been tried\)/, 'inside a mailbox on another IMAP account'],
  ];
  for (const [args, want, what] of refusals) { const r = await sk.call('mail_create_mailbox', args); ok(r.isError && want.test(r) && /Nothing was asked of Mail|has no mailbox named|already has a mailbox/.test(r) && !/confirm_token/.test(r), `${what}: refused before any preview`, r); }
  ok(sk4.calls().length === 0 && sk4.windows().length === 0, '... and for none of these was Mail asked anything or a window opened');
  const pvT = await sk.call('mail_create_mailbox', { account: 'iCloud made up', parent: 'Projects', names: ['Iota', 'Lambda'] });
  const otherNames = await sk.call('mail_create_mailbox', { account: 'iCloud made up', parent: 'Projects', names: ['Iota'], confirm_token: tokenOf(pvT) });
  ok(otherNames.isError && /belongs to a different request/.test(otherNames) && sk4.calls().length === 0, 'a token for some names is not taken for others', otherNames);
  ok(/^Renamed: Gmail made up\/Trial N is now Gmail made up\/Trial N renamed/.test(renG) && /^Renamed: iCloud made up\/Trial O is now iCloud made up\/Trial O renamed/.test(renI) && stdG.isError && /standard mailboxes/.test(stdG), 'renamed on Google and on iCloud; Google\'s own mailboxes are not renamed', `${renG} / ${renI} / ${stdG}`);
  await sk.stop();
}

console.log('F6. Renaming a mailbox, a mailbox\'s identifier on the Exchange server, and the switch (rc.11)');
{
  const { DatabaseSync } = await import('node:sqlite');
  const rowsNamed = (acct, name) => { const db = new DatabaseSync(made.indexFile); try { return db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url LIKE ?').all(`%://${acct}/${encodeURIComponent(name)}`).map((r) => r.id); } finally { db.close(); } };
  { const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000'); const ins = db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)');
    ins.run(`imap://${A}/Parent%20box`); ins.run(`imap://${A}/Parent%20box/Child`); db.close(); await sleep(1700); }
  si.windowsOfMail({ switch: 'off' }); si.forget(); si.answer('yes'); si.mail({ rules: { Kept: 2 } });
  const refused = [
    [{ account: 'Alder Works', mailbox: 'INBOX', new_name: 'X' }, /one of the account's standard mailboxes, which are not renamed/, 'Inbox'],
    [{ account: 'Alder Works', mailbox: 'Archive', new_name: 'X' }, /standard mailboxes/, 'Archive'],
    [{ account: 'Alder Works', mailbox: 'Deleted Messages', new_name: 'X' }, /standard mailboxes/, 'the Trash'],
    [{ account: 'Alder Works', mailbox: 'Clients/Lindqvist 2026', new_name: 'X' }, /lies inside another mailbox/, 'a mailbox inside a mailbox'],
    [{ account: 'Alder Works', mailbox: 'Parent box', new_name: 'X' }, /holds mailboxes of its own/, 'a mailbox that holds mailboxes'],
    [{ account: 'Alder Works', mailbox: 'Kept', new_name: 'A/B' }, /The new name holds "\/"/, 'a new name with "/"'],
    [{ account: 'Alder Works', mailbox: 'Kept', new_name: 'Kept too' }, /already has a mailbox named "Kept too"/, 'a new name that exists'],
    [{ account: 'Alder Works', mailbox: 'Kept', new_name: 'kept' }, /has that name already/, 'the same name'],
    [{ account: 'Alder Works', mailbox: 'Kept', new_name: ' ' }, /Give the new name/, 'no new name'],
    [{ account: 'On My Mac', mailbox: 'Kept things', new_name: 'X' }, /mail accounts only, not those "On My Mac"/, '"On My Mac"'],
  ];
  for (const [args, want, what] of refused) { const r = await call('mail_rename_mailbox', args); ok(r.isError && want.test(r) && !/confirm_token/.test(r), `renaming: ${what} is refused before any preview`, r); }
  ok(si.calls().length === 0 && si.windows().length === 0, '... and for none of these was Mail asked anything or a window opened');
  // iCloud, Google and other IMAP accounts: by Mail's scripting, after a preview that counts Mail's rules.
  const pv = await call('mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Kept', new_name: 'Kept renamed' });
  ok(/^PREVIEW\. Nothing has been renamed yet\./.test(pv) && /The mailbox Alder Works\/Kept \(other IMAP\) would be renamed to: Kept renamed/.test(pv) && /2 of Mail's rules on this Mac move or copy messages into this mailbox\. After the rename they would still name the old mailbox/.test(pv) && asked().join() === 'rules-naming',
    'the preview names the mailbox and the new name, and says how many of Mail\'s rules name it (one question to Mail that only reads)', pv);
  si.answer('no'); si.forget();
  const no = await call('mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Kept', new_name: 'Kept renamed', confirm_token: tokenOf(pv) });
  ok(no.isError && /The user chose "Do not rename"/.test(no) && asked().length === 0 && rowsNamed(A, 'Kept').length === 1, 'a "no" in the window: nothing is asked of Mail', no);
  si.answer('yes'); si.forget();
  const before = rowsNamed(A, 'Kept')[0];
  const yes = await go('mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Kept', new_name: 'Kept renamed' });
  ok(/^Renamed: Alder Works\/Kept is now Alder Works\/Kept renamed, approved in the window on the Mac\. Mail's index shows the same mailbox under the new name\./.test(yes) && rowsNamed(A, 'Kept renamed')[0] === before && rowsNamed(A, 'Kept').length === 0 && si.calls().find((c) => c.script === 'rename-mailbox').args.join('|') === `${A}|Kept|Kept renamed`,
    '"Renamed" when the same row of Mail\'s index shows the new name and no row the old one; one request, with the account, the old name and the new', yes);
  ok(/^Rename a mailbox\?\n\nAlder Works\/Kept\nto\nAlder Works\/Kept renamed/.test((si.windows().pop() || {}).message || ''), 'the window on the Mac names both', '');
  si.mail({ renameStays: true }); si.forget();
  const stays = await go('mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Kept too', new_name: 'Kept too renamed' });
  si.mail({ renameStays: false, renameNewRow: true }); si.forget();
  const newRow = await go('mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Kept too', new_name: 'Kept too renamed' });
  si.mail({ renameNewRow: false });
  ok(stays.isError && /within 10 seconds Mail's index showed the mailbox still under its old name "Kept too"\. Look in Mail before asking again\./.test(stays) && newRow.isError && /the new name on another mailbox of the index \(Mail may have made a new mailbox in place of renaming this one\)/.test(newRow) && !/^Renamed/.test(stays + newRow),
    'when the index does not show the same mailbox under the new name and none under the old: not called "renamed", and the reply says what was seen', `${stays} / ${newRow}`);
  // On the Exchange account Mail Files renames nothing: it gives the folder's identifier for the Microsoft 365 connector.
  si.forget();
  const ex = await call('mail_rename_mailbox', { account: 'Personal', mailbox: 'Trial by window', new_name: 'Trial renamed' });
  const id = (/^Its identifier on the Exchange server, in the form the Microsoft 365 connector takes: (\S+)$/m.exec(ex) || [])[1] || ''; // (1.1.0: with the mailbox's path on a line of its own)
  ok(!ex.isError && /^Mail Files does not rename a mailbox on the Exchange account "Personal"\. Nothing was changed\./.test(ex) && /^AAMkAG_made-up_\d+=$/.test(id) && ex.includes(`On the Exchange account, rename it with the Microsoft 365 connector: read mail:///folders/${id} to confirm the name, then outlook_update_label with kind folder and the new name ("Trial renamed"). Mail shows the new name after its next sync with the server.`) && si.calls().length === 0 && si.windows().length === 0,
    'on an Exchange account: nothing changed, no window; the identifier in Graph\'s form ("+" becomes "_", "/" becomes "-", "=" stays) and the plain sentence for the Microsoft 365 connector', ex);
  const exNo = await call('mail_rename_mailbox', { account: 'Personal', mailbox: 'Made by a script', new_name: 'X' });
  ok(exNo.isError && /Mail holds no identifier of the Exchange server for "Personal\/Made by a script": it is a mailbox Mail made on this Mac only/.test(exNo) && /do not open Account Info/.test(exNo), '... and for a mailbox Mail holds no identifier for: finding 21\'s warning instead', exNo);
  const sid = await call('mail_mailbox_server_id', { account: 'Personal', mailbox: 'Trial by window' });
  ok(!sid.isError && sid.includes(`\n${id}\n`) && /As Mail keeps it: AAMkAG\+made\/up\+\d+=/.test(sid) && si.calls().length === 0, 'mail_mailbox_server_id: the same identifier in Graph\'s form, and as Mail keeps it, without asking Mail anything', sid);
  const sidNo = await call('mail_mailbox_server_id', { account: 'Personal', mailbox: 'Row of blanks' });
  const sidImap = await call('mail_mailbox_server_id', { account: 'Alder Works', mailbox: 'INBOX' });
  ok(!sidNo.isError && /Mail holds no identifier of the Exchange server for "Personal\/Row of blanks"/.test(sidNo) && /Remove it by hand in Mail at once, and do not open Account Info in Mail while it exists/.test(sidNo) && sidImap.isError && /is not an Exchange account \(it is other IMAP\)/.test(sidImap),
    '... the plain answer for a mailbox without one, and a refusal for another kind of account', `${sidNo} / ${sidImap}`);
  // The switch for Claude Helper (Plugin): one harmless question to System Events, in the status and before every window.
  const SW_LINE = 'Claude Helper (Plugin) is switched on: programs can press buttons in this window. Switch it off in Privacy & Security > Device Control and Data Access when you are not making folders on the Exchange account or deleting mailboxes.';
  const stOff = String(await call('mail_connector_status'));
  si.windowsOfMail({ switch: 'on' });
  const stOn = String(await call('mail_connector_status'));
  ok(/^ {2}switch "Claude Helper \(Plugin\)" under Privacy & Security, Device Control and Data Access: off\. It is needed only for making a folder on the Exchange account and for deleting a mailbox, for neither on an Exchange account signed in to Microsoft in Mail Files, and is best kept off otherwise\.$/m.test(stOff) && !stOff.includes(SW_LINE) && stOn.includes(`Device Control and Data Access: ON. ${SW_LINE}`),
    'the status says whether the switch is on; while it is on, it carries the reminder line', (stOn.match(/^.*switch "Claude Helper.*$/m) || [''])[0]);
  si.forget();
  const inB = (await one({ account: 'Personal', mailbox: 'INBOX' })).split(',').map(Number);
  const pvMove = await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Trial by window' });
  si.answer('no');
  await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Trial by window', confirm_token: tokenOf(pvMove) });
  si.windowsOfMail({ switch: 'off' });
  const pvMove2 = await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Trial by window' });
  await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Trial by window', confirm_token: tokenOf(pvMove2) });
  const w = si.windows();
  ok(w.length === 2 && w[0].message.includes(SW_LINE) && w[0].message.indexOf(SW_LINE) < w[0].message.indexOf('This window closes by itself') && !w[1].message.includes(SW_LINE) && si.switchReads().length >= 2,
    'every permission window carries that line while the switch reads on, and not while it reads off', w.map((x) => x.message.replace(/\s+/g, ' ').slice(-260)).join(' / '));
  // Remark 1 on rc.11: when the switch cannot be read, the reminder is given as well (rc.12).
  const UNKNOWN_LINE = 'Mail Files could not tell whether Claude Helper (Plugin) is switched on. If it is, programs can press buttons in this window. Switch it off in Privacy & Security > Device Control and Data Access when you are not making folders on the Exchange account or deleting mailboxes.';
  si.windowsOfMail({ switch: 'unknown' }); si.forget(); si.answer('no');
  const stUnknown = String(await call('mail_connector_status'));
  const pvMove3 = await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Trial by window' });
  await call('mail_move_messages', { ids: [inB[0]], to_mailbox: 'Trial by window', confirm_token: tokenOf(pvMove3) });
  const w3 = si.windows();
  ok(/Device Control and Data Access: not known: [^\n]*made-up answer[^\n]*\. Mail Files could not tell whether Claude Helper \(Plugin\) is switched on\. If it is, programs can press buttons in this window\./.test(stUnknown) && w3.length === 1 && w3[0].message.includes(UNKNOWN_LINE) && !w3[0].message.includes(SW_LINE),
    'when the switch cannot be read: the status and the permission window carry the reminder as well, worded for a switch that may be on', `${(stUnknown.match(/^.*switch "Claude Helper.*$/m) || [''])[0]} / ${w3.map((x) => x.message.replace(/\s+/g, ' ').slice(-300)).join(' / ')}`);
  si.windowsOfMail({ switch: 'off' });
  si.answer('yes'); si.forget();
}

console.log('F6b. Renaming a mailbox inside a mailbox on iCloud and Google (1.1.0)');
{
  // The trials of 30 November 2026 on real iCloud and Google accounts: Mail's scripting renames such a
  // mailbox, which keeps its place (and its row of Mail's index). Here "Alder Works" is made an iCloud account for a
  // moment, by what "Mail" says of its type at the self-check with Mail.
  const kinds = (t) => si.mail({ accounts: [[A, 'Alder Works', true, made.facts.me.A, t], [B, 'Personal', true, made.facts.me.B], [made.facts.accounts.C, 'Old ERP', false, 'g.tester@old-erp.example']] });
  kinds('iCloud'); si.forget(); await call('mail_preflight', { with_mail: true }); si.forget(); si.answer('yes');
  const pv = await call('mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Clients/Lindqvist 2026', new_name: 'Lindqvist 2027' });
  ok(/^PREVIEW\. Nothing has been renamed yet\./.test(pv) && /The mailbox Alder Works\/Clients\/Lindqvist 2026 \(iCloud\) would be renamed to: Alder Works\/Clients\/Lindqvist 2027/.test(pv), 'on iCloud a mailbox inside a mailbox is offered for renaming, and keeps its place', String(pv).slice(0, 300));
  const done = await call('mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Clients/Lindqvist 2026', new_name: 'Lindqvist 2027', confirm_token: tokenOf(pv) });
  const asked = si.calls().filter((c) => c.script === 'rename-mailbox');
  ok(/^Renamed: Alder Works\/Clients\/Lindqvist 2026 is now Alder Works\/Clients\/Lindqvist 2027, approved in the window on the Mac\./.test(done) && asked.length === 1 && asked[0].args[1] === 'Clients/Lindqvist 2026' && asked[0].args[2] === 'Lindqvist 2027' && si.windows().length === 1,
    '... after the yes and the click on the Mac: Mail is asked with the path, and the same mailbox is seen under its new name', `${done} / ${JSON.stringify(asked)}`);
  kinds(undefined); si.forget(); await call('mail_preflight', { with_mail: true }); si.forget();
  const other = await call('mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Clients/Lindqvist 2027', new_name: 'X' });
  ok(other.isError && /lies inside another mailbox\. Mail Files renames a mailbox inside a mailbox on iCloud and Google accounts only/.test(other), 'on another IMAP account it is still refused, and the refusal says why', other);
}

console.log('F7. Mailbox names: one way of finding them, a name that ends with a space, a folder by its identifier, a rename Mail has not caught up with (1.1.0)');
{
  // As on a real Exchange account on 30 November 2026: a supplier folder inside "Suppliers" whose name ends with a space.
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000');
  const ins = db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)');
  const parent = Number(ins.run(`ews://${B}/Suppliers`).lastInsertRowid); const q = Number(ins.run(`ews://${B}/Suppliers/Qingdao%20Hibong%20`).lastInsertRowid);
  ins.run(`ews://${B}/Suppliers/Qingdao%20Harbour%20Logistics`);
  const fid = 'AAMkAG+made/up+Qingdao=';
  db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run('AAMkAG-made-up-Suppliers', parent, 'x');
  db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(fid, q, 'x');
  const inB = db.prepare("SELECT m.ROWID AS id FROM messages m JOIN mailboxes b ON b.ROWID = m.mailbox WHERE b.url LIKE ? ORDER BY m.ROWID LIMIT 1").get(`ews://${B}/INBOX`).id;
  db.prepare('UPDATE messages SET mailbox = ? WHERE ROWID = ?').run(q, inB);
  db.close(); await sleep(1700); si.forget();
  const exact = await call('mail_search', { account: 'Personal', mailbox: 'Suppliers/Qingdao Hibong ' });
  const loose = await call('mail_search', { account: 'Personal', mailbox: 'Suppliers/Qingdao Hibong' });
  ok(numbers(exact).join() === String(inB) && !/The mailbox was found/.test(exact), 'a search reaches a mailbox whose name ends with a space, by its exact name', String(exact).slice(0, 200));
  ok(numbers(loose).join() === String(inB) && /The mailbox was found as "Personal\/Suppliers\/Qingdao Hibong " \(the name ends with a space\)\./.test(loose), '... and without the space, since only one mailbox fits: the reply says which name was taken', String(loose).slice(-200));
  const list = String(await call('mail_list_accounts', {}));
  ok(/"Suppliers\/Qingdao Hibong " \(the name ends with a space\)/.test(list), 'the list of accounts shows such a name in quotes, and says that it ends with a space', (list.match(/^.*Qingdao Hibong.*$/m) || [''])[0]);
  const none = await call('mail_search', { account: 'Personal', mailbox: 'Suppliers/Qingdoa Hibong' });
  const noneMove = await call('mail_move_messages', { ids: [inB], to_mailbox: 'Suppliers/Qingdoa Hibong' });
  ok(none.isError && /No mailbox named "Suppliers\/Qingdoa Hibong" in the account "Personal"\. The closest names: "Suppliers\/Qingdao Hibong " \(the name ends with a space\)/.test(none) && String(none).length < 700
    && noneMove.isError && /The closest names: "Suppliers\/Qingdao Hibong "/.test(noneMove) && String(noneMove).length < 700 && !/Deleted Items; /.test(noneMove),
    'a name that fits nothing: at most five close names, not the whole list of the account', `${String(none).slice(0, 300)} / ${String(noneMove).length}`);
  const pv = await call('mail_move_messages', { ids: [inB], to_mailbox: 'Suppliers/Qingdao Hibong' });
  ok(pv.isError && /already in Personal\/Suppliers\/Qingdao Hibong /.test(pv), 'a move finds the mailbox the same way', String(pv).slice(0, 200));
  // The rename on Exchange: the kind of account first, so the hand-over comes for a folder inside another.
  si.forget();
  const ex = String(await call('mail_rename_mailbox', { account: 'Personal', mailbox: 'Suppliers/Qingdao Hibong', new_name: 'Qingdao Hibong (Shellight)' }));
  ok(!/lies inside another mailbox/.test(ex) && /^The mailbox was found as "Personal\/Suppliers\/Qingdao Hibong " \(the name ends with a space\)\./m.test(ex) && /^Mail Files does not rename a mailbox on the Exchange account "Personal"\. Nothing was changed\./m.test(ex)
    && /\(inside "Suppliers"\)/.test(ex) && ex.includes('AAMkAG_made-up_Qingdao=') && /outlook_update_label with kind folder and the new name \("Qingdao Hibong \(Shellight\)"\)/.test(ex) && si.calls().length === 0 && si.windows().length === 0,
    'a folder inside another on Exchange: no refusal; the hand-over with its path and its identifier in the Microsoft 365 connector\'s form; nothing asked of Mail, no window', ex);
  const sid = String(await call('mail_mailbox_server_id', { account: 'Personal', mailbox: 'Suppliers/Qingdao Hibong' }));
  ok(/^The mailbox was found as /m.test(sid) && sid.includes('AAMkAG_made-up_Qingdao='), 'the identifier tool finds it the same way', sid.slice(0, 200));
  const later = await call('mail_search', { account: 'Personal', mailbox: 'Suppliers/Qingdao Hibong (Shellight)' });
  const laterMove = await call('mail_move_messages', { ids: [inB], to_mailbox: 'Qingdao Hibong (Shellight)' });
  ok(later.isError && /Mail has not caught up with a rename yet: the folder renamed to "Suppliers\/Qingdao Hibong \(Shellight\)" through the Microsoft 365 connector is still listed in Mail's index as "Personal\/Suppliers\/Qingdao Hibong " \(the name ends with a space\)\. Try again in a few minutes/.test(later)
    && laterMove.isError && /Mail has not caught up with a rename yet/.test(laterMove), 'by the new name, before Mail has caught up: said plainly, not only "no mailbox named"', `${later} / ${laterMove}`);
  const byId = await call('mail_search', { account: 'Personal', mailbox: 'AAMkAG_made-up_Qingdao=' });
  ok(numbers(byId).join() === String(inB) && /The mailbox was found by its identifier on the Exchange server: "Personal\/Suppliers\/Qingdao Hibong "\./.test(byId), 'a folder can be named by its identifier, in the Microsoft 365 connector\'s form', String(byId).slice(-200));
  { const d = new DatabaseSync(made.indexFile); d.exec('PRAGMA busy_timeout = 3000'); d.prepare('UPDATE mailboxes SET url = ? WHERE ROWID = ?').run(`ews://${B}/Suppliers/Qingdao%20Hibong%20(Shellight)`, q); d.close(); await sleep(1700); }
  const caught = await call('mail_search', { account: 'Personal', mailbox: 'Suppliers/Qingdao Hibong (Shellight)' });
  ok(numbers(caught).join() === String(inB) && !/The mailbox was found/.test(caught), 'once Mail has caught up, the new name finds it', String(caught).slice(0, 200));
  si.forget();
}

console.log('G. When Mail is closed, busy or fails');
{
  si.forget(); si.answer('yes');
  const tk = tokenOf(await call('mail_delete_messages', { ids: [304] }));
  si.mail({ running: false });
  const r = [await call('mail_create_draft', { kind: 'reply', message: 301, body: 'x' }), await call('mail_set_status', { ids: [301], flagged: true }), await call('mail_delete_messages', { ids: [304], confirm_token: tk })];
  ok(r.every((t) => t.isError && /^Error: Mail is not open, and this goes through Mail, so Mail has to be open\. Reading and searching work without it, and so do drafts of an account whose credential is set, and folders on an Exchange account signed in to Microsoft\./.test(t)) && si.calls().length === 0 && si.windows().length === 0, 'Mail closed: drafts and changes are refused in plain words; Mail is not started and no window opens');
  ok(/HERON-BRAVO|TUCANO/.test(await call('mail_read_message', { id: 301 })) && (await one({ from: 'joao' })) === '301' && /Mail is NOT open \(marks, moves and the Trash need it, and drafts and mailboxes that go by Mail; reading, drafts on the server and folders through Microsoft Graph do not\)/.test(await call('mail_connector_status')), 'reading and searching go on with Mail closed, and the status says that Mail is not open, and what needs it');
  si.mail({ running: true, mode: 'busy' }); si.forget();
  const t0 = Date.now(); const busy = await call('mail_set_status', { ids: [301], flagged: true }); const took = Date.now() - t0;
  ok(busy.isError && /Mail did not answer within 8 seconds\. It is busy \(for example downloading, or rebuilding its mailboxes\) or not responding\. Nothing was asked of it that could change anything\./.test(busy) && took < 14000, `Mail not answering: the connector gives up after its short time limit (${(took / 1000).toFixed(1)} s) and says so`, busy);
  ok(si.calls().length === 1 && si.calls()[0].script === 'probe', 'it asked once, the small opening question, and did not try again');
  si.mail({ mode: 'denied' }); si.forget();
  const den = await call('mail_create_draft', { kind: 'reply', message: 301, body: 'x' });
  ok(den.isError && /macOS has not allowed Claude to control Mail/.test(den) && /Automation/.test(den), 'macOS not allowing it: the reply says where to allow it');
  si.mail({ mode: 'ok', failAfter: 2 }); si.forget();
  const ids = [2037, 2074, 2148, 2185, 2259];
  const part = await call('mail_set_status', { ids, read: false });
  ok(/^2 messages marked as unread \(of 5 asked for\)\./.test(part) && /STOPPED at #2148: Mail refused the request: Mail got an error: a failure made up for the test\. \(-10000\)/.test(part) && /2 further changes not attempted\. What was done before the stop stays done\./.test(part) && (String(part).match(/\(NOT changed\)/g) || []).length === 3, 'a failure in the middle of a series: it stops at once and reports what was done, where it stopped and what was not attempted', part);
  ok(asked().length === 3, 'after the failure Mail was asked nothing more (three requests for five messages)');
  si.mail({ failAfter: 1 }); si.forget();
  const mv = await call('mail_move_messages', { ids: [2037, 2074, 2148], to_mailbox: 'Archive', confirm_token: tokenOf(await call('mail_move_messages', { ids: [2037, 2074, 2148], to_mailbox: 'Archive' })) });
  ok(/^1 message moved \(of 3 asked for\)/.test(mv) && /STOPPED at #2074/.test(mv) && /1 further message not attempted\. What was moved before the stop stays moved\./.test(mv) && (String(mv).match(/NOT moved/g) || []).length === 2 && asked().length === 2, 'the same for a move: one moved, stopped at the second, the third not attempted', mv);
  si.mail({ failAfter: 0 }); si.forget();
  const none = await call('mail_set_status', { ids: [2148], read: true });
  ok(none.isError && /^Error: 0 messages marked as read/.test(none) && /STOPPED at #2148/.test(none), 'when the very first request fails the tool reports a failure, not a success');
  si.mail({ failAfter: null, mode: 'ok' }); si.forget();
}

console.log('H. Two Claude windows asking Mail at the same moment');
{
  const other = await start(made);
  si.mail({ mode: 'slow' }); si.forget();
  const t0 = Date.now();
  const [x, y] = await Promise.all([call('mail_set_status', { ids: [2296, 2333], read: true }), other.call('mail_set_status', { ids: [2407, 2444], read: true })]);
  const c = si.calls(); const gaps = c.slice(1).map((v, i) => v.at - c[i].at);
  ok(!x.isError && !y.isError && c.length === 6, 'both are served (two small questions and four changes)', `${String(x).slice(0, 80)} | ${String(y).slice(0, 80)}`);
  ok(gaps.every((g) => g >= 1400), `Mail never had two requests at once: each began only after the one before had been answered (the stand-in takes 1.5 s; gaps ${gaps.join(', ')} ms; ${((Date.now() - t0) / 1000).toFixed(1)} s in all)`);
  si.mail({ mode: 'ok' });
  await other.stop();
}

console.log('J. A number under which Mail keeps another message (finding 2)');
{
  si.forget(); si.answer('yes');
  // In this "Mail" the numbers of two messages of the same mailbox are the other way round from the index.
  si.mail({ numbers: { 2481: 2518, 2518: 2481 } });
  const state = async () => `${await one({ flagged: true })}|${await one({ mailbox: 'Alder Works/Deleted Messages', subject: 'Digest' })}|${await one({ mailbox: 'Alder Works/Archive', subject: 'Digest number 1' })}|${await one({ mailbox: 'Alder Works/Drafts', subject: 'Digest' })}`;
  const before = await state();
  const flag = await call('mail_set_status', { ids: [2481], flagged: true });
  ok(flag.isError && /Under the number 2481, Mail keeps another message than the one the connector means/.test(flag) && /Nothing was changed/.test(flag) && await state() === before, 'a flag: refused, and neither of the two messages is flagged', String(flag).slice(0, 300));
  const del = await call('mail_delete_messages', { ids: [2481], confirm_token: tokenOf(await call('mail_delete_messages', { ids: [2481] })) });
  ok(del.isError && /Mail keeps another message/.test(del) && await state() === before, 'a move to the Trash, approved in the window: refused by the script itself, and neither message has moved', String(del).slice(0, 300));
  const mv = await call('mail_move_messages', { ids: [2481, 2518], archive: true, confirm_token: tokenOf(await call('mail_move_messages', { ids: [2481, 2518], archive: true })) });
  ok(mv.isError && /STOPPED at #2481/.test(mv) && await state() === before, 'a move of both: stopped at the first, nothing moved', String(mv).slice(0, 300));
  const re = await call('mail_create_draft', { kind: 'reply', message: 2481, body: 'x' });
  ok(re.isError && /Mail keeps another message/.test(re) && await state() === before, 'a reply: refused, and no draft is made');
  ok(si.calls().filter((c) => c.script !== 'probe').every((c) => c.args[3] === `<d${c.args[2]}@newsletter.example>` && /^Digest number \d+$/.test(c.args[4]) && Number(c.args[5]) > 1000), 'every request that names a message carries what the connector knows of it: its Message-ID, its subject and when it was received');
  si.mail({ numbers: {} }); si.forget();
  const good = await call('mail_set_status', { ids: [2481], flagged: true });
  ok(/^1 message flagged/.test(good) && await one({ flagged: true }) === '2481', 'with the numbers in agreement the same request is carried out');
  await call('mail_set_status', { ids: [2481], flagged: false });
  // A message that has no Message-ID at all (the drafts this "Mail" makes have none): told by subject and date.
  const d1 = Number((/as message #(\d+)/.exec(await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 'No identifier, first', body: 'x' })) || [])[1]);
  const d2 = Number((/as message #(\d+)/.exec(await call('mail_create_draft', { kind: 'new', account: 'Alder Works', to: 'a@b.example', subject: 'No identifier, second', body: 'x' })) || [])[1]);
  ok(/^1 message flagged/.test(await call('mail_set_status', { ids: [d1], flagged: true })), 'a message without a Message-ID is confirmed by its subject and the time it was received, and then changed');
  // Seen on real mail: Mail gave a subject with two blanks in a row where the connector's lists show one. For a
  // message without a Message-ID the script compares subjects letter for letter, so it must be handed the subject
  // exactly as Mail's index holds it, not the form made tidy for the lists. Otherwise such a message could never
  // be marked or moved.
  { const { DatabaseSync } = await import('node:sqlite');
    await addPlain(made, { id: 9301, subject: 'Offer  for  March', text: 'Two blanks in a row, twice.', date: '2026-08-20T10:00:00Z' });
    const db = new DatabaseSync(made.indexFile); db.exec('PRAGMA busy_timeout = 3000'); db.prepare('UPDATE message_global_data SET message_id_header = NULL WHERE message_id = 9301').run(); db.close();
    await sleep(1700); // (the connector looks for a change of the index at most every second and a half)
    si.forget(); const t = await call('mail_set_status', { ids: [9301], flagged: true }); const sent = si.calls().filter((c) => c.script === 'set-status')[0];
    ok(/^1 message flagged/.test(t) && /Offer for March/.test(t) && sent && sent.args[3] === '' && sent.args[4] === 'Offer  for  March', 'a message without a Message-ID whose subject holds two blanks in a row: the script is handed the subject as the index holds it, and the message is changed; the lists still show it tidy', `${String(t).split('\n')[0]} | handed: ${sent ? JSON.stringify(sent.args[4]) : 'nothing'}`); }
  si.mail({ numbers: { [d1]: d2, [d2]: d1 } });
  const swapped = await call('mail_set_status', { ids: [d2], flagged: true });
  ok(swapped.isError && /Mail keeps another message/.test(swapped) && await one({ flagged: true, mailbox: 'Alder Works/Drafts' }) === String(d1), '... and refused when Mail keeps a message with another subject under that number');
  si.mail({ numbers: {} }); await call('mail_set_status', { ids: [d1], flagged: false }); si.forget();
  // The part of the scripts that decides "is it the same message", run on its own on a Mac. Mail is not contacted:
  // the lines that are run hold nothing addressed to it.
  if (process.platform === 'darwin') {
    const { spawnSync } = await import('node:child_process');
    const files = ['check-message', 'draft-reply', 'move', 'set-status'].map((n) => fs.readFileSync(path.join(BUNDLE, 'server', 'mailapp', `${n}.applescript`), 'utf8'));
    const cut = (t) => t.slice(t.indexOf('-- Is what Mail holds'), t.indexOf('end bare') + 8);
    const logic = cut(files[0]);
    ok(files.every((t) => cut(t) === logic) && logic.length > 400 && !/tell application/.test(logic), 'the four scripts decide "is it the same message" with the very same lines, and those lines ask nothing of Mail');
    const src = `${logic}\non run argv\n\treturn (my sameMessage(item 1 of argv, item 2 of argv, (item 3 of argv) as number, item 4 of argv, item 5 of argv, (item 6 of argv) as number)) as text\nend run\n`;
    const cases = [[['<a@b>', 'S', 10, '<a@b>', 'another subject', 99999], 'true', 'the same Message-ID'], [['a@b', 'S', 10, '<a@b>', 'S', 10], 'true', 'the same, one with angle brackets and one without'], [['<A@b>', 'S', 10, '<a@b>', 'S', 10], 'false', 'a Message-ID that differs only in a capital letter'], [['', 'S', 10, '<a@b>', 'S', 10], 'false', 'Mail has no Message-ID where one is expected'], [['<x@y>', 'Ol\u00e1', 500, '', 'Ol\u00e1', 560], 'true', 'no Message-ID expected: the same subject, received within two minutes'], [['<x@y>', 'Ol\u00e1', 500, '', 'Ola', 500], 'false', 'a subject that differs only in an accent'], [['', 's', 500, '', 'S', 500], 'false', 'a subject that differs only in a capital letter'], [['', 'S', 500, '', 'S', 700], 'false', 'the same subject, received three minutes apart']];
    const wrong = cases.filter(([a, want]) => String(spawnSync('/usr/bin/osascript', ['-e', src, ...a.map(String)], { encoding: 'utf8' }).stdout).trim() !== want).map((c) => c[2]);
    ok(!wrong.length, `run on this Mac, those lines answer rightly in ${cases.length} cases (the same Message-ID; one that differs in a capital; none where one is expected; subject and time when there is no Message-ID)`, wrong.join('; '));
    // (1.1.1, finding 26) When Mail answers another Message-ID, the five scripts read the one in the message's own
    // header. The lines that take it out of the header are run here on made-up headers; they ask nothing of Mail.
    const all5 = [...files, fs.readFileSync(path.join(BUNDLE, 'server', 'mailapp', 'fetch-message.applescript'), 'utf8')];
    const cutH = (x) => { const a = x.indexOf('-- The value of the one line named Message-ID'); const b = x.indexOf('end trimmed'); return a < 0 || b < 0 ? '' : x.slice(a, b + 11); };
    const hLogic = cutH(all5[0]);
    const hSrc = `${hLogic}\non run argv\n\treturn my idFromHeader(item 1 of argv)\nend run\n`;
    const hCases = [['From: a@b.example\nMessage-Id: <x@y>\nSubject: s', '<x@y>', 'one line'], ['From: a@b.example\r\nMessage-ID: <x@y>\r\nSubject: s', '<x@y>', 'lines ending in CR LF'], ['MESSAGE-ID:   <x@y>  \nSubject: s', '<x@y>', 'the name in capitals, blanks around the value'], ['Message-ID:\n <x@y>\nSubject: s', '<x@y>', 'the value folded onto the next line'], ['Message-ID: <x@y>\nMessage-ID: <z@y>', '', 'two such lines'], ['X-Message-ID: <x@y>\nSubject: s', '', 'no line of that name']];
    const hWrong = hCases.filter(([h, want]) => !hLogic || String(spawnSync('/usr/bin/osascript', ['-e', hSrc, h], { encoding: 'utf8' }).stdout).replace(/\n$/, '') !== want).map((c) => c[2]);
    ok(hLogic && all5.every((x) => cutH(x) === hLogic) && !/tell application/.test(hLogic) && !hWrong.length, `the five scripts read the Message-ID out of a header with the very same lines, which ask nothing of Mail, and run on this Mac they answer rightly in ${hCases.length} cases (one line; CR LF; capitals and blanks; a folded value; two lines give none; no such line gives none)`, hLogic ? hWrong.join('; ') : 'those lines are not in the scripts');
  } else { ok(true, '(the lines of the scripts that decide "is it the same message" can be run on a Mac only)'); ok(true, '(not applicable here)'); ok(true, '(nor those that read the Message-ID out of a header)'); }
}

console.log("K. Three details (point 8)");
{
  si.forget(); si.answer('no');
  const many = Array.from({ length: 14 }, (_, i) => 2000 + (40 + i * 3 + ((40 + i * 3) % 3 === 0 ? 1 : 0)) * 37).filter((id, i, a) => a.indexOf(id) === i);
  const ids = many.filter((id) => ((id - 2000) / 37) % 3 !== 0).slice(0, 14);
  const p = String(await call('mail_move_messages', { ids, archive: true }));
  await call('mail_move_messages', { ids, archive: true, confirm_token: tokenOf(p) });
  const w = si.windows()[0] || { message: '' };
  ok(ids.length > 12 && ids.every((id) => p.includes(`#${id} `)) && new RegExp(`\\.\\.\\. and ${ids.length - 12} more \\(the full list was shown in the conversation\\)`).test(w.message) && (w.message.match(/^- /gm) || []).length === 12, `the window lists the first 12 of ${ids.length} messages and says that the full list was shown in the conversation (which it was)`, w.message.slice(-160));
  si.answer('yes'); si.mail({ mode: 'stuck' }); si.forget();
  const t0 = Date.now(); const stuck = await call('mail_set_status', { ids: [ids[0]], flagged: true }); const took = (Date.now() - t0) / 1000;
  ok(stuck.isError && /NOT KNOWN whether changed: look in Mail/.test(stuck) && !/Nothing was changed|\(NOT changed\)/.test(stuck) && /Mail did not answer within 20 seconds/.test(stuck) && /Mail may still carry out the request it did not answer\. Look in Mail before asking again/.test(stuck) && took < 30, `a request that Mail does not answer in time (${took.toFixed(0)} s): the reply says that Mail may still carry it out, and to look in Mail before asking again`, String(stuck).slice(0, 400));
  ok(asked().length === 1, 'the request was made once and not repeated');
  si.mail({ mode: 'busy' }); si.forget();
  const busy = String(await call('mail_set_status', { ids: [ids[0]], flagged: true }));
  ok(/Mail did not answer within 8 seconds/.test(busy) && /Nothing was asked of it that could change anything/.test(busy) && !/may still carry out/.test(busy), 'when it is the small opening question that gets no answer, the reply says that nothing was asked that could change anything');
  // rc.5, part H: plainer words when Mail is busy. The small opening question brings back how much background work
  // Mail has under way. When a request then runs out of time or is refused, the reply says so.
  si.mail({ mode: 'stuck', background: 7 }); si.forget();
  const busy7 = String(await call('mail_set_status', { ids: [ids[0]], flagged: true }));
  ok(/Mail did not answer within 20 seconds/.test(busy7) && /Mail is busy with background work at the moment: it reported 7 pieces of work just before this request \(for example downloading, or rebuilding its mailboxes\)\. Try again when Mail is at rest\./.test(busy7), 'a request that runs out of time while Mail has background work under way: the reply says that Mail is busy, how many pieces of work it reported, and to try again when Mail is at rest', busy7.slice(0, 500));
  ok(!/Mail is rebuilding/.test(busy7), '(it names rebuilding as an example; it does not claim to know that Mail is rebuilding)');
  si.mail({ mode: 'ok', failAfter: 0, background: 1 }); si.forget();
  const busy1 = String(await call('mail_create_draft', { kind: 'reply', message: ids[0], body: 'x' }));
  ok(/Mail refused the request/.test(busy1) && /it reported 1 piece of work just before this request/.test(busy1), 'a request that Mail refuses while it has background work under way: the same, for one piece of work', busy1.slice(0, 400));
  const mvBusy = String(await call('mail_move_messages', { ids: [ids[0]], archive: true, confirm_token: tokenOf(await call('mail_move_messages', { ids: [ids[0]], archive: true })) }));
  ok(/STOPPED at #\d+: Mail refused the request/.test(mvBusy) && /it reported 1 piece of work just before this request/.test(mvBusy), 'the same in a series that stops (a move)');
  si.mail({ background: 0 }); si.forget();
  const calm = String(await call('mail_set_status', { ids: [ids[0]], flagged: true }));
  ok(/Mail refused the request/.test(calm) && !/background work/.test(calm), 'when Mail reports no background work, the reply does not speak of any');
  ok(si.calls().filter((c) => c.script === 'probe').length === 1 && asked().length === 1, 'nothing more is asked of Mail for this: one small opening question and the request, as before');
  // Finding 13 again, for a change and for the words of part H: a Mail that does not say how much background work
  // it has. The change is made; and when a request runs out of time, the reply claims nothing about background work.
  si.mail({ mode: 'ok', failAfter: null, background: 5, backgroundRefused: true }); si.forget();
  const mark13 = await call('mail_set_status', { ids: [ids[0]], flagged: true });
  ok(!mark13.isError && asked().join() === 'set-status', 'a Mail that does not say how much background work it has: a mark is set all the same (finding 13)', String(mark13).slice(0, 300));
  si.mail({ mode: 'stuck' }); si.forget();
  const stuck13 = String(await call('mail_set_status', { ids: [ids[0]], flagged: false }));
  ok(/Mail did not answer within 20 seconds/.test(stuck13) && !/background work/.test(stuck13), '... and when a request to such a Mail runs out of time, the reply says so and claims nothing about background work, which it does not know', stuck13.slice(0, 300));
  si.mail({ mode: 'ok', failAfter: null, background: 0, backgroundRefused: false }); si.forget();
  const old = path.join(made.data, 'outgoing', 'left-two-days-ago'); const fresh = path.join(made.data, 'outgoing', 'made-just-now');
  fs.mkdirSync(old, { recursive: true }); fs.writeFileSync(path.join(old, 'text.txt'), 'the text of an old draft'); fs.mkdirSync(fresh, { recursive: true }); fs.writeFileSync(path.join(fresh, 'text.txt'), 'x');
  const twoDays = new Date(Date.now() - 2 * 86_400_000); fs.utimesSync(path.join(old, 'text.txt'), twoDays, twoDays); fs.utimesSync(old, twoDays, twoDays);
  const next = await start(made); await sleep(300);
  ok(!fs.existsSync(old) && fs.existsSync(fresh), 'the texts and files of drafts made more than a day ago are cleared away when the connector starts, not only when the next draft is made; newer ones are kept');
  await next.stop();
}

console.log('H2. A list of accounts that does not say which accounts are switched on, as on macOS 27 (rc.8)');
{
  // On a real Mac the list of accounts gives the names of the accounts and not which have Mail switched on.
  // The connector then covered every account with mail on disk. On a Mac where an account that is switched off
  // still has mail on disk, the self-check with Mail failed for that ("Mail says it is switched off, the
  // connector covers it"), and the mail of that account was searched. Now Mail's own answer is taken.
  const mu = freshStore('t4u'); const { DatabaseSync } = await import('node:sqlite');
  { const db = new DatabaseSync(mu.accountsFile); db.exec('DROP TABLE Z_2ENABLEDDATACLASSES'); db.close(); }
  let su = await start(mu); // (the stand-in for Mail says: Alder Works and Personal are switched on, Old ERP is switched off)
  const count = async (srv) => numbers(await srv.call('mail_search', { subject: 'switched-off', limit: 50 })).length;
  const before = await count(su);
  const pf = String(await su.call('mail_preflight', { with_mail: true }));
  const acc = String(await su.call('mail_list_accounts')); const st = String(await su.call('mail_connector_status')); const after = await count(su);
  ok(before > 0 && /^RESULT: PASSED\./m.test(pf) && /^ok {4}Mail and the connector agree on which accounts are switched on$/m.test(pf) && /taken from Mail itself/.test(pf) && /switched off in Mail and not covered: Old ERP/.test(pf) && /Drafts and changes are now switched ON for: Alder Works, Personal\./.test(pf),
    'when the list of accounts cannot tell, the self-check with Mail takes from Mail itself which accounts are switched on, and passes', (pf.match(/^(RESULT|FAIL|  Which accounts).*$/gm) || []).join(' / '));
  ok(after === 0 && /^Old ERP .*SWITCHED OFF in Mail on this Mac: not covered/m.test(acc) && /Old ERP: switched off in Mail on this Mac, not covered/.test(st) && /taken from Mail itself/.test(st) && /^ {2}accounts switched off in Mail: not covered$/m.test(st),
    'from then on the account that Mail has switched off is not covered: not in the list, not in a search, and the status says where that was taken from', `${before} then ${after} | ${(st.match(/^.*taken from Mail.*$/m) || [''])[0]}`);
  const again = String(await su.call('mail_preflight')); const kept = await count(su);
  await su.stop(); su = await start(mu); const fresh = await count(su);
  ok(/^RESULT: PASSED\./m.test(again) && kept === 0 && fresh === 0, 'a later self-check without Mail keeps what Mail said, and so does the connector when it is started again', `${kept} ${fresh}`);
  // When Mail then says otherwise, the next self-check with Mail takes the new answer.
  mu.standIns.mail({ accounts: [[mu.facts.accounts.A, 'Alder Works', true, 'x'], [mu.facts.accounts.B, 'Personal', true, 'y'], [mu.facts.accounts.C, 'Old ERP', true, 'z']] });
  const on = String(await su.call('mail_preflight', { with_mail: true })); const back = await count(su);
  ok(/^RESULT: PASSED\./m.test(on) && back === before, 'and when the account is switched on in Mail again, the next self-check with Mail covers it again', `${back} of ${before}`);
  { // An index in which Mail keeps no such table (another version of macOS): the connector cannot make sure, and says so.
    const db = new DatabaseSync(mu.indexFile); db.exec('PRAGMA busy_timeout = 3000'); db.exec('DROP TABLE ews_folders'); db.close(); await sleep(1700);
    const id = numbers(await su.call('mail_search', { account: 'Personal', mailbox: 'INBOX', limit: 5 }))[0];
    const blind = await su.call('mail_move_messages', { ids: [id], to_mailbox: 'Sent Items' });
    const imap = await su.call('mail_move_messages', { ids: [numbers(await su.call('mail_search', { account: 'Alder Works', mailbox: 'INBOX', limit: 5 }))[0]], archive: true });
    ok(blind.isError && /Nothing is moved on the Exchange account "Personal"/.test(blind) && /cannot make sure that the mailbox is on the server/.test(blind) && /^PREVIEW\./.test(imap),
      'where Mail\'s index has no table of the server\'s identifiers, a move on an Exchange account is refused with that reason; other accounts are not held back', `${blind}\n${imap}`.slice(0, 600)); }
  await su.stop();
}

console.log('H3. An account removed from Mail whose mail stays in Mail\'s store (1.1.2)');
{
  // On a second Mac an account removed from Mail left its mail on disk: Mail no longer lists it, and the
  // Mac's list of accounts does not hold it either. In 1.1.1 the self-check with Mail failed for it ("Mail has no
  // account under its identifier") and drafts and changes stayed off for every account. The note of 7 December
  // 2026: such an account is "removed from Mail", read only, never changed, unless Mail lists another account with
  // the same name or address, which keeps the check failing.
  const mr = freshStore('t4r'); const { DatabaseSync } = await import('node:sqlite');
  const RA = mr.facts.accounts.A; const RB = mr.facts.accounts.B; const RC = mr.facts.accounts.C;
  { const db = new DatabaseSync(mr.accountsFile); db.exec(`DELETE FROM ZACCOUNT WHERE ZIDENTIFIER = '${RB}'`); db.close(); }
  // (1.1.2-rc.2, remark 1) The removed account is of the Exchange kind; one of its mailboxes has no identifier
  // of the server in Mail's index, as a mailbox of a removed account may well have.
  { const db = new DatabaseSync(mr.indexFile); db.prepare('DELETE FROM ews_folders WHERE mailbox_id = (SELECT ROWID FROM mailboxes WHERE url = ?)').run(`ews://${RB}/Junk%20Email`); db.close(); }
  const sr = await start(mr); const ri = mr.standIns;
  // (1.5.0-rc.2, small finding a of trial 1) Before Mail has been asked, the status names no mailbox of an Exchange account that
  // is not in the Mac's list of accounts, and does not tell to remove anything: it may be an account removed from Mail.
  const st0 = String(await sr.call('mail_connector_status'));
  ok(/^ {4}[^\n]*: 1 mailbox for which Mail's index holds no identifier of the Exchange server \(nothing is moved into it\)\. It is not named: this account is not in the Mac's list of accounts, and Mail has not been asked yet whether it still has it\./m.test(st0) && !/Junk Email/.test(st0) && !/remove it by hand/.test(st0),
    'small finding a of trial 1: before the self-check with Mail, the mailboxes of an Exchange account not in the Mac\'s list are counted, not named, and nothing is to be removed', (st0.match(/^ {4}.*identifier.*$/m) || [''])[0]);
  const fetchCount = async () => String(await sr.call('mail_fetch_missing', {}));
  const inB = async () => numbers(await sr.call('mail_search', { account: RB, limit: 100 }));
  const before = await inB(); const countBefore = await fetchCount();
  // Mail lists an account with the same address under another identifier: the check still fails, naming both.
  ri.mail({ mode: 'ok', accounts: [[RA, 'Alder Works', true, 'g.tester@alderworks.example'], [RC, 'Old ERP', false, 'z'], ['D4E5F6A7-4444-4DDD-8DDD-000000000004', 'Personal again', true, 'g.tester@personal.example']] }); ri.forget();
  const twin = String(await sr.call('mail_preflight', { with_mail: true }));
  ok(/^RESULT: PASSED FOR READING, NOT PASSED FOR MAIL\./m.test(twin) && new RegExp(`FAIL {2}Mail and the connector agree on which accounts are switched on\\n {8}[^\\n]*\\(${RB}\\): Mail has no account under this identifier, but it lists the account "Personal again" \\(D4E5F6A7-4444-4DDD-8DDD-000000000004\\) with the same address`).test(twin),
    'an account of the store that Mail does not list, while Mail lists one with the same address under another identifier: the check fails and names both identifiers', (twin.match(/^FAIL[^\n]*\n[^\n]*/m) || [twin.split('\n')[1]])[0]);
  // Mail lists no such account: the account is "removed from Mail".
  ri.mail({ accounts: [[RA, 'Alder Works', true, 'g.tester@alderworks.example'], [RC, 'Old ERP', false, 'z']] }); ri.forget();
  const pf = String(await sr.call('mail_preflight', { with_mail: true }));
  const removedLine = new RegExp(`^ {2}g\\.tester@personal\\.example \\(${RB}\\): \\d+ mailboxes, for example [^;\\n]+; in Mail's store only: removed from Mail; read only, never changed; put it on the "do not index" list to hide it$`, 'm');
  ok(/^RESULT: PASSED\./m.test(pf) && /^ok {4}Mail and the connector agree on which accounts are switched on$/m.test(pf) && /Drafts and changes are now switched ON for: Alder Works\./.test(pf) && removedLine.test(pf),
    'an account of the store that neither Mail nor the Mac\'s list of accounts holds, with no account of the same name or address in Mail: the check passes, and the report names it as removed from Mail, read only', (pf.match(/^(RESULT|FAIL|  g\.tester@personal).*$/gm) || []).join(' / '));
  ok(!ri.calls().some((c) => c.args && c.args[0] === RB), 'the self-check with Mail asks Mail nothing about the removed account', JSON.stringify(ri.calls().filter((c) => c.args && c.args[0] === RB)).slice(0, 300));
  const st = String(await sr.call('mail_connector_status'));
  ok(removedLine.test(st) && /^ {2}Alder Works: covered/m.test(st), 'the status has the same one line for it', (st.match(/^ {2}g\.tester@personal.*$/m) || [''])[0]);
  const la = String(await sr.call('mail_list_accounts', {}));
  ok(/^g\.tester@personal\.example +\(REMOVED from Mail on this Mac: its mail is in Mail's store only; read only, never changed\)$/m.test(la) || /^g\.tester@personal\.example\b.*REMOVED from Mail on this Mac/m.test(la), 'the list of accounts marks the removed account (1.4.0, Part 2 item 8)', (la.match(/^g\.tester.*$/m) || [''])[0]);
  ok(!/^ {4}g\.tester@personal\.example:/m.test(st) && !/finding 21/.test(st), 'the status gives a removed account of the Exchange kind no line about mailboxes the server does not have, and no advice of finding 21', (st.match(/^ {4}g\.tester@personal.*$/m) || [''])[0].slice(0, 300));
  const after = await inB();
  ok(before.length > 0 && after.join() === before.join(), 'its mail stays readable and searchable', `${before.length} then ${after.length}`);
  ri.forget();
  const ch = await sr.call('mail_set_status', { ids: [after[0]], read: true });
  const mv = await sr.call('mail_move_messages', { ids: [after[0]], to_mailbox: 'Sent Items' });
  ok(ch.isError && /removed from Mail on this Mac/.test(ch) && /read only/.test(ch) && mv.isError && /removed from Mail on this Mac/.test(mv) && ri.calls().length === 0 && ri.windows().length === 0, 'it is never offered for drafts or changes: a mark and a move are refused, and Mail is asked nothing', `${ch} / ${mv}`);
  ri.forget();
  const rd = String(await sr.call('mail_read_message', { id: 401 }));
  ok(/Mail Files did not ask Mail to download it: the account "[^"]+" was removed from Mail on this Mac: its mail is in Mail's store only, and Mail cannot bring it down/.test(rd) && ri.calls().length === 0, 'a message of it that is not on this Mac is not asked of Mail, with the reason', (rd.match(/^.*did not ask Mail.*$/m) || [rd.slice(0, 200)])[0]);
  const countAfter = await fetchCount();
  ok(/g\.tester@personal\.example|Personal/.test(countBefore) && !/g\.tester@personal\.example/.test(countAfter) && !/Personal/.test(countAfter), 'it is left out of the catch-up: its messages that are not on this Mac are not counted', `${countBefore.split('By account:')[1] || countBefore} => ${countAfter.split('By account:')[1] || countAfter}`.replace(/\n/g, ' ').slice(0, 400));
  // (1.1.2-rc.2, remark 2) The account removed and added again: Mail gives it a new identifier with the same
  // address, and the new one has its own account in the store. That is no twin: the old one is "removed from Mail".
  // (A true mismatch, an account of Mail with the same address and no account in the store, still fails: see above.)
  ri.mail({ accounts: [[RA, 'Alder Works', true, 'g.tester@alderworks.example'], [RC, 'Personal again', false, 'g.tester@personal.example']] }); ri.forget();
  const again = String(await sr.call('mail_preflight', { with_mail: true }));
  ok(/^RESULT: PASSED\./m.test(again) && /^ok {4}Mail and the connector agree on which accounts are switched on$/m.test(again) && removedLine.test(again),
    'an account of the store that Mail does not list, while Mail lists one with the same address that has its own account in the store (removed and added again): the check passes, and the old one is removed from Mail', (again.match(/^(RESULT|FAIL|  g\.tester@personal).*$/gm) || []).join(' / ').slice(0, 400));
  await sr.stop();
}

console.log('H4. Samples for the self-check only from mailboxes that Mail shows (1.1.2)');
{
  // On a second Mac the sample of one account came from a mailbox left in Mail's index that Mail no
  // longer shows (an old mailbox of 2014), and drafts were not offered for that account. The note of
  // 7 December 2026: Mail is asked first which of the candidate mailboxes it shows, for every kind of account, and
  // samples are taken from those only; for "other", up to three are tried. One not shown is reported, not a failure.
  const ms = freshStore('t4s'); const { DatabaseSync } = await import('node:sqlite');
  const SA = ms.facts.accounts.A; const SB = ms.facts.accounts.B;
  await addPlain(ms, { id: 9801, subject: 'Filed under Clients', text: 'A made-up message.', date: '2026-09-20T10:00:00Z' });
  { const db = new DatabaseSync(ms.indexFile); db.exec('PRAGMA busy_timeout = 3000'); const c = db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url = ?').get(`imap://${SA}/Clients`).id; db.prepare('UPDATE messages SET mailbox = ? WHERE ROWID = 9801').run(c); db.close(); }
  const ss = await start(ms); const sx = ms.standIns;
  sx.mail({ unlisted: ['Clients'] }); sx.forget();
  const pf = String(await ss.call('mail_preflight', { with_mail: true }));
  const triedA = sx.calls().filter((c) => c.script === 'check-message' && c.args[0] === SA).map((c) => c.args[1]).sort().join(';');
  const listedFor = sx.calls().filter((c) => c.script === 'mailbox-listed').map((c) => c.args[0]);
  ok(/^RESULT: PASSED\./m.test(pf) && /Drafts and changes are now switched ON for: Alder Works, Personal\./.test(pf) && triedA === 'Archive;Clients/Açaí Projekt;INBOX;Sent Messages',
    'a mailbox that Mail does not show, which would have been the first "other" one: no sample is taken from it, the next one is taken, and the check passes', `${triedA} / ${(pf.match(/^(RESULT|FAIL).*$/gm) || []).join(' / ')}`);
  ok(/Mailboxes that Mail does not show, so no sample was taken from them \(this is not a failure\): Alder Works\/Clients$/m.test(pf), '... and the report names it', (pf.match(/^.*Mail does not show.*$/m) || [''])[0]);
  ok(listedFor.includes(SA) && listedFor.includes(SB) && sx.calls().filter((c) => c.script === 'check-message').every((c) => sx.calls().some((l) => l.script === 'mailbox-listed' && l.args[0] === c.args[0] && l.args.slice(1).includes(c.args[1]))),
    'Mail is asked which mailboxes it shows for every kind of account (other IMAP and Exchange here), and every sample comes from a mailbox it was asked about', listedFor.join());
  // An account none of whose candidate mailboxes Mail shows has no confirmed sample, and stays off.
  sx.mail({ unlisted: ['INBOX', 'Sent Items'] }); sx.forget();
  const pf2 = String(await ss.call('mail_preflight', { with_mail: true }));
  ok(/^RESULT: PASSED\./m.test(pf2) && /Drafts and changes are now switched ON for: Alder Works\./.test(pf2) && /NOT available for Personal: no message in a mailbox that Mail shows to try with/.test(pf2) && !sx.calls().some((c) => c.script === 'check-message' && ['INBOX', 'Sent Items'].includes(c.args[1])),
    'an account in which Mail shows none of the mailboxes there is a message to try with: no sample from them, and drafts and changes stay off for that account only', (pf2.match(/^.*(Drafts and changes: available|switched ON).*$/gm) || []).join(' / '));
  sx.mail({ unlisted: [] });
  await ss.stop();
}

console.log('H5. Mailboxes of iCloud, Google and other IMAP accounts that Mail no longer shows (1.1.2, finding 23)');
{
  // Finding 23 was seen on the Exchange account: an entry left in Mail's index after the folder was deleted on the
  // server, which Mail no longer shows. The note of 7 December 2026: the same for iCloud, Google and other IMAP
  // accounts. Reported as left in Mail's index, nothing to do; nothing is ever moved into it; at most 20 asked for one
  // account.
  const ml = freshStore('t4l'); const { DatabaseSync } = await import('node:sqlite');
  const LA = ml.facts.accounts.A;
  { const db = new DatabaseSync(ml.indexFile); db.exec('PRAGMA busy_timeout = 3000'); const ins = db.prepare('INSERT INTO mailboxes (url) VALUES (?)'); for (let i = 1; i <= 25; i++) ins.run(`imap://${LA}/Extra%20${String(i).padStart(2, '0')}`); db.close(); }
  const sl = await start(ml); const lx = ml.standIns;
  lx.mail({ unlisted: ['Clients'] }); lx.forget();
  const pf = String(await sl.call('mail_preflight', { with_mail: true }));
  const askedA = lx.calls().filter((c) => c.script === 'mailbox-listed' && c.args[0] === LA).map((c) => c.args.slice(1));
  ok(/^RESULT: PASSED\./m.test(pf) && askedA.length === 1 && askedA[0].length === 20 && askedA[0].includes('Clients') && ['INBOX', 'Sent Messages', 'Archive', 'Clients/Açaí Projekt'].every((n) => askedA[0].includes(n)),
    'for an IMAP account Mail is asked once, for at most 20 mailboxes, the ones the samples may come from among them', JSON.stringify(askedA).slice(0, 300));
  const leftL = await sl.call('mail_create_mailbox', { account: 'Alder Works', name: 'Clients' });
  ok(leftL.isError && /has no mailbox "Clients" any more, but its name is still taken in Mail's index\. "Alder Works\/Clients" in Mail's index is only a left-over: Mail did not show it[^.]*\..*Choose another name\. Nothing was asked of Mail\./.test(leftL) && !/Microsoft/.test(leftL), 'the same on an IMAP account: called a left-over, and another name asked for (1.5.0)', leftL);
  ok(/Mailboxes of iCloud, Google and other IMAP accounts: 20 asked, 1 not shown by Mail \(left in its index: nothing to do\)/.test(pf), '... and the report gives the counts', (pf.match(/^.*Mailboxes of iCloud.*$/m) || [''])[0]);
  const st = String(await sl.call('mail_connector_status'));
  ok(/^ {4}Alder Works: 1 mailbox left in Mail's index \(Mail did not show it when the self-check with Mail of \d{4}-\d\d-\d\d asked\): Clients\. Nothing to do, and nothing is moved into it\.$/m.test(st), 'the status names it as left in Mail\'s index, with nothing to do', (st.match(/^ {4}Alder Works:.*$/m) || [''])[0]);
  const id = numbers(await sl.call('mail_search', { account: 'Alder Works', mailbox: 'INBOX', limit: 5 }))[0];
  lx.forget();
  const mv = await sl.call('mail_move_messages', { ids: [id], to_mailbox: 'Clients' });
  const mv2 = await sl.call('mail_move_messages', { ids: [id], to_mailbox: 'Clients/Açaí Projekt' });
  ok(mv.isError && /Nothing is moved into "Alder Works\/Clients": it is an entry left in Mail's index that Mail does not show/.test(mv) && /Nothing was asked of Mail/.test(mv) && !/confirm_token/.test(mv) && /^PREVIEW\./.test(String(mv2)) && lx.calls().length === 0 && lx.windows().length === 0,
    'nothing is moved into it, before any preview; a mailbox that Mail shows is not held back', `${mv} / ${String(mv2).slice(0, 80)}`);
  const leftParent = await sl.call('mail_create_mailbox', { account: 'Alder Works', parent: 'Clients', name: 'Trial X' });
  ok(leftParent.isError && /Mail does not show "Alder Works\/Clients": it is an entry left in Mail's index/.test(leftParent) && /Nothing was asked of Mail/.test(leftParent) && lx.calls().length === 0 && lx.windows().length === 0,
    'a parent that is an entry left in Mail\'s index: refused before any preview (1.2.0)', leftParent);
  lx.mail({ unlisted: [] });
  await sl.stop();
}

console.log('H6. A tree of mailboxes left in Mail\'s index, and what Mail cannot bring down (1.1.2-rc.2, points 3 and 4)');
{
  // On a second Mac one iCloud account had 344 mailboxes in Mail's index, most of them a tree under an old
  // mailbox of 2014 that Mail no longer shows; the 20 asked never reached most of it. Points 3 and 4 of 7 December
  // 2026: a mailbox under one that Mail does not show is left too, without asking; shorter paths are asked first
  // (after the mailboxes of the samples); a name shared in part counts for nothing; the catch-up and fetching leave
  // such mailboxes out.
  const mt = freshStore('t4t'); const { DatabaseSync } = await import('node:sqlite');
  const TA = mt.facts.accounts.A;
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
  await addPlain(mt, { id: 9811, subject: 'Filed under Clients', text: 'A made-up message.', date: '2026-09-21T10:00:00Z' });
  await addPlain(mt, { id: 9812, subject: 'Filed under Extra 01', text: 'A made-up message.', date: '2026-09-22T10:00:00Z' });
  {
    const db = new DatabaseSync(mt.indexFile); db.exec('PRAGMA busy_timeout = 3000');
    const ins = db.prepare('INSERT INTO mailboxes (url) VALUES (?)');
    for (const p of ['Old Tree', 'Old Tree/One', 'Old Tree/One/Deep', 'Old Tree/Two', 'Old Treehouse', 'Old Treehouse/Room', ...Array.from({ length: 20 }, (_, i) => `Clients/Extra ${String(i + 1).padStart(2, '0')}`)]) ins.run(`imap://${TA}/${enc(p)}`);
    const row = (p) => db.prepare('SELECT ROWID AS id FROM mailboxes WHERE url = ?').get(`imap://${TA}/${enc(p)}`).id;
    db.prepare('UPDATE messages SET mailbox = ? WHERE ROWID = 9811').run(row('Clients'));
    db.prepare('UPDATE messages SET mailbox = ? WHERE ROWID = 9812').run(row('Clients/Extra 01'));
    db.prepare('UPDATE messages SET mailbox = ? WHERE ROWID = 401').run(row('Old Tree/One/Deep')); // a message not on this Mac
    db.close();
  }
  const st6 = await start(mt); const tx = mt.standIns;
  tx.mail({ unlisted: ['Old Tree'] }); tx.forget();
  const pf = String(await st6.call('mail_preflight', { with_mail: true }));
  const askedA = tx.calls().filter((c) => c.script === 'mailbox-listed' && c.args[0] === TA).map((c) => c.args.slice(1));
  ok(/^RESULT: PASSED\./m.test(pf) && askedA.length === 1 && askedA[0].length === 20 && askedA[0].includes('Old Tree') && askedA[0].includes('Old Treehouse') && !askedA[0].includes('Old Tree/One'),
    'after the mailboxes of the samples, the shorter paths are asked first, so that the 20 reach the top of a tree', JSON.stringify(askedA).slice(0, 400));
  ok(/Mailboxes of iCloud, Google and other IMAP accounts: 20 asked, 1 not shown by Mail \(left in its index: nothing to do\); 3 more under it, not asked, count as left too/.test(pf), '... and the report counts the mailboxes under it', (pf.match(/^.*Mailboxes of iCloud.*$/m) || [''])[0]);
  const st = String(await st6.call('mail_connector_status'));
  ok(/^ {4}Alder Works: 4 mailboxes left in Mail's index \(Mail did not show them when the self-check with Mail of \d{4}-\d\d-\d\d asked, or they lie under one it did not show\): Old Tree and the 3 mailboxes under it\. Nothing to do, and nothing is moved into them\.$/m.test(st),
    'the status names the tree by its top mailbox, with the count of those under it, and not "Old Treehouse", whose name begins the same', (st.match(/^ {4}Alder Works:.*$/m) || [''])[0]);
  const id = numbers(await st6.call('mail_search', { account: 'Alder Works', mailbox: 'INBOX', limit: 5 }))[0];
  tx.forget();
  const mv = await st6.call('mail_move_messages', { ids: [id], to_mailbox: 'Old Tree/One/Deep' });
  const mv2 = await st6.call('mail_move_messages', { ids: [id], to_mailbox: 'Old Treehouse/Room' });
  ok(mv.isError && /Nothing is moved into "Alder Works\/Old Tree\/One\/Deep": it is an entry left in Mail's index that Mail does not show/.test(mv) && !/confirm_token/.test(mv) && /^PREVIEW\./.test(String(mv2)) && tx.calls().length === 0 && tx.windows().length === 0,
    'nothing is moved into a mailbox under one that Mail does not show, before any preview; a mailbox whose name only begins the same is not held back', `${mv} / ${String(mv2).slice(0, 80)}`);
  // (Point 4) The catch-up and fetching leave out what Mail does not show.
  tx.forget();
  const cnt = String(await st6.call('mail_fetch_missing', {}));
  ok(/^Left out: 1 message not on this Mac in 1 mailbox that Mail does not show \(left in Mail's index, or under such a mailbox\)\. Mail cannot bring down what it does not have\.$/m.test(cnt) && !/Old Tree/.test(cnt) && tx.calls().length === 0,
    'the catch-up leaves out a mailbox that Mail does not show, and its count says how many were left out and why', (cnt.match(/^(COUNT|Left out|Every).*$/gm) || [cnt.slice(0, 200)]).join(' / '));
  const rd = String(await st6.call('mail_read_message', { id: 401 }));
  ok(/Mail Files did not ask Mail to download it: "Alder Works\/Old Tree\/One\/Deep" is a mailbox left in Mail's index that Mail does not show \(it lies under "Alder Works\/Old Tree", which Mail does not show\): Mail cannot bring down what it does not have/.test(rd) && tx.calls().length === 0,
    'a message there that is not on this Mac is not asked of Mail, with the reason', (rd.match(/^.*did not ask Mail.*$/m) || [rd.slice(0, 200)])[0]);
  tx.mail({ unlisted: [] });
  await st6.stop();
}

console.log('H4. Messages scheduled with Send Later are left alone (1.4.0-rc.3, point 3)');
{
  const mk = freshStore('t4later'); const L = 'D1B2C3D4-4444-4DDD-8DDD-000000000004'; let byId = '';
  { const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(mk.indexFile); const ins = db.prepare('INSERT INTO mailboxes (url, total_count, unread_count) VALUES (?, 0, 0)');
    for (const u of [`local://${L}/SendLater`, `ews://${B}/Send%20Later`, `imap://${A}/Clients/SendLater`, `ews://${B}/Plain%20one`, `imap://${A}/Quiet`]) { const id = Number(ins.run(u).lastInsertRowid); if (u.startsWith('ews')) db.prepare('INSERT INTO ews_folders (folder_id, mailbox_id, sync_state) VALUES (?, ?, ?)').run(`AAMkAG${'MadeUpLater'.repeat(10)}${String(id).padStart(4, '0')}`, id, 'made-up-sync-state'); if (u.endsWith('Send%20Later')) byId = `AAMkAG${'MadeUpLater'.repeat(10)}${String(id).padStart(4, '0')}`; }
    db.close(); }
  await addPlain(mk, { account: L, mailbox: 'SendLater', id: 9501, subject: 'Goes out on Monday', text: 'A made-up scheduled message.', from: ['G Tester', mk.facts.me.A] });
  const gone = await addPlain(mk, { account: L, mailbox: 'SendLater', id: 9502, subject: 'Not on this Mac', text: 'x', from: ['G Tester', mk.facts.me.A] }); void gone;
  await addPlain(mk, { account: B, mailbox: 'Send Later', id: 9503, subject: 'Goes out on Tuesday', text: 'A made-up scheduled message.', from: ['G Tester', mk.facts.me.B] });
  await addPlain(mk, { account: B, id: 9504, subject: 'An ordinary one', text: 'A made-up message.' });
  const find = (d, n) => fs.readdirSync(d, { recursive: true }).map(String).find((x) => x.endsWith(n));
  { const d = path.join(mk.vdir, L); fs.rmSync(path.join(d, find(d, '9502.emlx'))); }
  const sl = await start(mk); const tl = mk.standIns; const ask = (...x) => sl.call(...x);
  await ask('mail_preflight', { with_mail: true }); tl.forget(); tl.answer('yes');
  const WORDS = /Mail Files leaves messages scheduled with Send Later alone\. To cancel or change one, open Send Later in Mail and do it there by hand\./;
  const left = (t) => t.isError && WORDS.test(t) && !/PREVIEW|confirm_token/.test(t);
  for (const [tool, args, what] of [
    ['mail_move_messages', { ids: [9501], to_mailbox: 'INBOX' }, 'a move out of "SendLater" on this Mac'],
    ['mail_move_messages', { ids: [9503], to_mailbox: 'Plain one' }, 'a move out of "Send Later" at the top level of an account'],
    ['mail_move_messages', { ids: [9504, 9503], to_mailbox: 'Plain one' }, 'a move of several, one of them scheduled: none is moved'],
    ['mail_move_messages', { ids: [9503], archive: true }, 'archiving a scheduled message'],
    ['mail_move_messages', { ids: [9504], to_mailbox: 'send later' }, 'a move into it, named in small letters'],
    ['mail_move_messages', { ids: [9504], to_mailbox: 'Personal/SendLater' }, 'a move into it, named with its account and without the blank'],
    ['mail_move_messages', { ids: [101], to_mailbox: 'On My Mac/SendLater' }, 'a move into the one on this Mac from another account'],
    ['mail_move_messages', { ids: [9504], to_mailbox: byId }, 'a move into it, named by its identifier on the Exchange server'],
    ['mail_delete_messages', { ids: [9501] }, 'moving a scheduled message on this Mac to the Trash'],
    ['mail_delete_messages', { ids: [9504, 9503] }, 'moving several to the Trash, one of them scheduled: none is moved'],
    ['mail_create_mailbox', { account: 'Personal', parent: 'Send Later', name: 'Inside' }, 'making a mailbox inside it'],
    ['mail_create_mailbox', { account: 'On My Mac', parent: 'SendLater', name: 'Inside' }, 'making one inside it on this Mac'],
    ['mail_create_mailbox', { account: 'Personal', parent: byId, name: 'Inside' }, 'making one inside it, named by its identifier'],
    ['mail_rename_mailbox', { account: 'Personal', mailbox: byId, new_name: 'Other' }, 'renaming it, named by its identifier'],
    ['mail_delete_mailbox', { account: 'Personal', name: byId }, 'deleting it, named by its identifier'],
    ['mail_rename_mailbox', { account: 'Personal', mailbox: 'Send Later', new_name: 'Other' }, 'renaming it'],
    ['mail_rename_mailbox', { account: 'On My Mac', mailbox: 'SendLater', new_name: 'Other' }, 'renaming it on this Mac'],
    ['mail_delete_mailbox', { account: 'Personal', name: 'Send Later' }, 'deleting it'],
    ['mail_delete_mailbox', { account: 'On My Mac', name: 'SendLater' }, 'deleting it on this Mac'],
    ['mail_set_status', { ids: [9503], read: true }, 'marking a scheduled message as read'],
    ['mail_set_status', { ids: [9504, 9501], flagged: true }, 'flagging several, one of them scheduled: none is flagged'],
  ]) { const t = await ask(tool, args); ok(left(t) && tl.calls().length === 0 && tl.windows().length === 0, `Send Later: ${what} is refused in plain words, before any preview or window, and Mail is asked nothing`, String(t).slice(0, 300)); tl.forget(); }
  // (1.4.0-rc.4, the answers to the questions on Send Later) The name, the original of a draft by Mail, the download.
  const NAME = /"(send later|Send Later|SendLater)" is the name of the mailbox in which Mail itself keeps messages scheduled with Send Later, and Mail Files would leave a mailbox of that name alone from then on\. Choose another name, or make it inside another mailbox\. Nothing was asked of Mail\./;
  for (const [tool, args, what] of [
    ['mail_create_mailbox', { account: 'Personal', name: 'Send Later' }, 'a new mailbox "Send Later" on the Exchange account'],
    ['mail_create_mailbox', { account: 'Alder Works', names: ['Plain two', 'SendLater'] }, 'one of several new ones named "SendLater"'],
    ['mail_rename_mailbox', { account: 'Personal', mailbox: 'Plain one', new_name: 'send later' }, 'a rename to it, in small letters'],
    ['mail_rename_mailbox', { account: 'Alder Works', mailbox: 'Quiet', new_name: 'Send Later' }, 'a rename to it on iCloud'],
  ]) { const t = await ask(tool, args); ok(t.isError && NAME.test(t) && !/confirm_token/.test(t) && tl.calls().length === 0, `Send Later: ${what}, at the top level of an account, is refused: the name is Mail's own`, String(t).slice(0, 300)); tl.forget(); }
  const inIn = await ask('mail_create_mailbox', { account: 'Personal', parent: 'Plain one', name: 'Send Later' });
  ok(/^PREVIEW\./.test(inIn), 'inside another mailbox the name may be given', String(inIn).slice(0, 200)); tl.forget();
  for (const args of [{ kind: 'reply', message: 9503, body: 'An answer.' }, { kind: 'forward', message: 9501, account: 'Personal', to: 'p.raman@harbour-legal.example', body: 'See below.' }]) {
    const t = await ask('mail_create_draft', args);
    ok(t.isError && new RegExp(`^Error: #${args.message} is scheduled with Send Later, and Mail Files leaves such a message alone: it asks Mail nothing about it\\..*Mail itself would be asked to make the ${args.kind} from that message\\. To go on: read its text with mail_read_message and quote it by hand in a new draft`).test(t) && tl.calls().length === 0, `Send Later: a scheduled message as the original of a ${args.kind} by Mail: refused, with why and how to go on, and Mail is asked nothing`, String(t).slice(0, 400)); tl.forget();
  }
  const away = await ask('mail_read_message', { id: 9502 });
  ok(/Mail Files did not ask Mail to download it: it is scheduled with Send Later, and Mail Files leaves such a message alone \(open it in Mail by hand\)\./.test(away) && tl.calls().length === 0, 'reading a scheduled message that is not on this Mac: Mail is not asked to bring it down, and the reply says why', String(away).slice(0, 400)); tl.forget();
  const inner = await ask('mail_move_messages', { ids: [101], to_mailbox: 'Clients/SendLater' });
  ok(/^PREVIEW\./.test(inner) && /To: {3}Alder Works\/Clients\/SendLater/.test(inner), 'a mailbox of the user\'s own called "SendLater" inside another mailbox is an ordinary mailbox: the preview is given', String(inner).slice(0, 200));
  const rd = await ask('mail_read_message', { id: 9501 });
  ok(/Mailbox: scheduled \| On My Mac\/SendLater/.test(rd) && /A made-up scheduled message\./.test(rd), 'reading a scheduled message is allowed, and it is marked "scheduled", not "received"', String(rd).slice(0, 300));
  const cnt = String(await ask('mail_fetch_missing', {}));
  ok(!/On My Mac/.test(cnt) && tl.calls().length === 0, 'a scheduled message that is not on this Mac is not among those Mail would be asked to bring down, like a draft', cnt.slice(0, 300));
  await sl.stop();
}

console.log('I. The log, and what was never done');
{
  const log = String(await call('mail_access_log', { lines: 1000 }));
  for (const [rx, name] of [[/\| DRAFT +\| Reunião de março: ordem do dia \| new draft on Alder Works, to marta@lindqvist-law\.example, jonas\.aberg@lindqvist-law\.example, 2 attachment\(s\); left in Drafts, not sent/, 'a new draft, with account, recipients and "not sent"'], [/\| DRAFT +\| #1204 Re: Draft settlement terms \| reply draft on Alder Works; left in Drafts, not sent/, 'a reply draft, with the message it answers'], [/\| DRAFT +\| #15021 Fwd: RE: Draft settlement terms \| forward draft on Alder Works, to p\.raman@harbour-legal\.example, 1 attachment\(s\)/, 'a forward draft'],
    [/\| MARK +\| #101 Draft settlement terms \| marked as read/, 'a mark'], [/\| PREVIEW +\| move #101 #102 #1204 \| to Alder Works\/Archive/, 'a preview of a move'], [/\| REFUSED +\| mail_move_messages \| The user chose "Do not move" in the window on the Mac\. Nothing was changed\./, 'a "no" in the window'], [/\| REFUSED +\| mail_move_messages \| There was no answer in the window on the Mac within 45 seconds, or the window was closed/, 'a window not answered'],
    [/\| MOVE +\| #1204 Re: Draft settlement terms \| Alder Works\/INBOX -> Alder Works\/Archive \(now #\d+\); approved in the window on the Mac/, 'a move, from where to where, with the new number'], [/\| DELETE +\| #303 Договор поставки \| Alder Works\/INBOX -> Alder Works\/Deleted Messages \(the Trash\) \(now #\d+\); the first of 2, moved alone and seen in its new place before the others were asked for; approved in the window on the Mac/, 'a move to the Trash'], [/\| REFUSED +\| mail_delete_messages \| \d messages? (is|are) already in the Trash/, 'the refusal to touch the Trash'],
    [/\| REFUSED +\| mail_create_mailbox \| Mail Files does not make a mailbox "On My Mac"/, 'a mailbox that was not made'], [/\| REFUSED +\| mail_set_status \| Mail is not open, and this goes through Mail/, 'Mail closed'], [/\| REFUSED +\| mail_set_status \| Mail did not answer within 8 seconds/, 'Mail not answering'], [/\| ERROR +\| mail request \| stopped after 2 of 5: Mail refused the request/, 'a series that stopped'], [/\| CHECK +\| with Mail \| passed: \d+ of \d+ checks; drafts and changes on/, 'the self-check with Mail'], [/\| REFUSED +\| mail_create_draft \| Creating drafts is switched off/, 'a draft refused before the self-check']])
    ok(rx.test(log), `the log holds ${name}`);
  ok(!/Please find the agenda|Clause 4 is fine now|Priya, for your file|Até breve/.test(log), 'the log never holds the text of a draft');
  const all = fs.readFileSync(`${made.standIns.env.FAKE_MAIL_CALLS}.all`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).script);
  const kinds = [...new Set(all)].sort().join();
  ok(all.length > 60 && kinds === 'accounts,check-message,draft-new,draft-reply,fetch-message,mailbox-listed,make-mailbox,move,open-viewer,probe,rename-mailbox,rules-naming,select-mailbox,set-status,ui-click-new,ui-click-popup,ui-click-popup-number,ui-close-popup,ui-find-window,ui-location,ui-location-items,ui-popup-state,ui-press,ui-set-name,ui-window-texts,ui-windows,visible-windows', `in the whole run Mail was asked ${all.length} things, of these kinds and no other: ${kinds.replace(/,/g, ', ')}. Nothing that sends, deletes or empties`, kinds);
  ok(fs.readdirSync(path.join(made.data, 'outgoing')).length >= 4 && !fs.existsSync(path.join(made.data, 'mail-request.lock')), 'the texts and files handed to Mail are kept for a day in the connector\'s own data folder; no lock is left behind');
}
await s.stop();
void part; void sleep;
done();
