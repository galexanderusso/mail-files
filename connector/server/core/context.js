// Everything the tools share, for one store: the store itself, the search index, the access log, the places
// files may be saved to. The connector has one of these for the real store; the self-check makes a second one for
// its made-up store, so that the same tools can be tried without touching real mail.
import path from 'node:path';
import '../lib/private.js';
import { VERSION } from '../lib/config.js';
import { MailStore } from '../lib/store.js';
import { TextIndex } from '../lib/textindex.js';
import { makeLogger } from '../lib/log.js';
import { makePlaces } from '../lib/places.js';
import { closedUnsure, indexUnsure } from '../lib/settings.js';
import { tresoritUsed, runTool } from './request.js';
import { UserError } from '../lib/errors.js';
import { makeMailApp } from '../lib/mailapp.js';
import { askOnMac, noticeOnMac, windowAvailable, windowIsStandIn, closeWindows, windowsOpen } from '../lib/confirm.js';
import { preflightMark } from '../lib/mark.js';
import { makeMarker } from '../lib/quarantine.js';
import { makeReader } from '../lib/reader.js';

export function makeContext({ mailFolder, accountsFile, dataDir, home, noIndex = [], includeOff = false, backgroundIndex = true, attachments = true, tresorit = [], tresoritClosed = [], settings = null, fonts, tag, scratch = false, mail = null, ask = null, notice = null, marker = null }) {
  const logger = makeLogger(path.join(dataDir, 'logs'));
  const ctx = {
    version: VERSION, dataDir, home, fonts, scratch, backgroundIndex, attachments, noIndex, settings,
    store: new MailStore({ mailFolder, accountsFile, dataDir, noIndex, includeOff, tag }),
    index: new TextIndex(path.join(dataDir, 'index')),
    places: makePlaces({ home, dataDir, mailFolder, tresorit, closed: tresoritClosed, noted: Boolean(settings && settings.back.closed), unsure: closedUnsure(settings), used: tresoritUsed }),
    logger, log: logger.log,
    tools: new Map(), // name -> { cfg, fn }
    bg: { running: false, last: null, lastError: '', worker: false, pending: 0, startedAt: 0, allowed: scratch, blocked: indexUnsure(settings), readerProblem: '' },
    started: Date.now(),
  };
  // The one door to the Mail application, and the permission window. (The self-check puts stand-ins here for its
  // made-up store, so that it never asks the real Mail for anything while it tries the tools.)
  // (1.1.1) The log names the mailbox of a refused request as the lists do: account and path.
  const where = (acc, p) => { try { const b = ctx.store.mailboxes().boxes.find((x) => x.account.id === acc && x.path === p); return b ? b.label : p; } catch { return p; } };
  ctx.mail = mail || makeMailApp({ dataDir, log: logger.log, where });
  ctx.ask = ask || askOnMac;
  // A reminder on the Mac that approves nothing (rc.12). The self-check, which puts a stand-in for the permission
  // window here, shows none.
  ctx.notice = notice || (ask ? () => false : noticeOnMac);
  ctx.closeWindows = closeWindows;
  ctx.windowsOpen = windowsOpen;
  // What sets, on saved files, the mark of having come from outside (the self-check puts a stand-in here too).
  ctx.marker = marker || makeMarker();
  // What reads the words of attached documents, each in a thread that is stopped from outside when a document
  // takes too long or too much. (Started only when the first document is handed to it.)
  ctx.reader = makeReader();
  ctx.windowAvailable = ask ? () => true : windowAvailable;
  ctx.windowIsStandIn = ask ? () => true : windowIsStandIn;
  // Drafts and changes are allowed only where the self-check with Mail has passed: returns { when, accounts } or null.
  ctx.actingOverride = null;
  // What Mail said about its accounts at the last self-check with Mail, kept with the mark of that self-check.
  ctx.store.mailSays = () => { const m = preflightMark(dataDir, VERSION, mailFolder); return m && m.mailAccounts ? m.mailAccounts : null; };
  // (1.1.0, finding 23) Which mailboxes of Exchange accounts without an identifier of the server Mail showed then.
  ctx.store.listedSays = () => { const m = preflightMark(dataDir, VERSION, mailFolder); return m && m.mailboxesListed ? m.mailboxesListed : null; };
  ctx.acting = () => { if (ctx.actingOverride !== null) return ctx.actingOverride || null; const m = preflightMark(dataDir, VERSION, mailFolder); return m && m.acting ? m.acting : null; };
  ctx.call = async (name, args = {}) => {
    const t = ctx.tools.get(name);
    if (!t) throw new Error(`no tool named ${name}`);
    try { const out = await runTool(ctx, t.fn, args); return { text: typeof out === 'string' ? out : out.content.map((c) => c.text || '').join('\n'), isError: false }; } catch (e) {
      const msg = e instanceof UserError ? e.message : `${e.code ? `${e.code}: ` : ''}${e.message || e}`;
      ctx.log(e instanceof UserError ? 'REFUSED' : 'ERROR', name, msg);
      return { text: `Error: ${msg}`, isError: true, fault: !(e instanceof UserError) };
    }
  };
  ctx.close = () => { ctx.reader.close(); ctx.index.close(); ctx.store.dispose(); };
  return ctx;
}
