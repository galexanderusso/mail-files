// The stand-in for /usr/bin/open in the suites (1.4.0): plays the user's browser at the Microsoft sign-in. It notes the
// address it was given (OPEN_RECORD_FILE) and, as OPEN_ANSWER_FILE says, answers the loopback address the way Microsoft
// would ('ok'), with another state ('wrong-state'), on another path ('other-path'), with an error ('error'), or not at
// all ('none'). The code it gives carries the PKCE challenge, which the stand-in for Microsoft checks.
import fs from 'node:fs';
import http from 'node:http';
const url = process.argv[2] || '';
if (process.env.OPEN_RECORD_FILE) fs.appendFileSync(process.env.OPEN_RECORD_FILE, `${JSON.stringify({ url })}\n`);
const how = (() => { try { return fs.readFileSync(process.env.OPEN_ANSWER_FILE, 'utf8').trim() || 'ok'; } catch { return 'ok'; } })();
if (how === 'none') process.exit(0);
const u = new URL(url); const q = u.searchParams;
const back = new URL(q.get('redirect_uri'));
const state = how === 'wrong-state' ? 'not-the-state' : q.get('state');
const path = how === 'other-path' ? '/elsewhere' : back.pathname;
const query = how === 'error' ? `error=access_denied&state=${encodeURIComponent(state)}` : `code=${encodeURIComponent(`made-up-code.${q.get('code_challenge')}`)}&state=${encodeURIComponent(state)}`;
const get = (p) => new Promise((resolve) => { http.get({ host: '127.0.0.1', port: Number(back.port), path: p }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', () => resolve(0)); });
const first = await get(`${path}?${query}`);
if (process.env.OPEN_RECORD_FILE) fs.appendFileSync(process.env.OPEN_RECORD_FILE, `${JSON.stringify({ answered: first })}\n`);
