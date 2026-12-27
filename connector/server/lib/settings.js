// The settings that must not be lost without a word (1.5.3, point 5): the folders of Tresorit closed to Mail Files, the list "Do not index", and the
// two identifiers of the Microsoft sign-in. Removed and installed anew, the connector comes with empty settings; an empty list closed nothing
// and said nothing. So what is filled in is noted in the data folder, for this user only, and when a setting comes back empty
//   - the two lists go on as they were noted, until the setting is filled in again or says "none";
//   - the two identifiers are shown, to be copied into the settings; they are never used from the note.
// The note holds these four things and nothing else: no password, no token. An empty setting never writes over it; "none" does.
// (1.5.3-rc.2) "none" for one of the two identifiers is an answer too, and is noted as one, in a field of its own ("none"): the setting may be empty
// later, and still nothing is said. The field is there only when it holds something. 1.5.3-rc.1 reads such a note and does not look at the field.
// A note that is there and cannot be read is not guessed at: nothing is saved into Tresorit or attached from it, and nothing new is read into the
// search index, until the settings are filled in or say "none". No note at all is no fault: the first installation has none.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { clean, listSetting } from './config.js';

export const NOTE = 'settings-noted.json';
const isNone = (s) => /^none$/i.test(s);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (raw) => { const s = clean(raw); return isNone(s) ? { state: 'none', id: '' } : s ? { state: 'filled', id: GUID.test(s) ? s.toLowerCase() : '' } : { state: 'empty', id: '' }; };

const IDS = ['app', 'organisation'];
// The note: null when there is none; throws when it is there and cannot be read.
function readNote(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(e.code || 'it cannot be opened'); }
  let n; try { n = JSON.parse(text); } catch { throw new Error('it is damaged'); }
  const words = (x) => Array.isArray(x) && x.every((y) => typeof y === 'string');
  const id = (x) => x === '' || (typeof x === 'string' && GUID.test(x));
  if (!n || typeof n !== 'object' || !words(n.closed) || !words(n.noIndex) || !id(n.app) || !id(n.organisation)) throw new Error('it is damaged');
  const none = words(n.none) ? IDS.filter((k) => n.none.includes(k)) : []; // (anything else in that field is no answer)
  return { closed: n.closed, noIndex: n.noIndex, app: n.app, organisation: n.organisation, ...(none.length ? { none } : {}) };
}
// Written whole or not at all: beside its place first, then put there in one step. (Several copies of the connector start within the same second.)
function writeNote(file, note) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, `${JSON.stringify(note, null, 1)}\n`, { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, file); return ''; } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* nothing left behind to clear */ } return e.code || e.message; }
}

// The settings as they hold from this start on.
//   closed, noIndex   the lists that are kept to
//   back              what came back empty: { closed: [names] or null, noIndex: [names] or null, app: id or '', organisation: id or '' }
//   unsure            the note cannot be read, and this list is empty: { closed, noIndex }
//   says              what each list setting itself is: 'filled', 'none' or 'empty'
//   noneId            "none" is the answer for the app ID or the organisation ID: written there now, or before and the setting empty since
//   problem           why the note cannot be read, or ''; notWritten: why it could not be written, or ''
//   words             for the line in the log: which are filled in, never what they hold
export function readSettings(dataDir, env = process.env) {
  const file = path.join(dataDir, NOTE);
  const closed = listSetting(env.MAILFILES_TRESORIT_CLOSED); const noIndex = listSetting(env.MAILFILES_NO_INDEX); const app = idOf(env.MAILFILES_MS_APP_ID); const organisation = idOf(env.MAILFILES_MS_TENANT_ID);
  let note = null; let problem = ''; try { note = readNote(file); } catch (e) { problem = e.message; }
  const empty = (x) => x.state === 'empty'; const was = note || { closed: [], noIndex: [], app: '', organisation: '' };
  const none = [['app', app], ['organisation', organisation]].filter(([k, x]) => x.state === 'none' || (empty(x) && (was.none || []).includes(k))).map(([k]) => k);
  const out = {
    closed: empty(closed) ? was.closed : closed.list, noIndex: empty(noIndex) ? was.noIndex : noIndex.list, problem, notWritten: '', says: { closed: closed.state, noIndex: noIndex.state }, noneId: none.length > 0,
    back: { closed: empty(closed) && was.closed.length ? was.closed : null, noIndex: empty(noIndex) && was.noIndex.length ? was.noIndex : null, app: empty(app) ? was.app : '', organisation: empty(organisation) ? was.organisation : '' },
    unsure: { closed: Boolean(problem) && empty(closed), noIndex: Boolean(problem) && empty(noIndex) },
  };
  const next = { closed: out.closed, noIndex: out.noIndex, app: empty(app) ? was.app : app.id, organisation: empty(organisation) ? was.organisation : organisation.id, ...(none.length ? { none } : {}) };
  // (A note that cannot be read is written over only once both lists are given: until then it may hold what is lacking.)
  const worth = note || next.closed.length || next.noIndex.length || next.app || next.organisation || none.length;
  if (!out.unsure.closed && !out.unsure.noIndex && (problem || (worth && JSON.stringify(next) !== JSON.stringify(note)))) out.notWritten = writeNote(file, next);
  const say = (x, back) => (x.state === 'filled' ? 'filled in' : x.state === 'none' ? '"none"' : back ? 'CAME BACK EMPTY' : 'empty');
  out.words = `settings: data folder ${clean(env.MAILFILES_DATA_DIR) ? 'filled in' : 'empty'}, "Do not index" ${say(noIndex, out.back.noIndex)}, closed folders ${say(closed, out.back.closed)}, app ID ${say(app, out.back.app)}, organisation ID ${say(organisation, out.back.organisation)}; `
    + `folders closed: ${out.unsure.closed ? 'not known' : out.closed.length}, before: ${problem ? 'not known, the note of the settings cannot be read' : note ? note.closed.length : 'nothing noted'}`;
  return out;
}

// ---- In words -----------------------------------------------------------------------------------------------------------
const CLOSED = '"Folders in Tresorit closed to Mail Files"';
// Said first in every reply that saves into Tresorit or attaches from it.
export function closedWords(s) {
  if (!s || !s.back.closed) return '';
  const one = s.back.closed.length === 1;
  return `THE CLOSED FOLDERS CAME BACK EMPTY. The setting ${CLOSED} is empty now and was filled in before: ${s.back.closed.join('; ')}. Mail Files keeps ${one ? 'this folder' : 'these folders'} closed all the same. Fill the setting in again, or write "none" there when no folder is to be closed.`;
}
const UNTIL = (s) => `until ${s.unsure.closed && s.unsure.noIndex ? `the settings ${CLOSED} and "Do not index" are filled in or say "none"` : `the setting ${s.unsure.closed ? CLOSED : '"Do not index"'} is filled in or says "none"`}`;
// Why nothing goes into Tresorit or comes from it, and why nothing new is read into the index ('' when nothing is in the way).
export const closedUnsure = (s) => (s && s.unsure.closed ? `it lies in Tresorit, and which folders of Tresorit are closed to Mail Files is not known: the setting ${CLOSED} is empty, and the note of what it held cannot be read. Fill the setting in, or write "none" there when no folder is to be closed` : '');
export const indexUnsure = (s) => (s && s.unsure.noIndex ? 'the setting "Do not index" is empty and the note of what it held cannot be read, so nothing new is read until the setting is filled in or says "none"' : '');
// What the status and the self-check say first, one line each, without the two identifiers (those: below).
export function settingsWords(s) {
  if (!s) return [];
  const out = [];
  if (s.unsure.closed || s.unsure.noIndex) out.push(`THE NOTE OF THE SETTINGS CANNOT BE READ (${NOTE} in the data folder: ${s.problem}). Mail Files does not guess: ${[s.unsure.closed ? 'nothing is saved into Tresorit and nothing is attached from it' : '', s.unsure.noIndex ? 'nothing new is read into the search index' : ''].filter(Boolean).join(', and ')}, ${UNTIL(s)}.`);
  if (s.back.closed) out.push(closedWords(s));
  if (s.back.noIndex) out.push(`THE LIST "DO NOT INDEX" CAME BACK EMPTY. It was filled in before: ${s.back.noIndex.join('; ')}. Mail Files keeps to that list all the same. Fill the setting in again, or write "none" there when nothing is to be kept out.`);
  if (s.notWritten) out.push(`The note of the settings (${NOTE} in the data folder) could not be written: ${s.notWritten}. Should a setting come back empty later, Mail Files may not know what it held.`);
  return out;
}
// The identifiers that came back empty, to be copied into the settings: only shown. '' when none did.
export function idWords(s) {
  if (!s || !(s.back.app || s.back.organisation)) return '';
  return `To copy into the settings: ${[s.back.app ? `app ID ${s.back.app}` : '', s.back.organisation ? `organisation ID ${s.back.organisation}` : ''].filter(Boolean).join('; ')}.`;
}
