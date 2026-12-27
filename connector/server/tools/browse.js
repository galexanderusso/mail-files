// Tools that find messages: the accounts and mailboxes, the search, and what came in lately.
import { z } from 'zod';
import { showBoxName, SCHEDULED_SAYS } from '../lib/store.js';
import { UserError } from '../lib/errors.js';
import { RO } from '../core/server.js';
import { indexProgress, readingAttachments } from '../core/background.js';
import { fileRule, fileNotes, shownFiles } from '../core/ownfiles.js';
import { COVERED, NOT_COVERED } from '../lib/docs/read.js';
import { showMessage, showLeftOut, readDate, readPeople, plural, showDay } from '../core/show.js';

const people = z.union([z.string(), z.array(z.string())]);

// The conditions shared by the tools that pick messages.
export const FILTERS = {
  from: people.optional().describe('Sender: a name, an address, or a domain such as example.com. Several values must all hold.'),
  to: people.optional().describe('Recipient (To, Cc or Bcc): a name, an address or a domain.'),
  with: people.optional().describe('A person or domain on either side, as sender or as recipient. Several values, as a list or separated by ";": any of them.'),
  subject: z.string().optional().describe('Words that occur in the subject. Capitals and accents make no difference. "Words in quotes" must occur together. "RE:", "FW:", "Fwd:" and the like at the beginning are not looked at: an answer is found with its original.'),
  after: z.string().optional().describe('Received on or after this day, written as 2026-03-01.'),
  before: z.string().optional().describe('Received on or before this day, written as 2026-03-31.'),
  has_attachment: z.boolean().optional().describe('true: only messages with attachments. false: only messages without. Pictures inside the text (logos, signatures) and the proof of a signed message do not count as attachments, nor does an invitation without a file name.'),
  attachment_name: z.string().optional().describe('Part of the name of an attachment, for example "invoice" or ".xlsx".'),
  account: z.string().optional().describe('Name of one account, as mail_list_accounts shows it. Left out: all accounts.'),
  mailbox: z.string().optional().describe('Name of one mailbox, for example "INBOX", "Sent" or "Clients/Smith". Naming Trash, Junk, Drafts or "Send Later" is the way to look inside them.'),
  unread: z.boolean().optional().describe('true: unread only. false: read only.'),
  flagged: z.boolean().optional().describe('true: flagged only.'),
  direction: z.enum(['sent', 'received']).optional().describe('Only mail the user sent, or only mail the user received.'),
  include_trash_junk: z.boolean().optional().describe('Also look in Trash and Junk (left out by default).'),
};

export function readFilters(a) {
  const q = {
    from: readPeople(a.from), to: readPeople(a.to), withAny: readPeople(a.with), subject: (a.subject || '').trim(),
    after: readDate(a.after, 'after'), before: readDate(a.before, 'before', { endOfDay: true }),
    hasAttachment: a.has_attachment, attachmentName: (a.attachment_name || '').trim(), account: (a.account || '').trim(), mailbox: String(a.mailbox || '').trim() ? String(a.mailbox) : '',
    unread: a.unread, flagged: a.flagged, direction: a.direction || '', includeTrashJunk: Boolean(a.include_trash_junk),
  };
  if (q.after && q.before && q.after >= q.before) throw new UserError('The "after" day is later than the "before" day, so nothing can lie between them.');
  return q;
}
export function describeFilters(a) {
  const out = [];
  for (const k of ['text', 'from', 'to', 'with', 'subject', 'after', 'before', 'attachment_name', 'account', 'mailbox', 'direction']) if (a[k] != null && String(a[k]).trim() !== '') out.push(`${k}=${Array.isArray(a[k]) ? a[k].join(';') : a[k]}`);
  for (const k of ['has_attachment', 'unread', 'flagged', 'include_trash_junk']) if (a[k] != null) out.push(`${k}=${a[k]}`);
  return out.join(', ') || 'no condition';
}

// The list of messages a search gives, with the lines that tell the reader how to go on.
export function showList(ctx, found, { offset = 0, passages = null, inFiles = null, name = '' } = {}) {
  const ids = found.rows.map((m) => m.id);
  const recipients = ctx.store.recipients(ids); const files = shownFiles(ctx, found.rows, { name });
  return found.rows.map((m) => { try { return showMessage(m, { recipients: recipients.get(m.id) || [], files: files.get(m.id), passage: passages ? passages.get(m.id) || '' : '', inFiles: inFiles ? inFiles.get(m.id) || [] : [] }); } catch (e) { return `#${m.id}  could not be shown: ${e.message}`; } }).join('\n\n');
}

export default function register(ctx, tool) {
  tool('mail_list_accounts', {
    title: 'List accounts and mailboxes',
    description: 'The mail accounts on this Mac and the mailboxes of each, with the number of messages and of unread messages. Shows which accounts are switched off in Mail (not covered) and what is on the "do not index" list.',
    inputSchema: {}, annotations: RO,
  }, async () => {
    const { accounts, note } = ctx.store.mailboxes();
    const out = [];
    let total = 0;
    for (const acc of accounts) {
      const marks = [];
      if (acc.user && acc.user.toLowerCase() !== acc.name.toLowerCase() && !acc.name.includes(acc.user)) marks.push(acc.user);
      // (1.4.0, Part 2 item 8) An account removed from Mail, and the mailboxes Mail does not have as the server does,
      // are marked here too, as the status names them.
      if (acc.removed) marks.push("REMOVED from Mail on this Mac: its mail is in Mail's store only; read only, never changed");
      if (acc.off) marks.push('SWITCHED OFF in Mail on this Mac: not covered');
      else if (acc.enabled === false) marks.push('switched off in Mail, covered because the settings say so');
      if (acc.noIndex) marks.push('on the "do not index" list');
      out.push(`${acc.name}${marks.length ? `  (${marks.join('; ')})` : ''}`);
      for (const b of acc.mailboxes) {
        if (acc.off) continue;
        const n = ctx.store.countIn(b.id); const unread = n ? ctx.store.countIn(b.id, { unread: true }) : 0;
        if (!n && b.kind === 'other' && acc.mailboxes.some((x) => x.path.startsWith(`${b.path}/`))) { out.push(`    ${b.path}/`); continue; }
        total += n;
        const kind = { trash: 'Trash', junk: 'Junk', drafts: 'Drafts', sent: 'sent mail', outbox: 'Outbox' }[b.kind];
        out.push(`    ${b.kind === 'scheduled' ? SCHEDULED_SAYS : showBoxName(b.path)}   ${plural(n, 'message')}${unread ? `, ${unread.toLocaleString('en-GB')} unread` : ''}${kind ? `   [${kind}]` : ''}${b.noIndex && !acc.noIndex ? '   [do not index]' : ''}${acc.removed ? '' : b.listed === false ? "   [left in Mail's index: Mail does not show it]" : b.onServer === false ? '   [no identifier of the Exchange server: nothing is moved into it]' : ''}`);
      }
    }
    if (!accounts.length) out.push('Mail has no accounts with stored mail on this Mac.');
    out.push('', `${plural(total, 'message')} in the mailboxes shown (messages marked as deleted are not counted).`);
    if (note) out.push(note);
    ctx.log('LIST', 'accounts', `${accounts.length} account(s)`);
    return out.join('\n');
  });

  tool('mail_search', {
    title: 'Search messages',
    description: 'Find messages by any mix of: words inside the message or inside its attached documents (text), sender, recipient, a person or domain on either side, subject, dates, attachment, account, mailbox, unread, flagged. All conditions given must hold. Covers all accounts switched on in Mail, sent and received, without Trash, Junk, Drafts and Send Later unless asked. Newest first.',
    inputSchema: {
      text: z.string().optional().describe('Words that occur in the subject, the text, the names of sender and recipients or the names of attachments, or inside one attached document (PDF with text in it, Word, Excel, PowerPoint, plain text, CSV, RTF, HTML; not scans or pictures). All words must occur; "words in quotes" must occur together; a word ending in * finds every word beginning so.'),
      ...FILTERS,
      limit: z.number().int().min(1).max(200).optional().describe('How many to show (default 25).'),
      offset: z.number().int().min(0).optional().describe('Skip this many, to see the next page.'),
      oldest_first: z.boolean().optional().describe('Oldest first instead of newest first.'),
    }, annotations: RO,
  }, async (a) => {
    const q = readFilters(a);
    const limit = a.limit || 25; const offset = a.offset || 0;
    const notes = []; let passages = null; let inFiles = null;
    const text = (a.text || '').trim();
    if (text) {
      const hit = ctx.index.search(text);
      if (!hit.usable) throw new UserError('The text to search for holds no word. Give at least one word or number.');
      const p = indexProgress(ctx);
      if (p && !p.complete) notes.push(p.done === 0 && !ctx.bg.allowed
        ? 'NOTE: the search index has not been built yet, so words inside messages cannot be found. It is built in the background once the self-check (mail_preflight) has passed on this Mac. Searching by sender, subject, date and the other conditions works already.'
        : `NOTE: the search index is still being built: ${p.done.toLocaleString('en-GB')} of ${p.total.toLocaleString('en-GB')} messages read so far. This result may be incomplete.`);
      // The words may also stand inside an attached document. (Not looked for when reading attachments is switched
      // off: what the index still holds of them is on its way out.)
      const inAttachments = ctx.attachments ? ctx.index.searchFiles(text) : [];
      q.among = new Set(hit.ids); for (const id of inAttachments) q.among.add(id);
      if (p && p.complete && p.filesWaiting) notes.push(`NOTE: the attachments of ${plural(p.filesWaiting, 'message')} have not been read yet. Words inside them cannot be found until they are; this result may be incomplete.`);
      // One line on what a search by words covers of the attachments and what it does not, so that "nothing found"
      // is not taken for "it stands nowhere".
      if (!ctx.attachments) notes.push('Attachments: the words inside attachments were NOT searched, because reading attachments is switched off in the settings. Only their names were.');
      else {
        const f = p ? p.files : null; const not = f ? f.absent + f.protected + f.large + f.failed : 0;
        notes.push(`Attachments: the words inside attached documents were searched too (${COVERED}). NOT covered: ${NOT_COVERED}${not ? `; nor ${plural(not, 'attachment')} that ${not === 1 ? 'is' : 'are'} not on this Mac, protected by a password, too large or could not be read (mail_connector_status has the numbers)` : ''}.${ctx.bg.readerProblem ? ` At present no further attachments are being read on this computer: ${ctx.bg.readerProblem}.` : ''}`);
      }
    }
    q.limit = limit; q.offset = offset; q.order = a.oldest_first ? 'oldest' : 'newest';
    // (1.5.3, point 1) By attachment: Mail Files' own list of files and Mail's index together.
    const rule = q.hasAttachment != null || q.attachmentName ? fileRule(ctx, { has: q.hasAttachment ?? null, name: q.attachmentName }) : null; if (rule) q.pick = rule.pick;
    const found = ctx.store.find(q);
    if (text) { passages = ctx.index.passages(text, found.rows.map((m) => m.id)); if (ctx.attachments) inFiles = ctx.index.filePassages(text, found.rows.map((m) => m.id)); }
    ctx.log('SEARCH', describeFilters(a), `${found.total} found, ${found.rows.length} shown`);
    const head = found.total === 0 ? 'No message found.' : `${plural(found.total, 'message')} found${found.total > found.rows.length ? `; showing ${offset + 1} to ${offset + found.rows.length}` : ''}.`;
    const tail = [];
    if (found.total > offset + found.rows.length) tail.push(`More: call again with offset ${offset + found.rows.length}.`);
    tail.push(...showLeftOut(found.scope), ...notes, ...(rule ? fileNotes(ctx, rule.said, found.rows.map((m) => m.id)) : []));
    return [head, found.rows.length ? `\n${showList(ctx, found, { passages, inFiles, name: q.attachmentName })}` : '', tail.length ? `\n${tail.join('\n')}` : ''].join('').trim();
  });

  tool('mail_recent', {
    title: 'Recent, unread or flagged mail',
    description: 'What came in lately: the messages received in the last days (7 unless told otherwise), newest first. With unread or flagged set, only those, however old (no limit of days unless one is given).',
    inputSchema: {
      days: z.number().min(0.04).max(3660).optional().describe('How many days back (default 7; no limit when unread or flagged is asked for).'),
      unread: z.boolean().optional().describe('Only unread messages.'),
      flagged: z.boolean().optional().describe('Only flagged messages.'),
      account: FILTERS.account, mailbox: FILTERS.mailbox,
      include_sent: z.boolean().optional().describe('Also show mail the user sent (left out by default).'),
      limit: z.number().int().min(1).max(200).optional().describe('How many to show (default 30).'),
      offset: z.number().int().min(0).optional(),
    }, annotations: RO,
  }, async (a) => {
    const q = { account: (a.account || '').trim(), mailbox: String(a.mailbox || '').trim() ? String(a.mailbox) : '', limit: a.limit || 30, offset: a.offset || 0 };
    const days = a.days ?? (a.unread || a.flagged ? null : 7);
    if (days != null) q.after = new Date(Date.now() - days * 86_400_000);
    if (a.unread) q.unread = true;
    if (a.flagged) q.flagged = true;
    if (!a.include_sent && !q.mailbox) q.direction = 'received';
    const found = ctx.store.find(q);
    const what = [a.unread ? 'unread' : '', a.flagged ? 'flagged' : ''].filter(Boolean).join(' and ');
    ctx.log('RECENT', `${what || 'all'}${days != null ? `, last ${days} day(s)` : ''}${q.account ? `, account=${q.account}` : ''}${q.mailbox ? `, mailbox=${q.mailbox}` : ''}`, `${found.total} found, ${found.rows.length} shown`);
    const span = days != null ? ` since ${showDay(q.after)}` : '';
    const head = found.total === 0 ? `No ${what ? `${what} ` : ''}message${span}.` : `${plural(found.total, `${what ? `${what} ` : ''}message`)}${span}${found.total > found.rows.length ? `; showing ${q.offset + 1} to ${q.offset + found.rows.length}` : ''}.`;
    const tail = [];
    if (found.total > q.offset + found.rows.length) tail.push(`More: call again with offset ${q.offset + found.rows.length}.`);
    tail.push(...showLeftOut(found.scope));
    return [head, found.rows.length ? `\n${showList(ctx, found)}` : '', tail.length ? `\n${tail.join('\n')}` : ''].join('').trim();
  });
}
