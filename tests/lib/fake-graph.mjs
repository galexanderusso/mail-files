// The stand-in for graph.microsoft.com and login.microsoftonline.com in the suites (1.4.0): one HTTPS server on
// 127.0.0.1 with the made-up certificate, telling the two apart by the Host header. It answers the token exchange and
// renewal (the code carries the PKCE challenge, so the verifier is checked without shared state), the drafts as
// whole messages in MIME form (1.4.0-rc.4: a draft without a sender is refused and noted), and folders made, renamed and deleted. It notes every
// request; a request for /send or sendMail is noted as forbidden and answered 400.
// Modes: 'throttle' (every Graph request answered 429 with Retry-After: 62), 'throttle-once' (the first only, 2 s),
// 'token-no' (the token exchange refused), 'mail-send' (the token answer claims Mail.Send), 'other-user' (/me is another
// address), 'next-elsewhere' (a list's next page points outside Graph's own address), 'read-fail' (a draft's reading
// back answered 500 after the draft was made), 'from-other' (it holds another sender than the one given), 'make-cut' (the line closed when a draft
// is asked to be made, with no answer), 'unauthorized-once' and 'unauthorized' (the access token refused with 401, once
// or every time).
// (1.5.0) A draft has a version (changeKey, @odata.etag): it is found in Drafts by its Message-ID, changed by PATCH (412 when
// If-Match names another version), its files are added and removed one by one. Flags beside the mode: dropMarks (a PATCH loses the
// header lines), noHeaders (internetMessageHeaders is not given), noEtag, failAt: { 'PATCH': n, 'POST file': n, 'DELETE file': n } (the n-th such request
// answered 500), cutAt (the same, the line closed), patchIgnores (a field a PATCH does not take). Larger files: createUploadSession answers an address at
// outlook.office365.com, where this server takes the pieces in order. uploadHost (another host in that address), uploadPath, uploadAsks (the place it says
// it expects next), failAt 'PUT'. An Authorization header there is noted as forbidden.
// (1.5.1) A draft is given whole in MIME form (GET .../$value), as it is now; it is moved to Deleted Items (POST .../move), and found there by its
// Message-ID. A move anywhere else is noted as forbidden. Its conversation follows the message it answers. Hooks: beforeValue, afterPlace, beforeMove
// (another program is quicker); moveStays (the move answered, and nothing moved), moveVanish (moved, and found nowhere), newConversation (a draft placed
// is counted to a conversation of its own), dropOnPlace (a file of that name is not kept when a draft is placed), dropMarksOnPlace (nor the marks of a draft); failAt and cutAt '$value' and 'move'. (1.5.2) takeLarge (a made-up
// draft above 4 MB is taken whole, to set up a test), uploadExtra (the bytes Exchange counts above a file sent in pieces; 300 unless told).
// (1.5.2-rc.3) A PATCH that names the subject is noted with the subject it gave (state.patches[n].subject).
import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { part } from './env.mjs';

const TLS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'fixtures', 'tls');
const b64url = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const { readContent } = await part('lib/content.js');
const { describe, partText, partBytes, header } = await part('lib/mime.js');
const { changedDraft } = await part('lib/compose.js');
const personOf = (l) => (l || []).map((x) => ({ address: x.emailAddress.address, name: x.emailAddress.name && x.emailAddress.name !== x.emailAddress.address ? x.emailAddress.name : '' }));
// The draft as it is now, in MIME form: as it was placed, with the files added since and the recipients set since.
const mimeOf = (d) => (!d.later && !d.recipientsSet ? d.raw : changedDraft(d.raw, { ...(d.recipientsSet ? { to: personOf(d.toRecipients), cc: personOf(d.ccRecipients), bcc: personOf(d.bccRecipients) } : {}), add: d.later || [] }, { messageId: d.internetMessageId }).bytes);
export function startGraph({ user = 'g.tester@alder-works.example', folders = [], mode = '' } = {}) {
  const state = { mode, user, requests: [], forbidden: [], senderless: 0, messages: new Map(), folders: new Map(), refresh: new Set(), deleted: [], throttled: 0, tokens: 0 };
  Object.assign(state, { patches: [], counts: {}, dropMarks: false, noHeaders: false, noEtag: false, failAt: {}, cutAt: {}, patchIgnores: '', uploads: new Map(), dropped: 0, puts: [], moved: [] });
  // Another program changes a draft: its version changes.
  state.touch = (d, fields = {}) => { Object.assign(d, fields); d.changeKey = `CK${++ck}`; };
  let ck = 0;
  let n = 0; const newId = (p) => `${p}-${(++n).toString(36)}-made-up`;
  for (const f of folders) state.folders.set(f.id, { id: f.id, displayName: f.name, parentFolderId: f.parent || 'root', totalItemCount: f.total || 0, childFolderCount: 0 });
  const recount = () => { for (const f of state.folders.values()) f.childFolderCount = [...state.folders.values()].filter((x) => x.parentFolderId === f.id).length; };
  recount();
  // An original that Graph knows, for replies and forwards.
  state.addOriginal = (internetMessageId, { subject = 'An original', from = 'ana@elsewhere.example', html = '<html><body><p>The original text.</p></body></html>', folder = 'inbox' } = {}) => {
    const id = newId('orig'); state.messages.set(id, { id, internetMessageId, parentFolderId: folder, subject, from, body: { contentType: 'HTML', content: html }, toRecipients: [{ emailAddress: { address: user } }], ccRecipients: [], bccRecipients: [], isDraft: false, attachments: [] }); return id;
  };
  const shownOf = (d) => { const { raw: _, headers: __, attachments: ___, later: ____, recipientsSet: _____, ...shown } = d; return { ...shown, ...(state.noEtag ? {} : { '@odata.etag': `W/"${d.changeKey}"` }) }; };
  const server = https.createServer({ key: fs.readFileSync(path.join(TLS, 'servers.key')), cert: fs.readFileSync(path.join(TLS, 'servers.crt')) }, (req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const host = String(req.headers.host || '').split(':')[0];
      const u = new URL(req.url, `https://${host}`);
      state.requests.push({ host, method: req.method, path: u.pathname, query: u.search, auth: Boolean(req.headers.authorization) });
      const send = (status, obj, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(obj === null ? '' : JSON.stringify(obj)); };
      if (/\/send\b|sendmail/i.test(u.pathname)) { state.forbidden.push(`${req.method} ${u.pathname}`); send(400, { error: { code: 'NotHere' } }); return; }
      if (host === 'login.microsoftonline.com') {
        if (!/^\/[0-9a-f-]{36}\/oauth2\/v2\.0\/token$/.test(u.pathname) || req.method !== 'POST') { send(404, { error: 'not_found' }); return; }
        const f = Object.fromEntries(new URLSearchParams(body));
        state.lastTokenRequest = { ...f, code: f.code ? '***' : undefined, refresh_token: f.refresh_token ? '***' : undefined, code_verifier: f.code_verifier ? '***' : undefined };
        if (state.mode === 'token-no') { send(400, { error: 'invalid_client', error_description: `secret words ${f.code || ''}` }); return; }
        if (f.grant_type === 'authorization_code') {
          const challenge = String(f.code || '').split('.')[1] || '';
          if (b64url(crypto.createHash('sha256').update(String(f.code_verifier || '')).digest()) !== challenge) { send(400, { error: 'invalid_grant' }); return; }
        } else if (f.grant_type === 'refresh_token') {
          if (!state.refresh.has(f.refresh_token)) { send(400, { error: 'invalid_grant' }); return; }
          state.refresh.delete(f.refresh_token);
        } else { send(400, { error: 'unsupported_grant_type' }); return; }
        state.tokens += 1;
        const refresh = `rt.${'R'.repeat(3400)}.${crypto.randomBytes(8).toString('hex')}`; state.refresh.add(refresh);
        send(200, { token_type: 'Bearer', access_token: `at-${crypto.randomBytes(8).toString('hex')}`, expires_in: 3600, refresh_token: refresh, scope: state.mode === 'mail-send' ? 'Mail.ReadWrite Mail.Send User.Read' : 'Mail.ReadWrite User.Read' });
        return;
      }
      if (host === 'outlook.office365.com') {
        const key = u.searchParams.get('authtoken'); const up = state.uploads.get(key);
        if (req.headers.authorization) { state.forbidden.push(`Authorization at ${host}`); send(400, { error: { code: 'NotHere' } }); return; }
        if (!up) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; }
        if (req.method === 'DELETE') { state.uploads.delete(key); state.dropped += 1; send(204, null); return; }
        const r = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(req.headers['content-range'] || ''));
        state.puts.push({ from: Number(r && r[1]), bytes: chunks.reduce((x, c) => x + c.length, 0) });
        if (state.pieceMs) { setTimeout(take, state.pieceMs); return; }
        take(); return;
        function take() {
          const bytes = Buffer.concat(chunks); state.counts.PUT = (state.counts.PUT || 0) + 1;
          if (state.failAt.PUT === state.counts.PUT) { send(500, { error: { code: 'ServiceBroken' } }); return; }
          if (!r || Number(r[1]) !== up.got || Number(r[2]) - Number(r[1]) + 1 !== bytes.length || Number(r[3]) !== up.size || bytes.length > 4 * 1024 * 1024) { send(400, { error: { code: 'ErrorInvalidRange' } }); return; }
          up.pieces.push(bytes); up.got += bytes.length;
          if (up.got < up.size) { send(200, { expirationDateTime: '2026-12-31T00:00:00Z', nextExpectedRanges: [state.uploadAsks !== undefined ? String(state.uploadAsks) : String(up.got)] }); return; }
          if (state.uploads.get(key) !== up) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; } // (the session was ended meanwhile)
          const d = state.messages.get(up.message); d.attachments.push({ id: newId('file'), name: up.name, size: up.size + (state.uploadExtra ?? 300), bytes: Buffer.concat(up.pieces) }); if (d.raw) (d.later = d.later || []).push({ name: up.name, bytes: Buffer.concat(up.pieces), type: 'application/octet-stream' }); state.touch(d); state.uploads.delete(key);
          res.writeHead(201, { Location: 'https://outlook.office365.com/made-up' }); res.end();
        }
      }
      if (host !== 'graph.microsoft.com' || !u.pathname.startsWith('/v1.0/me')) { send(404, { error: { code: 'NotFound' } }); return; }
      if (!req.headers.authorization) { send(401, { error: { code: 'InvalidAuthenticationToken' } }); return; }
      if (state.mode === 'unauthorized' || (state.mode === 'unauthorized-once' && !state.unauthorized)) { state.unauthorized = (state.unauthorized || 0) + 1; send(401, { error: { code: 'InvalidAuthenticationToken' } }); return; }
      if (state.mode === 'throttle' || (state.mode === 'throttle-once' && state.throttled === 0)) { state.throttled += 1; send(429, { error: { code: 'TooManyRequests' } }, { 'Retry-After': state.mode === 'throttle' ? '62' : '2' }); return; }
      const p = u.pathname.slice('/v1.0/me'.length); const whole = /^text\/plain/.test(String(req.headers['content-type'] || '')); const json = body && !whole ? JSON.parse(body) : {};
      let m;
      const trouble = (what, res2) => { state.counts[what] = (state.counts[what] || 0) + 1; if (state.cutAt[what] === state.counts[what]) { req.socket.destroy(); return true; } if (state.failAt[what] === state.counts[what]) { send(500, { error: { code: 'ServiceBroken' } }); return true; } return false; };
      if ((m = /^\/mailFolders\/(drafts|deleteditems)\/messages$/.exec(p)) && req.method === 'GET') {
        const f = /internetMessageId eq '(.*)'/.exec(u.searchParams.get('$filter') || '');
        send(200, { value: [...state.messages.values()].filter((x) => f && x.parentFolderId === m[1] && x.internetMessageId === f[1].replace(/''/g, "'")).slice(0, 5).map((x) => ({ id: x.id })) }); return;
      }
      if ((m = /^\/messages\/([^/]+)\/\$value$/.exec(p)) && req.method === 'GET') {
        const d = state.messages.get(decodeURIComponent(m[1])); if (!d || !d.raw) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; }
        if (state.beforeValue) state.beforeValue(d);
        if (trouble('$value')) return;
        const bytes = mimeOf(d); res.writeHead(200, { 'Content-Type': 'message/rfc822', 'Content-Length': bytes.length }); res.end(bytes); return;
      }
      if ((m = /^\/messages\/([^/]+)\/move$/.exec(p)) && req.method === 'POST') {
        const d = state.messages.get(decodeURIComponent(m[1]));
        if (json.destinationId !== 'deleteditems') { state.forbidden.push(`move to ${json.destinationId}`); send(400, { error: { code: 'NotHere' } }); return; }
        if (!d) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; }
        if (state.beforeMove) state.beforeMove(d);
        if (trouble('move')) return;
        if (state.moveStays) { send(201, shownOf(d)); return; }
        state.messages.delete(d.id); const was = d.id; d.id = newId('moved'); d.parentFolderId = 'deleteditems'; state.moved.push({ from: was, to: d.id });
        if (!state.moveVanish) state.messages.set(d.id, d);
        send(201, shownOf(d)); return;
      }
      if ((m = /^\/messages\/([^/]+)\/attachments\/createUploadSession$/.exec(p)) && req.method === 'POST') {
        const d = state.messages.get(decodeURIComponent(m[1])); const it = json.AttachmentItem || {};
        if (!d || d.isDraft !== true || it.attachmentType !== 'file' || !it.name || !(it.size >= 3_000_000 && it.size <= 150_000_000)) { send(400, { error: { code: 'ErrorInvalidRequest' } }); return; }
        if (trouble('session')) return;
        const key = `secret-access-code-${++ck}`; state.uploads.set(key, { message: d.id, name: it.name, size: it.size, got: 0, pieces: [] });
        send(201, { uploadUrl: `https://${state.uploadHost || 'outlook.office365.com'}${state.uploadPath || `/api/gv1.0/users('made-up@tenant')/messages('${encodeURIComponent(d.id)}')/AttachmentSessions('AAMk-made-up')`}?authtoken=${key}`, expirationDateTime: '2026-12-31T00:00:00Z', nextExpectedRanges: ['0-'] }); return;
      }
      if ((m = /^\/messages\/([^/]+)\/attachments(?:\/([^/]+))?$/.exec(p)) && (m[2] ? req.method === 'DELETE' : req.method === 'POST')) {
        const d = state.messages.get(decodeURIComponent(m[1])); if (!d || d.isDraft !== true) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; }
        if (body.length > 4_000_000) { send(413, { error: { code: 'RequestTooLarge' } }); return; }
        if (trouble(m[2] ? 'DELETE file' : 'POST file')) return;
        if (m[2]) { const i = d.attachments.findIndex((x) => x.id === decodeURIComponent(m[2])); if (i < 0) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; } d.attachments.splice(i, 1); state.touch(d); send(204, null); return; }
        if (json['@odata.type'] !== '#microsoft.graph.fileAttachment') { send(400, { error: { code: 'BadRequest' } }); return; }
        const bytes = Buffer.from(json.contentBytes, 'base64'); d.attachments.push({ id: newId('file'), name: json.name, size: bytes.length + 120, bytes }); if (d.raw) (d.later = d.later || []).push({ name: json.name, bytes, type: json.contentType }); state.touch(d); send(201, { id: d.attachments[d.attachments.length - 1].id }); return;
      }
      if (p === '/redirect-me') { send(302, { error: { code: 'Moved' } }, { Location: 'https://elsewhere.example/v1.0/me/' }); return; }
      if (p === '/' || p === '') { send(200, { mail: state.mode === 'other-user' ? 'someone.else@alder-works.example' : user, userPrincipalName: state.mode === 'other-user' ? 'someone.else@alder-works.example' : user }); return; }
      if (p === '/messages' && req.method === 'GET') {
        const f = /internetMessageId eq '(.*)'/.exec(u.searchParams.get('$filter') || '');
        const hits = [...state.messages.values()].filter((x) => f && x.internetMessageId === f[1].replace(/''/g, "'"));
        state.looked = (state.looked || 0) + 1; send(200, { value: hits.slice(0, Number(u.searchParams.get('$top') || 10)).map((x) => ({ id: x.id, parentFolderId: x.parentFolderId })) }); return;
      }
      if (state.mode === 'make-cut' && req.method === 'POST' && p === '/messages') { req.socket.destroy(); return; }
      if (p === '/messages' && req.method === 'POST') {
        if (body.length > 4_000_000 && !state.takeLarge) { send(413, { error: { code: 'RequestTooLarge' } }); return; }
        const raw = Buffer.from(body, 'base64');
        const c = whole ? readContent(raw) : null;
        // A draft without a sender: refused, and noted (finding g: the drafts of rc.3 had none).
        if (!c || !c.from.length || !c.from[0].address) { state.senderless += 1; send(400, { error: { code: 'ErrorNoSender' } }); return; }
        const id = newId('draft'); const who = (l) => l.map((x) => ({ emailAddress: { address: x.address, name: x.name || x.address } }));
        const d = { id, internetMessageId: c.messageId, isDraft: state.mode === 'not-draft' ? false : state.mode === 'draft-unsaid' ? undefined : true, parentFolderId: 'drafts', subject: c.subject, from: state.mode === 'from-other' ? { emailAddress: { address: 'someone.else@alder-works.example', name: 'Someone Else' } } : who(c.from)[0], toRecipients: who(c.to), ccRecipients: who(c.cc), bccRecipients: who(c.bcc),
          body: { contentType: 'HTML', content: describe(c.root).html.map((x) => partText(raw, x)).join('') }, attachments: c.attachments.filter((x) => x.name !== state.dropOnPlace).map((x) => ({ id: newId('file'), name: x.name, size: x.size, bytes: partBytes(raw, x.node), isInline: Boolean(x.inline) })), raw, conversationId: state.newConversation ? `conv-new-${c.messageId}` : `conv-${String(header(c.root, 'in-reply-to') || '').trim() || c.messageId}`, headers: c.root.fields.map((x) => ({ name: x.name, value: x.value })) };
        state.touch(d);
        if (state.dropMarksOnPlace) d.headers = d.headers.filter((x) => !/^x-uni/i.test(x.name));
        state.messages.set(id, d); if (state.afterPlace) state.afterPlace(d); send(201, shownOf(d)); return;
      }
      if ((m = /^\/messages\/([^/]+)$/.exec(p))) {
        const d = state.messages.get(decodeURIComponent(m[1])); if (!d) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; }
        if (req.method === 'GET') { if (state.mode === 'read-fail') { send(500, { error: { code: 'ServiceBroken' } }); return; } const heads = /internetMessageHeaders/.test(u.searchParams.get('$select') || '') && !state.noHeaders; send(200, { ...shownOf(d), hasAttachments: d.attachments.length > 0, attachments: d.attachments.map((a) => ({ id: a.id, name: a.name, size: a.size, isInline: Boolean(a.isInline) })), ...(heads ? { internetMessageHeaders: d.headers || [] } : {}) }); return; }
        if (req.method === 'PATCH') {
          if (state.beforePatch) state.beforePatch(); // (another program is quicker)
          if (trouble('PATCH')) return;
          if (d.isDraft !== true) { send(400, { error: { code: 'ErrorInvalidPropertySet' } }); return; }
          const want = req.headers['if-match']; state.patches.push({ id: d.id, fields: Object.keys(json), ifMatch: want || '', ...('subject' in json ? { subject: json.subject } : {}) });
          if (want && want !== `W/"${d.changeKey}"`) { send(412, { error: { code: 'ErrorIrresolvableConflict' } }); return; }
          const take = { ...json }; if (state.patchIgnores) delete take[state.patchIgnores];
          state.touch(d, take); if (['toRecipients', 'ccRecipients', 'bccRecipients'].some((k) => k in take)) d.recipientsSet = true; if (state.dropMarks) d.headers = (d.headers || []).filter((x) => !/^x-uni/i.test(x.name));
          if (state.afterPatch) state.afterPatch(d, json); // (1.5.2-rc.4: Mail notices the change)
          send(200, shownOf(d)); return;
        }
      }
      if ((p === '/mailFolders' || (m = /^\/mailFolders\/([^/]+)\/childFolders$/.exec(p)))) {
        const parent = m ? decodeURIComponent(m[1]) : 'root';
        if (m && !state.folders.has(parent)) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; }
        if (req.method === 'POST') {
          if ([...state.folders.values()].some((f) => f.parentFolderId === parent && f.displayName.toLowerCase() === String(json.displayName).toLowerCase())) { send(409, { error: { code: 'ErrorFolderExists' } }); return; }
          const id = newId('AAMkAG-folder'); const f = { id, displayName: json.displayName, parentFolderId: parent, totalItemCount: 0, childFolderCount: 0 }; state.folders.set(id, f); recount(); send(201, f); return;
        }
        const all = [...state.folders.values()].filter((f) => f.parentFolderId === parent);
        const skip = Number(u.searchParams.get('$skip') || 0); const page = all.slice(skip, skip + 2);
        const next = skip + 2 < all.length ? (state.mode === 'next-elsewhere' ? `https://elsewhere.example/v1.0/me${p}?$skip=${skip + 2}` : `https://graph.microsoft.com/v1.0/me${p}?$skip=${skip + 2}`) : undefined;
        send(200, { value: page, ...(next ? { '@odata.nextLink': next } : {}) }); return;
      }
      if ((m = /^\/mailFolders\/([^/]+)$/.exec(p))) {
        const id = decodeURIComponent(m[1]);
        if (id === 'msgfolderroot' && req.method === 'GET') { send(200, { id: 'root', displayName: 'Top of Information Store', parentFolderId: 'above-root', totalItemCount: 0, childFolderCount: [...state.folders.values()].filter((x) => x.parentFolderId === 'root').length }); return; }
        if (id === 'drafts' && req.method === 'GET') { send(200, { id: 'AAMkAG-made-up-drafts', displayName: 'Drafts', parentFolderId: 'root', totalItemCount: state.messages.size, childFolderCount: 0 }); return; }
        const f = state.folders.get(id); if (!f) { send(404, { error: { code: 'ErrorItemNotFound' } }); return; }
        if (req.method === 'GET') { send(200, f); return; }
        if (req.method === 'PATCH') { f.displayName = json.displayName; send(200, f); return; }
        if (req.method === 'DELETE') { state.folders.delete(id); state.deleted.push(f); recount(); send(204, null); return; }
      }
      send(400, { error: { code: 'NotHandled' } });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, state, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) })));
}
