// Folders Mail Files has deleted on an Exchange server through Microsoft Graph (1.4.0-rc.4, finding l), kept in the data
// folder with their date. Mail's index can keep such a folder for long after the server has lost it. Without this record the
// status could only count it among the mailboxes without the server's identifier, which may be dangerous ones (finding 21).
// Known again by its account, its row in Mail's index and its name; a mailbox made anew has another row.
import fs from 'node:fs';
import path from 'node:path';
import { showDate } from './show.js';

const MOST = 500; // the newest are kept
const file = (ctx) => path.join(ctx.dataDir, 'mailboxes-deleted.json');
const all = (ctx) => { try { const l = JSON.parse(fs.readFileSync(file(ctx), 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; } };
const same = (r, box) => r.account === box.account.id && r.box === box.id && r.path === box.path;

export function noteDeleted(ctx, box) {
  const list = all(ctx).filter((r) => !same(r, box)); list.push({ account: box.account.id, box: box.id, path: box.path, when: new Date().toISOString() });
  try { fs.mkdirSync(ctx.dataDir, { recursive: true }); fs.writeFileSync(file(ctx), JSON.stringify(list.slice(-MOST)), { mode: 0o600 }); } catch { /* the reply and the log still say it */ }
}
// (1.5.0) A folder of that name was made again: what was noted of the one before it no longer speaks of this one.
export function forgetDeleted(ctx, accountId, path) {
  const list = all(ctx); const kept = list.filter((r) => !(r.account === accountId && String(r.path).normalize('NFC').toLowerCase() === String(path).normalize('NFC').toLowerCase()));
  if (kept.length !== list.length) try { fs.writeFileSync(file(ctx), JSON.stringify(kept), { mode: 0o600 }); } catch { /* told apart all the same once Mail's index holds the server's identifier */ }
}
// When it was deleted, as shown to the user, or ''. Only while Mail's index holds no identifier of the server for it.
export function deletedOn(ctx, box) {
  if (box.onServer !== false) return '';
  const r = all(ctx).find((x) => same(x, box)); const d = r ? new Date(r.when) : null;
  return d && !Number.isNaN(d.getTime()) ? showDate(d) : '';
}
