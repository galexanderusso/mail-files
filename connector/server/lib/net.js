// The one door to the network (1.4.0, decided on 12 December 2026; the fifth host on 17 December 2026, and as outlook.office365.com on 18 December 2026, where Graph was seen to give its upload sessions). Mail Files connects to five
// hosts and nothing else, for drafts on all three kinds of account and for folders on Exchange: everything else stays
// local. The fifth, outlook.office365.com, takes the larger files of a draft on Exchange and nothing else. No other file of the connector names a part of Node that opens connections; tools/check.mjs refuses one that
// does, and any change to the list below (it must match tools/expected/hosts.json word for word).
// - TLS always, the server's certificate checked against the host's name (Node's own check, never turned off).
// - No address is taken from a message, a setting, or an answer of a server, with two exceptions: the next page of an
//   answer of Graph (@odata.nextLink and the like), and only when it passes the same check, host and path
//   (https://graph.microsoft.com/v1.0/me/...): `graphAddress` (point 5 of the check of the plan); and (1.5.0) the address
//   Graph gives for one larger file of a draft, only when it is an upload session at outlook.office365.com: `uploadAddress`.
// - Redirects are never followed; no proxy is used (an agent of its own, never the environment's).
// - For the one moment of the Microsoft sign-in, a listener on 127.0.0.1 for one answer, closed after it or 5 minutes.
// In the suites the five names are sent to stand-ins on 127.0.0.1 (MAILFILES_TEST_HOSTS) whose made-up certificate
// is trusted (MAILFILES_TEST_CA); the installed program ignores both, as it ignores every test setting.
import tls from 'node:tls';
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import { testSetting, onRealStore } from './config.js';

export const HOSTS = Object.freeze({
  'imap.mail.me.com': 993,
  'imap.gmail.com': 993,
  'graph.microsoft.com': 443,
  'login.microsoftonline.com': 443,
  'outlook.office365.com': 443,
});
export class NetRefused extends Error {}

const testHosts = (() => { try { const v = testSetting('MAILFILES_TEST_HOSTS'); return v ? JSON.parse(v) : null; } catch { return null; } })();
const testCa = (() => { try { const v = testSetting('MAILFILES_TEST_CA'); return v ? fs.readFileSync(v) : null; } catch { return null; } })();

// Where a connection to `host` really goes: the host itself, or in the suites its stand-in. Refuses any other host or
// port before anything is opened.
function route(host, port) {
  if (!Object.prototype.hasOwnProperty.call(HOSTS, host)) throw new NetRefused(`Mail Files does not connect to "${String(host).slice(0, 80)}": it connects only to ${Object.keys(HOSTS).join(', ')}.`);
  if (port !== HOSTS[host]) throw new NetRefused(`Mail Files connects to ${host} on port ${HOSTS[host]} only, not ${port}.`);
  // Off the real store (the suites, a made-up store) no real host is ever reached: without stand-ins, nothing is opened.
  if (!testHosts && !onRealStore()) throw new NetRefused(`(test) no stand-in for ${host}, and off the real store Mail Files reaches no real host.`);
  if (testHosts) {
    const p = Number(testHosts[host]);
    // In the suites a name without a stand-in goes nowhere: never to the real host.
    if (!p) throw new NetRefused(`(test) no stand-in for ${host}.`);
    return { connectTo: '127.0.0.1', port: p, servername: host, ca: testCa || undefined };
  }
  return { connectTo: host, port, servername: host, ca: undefined };
}

let logHook = () => {};
export function onConnection(fn) { logHook = typeof fn === 'function' ? fn : () => {}; }
const lastUse = new Map();
export const lastUsed = () => Object.fromEntries(lastUse);
const note = (host, what, t0, result) => { lastUse.set(host, new Date()); try { logHook({ host, what, ms: Date.now() - t0, result }); } catch { /* the log never stops a connection */ } };

// A TLS connection to one of the IMAP hosts. Resolves with the socket once the certificate has been checked.
export function connectTls(host, port, { what = '', timeoutMs = 15_000 } = {}) {
  const r = route(host, port); const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host: r.connectTo, port: r.port, servername: r.servername, ca: r.ca, rejectUnauthorized: true, minVersion: 'TLSv1.2', checkServerIdentity: tls.checkServerIdentity });
    const timer = setTimeout(() => { sock.destroy(); note(host, what, t0, 'no answer'); reject(new Error(`${host} did not answer within ${Math.round(timeoutMs / 1000)} seconds.`)); }, timeoutMs);
    sock.once('secureConnect', () => { clearTimeout(timer); note(host, what, t0, 'connected'); resolve(sock); });
    sock.once('error', (e) => { clearTimeout(timer); note(host, what, t0, 'refused'); reject(new Error(certWords(e, host))); });
  });
}
function certWords(e, host) {
  const code = String(e && e.code || '');
  if (/CERT|SELF_SIGNED|ERR_TLS_CERT_ALTNAME_INVALID|UNABLE_TO_VERIFY/.test(code)) return `The certificate of ${host} could not be checked (${code}), so Mail Files did not go on.`;
  return `The connection to ${host} failed (${code || 'no reason given'}).`;
}

const agent = new https.Agent({ keepAlive: false, maxSockets: 4 });
// One HTTPS request to Graph or to Microsoft's sign-in, or (`upload`, 1.5.0) to the one upload session of a larger file. `url` must be on one of
// those hosts, and on the fifth only as PUT or DELETE, to an upload session, without an Authorization header; the answer of a
// redirect (3xx) is returned as it is and never followed. Resolves with { status, headers, body (Buffer) }.
export function httpsRequest(url, { method = 'GET', headers = {}, body = null, what = '', timeoutMs = 20_000, upload = false } = {}) {
  const u = new URL(url);
  if (u.protocol !== 'https:') throw new NetRefused(`Mail Files uses https only, not "${u.protocol}".`);
  if (upload || u.hostname === UPLOAD_HOST) {
    if (!upload) throw new NetRefused(`Mail Files connects to ${UPLOAD_HOST} only to hand over a larger file of a draft.`);
    uploadAddress(url);
    if (!['PUT', 'DELETE'].includes(method) || Object.keys(headers).some((h) => h.toLowerCase() === 'authorization')) throw new NetRefused(`Mail Files asks ${UPLOAD_HOST} for nothing but to take a larger file or to drop it, and shows it no sign-in.`);
  }
  const r = route(u.hostname, Number(u.port || 443)); const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const req = https.request({ host: r.connectTo, port: r.port, servername: r.servername, ca: r.ca, rejectUnauthorized: true, minVersion: 'TLSv1.2', agent, method, path: `${u.pathname}${u.search}`, headers: { ...headers, Host: u.hostname }, timeout: timeoutMs });
    req.on('response', (res) => {
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 64 * 1024 * 1024) { req.destroy(new Error('the answer was too large')); return; } chunks.push(c); });
      res.on('end', () => { note(u.hostname, what, t0, String(res.statusCode)); resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }); });
    });
    req.on('timeout', () => { req.destroy(); note(u.hostname, what, t0, 'no answer'); reject(new Error(`${u.hostname} did not answer within ${Math.round(timeoutMs / 1000)} seconds.`)); });
    req.on('error', (e) => { note(u.hostname, what, t0, 'refused'); reject(new Error(certWords(e, u.hostname))); });
    if (body) req.write(body);
    req.end();
  });
}

// An address handed back by Graph (the next page of an answer): used only when it is Graph's own, for the signed-in
// account, under v1.0. Returns the address, or throws.
export function graphAddress(link) {
  let u; try { u = new URL(String(link)); } catch { throw new NetRefused('Graph gave an address that is not one.'); }
  if (u.protocol !== 'https:' || u.hostname !== 'graph.microsoft.com' || (u.port && u.port !== '443') || !u.pathname.startsWith('/v1.0/me/') || u.username || u.password) throw new NetRefused('Graph gave an address outside https://graph.microsoft.com/v1.0/me/, so Mail Files did not follow it.');
  return u.toString();
}

// The address Graph gives for one larger file (createUploadSession): https, exactly that host, an upload session of one
// message of one user, in any letter case. It holds an access code: no error, log or reply ever names more than its host.
const UPLOAD_HOST = 'outlook.office365.com';
const SESSION_PATH = /^\/api\/[a-z0-9.]{1,12}\/users\('[^'/]{1,400}'\)\/messages\('[^'/]{1,600}'\)\/attachmentsessions\('[^'/]{1,600}'\)\/?$/i;
export function uploadAddress(link) {
  let u; try { u = new URL(String(link)); } catch { throw new NetRefused('Graph gave an address for the larger file that is not one, so nothing was uploaded.'); }
  if (u.protocol !== 'https:' || u.hostname !== UPLOAD_HOST || (u.port && u.port !== '443') || u.username || u.password) throw new NetRefused(`Graph gave an address for the larger file at "${u.hostname.slice(0, 80)}", and Mail Files uploads to ${UPLOAD_HOST} only, so nothing was uploaded.`);
  if (!SESSION_PATH.test(u.pathname)) throw new NetRefused(`Graph gave an address at ${UPLOAD_HOST} that is not an upload session of a message, so nothing was uploaded.`);
  return u.toString();
}

// The one listener: 127.0.0.1, a port chosen by the system, for the one answer of the Microsoft sign-in to `path` with
// the matching `state`. Anything else is answered "Not found" and ignored. Resolves `result` with the query of that
// one answer, then closes; closes after `timeoutMs` in any case.
export function listenOnce({ path = '/', state, timeoutMs = 5 * 60_000, page = 'Mail Files: you can close this page.' }) {
  return new Promise((ready, failed) => {
    let done; const result = new Promise((r) => { done = r; }); let over = false;
    // (No connection is kept open: after the one answer, or the time, every connection is closed at once, so that
    // nothing more can be asked on a connection the browser keeps.)
    const end = (value) => { if (over) return; over = true; clearTimeout(timer); server.close(); server.closeAllConnections(); done(value); };
    const server = http.createServer((req, res) => {
      if (over) { req.socket.destroy(); return; }
      res.shouldKeepAlive = false;
      let u; try { u = new URL(req.url, 'http://127.0.0.1'); } catch { u = null; }
      if (!u || req.method !== 'GET' || u.pathname !== path || u.searchParams.get('state') !== state) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
      const value = Object.fromEntries(u.searchParams);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' }); res.end(page, () => end(value));
    });
    const timer = setTimeout(() => end(null), timeoutMs);
    server.on('error', (e) => { clearTimeout(timer); failed(e); });
    server.listen(0, '127.0.0.1', () => ready({ port: server.address().port, result }));
  });
}
