// The Microsoft sign-in for an Exchange account (1.4.0, decided on 12 December 2026): the
// authorisation code with PKCE to a loopback address, Microsoft's own advice for a program on a desktop. No password is
// typed into Mail Files: the user signs in at Microsoft, in the browser. This part starts /usr/bin/open with the
// sign-in address, built from fixed parts and two identifiers checked to be identifiers, and nothing else.
// The renewal token goes into the Keychain (lib/keychain.js); the short-lived access token is kept in memory only.
// The permissions asked for: Mail.ReadWrite, User.Read and offline_access. Never Mail.Send.
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { httpsRequest, listenOnce } from './net.js';
import { getSecret, setSecret, removeSecret } from './keychain.js';
import { testSetting } from './config.js';

export const SCOPES = 'offline_access https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/User.Read';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN = '/usr/bin/open';
const STAND_IN = (() => { try { const v = testSetting('MAILFILES_OPEN_CMD'); return v ? JSON.parse(v) : null; } catch { return null; } })();
export class SigninFailed extends Error {}

// The app registered by the organisation: its identifier and the organisation's, from the connector's
// settings. Both must be identifiers (GUIDs); anything else counts as not set.
export function registration() {
  const client = String(process.env.MAILFILES_MS_APP_ID || '').trim();
  const tenant = String(process.env.MAILFILES_MS_TENANT_ID || '').trim();
  return GUID.test(client) && GUID.test(tenant) ? { client: client.toLowerCase(), tenant: tenant.toLowerCase() } : null;
}
const base = (reg) => `https://login.microsoftonline.com/${reg.tenant}/oauth2/v2.0`;
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function openBrowser(url) {
  const [cmd, ...first] = STAND_IN || [OPEN];
  return new Promise((resolve) => execFile(cmd, [...first, url], { timeout: 15_000 }, (err) => resolve(!err)));
}

// One sign-in: the listener on 127.0.0.1, the browser opened at Microsoft's page, the one answer waited for (at most
// `waitMs`), the code exchanged for tokens. Returns { access, expires, refresh, address } or throws a SigninFailed with
// a fixed sentence (never Microsoft's own words, which could carry a code).
export async function signIn({ expect, waitMs = (Number(testSetting('MAILFILES_SIGNIN_SECONDS')) || 300) * 1000 }) {
  const reg = registration();
  if (!reg) throw new SigninFailed('The Microsoft sign-in is not set up: the app has not been registered by the organisation yet, or its two identifiers are not in the connector\'s settings.');
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(24));
  // The return address is the one registered, "http://localhost", with only the port added: Microsoft lets the port of
  // a loopback address vary, not its path (1.4.0-rc.1, found while writing the note for the check).
  const { port, result } = await listenOnce({ path: '/', state, timeoutMs: waitMs, page: 'Mail Files: the sign-in has reached Mail Files. You can close this page.' });
  const redirect = `http://localhost:${port}`;
  const q = new URLSearchParams({ client_id: reg.client, response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account', login_hint: expect });
  if (!(await openBrowser(`${base(reg)}/authorize?${q}`))) throw new SigninFailed('The browser could not be opened for the Microsoft sign-in.');
  const answer = await result;
  if (!answer) throw new SigninFailed(`No answer came from the Microsoft sign-in within ${Math.round(waitMs / 60_000) || 1} minute(s).`);
  if (answer.error || !answer.code) throw new SigninFailed(`The Microsoft sign-in did not give Mail Files a code${/^[a-z_]{3,40}$/.test(String(answer.error || '')) ? ` (${answer.error})` : ''}.`);
  const t = await tokenRequest(reg, { grant_type: 'authorization_code', code: answer.code, redirect_uri: redirect, code_verifier: verifier });
  return t;
}

async function tokenRequest(reg, fields) {
  const body = Buffer.from(new URLSearchParams({ client_id: reg.client, scope: SCOPES, ...fields }).toString());
  let r;
  try { r = await httpsRequest(`${base(reg)}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': body.length }, body, what: 'sign-in' }); } catch (e) { throw new SigninFailed(`Microsoft could not be reached for the sign-in (${String(e.message).slice(0, 160)}).`); }
  let j = {}; try { j = JSON.parse(r.body.toString('utf8')); } catch { j = {}; }
  if (r.status !== 200 || !j.access_token) {
    const code = /^[a-z_]{3,40}$/.test(String(j.error || '')) ? j.error : String(r.status);
    throw new SigninFailed(code === 'invalid_grant' ? 'Microsoft no longer accepts the sign-in kept for this account (it was withdrawn, or it ran out). Sign in again.' : `Microsoft refused the sign-in (${code}).`);
  }
  if (/Mail\.Send/i.test(String(j.scope || ''))) throw new SigninFailed('Microsoft gave this sign-in the permission to send mail (Mail.Send), which Mail Files never takes. Nothing was kept. Ask the organisation to remove that permission from the app.');
  return { access: j.access_token, expires: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60_000, refresh: j.refresh_token || null };
}

// Access tokens in memory, by account address. Renewed with the renewal token from the Keychain when needed; the new
// renewal token Microsoft gives back replaces the old one in the Keychain.
const held = new Map();
export async function accessToken(address) {
  const h = held.get(address);
  if (h && h.expires > Date.now()) return h.access;
  const reg = registration();
  if (!reg) throw new SigninFailed('The Microsoft sign-in is not set up.');
  const refresh = await getSecret(address);
  if (!refresh) throw new SigninFailed('This Exchange account is not signed in to Microsoft in Mail Files.');
  let t;
  try { t = await tokenRequest(reg, { grant_type: 'refresh_token', refresh_token: refresh }); } catch (e) { if (/no longer accepts/.test(e.message)) { await removeSecret(address); held.delete(address); } throw e; }
  if (t.refresh && t.refresh !== refresh) { try { await setSecret(address, t.refresh); } catch { /* setSecret keeps the old one unless the Keychain lost that too (1.4.0-rc.2, point 5); it may still work */ } }
  held.set(address, { access: t.access, expires: t.expires });
  return t.access;
}
export function hold(address, t) { held.set(address, { access: t.access, expires: t.expires }); }
export function forget(address) { held.delete(address); }
