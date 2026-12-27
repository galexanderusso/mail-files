// Tools that list and save attachments and export messages. Files are written only where the user could put
// them in Finder; nothing is ever replaced unless overwrite is true; nothing is written into Mail's own folder.
import path from 'node:path';
import { z } from 'zod';
import { UserError } from '../lib/errors.js';
import { RO, SAVES } from '../core/server.js';
import { readContent, showSize, oneLine } from '../lib/content.js';
import { partBytes } from '../lib/mime.js';
import { messagesToPdf, gatherPictures, newPictureBudget } from '../lib/render.js';
import { attachmentFileName, cleanName, messageFileName, freshName, writeFile, dayStamp } from '../lib/places.js';
import { showAttachment, showLeftOut, readIds, plural, showDate } from '../core/show.js';
import { FILTERS, readFilters, describeFilters } from './browse.js';
import { fileRule, fileNotes } from '../core/ownfiles.js';
import { whyNot } from './read.js';
import { fetchMissing } from '../core/fetch.js';
import { kindOf } from '../lib/kinds.js';
import { listEntry, csvOf } from '../lib/exportlist.js';
import fs from 'node:fs';
import crypto from 'node:crypto';

const idList = z.array(z.union([z.number(), z.string()]));
const WHERE = z.string().optional().describe('Where to save: "Downloads" (the default), "Desktop", or a folder that already exists, such as "Documents/Case 12" or a full path. A folder that does not exist is refused, not made: use new_folder to have one made. Never inside the Library or Mail\'s own folder. A folder inside a tresor of Tresorit may be named too, as it lies under Tresors ("Tresors/Vault/Case 12") or as "Tresorit: Vault/Case 12": inside Tresorit nothing is ever replaced (a name that is taken gets a number), and some folders are closed to this connector.');
// What a reply says when files went into Tresorit.
const IN_TRESORIT = 'This is inside Tresorit: a file in a shared tresor reaches everyone the tresor is shared with. Nothing is replaced inside Tresorit: a name that is taken gets a number. The mark of having come from outside stays on this Mac; Tresorit does not carry it to other devices.';
const unsyncedLine = (name, why) => `    NOT SAVED into Tresorit: "${name}": ${why}. Save it to an ordinary folder (Downloads, for example) if it is wanted.`;
// The end of a CAREFUL line is written once it is known whether the files could be marked. Until then this sign
// stands in its place (a sign that cannot occur in any name or subject shown in a reply).
const LATER = '\u0001';
const MARKED = 'It carries the mark of having come from outside, so macOS asks before it is opened.';
const UNMARKED = 'It does NOT carry the mark of having come from outside, so macOS will NOT ask before it is opened.';
const careful = (kind) => `        CAREFUL: this is ${kind}. ${LATER}`;
const short = (m) => `#${m.id} ${showDate(m.received)} ${m.fromName || m.fromAddress}: ${m.subject || '(no subject)'}`;

// (1.5.3, point 2) One line on the messages that hold no attachment with any of the names asked for, with what the first five of them hold; and on
// the names that fit nothing at all while others did. '' when there is nothing to say.
const HOLDS_SHOWN = 5;
function noneOfThatName(misses, asked, unused, of) {
  if (!misses.length) return unused ? `NO ATTACHMENT OF THAT NAME: ${unused}.` : '';
  const holds = (x) => (x.holds.length ? `It holds: ${x.holds.slice(0, 10).join('; ')}${x.holds.length > 10 ? `; and ${x.holds.length - 10} more` : ''}.` : 'It holds no attachment.');
  const where = misses.length === 1 ? `#${misses[0].id}` : `${misses.length} of the ${plural(of, 'message')}: ${misses.map((x) => `#${x.id}`).join(', ')}`;
  return `NO ATTACHMENT OF THAT NAME (${asked}) in ${where}. ${misses.slice(0, HOLDS_SHOWN).map((x) => `${misses.length === 1 ? '' : `#${x.id}: `}${holds(x)}`).join(' ')}${misses.length > HOLDS_SHOWN ? ` What the others hold: mail_list_attachments shows it.` : ''}`;
}

export default function register(ctx, tool) {
  // The messages a request names: by their numbers, or by conditions like those of a search.
  function pick(a, max) {
    if (a.ids && a.ids.length) return { rows: readIds(a.ids, max).map((id) => ctx.store.get(id)), scope: null, total: null };
    const q = readFilters(a);
    const any = q.from.length || q.to.length || q.withAny.length || q.subject || q.after || q.before || q.attachmentName || q.mailbox || q.flagged != null || q.unread != null;
    if (!any) throw new UserError('Give the numbers of the messages (ids), or at least one condition such as "with", "from", "subject", dates or a mailbox.');
    // (1.5.3, point 1) Every message that holds anything at all, pictures inside the text and signatures too.
    const rule = q.hasAttachment ? fileRule(ctx, { any: true, name: q.attachmentName }) : null; if (rule) q.pick = rule.pick;
    const found = ctx.store.find({ ...q, limit: max, order: 'oldest' });
    return { rows: found.rows, scope: found.scope, total: found.total, notes: rule ? fileNotes(ctx, rule.said) : [] };
  }

  tool('mail_list_attachments', {
    title: 'List attachments',
    description: 'The attachments of one or several messages (by their numbers), or of every message that fits conditions like those of mail_search: name, size, kind, and whether the file is on this Mac. At most 100 messages at a time. The text of one of them is read with mail_read_attachment (give the number of the message and the part shown here).',
    inputSchema: { ids: idList.optional().describe('The numbers of the messages.'), ...FILTERS },
    annotations: RO,
  }, async (a) => {
    const picked = pick({ ...a, has_attachment: a.ids && a.ids.length ? undefined : true }, 100);
    const out = []; let files = 0; let absent = 0; const failed = [];
    for (const m of picked.rows) {
      try {
      const loaded = ctx.store.load(m);
      if (!loaded) { const names = ctx.store.attachmentNames([m.id]).get(m.id) || []; out.push(`${short(m)}\n    NOT ON THIS MAC (the message itself has not been downloaded)${names.length ? `; Mail lists: ${names.join(', ')}` : ''}`); absent += names.length || 1; continue; }
      const atts = readContent(loaded.raw).attachments;
      if (!atts.length) { if (a.ids && a.ids.length) out.push(`${short(m)}\n    no attachments`); continue; }
      files += atts.length; absent += atts.filter((x) => !x.onThisMac).length;
      out.push(`${short(m)}\n${atts.map((x) => `    ${showAttachment(x)}`).join('\n')}`);
      } catch (e) { failed.push(m.id); out.push(`${short(m)}\n    COULD NOT BE READ: ${whyNot(e)}`); } // reported in its place; the others are done
    }
    ctx.log('ATTACH', a.ids && a.ids.length ? picked.rows.map((m) => `#${m.id}`).join(' ') : describeFilters(a), `${files} attachment(s) in ${picked.rows.length} message(s)`);
    const head = `${plural(files, 'attachment')} in ${plural(picked.rows.length, 'message')}${absent ? `; ${absent} not on this Mac` : ''}.${failed.length ? ` ${plural(failed.length, 'message')} could NOT be read (${failed.map((id) => `#${id}`).join(', ')}).` : ''}`;
    const tail = [];
    if (picked.total != null && picked.total > picked.rows.length) tail.push(`${picked.total.toLocaleString('en-GB')} messages fit; only the first 100 (oldest first) were looked at. Narrow the conditions for the rest.`);
    tail.push(...showLeftOut(picked.scope), ...(picked.notes || []));
    return [head, out.length ? `\n${out.join('\n\n')}` : '', tail.length ? `\n${tail.join('\n')}` : ''].join('').trim();
  });

  tool('mail_save_attachments', {
    title: 'Save attachments',
    description: 'Save the attachments of one or several messages as files, exactly as they were sent, to Downloads, the Desktop or a named folder. Each saved file is given the mark macOS uses for files that came from outside, so that macOS asks before a program among them is opened; the reply says CAREFUL beside a file that is a program, an installer, a script, an archive, an Office file with macros or a web page: pass that on. Pictures that are part of the layout of a message (logos, signatures) are left out unless include_inline is true. An existing file is never replaced unless overwrite is true. At most 200 messages at a time.',
    inputSchema: {
      ids: idList.describe('The numbers of the messages.'),
      names: z.array(z.string()).optional().describe('Only attachments whose name contains one of these (for example ".pdf" or "invoice"). Left out: all.'),
      to: WHERE,
      new_folder: z.string().optional().describe('Name of a new folder to make inside "to" and save into: one level, not a path.'),
      by_message: z.boolean().optional().describe('Put the attachments of each message in a folder of their own, named by date, sender and subject.'),
      include_inline: z.boolean().optional().describe('Also save pictures shown inside the message.'),
      overwrite: z.boolean().optional().describe('Replace files that already exist (default false).'),
    }, annotations: SAVES,
  }, async (a) => {
    const rows = readIds(a.ids, 200).map((id) => ctx.store.get(id));
    const dest = ctx.places.prepare(ctx.places.folder(a.to, a.new_folder));
    // Inside Tresorit: nothing is written over a file, and no name is used that Tresorit would not sync.
    const inT = ctx.places.inTresorit(dest); const over = inT ? false : Boolean(a.overwrite);
    const nameIn = (folder, name, set) => (inT ? ctx.places.freeName(folder, name, set) : freshName(name, set));
    const wanted = (a.names || []).map((n) => n.normalize('NFC').toLowerCase()).filter(Boolean);
    // (1.5.3, point 2) A name that fits no attachment of a message is said, and what the message holds; the log names what was asked for.
    const quoted = (list) => list.map((n) => `"${oneLine(n).slice(0, 120)}"`).join(', ');
    const asked = wanted.length ? `; names asked for: ${quoted(a.names.filter((n) => String(n).trim()))}` : ''; const misses = []; const found = new Set();
    const taken = new Set(); const lines = []; const count = { saved: 0, replaced: 0, exists: 0, absent: 0, skipped: 0, bytes: 0, failed: [], careful: 0, unsynced: 0, numbered: 0 }; const written = [];
    const fetchedNotes = await fetchMissing(ctx, rows, 'mail_save_attachments'); // (1.1.0) what Mail has not downloaded, brought down first
    for (const m of rows) {
      const mine = [];
      if (fetchedNotes.has(m.id)) mine.push(`    ${fetchedNotes.get(m.id)}`);
      try {
      const loaded = ctx.store.load(m);
      if (!loaded) { lines.push(`${short(m)}\n    NOT ON THIS MAC: nothing saved (opening the message in Mail downloads it)${fetchedNotes.has(m.id) ? `\n    ${fetchedNotes.get(m.id)}` : ''}`); count.absent++; ctx.log('SAVE', `#${m.id} ${m.subject}`, 'not on this Mac; nothing saved'); continue; }
      const c = readContent(loaded.raw);
      let folder = dest;
      if (a.by_message && c.attachments.length) { const named = messageFileName(m, c.subject, c.dated); folder = ctx.places.prepare(path.join(dest, nameIn(dest, inT ? ctx.places.fitName(named) : named, taken))); }
      const local = a.by_message ? new Set() : taken; let fits = 0;
      for (const att of c.attachments) {
        if (att.inline && !a.include_inline && !wanted.length) { count.skipped++; continue; }
        const by = wanted.filter((w) => att.name.normalize('NFC').toLowerCase().includes(w)); if (wanted.length && !by.length) continue;
        fits++; for (const w of by) found.add(w);
        if (!att.onThisMac) { mine.push(`    NOT ON THIS MAC: ${att.name}`); count.absent++; continue; }
        const bytes = partBytes(loaded.raw, att.node);
        const asSent = attachmentFileName(att.name);
        const unsynced = inT ? ctx.places.unusable(asSent) : '';
        if (unsynced) { mine.push(unsyncedLine(asSent, unsynced)); count.unsynced++; continue; }
        const name = nameIn(folder, asSent, local);
        const file = path.join(folder, name);
        const how = writeFile(file, bytes, over);
        count[how]++; if (how !== 'exists') count.bytes += bytes.length;
        mine.push(`    ${how === 'exists' ? 'ALREADY THERE, not replaced' : how}: ${ctx.places.show(file)}  (${showSize(bytes.length)})`);
        if (inT && name !== asSent) { count.numbered++; mine.push(`        under this name because "${asSent}" was already taken there`); }
        if (how !== 'exists') { written.push(file); const kind = kindOf(name, bytes); if (kind) { count.careful++; mine.push(careful(kind)); } }
      }
      if (mine.length) lines.push(`${short(m)}\n${mine.join('\n')}`);
      if (wanted.length && !fits) misses.push({ id: m.id, holds: c.attachments.map((x) => oneLine(x.name)) });
      ctx.log('SAVE', `#${m.id} ${m.subject}`, `${mine.filter((l) => /^ {4}(saved|replaced)/.test(l)).length} attachment(s) to ${ctx.places.show(folder)}${wanted.length && !fits ? '; no attachment of that name' : ''}${asked}`);
      } catch (e) { // reported in its place; the others are done
        count.failed.push(m.id); lines.push(`${short(m)}\n${[...mine, `    COULD NOT BE READ: ${whyNot(e)}`].join('\n')}`);
        ctx.log('SAVE', `#${m.id} ${m.subject}`, `could not be read: ${whyNot(e)}`);
      }
    }
    // The files just written are marked as having come from outside, all in one go.
    const mark = await ctx.marker.mark(written);
    const head = [`${plural(count.saved + count.replaced, 'attachment')} saved to ${ctx.places.show(dest)} (${showSize(count.bytes)}).`];
    if (written.length) head.push(mark.problem ? `The saved files could NOT be given the mark of having come from outside (${mark.problem}): macOS will NOT ask before a program among them is opened.` : `Each saved file carries the mark of having come from outside, so macOS asks before a program among them is opened.`);
    if (count.careful) head.push(`${count.careful} of them ${count.careful === 1 ? 'is' : 'are'} of a kind that can run on the Mac or can hold what does: see CAREFUL below.`);
    if (written.length) ctx.log('MARK', `${written.length} saved file(s)`, mark.problem ? `could NOT be marked as having come from outside: ${mark.problem}` : 'marked as having come from outside');
    if (inT) head.push(IN_TRESORIT);
    if (count.numbered) head.push(`${count.numbered} saved under a name with a number, because a file of that name was already there (named below).`);
    if (count.unsynced) head.push(`${count.unsynced} NOT saved, because Tresorit would not sync a file of that name (named below with the reason).`);
    if (count.replaced) head.push(`${count.replaced} replaced a file that was there.`);
    if (count.failed.length) head.push(`${plural(count.failed.length, 'message')} could NOT be read (${count.failed.map((id) => `#${id}`).join(', ')}); the others were done.`);
    if (count.exists) head.push(`${count.exists} NOT saved because a file of that name is already there (overwrite was not set).`);
    if (count.absent) head.push(`${count.absent} NOT saved because Mail has not downloaded ${count.absent === 1 ? 'it' : 'them'} to this Mac.`);
    if (count.skipped) head.push(`${plural(count.skipped, 'picture')} shown inside a message left out (set include_inline to save them too).`);
    const none = noneOfThatName(misses, quoted(a.names || []), quoted((a.names || []).filter((n) => String(n).trim() && !found.has(n.normalize('NFC').toLowerCase()))), rows.length);
    const top = !none ? head.join(' ') : count.saved + count.replaced ? `${head.join(' ')}\n${none}` : `${none}\n${head.join(' ')}`; // (first, when nothing was saved)
    return `${top}${lines.length ? `\n\n${lines.join('\n\n')}` : ''}`.split(LATER).join(mark.problem ? UNMARKED : MARKED);
  });

  tool('mail_export_messages', {
    title: 'Export messages as .eml and PDF',
    description: 'Export messages to Downloads, the Desktop or a named folder. Every export leaves a list of its contents in the folder (a CSV file, one line per message: date, from, to, cc, subject, the names of the files, what the .eml is, and the SHA-256 fingerprint of each file, by which it can be shown later that a file is the one exported and is unchanged); a combined PDF carries the same list on its first pages. format "eml": each message as an .eml file with its attachments inside (the record copy; opens in Mail). For a message that Mail holds in one file, the .eml is that message exactly as Mail stored it. A message that Mail stores in parts (the attachments kept apart) is put together again by the connector: its attachments are byte for byte the ones received, but the way their lines are wrapped may differ from the original, so the .eml may not be the original byte for byte. The reply says which is which for every message: pass that on, and do not call a put-together .eml "the original". format "pdf": a PDF of each message with its header block, its text, the pictures that are inside the message (JPEG and PNG, shown in it or attached; other kinds and pictures over the limits are named and not shown; pictures a message only points to on the internet are never loaded) and the list of its attachments. A PDF that holds pictures is marked as having come from outside, like an .eml. format "both" (the default): both. combine_pdf: one PDF of all the messages in date order instead of one each. attachments: also save the attached files beside the messages. Files are named by date, sender and subject. An existing file is never replaced unless overwrite is true. At most 500 messages at a time (take the numbers from mail_correspondence or mail_search).',
    inputSchema: {
      ids: idList.describe('The numbers of the messages.'),
      format: z.enum(['eml', 'pdf', 'both']).optional().describe('Default "both".'),
      combine_pdf: z.boolean().optional().describe('One PDF holding all the messages in date order, with a first page that lists them.'),
      title: z.string().optional().describe('Title of the combined PDF, also its file name. Default: "Correspondence" with the dates.'),
      attachments: z.boolean().optional().describe('Also save the attachments as files, each message\'s in a folder next to it.'),
      pictures: z.boolean().optional().describe('Show the pictures of a message in its PDF (default true). false: a PDF of text only.'),
      to: WHERE,
      new_folder: z.string().optional().describe('Name of a new folder to make inside "to" and export into: one level, not a path. Recommended for more than a few messages.'),
      overwrite: z.boolean().optional().describe('Replace files that already exist (default false).'),
    }, annotations: SAVES,
  }, async (a) => {
    const format = a.format || 'both';
    const wantEml = format !== 'pdf'; const wantPdf = format !== 'eml';
    const t = (m) => (m.received ? m.received.getTime() : 0);
    const rows = readIds(a.ids, 500).map((id) => ctx.store.get(id)).sort((x, y) => t(x) - t(y) || x.id - y.id);
    const dest = ctx.places.prepare(ctx.places.folder(a.to, a.new_folder));
    // Inside Tresorit: nothing is written over a file, and no name is used that Tresorit would not sync.
    const inT = ctx.places.inTresorit(dest); const over = inT ? false : Boolean(a.overwrite);
    const taken = new Set(); const lines = []; const items = [];
    const records = []; // what the list of this export will say of each message
    const count = { numbered: 0, unsynced: 0, eml: 0, pdf: 0, att: 0, exists: 0, absent: 0, incomplete: 0, missingChars: new Set(), plainFont: false, stored: 0, together: 0, emlIncomplete: 0, failed: [], careful: 0, pictures: 0, picturesNot: 0 }; const written = []; const combinedBudget = newPictureBudget();
    // The fingerprint of a file as it lies in the folder after this export: of what was written, or, for a file that
    // was already there and was not replaced, of the file that is there.
    const shaOf = (b) => crypto.createHash('sha256').update(b).digest('hex');
    let lastSha = '';
    const put = (file, bytes, kind, mine) => {
      const how = writeFile(file, bytes, over);
      if (how === 'exists') { try { lastSha = shaOf(fs.readFileSync(file)); } catch { lastSha = ''; } }
      else lastSha = shaOf(bytes);
      if (how === 'exists') { count.exists++; mine.push(`    ALREADY THERE, not replaced: ${ctx.places.show(file)}`); return false; }
      count[kind]++; mine.push(`    ${how}: ${ctx.places.show(file)}  (${showSize(bytes.length)})`); return true;
    };
    const fetchedNotes = await fetchMissing(ctx, rows, 'mail_export_messages'); // (1.1.0) what Mail has not downloaded, brought down first
    for (const m of rows) {
      const mine = []; const rec = { m, c: null, eml: '', pdf: '', attachments: [], how: '', notes: [] }; records.push(rec);
      if (fetchedNotes.has(m.id)) mine.push(`    ${fetchedNotes.get(m.id)}`);
      try {
      const loaded = ctx.store.load(m);
      if (!loaded) { rec.notes.push('not exported: not on this Mac'); rec.recipients = ctx.store.recipients([m.id]).get(m.id) || []; lines.push(`${short(m)}\n    NOT ON THIS MAC: not exported (opening the message in Mail downloads it)${fetchedNotes.has(m.id) ? `\n    ${fetchedNotes.get(m.id)}` : ''}`); count.absent++; ctx.log('EXPORT', `#${m.id} ${m.subject}`, 'not on this Mac; not exported'); continue; }
      const c = readContent(loaded.raw);
      const named = messageFileName(m, c.subject, c.dated);
      const base = inT ? ctx.places.freeName(dest, ctx.places.fitName(named), taken, ['.eml', '.pdf', ' attachments']) : freshName(named, taken);
      if (inT && base !== named) { count.numbered++; mine.push(`    under the name "${base}": ${ctx.places.fitName(named) !== named ? 'the name was made fit for Tresorit, which would not sync it as it was' : `"${named}" was already taken there, and nothing is replaced inside Tresorit`}`); }
      rec.c = c;
      let note = '';
      if (loaded.missing.length) { count.incomplete++; note = `Not complete: ${loaded.missing.map((x) => x.name).join(', ')} ${loaded.missing.length === 1 ? 'was' : 'were'} not on the Mac when this was exported.`; mine.push(`    INCOMPLETE: ${plural(loaded.missing.length, 'attachment')} not on this Mac (${loaded.missing.map((x) => x.name).join(', ')}); the exported message lacks ${loaded.missing.length === 1 ? 'it' : 'them'}`); }
      // Is the .eml the message as Mail holds it in one file, or was it put together by the connector from a message
      // that Mail stores in parts? The record copy must say which (attachments are identical either way).
      const how = loaded.missing.length ? 'incomplete' : loaded.restored.length ? 'together' : 'stored';
      rec.how = how; if (loaded.missing.length) rec.notes.push(`not on this Mac when exported: ${loaded.missing.map((x) => x.name).join(', ')}`);
      if (wantEml) rec.eml = `${base}.eml`;
      const emlWritten = wantEml && put(path.join(dest, `${base}.eml`), loaded.raw, 'eml', mine);
      if (wantEml) rec.emlSha = lastSha;
      if (wantEml && !emlWritten) rec.notes.push('the .eml was already there and was not replaced');
      else if (wantEml) {
        written.push(path.join(dest, `${base}.eml`)); // an .eml carries its attachments inside: it is marked like one
        count[how === 'incomplete' ? 'emlIncomplete' : how]++;
        mine.push(how === 'stored' ? '        the file exactly as Mail stored it'
          : how === 'together' ? '        PUT TOGETHER by the connector from the parts Mail keeps apart: the attachments are byte for byte the ones received; the way their lines are wrapped may differ from the original'
            : '        PUT TOGETHER by the connector from the parts Mail keeps apart, and INCOMPLETE: see above');
      }
      const item = { msg: m, content: c, mailboxLabel: m.mailboxLabel, note, rec };
      // The pictures inside the message, for its PDF (one budget for each PDF: a combined PDF has one for all).
      if (wantPdf && a.pictures !== false) {
        item.pictures = gatherPictures(c, loaded.raw, a.combine_pdf ? combinedBudget : newPictureBudget());
        const notShown = item.pictures.list.filter((x) => !x.pic);
        const shown = item.pictures.list.length - notShown.length; count.pictures += shown; count.picturesNot += notShown.length;
        if (item.pictures.list.length) mine.push(`        pictures in the PDF: ${shown} shown${notShown.length ? `; NOT shown: ${notShown.map((x) => `${x.name} (${x.why})`).join('; ')}` : ''}`);
        if (notShown.length) rec.notes.push(`not shown in the PDF: ${notShown.map((x) => x.name).join(', ')}`);
      }
      items.push(item);
      if (wantPdf && !a.combine_pdf) {
        const pdf = messagesToPdf([item], { fonts: ctx.fonts });
        if (pdf.failed.length) throw new Error(`the PDF could not be made: ${pdf.failed[0].why}`);
        rec.pdf = `${base}.pdf`;
        const pdfWritten = put(path.join(dest, `${base}.pdf`), pdf.bytes, 'pdf', mine);
        if (!pdfWritten) rec.notes.push('the PDF was already there and was not replaced');
        else if (pdf.pictures) written.push(path.join(dest, `${base}.pdf`)); // it holds pictures as the sender made them: marked like an .eml
        rec.pdfSha = lastSha;
        pdf.missing.forEach((x) => count.missingChars.add(x)); if (!pdf.embedded) count.plainFont = true;
      }
      if (a.attachments) {
        const files = c.attachments.filter((x) => x.onThisMac && !x.inline);
        if (files.length) {
          const folder = ctx.places.prepare(path.join(dest, `${base} attachments`)); const local = new Set();
          for (const att of files) { const asSent = attachmentFileName(att.name); const unsynced = inT ? ctx.places.unusable(asSent) : ''; if (unsynced) { mine.push(unsyncedLine(asSent, unsynced)); count.unsynced++; rec.notes.push(`not saved into Tresorit: ${asSent}`); continue; } const name = freshName(asSent, local); const bytes = partBytes(loaded.raw, att.node); rec.attachments.push(name); const wrote = put(path.join(folder, name), bytes, 'att', mine); (rec.attachmentShas ||= []).push(lastSha); ctx.log('EXPORT', `#${m.id} ${m.subject}`, `attachment "${name}" sha256 ${lastSha}${wrote ? '' : ' (already there, not replaced)'}`); if (wrote) { written.push(path.join(folder, name)); const kind = kindOf(name, bytes); if (kind) { count.careful++; mine.push(careful(kind)); } } }
        }
      }
      lines.push(`${short(m)}\n${mine.join('\n')}`);
      const emlWord = `eml (${how === 'stored' ? 'as Mail stored it' : how === 'together' ? 'put together from parts' : 'put together from parts, incomplete'}) sha256 ${rec.emlSha}`;
      ctx.log('EXPORT', `#${m.id} ${m.subject}`, `${[wantEml ? emlWord : '', wantPdf ? (a.combine_pdf ? 'in combined pdf' : `pdf sha256 ${rec.pdfSha}`) : '', a.attachments ? 'attachments' : ''].filter(Boolean).join(', ')} to ${ctx.places.show(dest)}`);
      } catch (e) {
        // One message that cannot be read or laid out is reported in its place. It does not cost the others.
        count.failed.push(m.id); const at = items.findIndex((it) => it.msg === m); if (at >= 0) items.splice(at, 1);
        rec.notes.push(`not exported${mine.some((l) => /^ {4}(saved|replaced)/.test(l)) ? ' completely' : ''}: could not be read (${whyNot(e)})`);
        lines.push(`${short(m)}\n${[...mine, `    COULD NOT BE EXPORTED${mine.some((l) => /^ {4}(saved|replaced)/.test(l)) ? ' completely' : ''}: ${whyNot(e)}`].join('\n')}`);
        ctx.log('EXPORT', `#${m.id} ${m.subject}`, `could not be read: ${whyNot(e)}; not exported${mine.some((l) => /^ {4}(saved|replaced)/.test(l)) ? ' completely' : ''}`);
      }
    }
    if (wantPdf && a.combine_pdf && items.length) {
      const first = items[0].msg.received; const last = items[items.length - 1].msg.received;
      const title = (a.title || '').trim() || `Correspondence ${first ? dayStamp(first) : ''} to ${last ? dayStamp(last) : ''}`;
      const pdf = messagesToPdf(items, { fonts: ctx.fonts, title, cover: { title, lines: [`${plural(items.length, 'message')}, in the order they were received.`, `Exported on ${dayStamp(new Date())} from Mail on this Mac by the Mail Files connector.`] } });
      const mine = [];
      const combinedBase = cleanName(title, 150) || 'Correspondence';
      const combinedName = `${inT ? ctx.places.freeName(dest, ctx.places.fitName(combinedBase), taken, ['.pdf']) : freshName(combinedBase, taken)}.pdf`;
      if (put(path.join(dest, combinedName), pdf.bytes, 'pdf', mine) && pdf.pictures) written.push(path.join(dest, combinedName));
      if (pdf.pictures) mine.push(`    it holds ${plural(pdf.pictures, 'picture')}`);
      for (const it of items) if (!pdf.failed.some((f) => f.id === it.msg.id)) { it.rec.pdf = combinedName; it.rec.pdfSha = lastSha; }
      pdf.missing.forEach((x) => count.missingChars.add(x)); if (!pdf.embedded) count.plainFont = true;
      for (const f of pdf.failed) { count.failed.push(f.id); mine.push(`    #${f.id} could not be put into it: ${f.why}`); }
      lines.push(`Combined PDF (${plural(pdf.pages, 'page')}, ${plural(items.length - pdf.failed.length, 'message')})\n${mine.join('\n')}`);
      ctx.log('EXPORT', title, `combined pdf of ${items.length} message(s) to ${ctx.places.show(dest)}, sha256 ${lastSha}`);
    }
    // The .eml files and the attachments saved beside them are marked as having come from outside, all in one go.
    // (A PDF that holds text only is written by the connector itself and is not marked. A PDF with pictures in it
    // holds picture data as the sender made it, and is marked: decided on 27 November 2026.)
    const mark = await ctx.marker.mark(written);
    if (written.length) ctx.log('MARK', `${written.length} exported file(s)`, mark.problem ? `could NOT be marked as having come from outside: ${mark.problem}` : 'marked as having come from outside');
    // The list of this export: one line per message, in the folder beside the files. A list that is already there
    // is not replaced (unless overwrite is set): a second export into the same folder gets a list of its own.
    let listLine = '';
    if (records.length) {
      const now = new Date(); const two = (n) => String(n).padStart(2, '0');
      const csv = csvOf(records.map((r, i) => listEntry(r, i + 1)));
      const stem = `Export list ${dayStamp(now)} ${two(now.getHours())}${two(now.getMinutes())}`;
      let name = `${stem}.csv`; let how = writeFile(path.join(dest, name), csv, over);
      for (let n = 2; how === 'exists' && n < 100; n++) { name = n === 2 ? `${stem}${two(now.getSeconds())}.csv` : `${stem}${two(now.getSeconds())} (${n - 1}).csv`; how = writeFile(path.join(dest, name), csv, false); }
      listLine = how === 'exists' ? 'The list of this export could NOT be written: lists of that name are already there.' : `List of this export: ${ctx.places.show(path.join(dest, name))} (one line per message; it opens in Excel and Numbers).`;
      if (how !== 'exists') ctx.log('EXPORT', 'list of the export', `${name} in ${ctx.places.show(dest)}, ${records.length} row(s)`);
    }
    const done = [];
    if (wantEml) { const kinds = [count.stored ? `${count.stored} as Mail stored ${count.stored === 1 ? 'it' : 'them'}` : '', count.together ? `${count.together} put together from the parts Mail keeps apart` : '', count.emlIncomplete ? `${count.emlIncomplete} incomplete` : ''].filter(Boolean); done.push(`${count.eml} .eml${kinds.length ? ` (${kinds.join(', ')})` : ''}`); }
    if (wantPdf) done.push(`${count.pdf} PDF`);
    if (a.attachments) done.push(plural(count.att, 'attachment'));
    const head = [`Exported from ${plural(rows.length, 'message')} to ${ctx.places.show(dest)}: ${done.join(', ')}.`];
    if (written.length) head.push(mark.problem ? `The exported .eml files and attachments could NOT be given the mark of having come from outside (${mark.problem}): macOS will NOT ask before a program among them is opened.` : 'Each .eml and each attachment saved beside it carries the mark of having come from outside, so macOS asks before a program among them is opened.');
    if (count.pictures || count.picturesNot) head.push(`Pictures inside the messages: ${count.pictures} shown in the PDF${count.picturesNot ? `, ${count.picturesNot} NOT shown (named below with the reason; they are in the .eml)` : ''}. A PDF that holds pictures ${mark.problem ? 'could NOT be given the mark either' : 'carries the mark of having come from outside as well'}.`);
    if (count.careful) head.push(`${count.careful} of the attachments ${count.careful === 1 ? 'is' : 'are'} of a kind that can run on the Mac or can hold what does: see CAREFUL below.`);
    if (inT) head.push(IN_TRESORIT);
    if (count.numbered) head.push(`${plural(count.numbered, 'message')} exported under another name than usual (named below with the reason).`);
    if (count.unsynced) head.push(`${plural(count.unsynced, 'attachment')} NOT saved, because Tresorit would not sync a file of that name (named below with the reason).`);
    if (count.exists) head.push(`${plural(count.exists, 'file')} NOT written because a file of that name is already there (overwrite was not set).`);
    if (count.absent) head.push(`${plural(count.absent, 'message')} NOT exported: Mail has not downloaded ${count.absent === 1 ? 'it' : 'them'} to this Mac.`);
    if (count.failed.length) head.push(`${plural(count.failed.length, 'message')} could NOT be exported because ${count.failed.length === 1 ? 'it' : 'they'} could not be read (${[...new Set(count.failed)].map((id) => `#${id}`).join(', ')}); the others were done.`);
    if (count.incomplete) head.push(`${plural(count.incomplete, 'message')} exported INCOMPLETE: one or more attachments are not on this Mac.`);
    if (count.plainFont) head.push('No font of this computer could be put into the PDF, so it uses a plain typewriter font and shows letters outside Western European as "?".');
    else if (count.missingChars.size) head.push(`${plural(count.missingChars.size, 'character')} (for example emoji) could not be drawn in the PDF and ${count.missingChars.size === 1 ? 'shows' : 'show'} as a small square; the .eml holds the message unchanged.`);
    return `${head.join(' ')}${listLine ? `\n${listLine}` : ''}\n\n${lines.join('\n\n')}`.split(LATER).join(mark.problem ? UNMARKED : MARKED);
  });
}
