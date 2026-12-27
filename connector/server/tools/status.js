// Housekeeping: the status report, the access log and the self-check.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { RO } from '../core/server.js';
import { indexProgress, indexPass, readingAttachments } from '../core/background.js';
import { COVERED, LIMITS } from '../lib/docs/read.js';
import { runPreflight, preflightPassed } from '../preflight.js';
import { loadFonts } from '../lib/ttf.js';
import { showSize } from '../lib/content.js';
import { showDate, plural, showInUse } from '../core/show.js';
import { CAP, SWITCH_ON_LINE, SWITCH_UNKNOWN_LINE } from './act.js';
import { ignoredTestSettings } from '../lib/config.js';
import { removedWords, SCHEDULED_SAYS } from '../lib/store.js';
import { credentialLine } from './credential.js';
import { NAME_SET_AT, noNameWhy } from '../core/serverdraft.js';
import { deletedOn } from '../core/deleted.js';
import { settingsBack } from '../core/settingsback.js';
import { HOSTS, lastUsed } from '../lib/net.js';

export const TOOL_COUNT = 25;

export default function register(ctx, tool) {
  tool('mail_connector_status', {
    title: 'Status of the connector',
    description: "Shows the connector's setup on this Mac: whether Mail's store can be read, the accounts covered, the search index and how far it has been built, the self-check, and the settings.",
    inputSchema: {}, annotations: RO,
  }, async () => {
    const back = settingsBack(ctx); // (1.5.3, point 5) said first
    const out = [...back, ...(back.length ? [''] : []), `Mail Files connector ${ctx.version} on ${os.hostname()}`];
    const ignored = ignoredTestSettings();
    if (ignored.length) out.push(`WARNING: settings that exist only for the tests are set on this Mac and are IGNORED: ${ignored.join(', ')}. They should not be set here. Take them out of the connector's settings or of the place they were set.`, '');
    out.push(showInUse(ctx), '');
    out.push('It cannot send: there is no such function in it. It reads Mail\'s store directly and never writes to it. Drafts and changes are made by asking the Mail application, one small request at a time, or, for an account whose credential is set, drafts on iCloud, Google and Exchange and folders on Exchange straight on its server.', '');
    let readable = false; let cannotTell = false; // (cannotTell: the Mac's list of accounts does not say which accounts have Mail switched on)
    try {
      ctx.store.refresh();
      readable = true;
      const c = ctx.store.counts(); const mb = ctx.store.mailboxes();
      out.push(`Mail's store: ${ctx.store.vdir}`, `  readable: yes. The connector works from a private copy of Mail's index in its own data folder (taken ${ctx.store.copies} time(s) since this copy of the connector started; the last one at ${showDate(new Date(ctx.store.copiedAt))}).`,
        `  ${plural(c.messages, 'message')} in the index; the newest was received ${showDate(c.newest)}.`, `  layout: ${ctx.store.layoutSummary()}`);
      out.push('', 'Accounts:');
      for (const a of mb.accounts) out.push(a.removed ? `  ${removedWords(a)}${a.noIndex ? '; it is on the "do not index" list' : ''}` : `  ${a.name}: ${a.off ? 'switched off in Mail on this Mac, not covered' : `covered, ${plural(a.mailboxes.length, 'mailbox', 'mailboxes')}`}${a.noIndex ? ', on the "do not index" list' : ''}${a.inList || a.local ? '' : " (not in the Mac's list of accounts; shown by its main address)"}${a.off || a.local ? '' : `; kind: ${a.kindLabel}`}`);
      for (const a of mb.accounts.filter((x) => !x.off)) for (const b of a.mailboxes) if (b.kind === 'scheduled') out.push(`    ${a.name}: ${SCHEDULED_SAYS}, ${plural(ctx.store.countIn(b.id), 'message')}.`);
      // Mailboxes of an Exchange account for which Mail holds no identifier of the server: they exist on this Mac only.
      // (1.1.2-rc.2) Not for an account removed from Mail: Mail has none of its mailboxes, and was never asked.
      for (const a of mb.accounts.filter((x) => x.scheme === 'ews' && !x.off && !x.removed)) {
        // (1.4.0-rc.4, finding l) Those Mail Files deleted itself, through Microsoft Graph, are named as that. One that Mail said
        // it shows stays among the ones Mail shows.
        const lacking = a.mailboxes.filter((b) => b.onServer === false);
        const byUs = lacking.filter((b) => b.listed !== true && deletedOn(ctx, b)); const gone = lacking.filter((b) => !byUs.includes(b));
        if (byUs.length) out.push(`    ${a.name}: ${byUs.map((b) => `${b.path}: deleted by Mail Files on ${deletedOn(ctx, b)}, left in Mail's index`).join('; ')}. There is nothing to remove in Mail, and nothing is moved into ${byUs.length === 1 ? 'it' : 'them'}.`);
        // (1.1.0, finding 23) Told apart by what Mail said at the last self-check with Mail.
        const shown = gone.filter((b) => b.listed === true); const left = gone.filter((b) => b.listed === false); const unknown = gone.filter((b) => b.listed !== true && b.listed !== false);
        const day = (list) => String(list[0].listedWhen || '').slice(0, 10);
        if (shown.length) out.push(`    ${a.name}: ${plural(shown.length, 'mailbox that Mail shows on this Mac and the Exchange server does not have (nothing is moved into it)', 'mailboxes that Mail shows on this Mac and the Exchange server does not have (nothing is moved into them)')}: ${shown.map((b) => b.path).join('; ')}. ${shown.length === 1 ? 'It' : 'Such a mailbox'} can make Mail crash when Account Info is opened in Mail (finding 21): remove ${shown.length === 1 ? 'it' : 'them'} by hand in Mail at once, and do not open Account Info meanwhile.`);
        if (left.length) out.push(`    ${a.name}: ${plural(left.length, 'entry', 'entries')} left in Mail's index after the folder was deleted on the Exchange server (Mail did not show ${left.length === 1 ? 'it' : 'them'} when the self-check with Mail of ${day(left)} asked): ${left.map((b) => b.path).join('; ')}. There is nothing to remove in Mail, and nothing is moved into ${left.length === 1 ? 'it' : 'them'}. Until this is known to be harmless, do not open Account Info in Mail while ${left.length === 1 ? 'it is' : 'they are'} in Mail's index.`);
        // (1.5.0-rc.2, small finding a of trial 1) An account not in the Mac's list may have been removed from Mail: until Mail has been
        // asked, its mailboxes are counted, not named, and nothing is to be removed.
        if (unknown.length && a.removedUnknown) out.push(`    ${a.name}: ${plural(unknown.length, 'mailbox', 'mailboxes')} for which Mail's index holds no identifier of the Exchange server (nothing is moved into ${unknown.length === 1 ? 'it' : 'them'}). ${unknown.length === 1 ? 'It is' : 'They are'} not named: this account is not in the Mac's list of accounts, and Mail has not been asked yet whether it still has it. If Mail no longer has it, there is nothing to do. The self-check with Mail (mail_preflight with with_mail set to true) tells.`);
        else if (unknown.length) out.push(`    ${a.name}: ${plural(unknown.length, 'mailbox', 'mailboxes')} for which Mail's index holds no identifier of the Exchange server (nothing is moved into ${unknown.length === 1 ? 'it' : 'them'}): ${unknown.map((b) => b.path).join('; ')}. Each is either a mailbox made on this Mac only, which Mail shows and which can make Mail crash when Account Info is opened (finding 21): remove it by hand in Mail and do not open Account Info meanwhile; or an entry left in Mail's index after the folder was deleted on the server, which Mail no longer shows: then there is nothing to do. The self-check with Mail (mail_preflight with with_mail set to true) tells them apart.`);
        if (lacking.length) { /* said above */ } else if (a.mailboxes.some((b) => b.onServer == null)) out.push(`    ${a.name}: Mail's index does not say which of its mailboxes the Exchange server has, so nothing is moved on this account.`);
      }
      // (1.1.2, finding 23 for iCloud, Google and other IMAP accounts) Entries left in Mail's index that Mail does not show.
      for (const a of mb.accounts.filter((x) => x.scheme !== 'ews' && !x.local && !x.off && !x.removed)) {
        const left = a.mailboxes.filter((b) => b.listed === false);
        // (1.1.2-rc.2, point 3 of the check) Named by the uppermost mailbox of each tree, with the count of those under it.
        const roots = new Map(); for (const b of left) { const r = b.leftRoot || b.path; roots.set(r, (roots.get(r) || 0) + 1); }
        const under = left.some((b) => b.leftRoot && b.leftRoot !== b.path);
        if (left.length) out.push(`    ${a.name}: ${plural(left.length, 'mailbox', 'mailboxes')} left in Mail's index (Mail did not show ${left.length === 1 ? 'it' : 'them'} when the self-check with Mail of ${String(left[0].listedWhen || '').slice(0, 10)} asked${under ? ', or they lie under one it did not show' : ''}): ${[...roots].map(([r, n]) => (n > 1 ? `${r} and the ${plural(n - 1, 'mailbox', 'mailboxes')} under it` : r)).join('; ')}. Nothing to do, and nothing is moved into ${left.length === 1 ? 'it' : 'them'}.`);
      }
      if (mb.note) out.push(`  ${mb.note}`);
      cannotTell = mb.accounts.some((a) => !a.local && a.inList && a.enabled === null);
    } catch (e) { out.push(`Mail's store: ${ctx.store.mailFolder}`, `  readable: NO. ${e.message}`); }
    out.push('', 'Search index (for words inside messages and inside attached documents):');
    const passed = preflightPassed(ctx.dataDir, ctx.version, ctx.store.mailFolder);
    if (readable) {
      const p = indexProgress(ctx);
      if (p) out.push(`  ${p.done.toLocaleString('en-GB')} of ${p.total.toLocaleString('en-GB')} messages read${p.complete ? ' (complete)' : ''}; not on this Mac when the index read them, and so known by sender and subject only: ${p.absent.toLocaleString('en-GB')} (as it was when each was read; attachments are not counted in it)${p.failed ? `; ${p.failed} could not be read` : ''}. Size on disk: ${showSize(p.bytes)}.`);
      // (1.1.0) How many are not on this Mac now: the index counts what it found when it read each message and does
      // not look again; mail_fetch_missing counts the disk as it is (the question of 30 November 2026).
      out.push(ctx.fetchCount ? `  Not on this Mac now, as mail_fetch_missing ${ctx.fetchCount.estimate ? 'left it' : 'counted'} at ${showDate(ctx.fetchCount.when)}: ${plural(ctx.fetchCount.none, 'message')}, and ${plural(ctx.fetchCount.part, 'message')} only in part.` : '  How many messages are not on this Mac now (the line above counts what the index found when it read them): mail_fetch_missing counts them, asking Mail nothing.');
      if (ctx.catchUpLine && ctx.catchUpLine()) out.push(`  ${ctx.catchUpLine()}`); // (1.1.0) the catch-up in the background
      if (!ctx.backgroundIndex) out.push('  Reading in the background is switched off in the settings.');
      else if (ctx.bg.blocked) out.push(`  NOTHING NEW IS READ: ${ctx.bg.blocked}.`);
      else if (!ctx.bg.allowed) out.push('  Not being built yet: it starts once the self-check (mail_preflight) has passed on this Mac.');
      else if (ctx.bg.running) out.push(`  Being read now by this copy of the connector; ${ctx.bg.pending.toLocaleString('en-GB')} messages to go.`);
      else if (ctx.bg.last) out.push(`  Last pass ${showDate(ctx.bg.last.when)}: ${ctx.bg.last.read} read, ${ctx.bg.last.removed} removed, in ${Math.round(ctx.bg.last.ms / 1000)} s.`);
      else out.push(ctx.bg.worker === false && ctx.bg.startedAt ? '  Another running copy of the connector (another Claude window) is doing the reading.' : '  The first pass starts shortly after the connector does.');
      // (1.5.3, point 1) How far the own list of files has got.
      if (p) { const o = p.own; out.push(`  Mail Files' own list of files (for has_attachment and attachment_name): ${o.looked.toLocaleString('en-GB')} of ${plural(p.total, 'message')} looked at${o.looked >= p.total ? ' (complete)' : ''}; it holds ${plural(o.files, 'file')} and ${plural(o.pictures, 'picture inside the text', 'pictures inside the text')}.`);
        // (1.5.3-rc.2, point 6) The two apart: what is lacking of a message the list knows, and the messages it does not know.
        const only = o.part - o.lack;
        if (o.part) out.push(`    ${plural(o.part, 'message')} ${o.part === 1 ? 'holds' : 'hold'} at least one attachment that is not on this Mac (the list knows its name)${only ? `; for ${only.toLocaleString('en-GB')} of these it is only a picture inside the text or the proof of a signature` : ''}.`);
        if (o.absent) out.push(`    ${plural(o.absent, 'message')} ${o.absent === 1 ? 'is' : 'are'} not on this Mac: for ${o.absent === 1 ? 'it' : 'these'} Mail's index decides.`);
        if (o.failed) out.push(`    ${plural(o.failed, 'message')} could not be read: for ${o.failed === 1 ? 'it' : 'these'} Mail's index decides.`);
        if (o.older) out.push(`    ${plural(o.older, 'message')} of these ${o.older === 1 ? 'was' : 'were'} looked at by an earlier version and ${o.older === 1 ? 'is' : 'are'} being looked at once more.`); }
      if (ctx.bg.lastError) out.push(`  Last problem: ${ctx.bg.lastError}`);
      // The words inside attachments.
      if (!ctx.attachments) out.push('  Words inside attachments: NOT read. Reading attachments is switched off in the settings.');
      else if (p) {
        const f = p.files;
        out.push(`  Words inside attachments (${COVERED}): ${plural(f.read, 'attachment')} read.`,
          `    Not read: ${f.absent.toLocaleString('en-GB')} not on this Mac; ${f.protected.toLocaleString('en-GB')} protected by a password; ${f.empty.toLocaleString('en-GB')} with no text in them (of these, ${plural(f.emptyPictures || 0, 'PDF')} whose pages are pictures such as scans, ${plural(f.emptyLetters || 0, 'PDF')} whose text cannot be read as letters, ${plural(Math.max(0, f.empty - (f.emptyPictures || 0) - (f.emptyLetters || 0)), 'other')}); ${f.large.toLocaleString('en-GB')} larger than ${Math.round(LIMITS.bytes / 1e6)} MB; ${f.failed.toLocaleString('en-GB')} could not be read (each is noted once in the access log and not tried again).`,
          `    Limits for one document: ${LIMITS.seconds} seconds, ${LIMITS.pages} pages, ${LIMITS.sheets} sheets, ${LIMITS.chars.toLocaleString('en-GB')} characters of text. A document that goes beyond its time or memory is stopped from outside; this copy of the connector has stopped ${plural(ctx.reader.counts.stopped, 'document')} so.`);
        if (f.emptyOlder) out.push(`    Among the others are ${plural(f.emptyOlder, 'PDF')} noted before this version could tell the two kinds apart. They are being looked at once more, and are then counted under their kind.`);
        if (p.filesWaiting) out.push(`    The attachments of ${plural(p.filesWaiting, 'message')} have not been looked at yet.`);
        if (!readingAttachments(ctx)) out.push(`    NOT BEING READ on this computer at present: ${ctx.bg.readerProblem}`);
      }
    } else out.push('  Not available while the store cannot be read.');
    // The hand-over that Rust Data Search reads (1.1.0).
    try {
      const h = ctx.index.handover();
      out.push('', h.ready ? `Hand-over to Rust Data Search: ready. ${plural(h.rows, 'message')} with their row; the list of mailboxes last written ${h.applied}.`
        : `Hand-over to Rust Data Search: not ready yet. ${h.rows.toLocaleString('en-GB')} of ${plural(h.docs, 'message')} in the search index have their row; ${h.applied ? `the list of mailboxes last written ${h.applied}` : 'the list of mailboxes not written yet'}. Rust Data Search takes in no mail until it is ready.`);
    } catch (e) { out.push('', `Hand-over to Rust Data Search: cannot be read (${e.message}).`); }
    // (1.4.0) The credentials, and the hosts of the network with when each was last used.
    out.push('', 'Drafts on the server, and the network (1.4.0):');
    try {
      for (const a of ctx.store.mailboxes().accounts.filter((x) => !x.off && !x.removed)) { const l = await credentialLine(ctx, a); if (l) out.push(`  ${a.name}: ${l}. Sender's name on a draft: ${a.fullName ? `"${a.fullName}"` : `${a.fullName === '' ? 'none, because ' : 'not known: '}${noNameWhy(a)}`}.`); }
      out.push(`  The sender's name is the full name Mail has for the account. ${NAME_SET_AT}`);
    } catch { out.push('  The accounts cannot be read just now.'); }
    const used = lastUsed();
    out.push(`  Mail Files connects to these five hosts and nothing else, over TLS with the certificate checked: ${Object.entries(HOSTS).map(([h, port]) => `${h} (port ${port}${used[h] ? `, last used ${showDate(used[h])}` : ', not used since this copy started'})`).join('; ')}. For the Microsoft sign-in it listens on 127.0.0.1 for one answer. Everything else stays on this Mac.`);
    const acting = ctx.acting();
    out.push('', 'Drafts and changes:');
    if (acting) {
      let names = acting.accounts; try { names = ctx.store.mailboxes().accounts.filter((x) => acting.accounts.includes(x.id)).map((x) => x.name); } catch { /* shown by identifier */ }
      out.push(`  switched ON since the self-check with Mail of ${showDate(new Date(acting.when))}, for: ${names.join(', ') || '(no account)'}`);
    } else out.push('  switched OFF: the self-check with Mail has not passed on this Mac for this version (or macOS has been updated since). Run mail_preflight with with_mail set to true while Mail is open.');
    let open = false; try { open = await ctx.mail.isRunning(); } catch { open = false; }
    out.push(`  Mail is ${open ? 'open' : 'NOT open (marks, moves and the Trash need it, and drafts and mailboxes that go by Mail; reading, drafts on the server and folders through Microsoft Graph do not)'}. The connector never starts Mail and has asked it ${ctx.mail.count()} thing(s) since this copy started.`,
      `  moving, deleting, creating and renaming a mailbox, and deleting an empty mailbox: only after a click in the connector's own window on this Mac, at most ${CAP} messages per request; deleting a message means moving it to the Trash of the account`,
      "  creating mailboxes: one, or up to 10 at once, at the top level of an account or inside a mailbox of it (on other IMAP accounts at the top level only): on iCloud, Google and other IMAP accounts by Mail's own scripting; on an Exchange account through Microsoft Graph when it is signed in to Microsoft in Mail Files, otherwise through Mail's own window \"New Mailbox\"; never \"On My Mac\". Renaming: on iCloud, Google and other IMAP accounts; on an Exchange account through Microsoft Graph when it is signed in; otherwise Mail Files gives the folder's identifier for the Microsoft 365 connector instead",
      "  deleting mailboxes: an empty one, or up to 10 at once, on iCloud, Google and Exchange accounts, through Mail's own menu item \"Delete Mailbox\u2026\", or through Microsoft Graph on an Exchange account signed in to Microsoft in Mail Files; never a standard mailbox, never one that holds a message or a mailbox, never \"On My Mac\". It cannot be undone.",
      "  changing a draft that is there already (1.5.1): on the account's server only, as a new version on every account, after a click in the window on this Mac; the old one then goes to the Trash (on Exchange to Deleted Items), where the credential is set; the reply says whether Mail shows the new version yet",
      '  marking as read or unread and flagging: no window, logged',
      `  permission window: ${ctx.windowIsStandIn() ? 'a stand-in (tests only)' : "the connector's own window on this Mac"}`,
      `  door to Mail: ${ctx.mail.standIn ? 'a stand-in (tests only)' : 'the Mail application itself'}; pause between requests ${ctx.mail.pauseMs} ms`);
    // The switch for Claude Helper (Plugin): one harmless question to System Events.
    const sw = await ctx.mail.switchState();
    out.push(`  switch "Claude Helper (Plugin)" under Privacy & Security, Device Control and Data Access: ${sw === 'on' ? 'ON' : sw === 'off' ? 'off' : sw}. ${sw === 'on' ? SWITCH_ON_LINE : sw === 'off' ? "It is needed only for making a folder on the Exchange account and for deleting a mailbox, for neither on an Exchange account signed in to Microsoft in Mail Files, and is best kept off otherwise." : SWITCH_UNKNOWN_LINE}`);
    out.push('', `Self-check: ${passed ? `passed on ${showDate(new Date(passed.when))} for this version, this Mac and this version of macOS (${passed.passed} of ${passed.checks} checks)` : 'NOT passed yet for this version on this Mac (or macOS has been updated since). Run mail_preflight.'}`);
    const fonts = loadFonts(ctx.fonts.regular).fonts; const st0 = ctx.settings || { back: {}, unsure: {} };
    out.push('', 'Settings:', `  data folder: ${ctx.dataDir} (this user only). It holds the access log, and the search index with the text of the mail.`, `  access log: ${ctx.logger.currentFile()}`,
      `  "do not index" list: ${st0.unsure.noIndex ? 'NOT KNOWN (see the first lines)' : ctx.noIndex.length ? `${ctx.noIndex.join('; ')}${st0.back.noIndex ? ' (as noted before; the setting has come back empty)' : ''}` : '(empty)'}`,
      `  accounts switched off in Mail: ${ctx.store.includeOff ? 'covered all the same (set in the settings)' : cannotTell ? 'cannot be told on this Mac (see "Accounts" above), so every account with mail on disk is covered' : 'not covered'}`,
      `  exports go to: Downloads unless another folder is named; never into the Library or Mail's own folder`,
      `  Tresorit: files may be saved into a folder inside a tresor (under Tresors in the home folder), never over a file that is there and never at the top level beside the tresors. Closed to Mail Files: ${st0.unsure.closed ? 'NOT KNOWN (see the first lines), so nothing is saved there and nothing is attached from there' : ctx.places.closed.length ? `${ctx.places.closed.join('; ')}${st0.back.closed ? ' (as noted before; the setting has come back empty)' : ''}` : 'NONE. No folder of Tresorit is closed to Mail Files: the setting "Folders in Tresorit closed to Mail Files" ' + (st0.says && st0.says.closed === 'none' ? 'says "none"' : 'is empty')}`,
      (() => { const q = ctx.places.quarantineFolders(); return `  Tresorit, folders with "IP_quarantine" in their name (in any spelling, also "IP quarantine", "IP-quarantine", "IPquarantine"), from which nothing is ever attached: ${q.found.length} seen${q.found.length ? ` (${q.found.join('; ')})` : ''}${q.complete ? '' : `. Not all of Tresorit was looked through (${q.looked.toLocaleString('en-GB')} folders were): ${q.why}; the guard itself looks at the path of each file named and misses none`}`; })(),
      `  mark on saved files: ${ctx.marker.standIn ? 'a stand-in (tests only)' : ctx.marker.available ? `set with the system's own tool (${ctx.marker.tool}), so that macOS asks before a saved program is opened` : 'not available on this computer (it is not a Mac)'}`,
      `  PDF fonts: ${fonts.length ? fonts.map((f) => path.basename(f.file)).join(', ') : 'none found on this computer (PDFs use a plain typewriter font, Western European letters only)'}`,
      // (1.4.0-rc.4, finding a) As the part on the network above says it.
      `  network: five hosts and nothing else, ${Object.keys(HOSTS).join(', ')}, only for drafts on the server and for folders on Exchange; used since this copy started: ${Object.keys(HOSTS).filter((h) => used[h]).map((h) => `${h} (last ${showDate(used[h])})`).join(', ') || 'none of them'}. Everything else stays on this Mac.`);
    ctx.log('STATUS', '', readable ? 'store readable' : 'store NOT readable');
    return out.join('\n');
  });

  tool('mail_access_log', {
    title: 'Show the access log',
    description: 'The most recent lines of the access log: every search, read, save, export and refusal, with the time, the message numbers and the subjects. The text of messages is never in the log.',
    inputSchema: { lines: z.number().int().min(1).max(1000).optional().describe('How many lines (default 50).') },
    annotations: RO,
  }, async (a) => {
    const want = a.lines || 50;
    let files = [];
    try { files = fs.readdirSync(ctx.logger.dir).filter((n) => /^access-\d{4}-\d{2}\.log$/.test(n)).sort(); } catch { files = []; }
    const lines = [];
    for (let i = files.length - 1; i >= 0 && lines.length < want; i--) {
      const all = fs.readFileSync(path.join(ctx.logger.dir, files[i]), 'utf8').split('\n').filter(Boolean);
      lines.unshift(...all.slice(-(want - lines.length)));
    }
    ctx.log('LOG', '', `${lines.length} line(s) shown`);
    return lines.length ? `Access log (${ctx.logger.dir}), the last ${plural(lines.length, 'line')}:\n${lines.join('\n')}` : 'The access log is empty.';
  });

  tool('mail_preflight', {
    title: 'Self-check on this Mac',
    description: "Checks the connector on this computer: tries every tool on made-up messages in a scratch folder, then confirms that Mail's real store can be read, that its layout is understood and that recent messages are found. Without with_mail it does not contact the Mail application at all. With with_mail set to true (Mail must be open) it also asks Mail a few questions, to confirm that Mail knows the accounts and messages under the names the connector has for them; only then are drafts and changes switched on. It changes nothing in Mail either way; the report holds counts and account names, no message. Run it after installing or updating the connector and after a macOS update. Takes under a minute.",
    inputSchema: { with_mail: z.boolean().optional().describe('Also ask the Mail application (which must be open) the questions that switch drafts and changes on. Default false: Mail is not contacted.') }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async (a) => {
    const r = await runPreflight(ctx, ctx.parts, { expectedTools: TOOL_COUNT, withMail: Boolean(a.with_mail) });
    ctx.log('CHECK', a.with_mail ? 'with Mail' : 'without Mail', `${!r.passed ? 'NOT passed' : r.mailFailed ? 'passed for reading, NOT passed for Mail' : 'passed'}: ${r.checks - r.failed} of ${r.checks} checks; drafts and changes ${r.acting ? 'on' : 'off'}`);
    ctx.bg.allowed = r.passed;
    if (r.passed && ctx.backgroundIndex && !ctx.scratch) { const t = setTimeout(() => { indexPass(ctx); }, 500); t.unref?.(); }
    return r.report;
  });
}
