// Microsoft Graph for an Exchange account (1.4.0): drafts (new, reply, reply to all, forward; since 1.5.1 one that is there
// already read whole, its new version placed beside it, and the old one moved to Deleted Items) and folders (make, rename, delete an empty one). Over lib/net.js only, to https://graph.microsoft.com/v1.0/me/... and
// nothing else but one larger file at a time to the address Graph gives for it (1.5.0). No address is taken from an answer
// except that one, through uploadAddress, and the next page of a list, through graphAddress (point 5 of the check).
// Nothing here sends; tools/check.mjs refuses the words for it anywhere in the connector.
import { httpsRequest, graphAddress, uploadAddress, NetRefused } from './net.js';
import { accessToken, forget } from './signin.js';

const ROOT = 'https://graph.microsoft.com/v1.0/me';
export class GraphFailed extends Error {}
export class GraphBusy extends Error {} // throttled (429/503) with a wait longer than the request has left

// One request. `deadline`: the time by which it must be over; a throttled answer whose wait would pass it is not waited
// out (point 5 of the check: 62 seconds were seen).
// `raw`: the answer is given as it came (a message in MIME form), not read as JSON; `longMs`: the most one answer may take (a whole draft).
async function call(address, method, pathOrUrl, { json = null, mime = null, deadline = Date.now() + 25_000, what = 'Graph', raw = false, longMs = 20_000 } = {}) {
  const url = pathOrUrl.startsWith('https://') ? graphAddress(pathOrUrl) : `${ROOT}${pathOrUrl}`;
  let renewed = false; let waited = false;
  for (;;) {
    const token = await accessToken(address);
    const body = json ? Buffer.from(JSON.stringify(json)) : mime ? Buffer.from(mime.toString('base64')) : null; // (a whole message goes as its base64 text)
    const left = deadline - Date.now();
    if (left < 1000) throw new GraphBusy('The request\'s time ran out before Graph had answered.');
    let r;
    try { r = await httpsRequest(url, { method, what, timeoutMs: Math.min(longMs, left), body, headers: { Authorization: `Bearer ${token}`, Accept: raw ? 'message/rfc822' : 'application/json', ...(body ? { 'Content-Type': mime ? 'text/plain' : 'application/json', 'Content-Length': body.length } : {}) } }); } catch (e) {
      // No answer to a request that may have reached Graph (not one refused before anything was opened).
      if (!(e instanceof NetRefused) && method !== 'GET') e.sentNoAnswer = true;
      throw e;
    }
    if (r.status === 429 || r.status === 503) {
      const wait = Math.max(1, Number(r.headers['retry-after']) || 10) * 1000;
      if (waited || Date.now() + wait > deadline - 2000) throw new GraphBusy(`Graph asked Mail Files to wait ${Math.round(wait / 1000)} seconds (too many requests), longer than this request has left.`);
      await new Promise((res) => setTimeout(res, wait)); waited = true;
      continue;
    }
    // (1.4.0-rc.2, point 9) An access token refused before its time (a sign-out elsewhere, for instance): one new one
    // and one more try; refused again, a fixed sentence.
    if (r.status === 401 && !renewed) { renewed = true; forget(address); continue; }
    if (r.status === 401) { const e = new GraphFailed('Microsoft did not accept Mail Files\' sign-in for this account, also with a new access token. Sign in again with mail_set_credential.'); e.status = 401; e.code = 'InvalidAuthenticationToken'; throw e; }
    if (raw && r.status >= 200 && r.status < 300) return r.body;
    let j = null; try { j = r.body.length ? JSON.parse(r.body.toString('utf8')) : null; } catch { j = null; }
    if (r.status >= 200 && r.status < 300) return j;
    const code = j && j.error && /^[A-Za-z]{3,60}$/.test(String(j.error.code || '')) ? j.error.code : String(r.status);
    const e = new GraphFailed(`Graph refused it (${code}).`); e.status = r.status; e.code = code;
    throw e;
  }
}
const enc = (id) => encodeURIComponent(String(id));

// Who is signed in: the address, to be compared with the account's own.
export async function me(address, opts) { const j = await call(address, 'GET', '/?$select=mail,userPrincipalName', opts); return { mail: String(j && j.mail || ''), upn: String(j && j.userPrincipalName || '') }; }

// A draft (1.4.0-rc.4, findings f and g): the whole message as lib/compose.js writes it, placed in Drafts in MIME form, for a
// new draft, a reply and a forward alike; so it carries its sender, the marks of a draft and the quote as on the other route.
// Then read back. Once Graph has made the draft, an error after that carries `draftMade` and the step that failed; an
// error while it was being made, with no answer from Graph, carries `draftUnknown`.
// Graph takes a request of about 4 MB; the message goes as base64, which makes it a third larger.
export const GRAPH_REQUEST_MOST = 4_000_000;
export const asSentToGraph = (bytes) => Math.ceil(bytes.length / 3) * 4;
export async function placeDraft(address, bytes, opts) {
  let d = null;
  try {
    d = await call(address, 'POST', '/messages', { ...opts, mime: bytes });
    return await call(address, 'GET', `/messages/${enc(d.id)}?$select=id,subject,internetMessageId,from,sender,toRecipients,ccRecipients,bccRecipients,body,hasAttachments,isDraft&$expand=attachments($select=name)`, opts);
  } catch (e) {
    if (d && d.id) { e.draftMade = true; e.step = 'read it back'; e.id = d.id; } else if (e.sentNoAnswer) e.draftUnknown = true;
    throw e;
  }
}

// Folders. `id` is Graph's identifier of a folder (from Mail's index, in Graph's form).
export async function folder(address, id, opts) { return call(address, 'GET', `/mailFolders/${enc(id)}?$select=id,displayName,parentFolderId,totalItemCount,childFolderCount`, opts); }
export async function makeFolder(address, { parentId = null, name }, opts) {
  return call(address, 'POST', parentId ? `/mailFolders/${enc(parentId)}/childFolders` : '/mailFolders', { ...opts, json: { displayName: name, isHidden: false } });
}
export async function renameFolder(address, id, name, opts) { return call(address, 'PATCH', `/mailFolders/${enc(id)}`, { ...opts, json: { displayName: name } }); }
// The plain delete (decision 4 of 12 December 2026). The trial on real mail showed that the folder does not go to Deleted
// Items; the wording says so.
export async function deleteFolder(address, id, opts) { await call(address, 'DELETE', `/mailFolders/${enc(id)}`, opts); }
export async function childFolders(address, id, opts) {
  const out = []; let next = id ? `/mailFolders/${enc(id)}/childFolders?$select=id,displayName,totalItemCount,childFolderCount&$top=100` : '/mailFolders?$select=id,displayName,totalItemCount,childFolderCount&$top=100';
  for (let page = 0; next && page < 20; page++) { const j = await call(address, 'GET', next, opts); out.push(...((j && j.value) || [])); next = j && j['@odata.nextLink'] ? j['@odata.nextLink'] : null; }
  return out;
}

// ---- A draft that is there already (1.5.1) ----------------------------------------------------------------------------
// Found by its Message-ID in the Drafts folder (never in another folder: an old version in Deleted Items is still a draft to
// Graph), and read: as Graph shows it, and whole, in MIME form, as the server keeps it. It is never changed where it lies: a new
// version is placed beside it (placeDraft) and the old one is then moved to Deleted Items, where it can be taken back.
const DRAFT_READ = `?$select=id,changeKey,subject,internetMessageId,from,sender,replyTo,toRecipients,ccRecipients,bccRecipients,body,hasAttachments,isDraft,conversationId,internetMessageHeaders&$expand=attachments($select=id,name,size,isInline)`;
const byMessageId = (messageId) => encodeURIComponent(`internetMessageId eq '${String(messageId).replace(/'/g, "''")}'`);
export async function findDrafts(address, messageId, opts) {
  const j = await call(address, 'GET', `/mailFolders/drafts/messages?$filter=${byMessageId(messageId)}&$select=id&$top=5`, opts);
  return ((j && j.value) || []).map((x) => x.id);
}
export async function findDeleted(address, messageId, opts) {
  const j = await call(address, 'GET', `/mailFolders/deleteditems/messages?$filter=${byMessageId(messageId)}&$select=id&$top=5`, opts);
  return ((j && j.value) || []).map((x) => x.id);
}
export async function readDraft(address, id, opts) { return call(address, 'GET', `/messages/${enc(id)}${DRAFT_READ}`, opts); }
// The whole message, as bytes. It may be large (the preview refuses a draft whose files come to more than 25 MB): up to 40 seconds.
export async function draftMime(address, id, opts) { return call(address, 'GET', `/messages/${enc(id)}/$value`, { ...opts, raw: true, longMs: 40_000, what: 'draft' }); }
// The recipients of a draft, and nothing else of it: the last step of a draft or a new version placed in parts, on that new one only.
const RECIPIENT_FIELDS = Object.freeze(['toRecipients', 'ccRecipients', 'bccRecipients']);
export async function setRecipients(address, id, fields, opts) { const json = {}; for (const k of RECIPIENT_FIELDS) if (fields[k]) json[k] = fields[k]; return call(address, 'PATCH', `/messages/${enc(id)}`, { ...opts, json }); }
// (1.5.2-rc.3, point 1; allowed on 22 December 2026) The subject of a draft, and nothing else of it. Asked only for a draft or a
// new version just placed in parts that has no recipient at all (core/draftchange.js, setMark and setReal): the subject with a short mark before the
// files, and the real subject after them. In the trial on real mail Mail took such a draft again, with its files, when its subject changed; it did not when a file was added.
export async function setSubject(address, id, subject, opts) { return call(address, 'PATCH', `/messages/${enc(id)}`, { ...opts, json: { subject: String(subject) } }); }
// The old version of a draft, once the new one is there and has been read back: to Deleted Items, the only place a message is moved to,
// and only when Graph says it is a draft. Returns the message as Graph gives it in its new place (a moved message has a new id).
export async function draftToDeletedItems(address, id, opts) {
  const d = await call(address, 'GET', `/messages/${enc(id)}?$select=id,isDraft`, opts);
  if (!d || d.isDraft !== true) throw new GraphFailed('The server holds this message as not a draft (or does not say), so it was not moved.');
  return call(address, 'POST', `/messages/${enc(id)}/move`, { ...opts, json: { destinationId: 'deleteditems' } });
}
// One file added. Under 3 MB in one request.
export const FILE_IN_ONE = 3_000_000;
export async function addSmallFile(address, id, { name, bytes, type }, opts) {
  await call(address, 'POST', `/messages/${enc(id)}/attachments`, { ...opts, json: { '@odata.type': '#microsoft.graph.fileAttachment', name, contentType: type || 'application/octet-stream', contentBytes: bytes.toString('base64') } });
}
// From 3 MB on: Graph opens an upload session and answers with an address at outlook.office365.com (the fifth host), to which the
// file goes in pieces, in order. The address carries an access code in itself: it is checked by lib/net.js, kept for
// this one session in this one function, and never put into a reply, the log, a file or an error. It is asked without an
// Authorization header. Whatever fails: the session is ended, so that the draft holds no half of a file.
export const FILE_MOST = 150_000_000;
const PIECE = 3_200_000;
export async function addLargeFile(address, id, { name, bytes }, opts) {
  const s = await call(address, 'POST', `/messages/${enc(id)}/attachments/createUploadSession`, { ...opts, json: { AttachmentItem: { attachmentType: 'file', name, size: bytes.length } } });
  const to = uploadAddress(s && s.uploadUrl);
  const ask = (method, headers = {}, body = null) => httpsRequest(to, { method, headers, body, what: 'large file', timeoutMs: Math.max(1000, Math.min(20_000, opts.deadline - Date.now())), upload: true });
  try {
    for (let from = 0; from < bytes.length;) {
      if (opts.deadline - Date.now() < 1500) throw Object.assign(new GraphBusy('The request\'s time ran out while the file was being uploaded.'), { outOfTime: true });
      const piece = bytes.subarray(from, from + PIECE); const last = from + piece.length >= bytes.length;
      const r = await ask('PUT', { 'Content-Type': 'application/octet-stream', 'Content-Length': piece.length, 'Content-Range': `bytes ${from}-${from + piece.length - 1}/${bytes.length}` }, piece);
      if (last ? r.status !== 201 : r.status !== 200) throw new GraphFailed(`The server for larger files did not take the file (${r.status}).`);
      from += piece.length;
      if (last) break;
      // The server says which piece it expects next: it must be the one that comes next.
      let j = null; try { j = JSON.parse(r.body.toString('utf8')); } catch { j = null; }
      const next = j && [].concat(j.nextExpectedRanges || j.NextExpectedRanges || [])[0];
      if (next !== undefined && Number(String(next).split('-')[0]) !== from) throw new GraphFailed('The server for larger files asked for another piece of the file than the next one.');
    }
  } catch (e) {
    if (opts.deadline - Date.now() < 1500) e.outOfTime = true; // (no answer within what was left of the time)
    try { await ask('DELETE'); } catch { /* a session that is not ended runs out by itself */ }
    throw e;
  }
}
