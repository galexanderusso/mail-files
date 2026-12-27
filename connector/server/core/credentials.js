// What the data folder keeps of the credentials (1.4.0): for each address, the kind, the date it was set and (1.4.0-rc.4) the
// name the server took at the sign-in, so that the
// status can name it and the user can revoke it. Never a secret: those are in the Mac's Keychain only (lib/keychain.js).
import fs from 'node:fs';
import path from 'node:path';

const datesFile = (ctx) => path.join(ctx.dataDir, 'credentials.json');
export function credentialDates(ctx) { try { return JSON.parse(fs.readFileSync(datesFile(ctx), 'utf8')) || {}; } catch { return {}; } }
export function noteDate(ctx, address, kind, login = '') { const d = credentialDates(ctx); if (kind) d[address] = { kind, set: new Date().toISOString(), ...(login ? { login } : {}) }; else delete d[address]; fs.writeFileSync(datesFile(ctx), JSON.stringify(d, null, 1), { mode: 0o600 }); }

// (1.4.0-rc.4, finding c) The names to sign in with by IMAP. iCloud asks for the part of the address before the "@", and for the
// whole address where that is not taken; Google for the whole address.
export const loginForms = (kind, address) => (kind === 'icloud' ? [address.split('@')[0], address] : [address]);
export const loginWords = (kind, login) => (kind !== 'icloud' ? '' : login.includes('@') ? `the full address, "${login}"` : `the part of the address before the "@", "${login}"`);
// (1.4.0-rc.5, finding m) The Drafts mailboxes Mail's index holds for the account, for a server that does not say which folder
// is the one for drafts; without those Mail was seen not to show.
export const draftsOfMail = (acc) => acc.mailboxes.filter((b) => b.kind === 'drafts' && b.listed !== false).map((b) => b.path);
// The one the server took when the password was set (none noted: the whole address).
export const keptLogin = (ctx, address) => { const d = credentialDates(ctx)[address]; return d && typeof d.login === 'string' && d.login ? d.login : address; };
