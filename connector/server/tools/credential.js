// The credentials of the accounts (1.4.0, decision 3 of 12 December 2026): an app password for an
// iCloud or a Google account, typed by the user into the connector's own window on the Mac; the Microsoft sign-in for an
// Exchange account, in his browser. Kept in the Mac's Keychain only (lib/keychain.js), never in the chat, a reply, the
// log or a file. The data folder keeps only the date each was set, so that the status can name it and the user can
// revoke it at Apple, Google or Microsoft.
import { z } from 'zod';
import { UserError } from '../lib/errors.js';
import { getSecret, setSecret, removeSecret, KeychainFailed } from '../lib/keychain.js';
import { imapSession, ImapRefused } from '../lib/imap.js';
import { signIn, registration, hold, forget, SigninFailed } from '../lib/signin.js';
import { askSecretOnMac, askOnMac, windowAvailable, WINDOW_SECONDS, SECRET_SECONDS } from '../lib/confirm.js';

// (Finding 20) The last line of every window: a request stopped in the Claude app does not reach the connector.
const closes = (seconds, keep) => `This window closes by itself after ${seconds} seconds. If you have stopped the request in Claude, choose "${keep}".`;
import { me } from '../lib/graph.js';
import { SWITCH_ON_LINE, SWITCH_UNKNOWN_LINE } from './act.js';
// (1.4.0-rc.2) While the switch for Claude Helper (Plugin) is on, these windows say so as every window of the connector
// does: a program that can press their buttons could also type into the password window.
const switchLine = async (ctx) => { const sw = await ctx.mail.switchState(); return sw === 'on' ? `${SWITCH_ON_LINE}\n\n` : sw === 'off' ? '' : `${SWITCH_UNKNOWN_LINE}\n\n`; };
import { IMAP_HOST } from '../core/serverdraft.js';
import { credentialDates, noteDate, loginForms, loginWords, draftsOfMail } from '../core/credentials.js';
import { showDate } from '../core/show.js';

const CHANGES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const WHERE = {
  icloud: 'an app-specific password, made at account.apple.com under Sign-In and Security, App-Specific Passwords. It has the form xxxx-xxxx-xxxx-xxxx.',
  google: 'an app password, made at myaccount.google.com/apppasswords (it needs 2-Step Verification). It has sixteen letters; blanks do not matter.',
};
// The form of each kind: Apple four groups of four small letters; Google sixteen small letters.
function readForm(kind, typed) {
  const t = String(typed || '').trim();
  if (kind === 'icloud') return /^[a-z]{4}-[a-z]{4}-[a-z]{4}-[a-z]{4}$/.test(t) ? t : null;
  const g = t.replace(/\s+/g, '');
  return /^[a-z]{16}$/.test(g) ? g : null;
}
export const WARN = 'The password is kept in the Keychain of this Mac. Any program running under your account can read it there without a question from macOS; it opens the whole mailbox and could be used to send mail. Revoke it where you made it when it is no longer needed. Mail Files itself never sends.';

export default function register(ctx, tool) {
  function account(name) {
    const { accounts } = ctx.store.mailboxes();
    const f = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const want = f(name);
    let hit = accounts.filter((a) => !a.off && (f(a.name) === want || f(a.user) === want));
    if (!hit.length) hit = accounts.filter((a) => !a.off && (f(a.name).includes(want) || f(a.user).includes(want)));
    if (hit.length !== 1) throw new UserError(hit.length ? `"${name}" fits more than one account: ${hit.map((a) => a.name).join('; ')}. Give the full name.` : `No account named "${name}". The accounts are: ${accounts.filter((a) => !a.off).map((a) => a.name).join('; ')}.`);
    const acc = hit[0];
    if (acc.removed) throw new UserError(`The account "${acc.name}" was removed from Mail on this Mac; no credential is kept for it.`);
    if (!['icloud', 'google', 'exchange'].includes(acc.kind)) throw new UserError(`"${acc.name}" is ${acc.kindLabel}. Mail Files places drafts on the server for iCloud, Google and Exchange accounts only; for this one drafts go by Mail's scripting, and no credential is needed.`);
    const address = String(acc.user || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new UserError(`Mail Files does not know the address of the account "${acc.name}", so it cannot keep a credential for it.`);
    return { acc, address };
  }

  tool('mail_set_credential', {
    title: 'Set the credential of an account (window on the Mac)',
    description: 'For an iCloud or a Google account: opens a window on this Mac in which the user types an app password for that account (never in the chat). For an Exchange account: opens the Microsoft sign-in in the browser on this Mac. Mail Files tries it once (it signs in and reads the name of the Drafts folder, writing nothing) and keeps it in the Mac\'s Keychain only if that works. With it, drafts of that account are placed straight into its Drafts folder on the server, as ordinary text. Never ask the user to type a password in the chat, and never accept one there.',
    inputSchema: { account: z.string().describe('The name of the account, as mail_list_accounts shows it.') },
    annotations: CHANGES,
  }, async (a, extra) => {
    const { acc, address } = account(a.account);
    const signal = extra && extra.signal;
    if (acc.kind === 'exchange') {
      if (!registration()) throw new UserError('The Microsoft sign-in is not set up yet: the app "Mail Files" has to be registered by the organisation, and its two identifiers put into the connector\'s settings. Until then drafts and folders on this account go by Mail, as in 1.3.0.');
      let t;
      try { t = await signIn({ expect: address }); } catch (e) { ctx.log('CREDENTIAL', acc.name, `Microsoft sign-in: not done (${e instanceof SigninFailed ? e.message : 'failed'})`); throw new UserError(`${e instanceof SigninFailed ? e.message : 'The Microsoft sign-in failed.'} Nothing was kept.`); }
      hold(address, t);
      let who;
      try { who = await me(address); } catch { forget(address); throw new UserError('Mail Files could not ask Graph who signed in, so nothing was kept.'); }
      if (![who.mail, who.upn].map((x) => x.toLowerCase()).includes(address)) { forget(address); ctx.log('CREDENTIAL', acc.name, 'Microsoft sign-in: another account signed in; nothing kept'); throw new UserError(`The sign-in was for ${who.mail || who.upn || 'another account'}, not for ${address}. Nothing was kept. Sign in again with the account's own address.`); }
      if (!t.refresh) { forget(address); throw new UserError('Microsoft gave no renewal token (the permission offline_access is missing), so nothing was kept.'); }
      try { await setSecret(address, t.refresh); } catch (e) { forget(address); throw new UserError(e instanceof KeychainFailed ? e.message : 'The Keychain did not keep it (nothing was kept).'); }
      noteDate(ctx, address, 'microsoft');
      ctx.log('CREDENTIAL', acc.name, `Microsoft sign-in kept in the Keychain for ${address}`);
      return [`Signed in: the Exchange account "${acc.name}" (${address}) is signed in to Microsoft in Mail Files. The renewal token is kept in the Keychain of this Mac.`, 'Drafts of this account are now placed in its Drafts folder on the server through Microsoft Graph, and its folders are made, renamed and deleted there. Mail Files asked for the permissions Mail.ReadWrite, User.Read and offline_access only; never Mail.Send.', 'mail_forget_credential removes the sign-in; it can also be withdrawn at Microsoft (My Account, Apps).'].join('\n');
    }
    if (!windowAvailable()) throw new UserError('The window for the password can be shown on a Mac only.');
    const what = acc.kind === 'icloud' ? 'iCloud' : 'Google';
    // (1.4.0-rc.4, finding e) Each try that failed: named in the reply whatever happens after it, in Mail Files' own words, and
    // in the log, one line each. Never what was typed, never the server's words.
    // (1.4.0-rc.5, finding n) Only a password of the wrong form or a refused sign-in asks for it again; a reason that comes back is named once.
    const fails = []; const reasons = () => [...new Set(fails)].join(' ');
    const failed = (why) => { fails.push(why); ctx.log('CREDENTIAL', acc.name, `app password: try ${fails.length} refused: ${why.replace(/\.$/, '')}; nothing kept`); };
    for (let i = 1; i <= 3; i++) {
      const msg = `${fails.length ? `${fails[fails.length - 1]}\n\n` : ''}Mail Files: the app password for the ${what} account "${acc.name}" (${address}).\n\nType ${WHERE[acc.kind]}\nDo not use the account's own password.\n\n${WARN}\n\n${await switchLine(ctx)}${closes(SECRET_SECONDS, 'Cancel')}`;
      const r = await askSecretOnMac(msg, 'Cancel', 'Keep it', { signal });
      if (r.answer !== 'yes') { ctx.log('CREDENTIAL', acc.name, `app password: ${r.answer === 'no' ? 'cancelled in the window' : r.answer === 'stopped' ? 'the request was stopped' : 'the window was not answered'}; nothing kept`); return `Nothing was kept: ${r.answer === 'no' ? 'Cancel was pressed in the window on the Mac' : r.answer === 'stopped' ? 'the request was stopped while the window was open' : 'the window on the Mac was not answered'}.${fails.length ? ` Before that: ${reasons()}` : ''} Drafts of "${acc.name}" go by Mail's scripting, as before.`; }
      const pass = readForm(acc.kind, r.secret); r.secret = null;
      if (!pass) { failed(`That was not in the form of ${what === 'iCloud' ? 'an app-specific password (xxxx-xxxx-xxxx-xxxx)' : 'an app password (sixteen letters)'}.`); continue; }
      // (1.4.0-rc.4, finding c) On iCloud the part before the "@" first, then the full address: both together are one try.
      const forms = loginForms(acc.kind, address); let login = ''; let folder = '';
      try {
        for (const [k, form] of forms.entries()) {
          try { await imapSession(IMAP_HOST[acc.kind], { user: form, pass, deadline: Date.now() + 20_000, what: 'credential' }, async (s) => { await s.drafts(draftsOfMail(acc)); folder = s.draftsSaid; }); login = form; break; } catch (e) {
            if (!e.signIn || forms.length === 1) throw e;
            if (k === forms.length - 1) throw Object.assign(new ImapRefused(`${IMAP_HOST[acc.kind]} did not accept the sign-in, neither for ${forms.join(' nor for ')}: the password is wrong, or it was revoked.`), { signIn: true });
          }
        }
      } catch (e) {
        if (e.signIn) { failed(e.message); continue; }
        // Anything else is not the password's fault, so the window is not shown again: the request ends here, nothing kept.
        const why = e instanceof ImapRefused ? e.message : `the connection to ${IMAP_HOST[acc.kind]} failed (${String(e.message).slice(0, 120).replace(/\.$/, '')}).`;
        ctx.log('CREDENTIAL', acc.name, `app password: ${e.signedIn ? 'the sign-in was accepted, but ' : 'not tried to the end: '}${why.replace(/\.$/, '')}; nothing kept`);
        throw new UserError(`Nothing was kept. ${e.signedIn ? `${IMAP_HOST[acc.kind]} accepted the password, so it is not asked for again, but then: ${why}` : `Whether the password is right is not known: ${why}`}${fails.length ? ` Before that: ${reasons()}` : ''} Drafts of "${acc.name}" go by Mail's scripting, as before.`);
      }
      try { await setSecret(address, pass); } catch (e) { throw new UserError(e instanceof KeychainFailed ? e.message : 'The Keychain did not keep it (nothing was kept).'); }
      noteDate(ctx, address, acc.kind, login); const as = loginWords(acc.kind, login);
      ctx.log('CREDENTIAL', acc.name, `app password kept in the Keychain for ${address} (tried once: signed in${as ? ` with ${as}` : ''} and read the Drafts folder's name${folder ? `: ${folder}` : ''}; nothing written)`);
      return [`Set: the app password for the ${what} account "${acc.name}" (${address}) is kept in the Keychain of this Mac. Mail Files signed in with it once${as ? `, with ${as},` : ''} and read the name of the Drafts folder; nothing was written.`, `Drafts of this account are now placed straight into its Drafts folder on ${IMAP_HOST[acc.kind]}, as ordinary text.${folder ? ` Mail Files takes ${folder}.` : ''}`, WARN, 'mail_forget_credential removes it from the Keychain.'].join('\n');
    }
    ctx.log('CREDENTIAL', acc.name, `app password: not kept (${fails.length} tries)`);
    throw new UserError(`Nothing was kept. ${reasons()} After three tries this request ends; ask again to try once more.`);
  });

  tool('mail_forget_credential', {
    title: 'Forget the credential of an account (window on the Mac)',
    description: 'Removes the app password (iCloud, Google) or the Microsoft sign-in (Exchange) of one account from the Keychain of this Mac, after a click in the connector\'s own window on the Mac. Drafts of that account then go by Mail\'s scripting again. It does not revoke it at Apple, Google or Microsoft: the reply says where that is done.',
    inputSchema: { account: z.string().describe('The name of the account, as mail_list_accounts shows it.') },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async (a, extra) => {
    const { acc, address } = account(a.account);
    const kept = await getSecret(address);
    if (!kept) { noteDate(ctx, address, null); return `No credential is kept for "${acc.name}" (${address}). Its drafts go by Mail's scripting.`; }
    const word = acc.kind === 'exchange' ? 'the Microsoft sign-in' : 'the app password';
    const r = await askOnMac(`Mail Files: forget ${word} of "${acc.name}" (${address})?\n\nIt is removed from the Keychain of this Mac. Drafts of this account then go by Mail's scripting again.\n\n${await switchLine(ctx)}${closes(WINDOW_SECONDS, 'Keep it')}`, 'Keep it', 'Forget it', { signal: extra && extra.signal });
    if (r !== 'yes') return `Nothing was removed: ${r === 'no' ? '"Keep it" was pressed in the window on the Mac' : r === 'stopped' ? 'the request was stopped while the window was open' : 'the window on the Mac was not answered'}.`;
    await removeSecret(address); forget(address); noteDate(ctx, address, null);
    ctx.log('CREDENTIAL', acc.name, `${word} removed from the Keychain for ${address}, approved in the window on the Mac`);
    const where = acc.kind === 'icloud' ? 'at account.apple.com, App-Specific Passwords' : acc.kind === 'google' ? 'at myaccount.google.com/apppasswords' : 'at Microsoft, My Account, Apps';
    return `Removed: ${word} of "${acc.name}" (${address}) is no longer kept on this Mac. Drafts of this account go by Mail's scripting again. To make it useless everywhere, revoke it ${where}.`;
  });
}

// One line per account for the status.
export async function credentialLine(ctx, acc) {
  if (!['icloud', 'google', 'exchange'].includes(acc.kind)) return '';
  const address = String(acc.user || '').trim().toLowerCase();
  const d = credentialDates(ctx)[address];
  const kept = address ? Boolean(await getSecret(address)) : false;
  if (acc.kind === 'exchange') {
    if (!registration()) return 'credential: the Microsoft sign-in is not set up (the app is not registered yet); drafts and folders go by Mail';
    return kept ? `credential: signed in to Microsoft${d ? ` since ${showDate(new Date(d.set))}` : ''}; drafts and folders go through Microsoft Graph` : 'credential: not signed in to Microsoft; drafts and folders go by Mail (mail_set_credential signs it in)';
  }
  return kept ? `credential: app password set${d ? ` on ${showDate(new Date(d.set))}` : ''} (revoke it at ${acc.kind === 'icloud' ? 'account.apple.com' : 'myaccount.google.com'} when no longer needed); drafts go on the server by IMAP` : 'credential: not set; drafts go by Mail (mail_set_credential sets one)';
}
