#!/usr/bin/env node
// Mail Files connector for Claude.
// Reads the mail that Apple Mail has stored on this Mac: Mail's own files are only ever read, through a private
// copy of its index. Drafts and changes are made by asking the Mail application (lib/mailapp.js, the only part
// that talks to it). Nothing is sent anywhere by this program: it has no function that sends mail. This file starts the connector; the work is in lib/ (the parts that know one thing each),
// core/ (what the tools share) and tools/ (the tools). The order of the tool files decides the order of the tool
// list: do not sort them.
import './lib/quiet.js';
import { closeAll } from './lib/private.js'; // from here on, what the program creates is for this user only
import fs from 'node:fs';
import path from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { VERSION, mailFolder, accountsFile, dataDir, homeDir, backgroundIndexEnabled, attachmentsEnabled, includeSwitchedOff, tresoritFolders, pdfFonts, testSetting } from './lib/config.js';
import { readSettings } from './lib/settings.js';
import { makeContext } from './core/context.js';
import { makeServer, noteCancelled } from './core/server.js';
import { onConnection } from './lib/net.js';
import { indexPass, handoverAtStart } from './core/background.js';
import { preflightPassed } from './preflight.js';
import browse from './tools/browse.js';
import read from './tools/read.js';
import files from './tools/files.js';
import act, { clearOutgoing } from './tools/act.js';
import status from './tools/status.js';
import credential from './tools/credential.js';

const settings = readSettings(dataDir()); // (1.5.3, point 5) what came back empty goes on as it was noted
const ctx = makeContext({
  mailFolder: mailFolder(), accountsFile: accountsFile(), dataDir: dataDir(), home: homeDir(), noIndex: settings.noIndex, settings, includeOff: includeSwitchedOff(),
  backgroundIndex: backgroundIndexEnabled(), attachments: attachmentsEnabled(), tresorit: tresoritFolders(), tresoritClosed: settings.closed, fonts: pdfFonts(),
});
ctx.parts = [browse, read, files, act, credential, status];
// (1.4.0) Every connection to one of the five hosts in the access log: the host, what for, the result, how long.
// Never a credential, never the text of a message.
onConnection((e) => ctx.log('NET', e.host, `${e.what || 'connection'}; ${e.result}; ${e.ms} ms`));
closeAll(ctx.dataDir); // also what an earlier version left readable by others
clearOutgoing(ctx.dataDir); // texts and files of drafts made more than a day ago
const { server, shutdown } = makeServer(ctx, ctx.parts);

// Copies of Mail's index left behind by a copy of the connector that was stopped without warning.
try {
  const dir = path.join(ctx.dataDir, 'index-copy');
  for (const n of fs.readdirSync(dir)) { if (!/^\d+$/.test(n) || Number(n) === process.pid) continue; try { process.kill(Number(n), 0); } catch (e) { if (e.code === 'ESRCH') fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } }
} catch { /* none */ }

process.stdin.on('end', shutdown);
process.stdin.on('close', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('uncaughtException', (e) => { console.error('uncaught:', e); });
process.on('unhandledRejection', (e) => { console.error('unhandled:', e); });

const transport = new StdioServerTransport();
noteCancelled(transport, ctx);
await server.connect(transport);
const found = ctx.store.locate();
ctx.log('START', found || "(Mail's store not readable)", `connector ${VERSION}; ${settings.words}`);
console.error(`Mail Files connector ${VERSION} started. Store: ${found || `NOT READABLE. ${ctx.store.problem}`}`);

// The search index is built only on a Mac where the self-check has passed for this version.
ctx.bg.allowed = testSetting('MAILFILES_PREFLIGHT_GATE') === 'off' || Boolean(preflightPassed(ctx.dataDir, VERSION, ctx.store.mailFolder));
// The hand-over to Rust Data Search: the list of mailboxes written at once (rule 2), where there is an index to write it to.
if (ctx.bg.allowed && (ctx.backgroundIndex || fs.existsSync(ctx.index.file))) { try { handoverAtStart(ctx); } catch { /* the first pass writes it */ } }
if (ctx.backgroundIndex) {
  const first = setTimeout(() => { indexPass(ctx); }, Number(process.env.MAILFILES_INDEX_DELAY_MS || 15000)); first.unref?.();
  const every = setInterval(() => { indexPass(ctx); }, Number(process.env.MAILFILES_INDEX_INTERVAL_MS) || 10 * 60 * 1000); every.unref?.();
}
