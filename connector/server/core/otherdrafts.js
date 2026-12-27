// Other drafts of the same letter (1.5.0): two drafts of one letter were seen to lie side by side, and the wrong one can be
// sent. Looked for in Mail's index only, in the Drafts of the account: those in the same thread, and those with the same
// subject but for "Re:", "Fwd:" and their kin. Nothing is asked of Mail or of a server.
import { bareOfThread, threadKind } from '../lib/compose.js';
import { showDate } from './show.js';

const fold = (s) => String(s || '').toLowerCase();
export function otherDrafts(ctx, account, { subject = '', conversations = [], notIds = [], notMessageIds = [] }) {
  let rows; try { rows = ctx.store.find({ account: account.name, mailbox: 'drafts', limit: 5000 }).rows; } catch { return []; }
  const bare = fold(bareOfThread(subject)); const threads = new Set(conversations.filter((x) => x && x !== '0').map(String));
  const id = (x) => fold(x).replace(/^<|>$/g, ''); const not = new Set(notMessageIds.filter(Boolean).map(id));
  return rows.filter((m) => !notIds.includes(m.id) && !(m.messageId && not.has(id(m.messageId))) && ((m.conversation && threads.has(m.conversation)) || (bare && fold(bareOfThread(m.subject)) === bare)));
}
// The first lines of a reply when there is such a draft (none: no line). (1.5.0-rc.2, point 3 of the check of rc.1, as
// decided on 18 December 2026) Each line says its kind, from its subject, and the user is asked whether both are meant: a reply and a forward
// of one message are two letters.
const KIND_SAID = { reply: 'a reply', forward: 'a forward', new: 'new' };
export function otherDraftLines(rows) {
  if (!rows.length) return [];
  return [`${rows.length === 1 ? 'ANOTHER DRAFT IS' : `${rows.length} OTHER DRAFTS ARE`} IN DRAFTS FOR THE SAME CONVERSATION OR THE SAME SUBJECT, as Mail's index has it:`,
    ...rows.slice(0, 8).map((m) => `  #${m.id}  ${showDate(m.received)}  (${KIND_SAID[threadKind(m.subject)]}) ${m.subject || '(no subject)'}`), ...(rows.length > 8 ? [`  ... and ${rows.length - 8} more`] : []),
    'Ask the user whether both are meant: a reply and a forward of one message are two letters. One that is not wanted goes to the Trash with mail_delete_messages, with the user\'s yes.', ''];
}
