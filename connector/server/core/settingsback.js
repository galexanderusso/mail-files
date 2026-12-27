// What the status and the self-check say first when settings have come back empty (1.5.3, point 5; the note itself: lib/settings.js). An Exchange
// account that was signed in to Microsoft before is also told from the data folder (1.5.2): then the line says so for an installation without a note.
import { registration } from '../lib/signin.js';
import { settingsWords, idWords } from '../lib/settings.js';
import { credentialDates } from './credentials.js';
import { showDate } from './show.js';

function identifiers(ctx) {
  if (registration()) return '';
  const copy = idWords(ctx.settings);
  if (!copy && ctx.settings && ctx.settings.noneId) return ''; // (1.5.3-rc.2) "none" is an answer: a sign-in of before is not held against it
  let accs = []; try { accs = ctx.store.mailboxes().accounts.filter((a) => a.kind === 'exchange' && !a.removed && !a.off); } catch { if (!copy) return ''; }
  const dates = credentialDates(ctx);
  const was = accs.map((a) => ({ a, d: dates[String(a.user || '').trim().toLowerCase()] })).filter((x) => x.d && x.d.kind === 'microsoft');
  if (!was.length && !copy) return '';
  const who = was.length ? `${was.map((x) => `${x.a.name} was signed in to Microsoft before (since ${showDate(new Date(x.d.set))})`).join(', ')}, and the` : 'the';
  return `SETTINGS TO FILL IN AGAIN: ${who} app ID or the organisation ID is missing from the connector's settings now. A new installation can come with empty settings: fill in both again${was.length || copy ? ', and look at the others too' : ''}. Until then drafts and folders of ${was.length === 1 ? 'that account' : was.length ? 'those accounts' : 'an Exchange account'} go by Mail.${copy ? ` ${copy} Mail Files only shows them; it does not use them until they are in the settings. (No longer wanted: write "none" there.)` : ''}`;
}
export const settingsBack = (ctx) => (ctx.scratch ? [] : [...settingsWords(ctx.settings), identifiers(ctx)].filter(Boolean));
