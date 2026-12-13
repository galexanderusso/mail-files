// Reads the words of attachments (PDF, Word, Excel, PowerPoint, RTF, HTML, plain text) for the search index.
// Documents come from strangers, and a reader for PDF or Office files is far too large to be sure of. So every
// document is read in a thread of its own beside the connector, and the limits are kept from OUTSIDE that thread:
//   - time: a clock here; when it runs out the thread is stopped, whatever it is doing, and a fresh one is started;
//   - memory: the thread is started with a limit on what its reader may build, and this part looks ten times a
//     second at what the whole program holds and stops the thread when a document makes it grow too far;
//   - size: an attachment over the limit is never handed over at all.
// A document that fails is reported with the reason; the caller notes it once and does not try it again.
// This is the one part that starts a thread, and the thread runs one file: reader-thread.js.
import { Worker } from 'node:worker_threads';
import { LIMITS } from './docs/read.js';

const THREAD = new URL('./reader-thread.js', import.meta.url);

// `thread` and `limits` can be given by a test, to put a thread that never answers or never stops in the place of
// the real one and see the limits hold. The connector itself never gives them.
export function makeReader({ limits = LIMITS, thread = THREAD } = {}) {
  let worker = null; let job = null; let queue = Promise.resolve(); let seq = 0; let idle = null;
  const counts = { read: 0, stopped: 0, started: 0 };
  let neverReady = 0; // how many threads in a row ended before they were ready for their first document

  function settle(result) {
    if (!job) return;
    const j = job; job = null;
    clearTimeout(j.clock); clearInterval(j.watch);
    j.resolve(result);
  }
  function stop(why) { // from outside: the thread is not asked, it is ended
    const w = worker; worker = null;
    counts.stopped++;
    if (w) { try { w.removeAllListeners(); w.terminate(); } catch { /* already gone */ } }
    settle({ state: 'failed', why });
  }
  function start() {
    counts.started++;
    const w = new Worker(thread, { stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: limits.heapMb, maxYoungGenerationSizeMb: 64 } });
    w.stdout.resume(); w.stderr.resume(); // whatever a reader prints is thrown away: it must never reach the conversation
    let ready = false;
    w.on('message', (m) => {
      if (m && m.ready) { ready = true; neverReady = 0; return; }
      if (!m || !job || m.id !== job.id) return;
      if (m.ok) { const i = m.info && typeof m.info === 'object' ? m.info : {}; const n = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null); settle({ state: 'read', text: String(m.text || '').slice(0, limits.chars), note: String(m.note || '').slice(0, 200), info: { what: String(i.what || '').slice(0, 60), pages: n(i.pages), sheets: n(i.sheets), slides: n(i.slides) } }); }
      else settle({ state: m.why === 'password' ? 'protected' : m.why === 'large' ? 'large' : m.why === 'empty' ? 'empty' : 'failed', why: String(m.message || 'the document cannot be read').slice(0, 200) });
    });
    // A thread that ends before it was ever ready says nothing about the document: the thread itself cannot be
    // started on this computer. That is reported as 'unavailable', so that the document is tried again another time.
    const gone = (what) => { if (worker !== w) return; worker = null; counts.stopped++; if (!ready) { neverReady++; settle({ state: 'unavailable', why: `the part that reads documents could not be started (${what})` }); } else settle({ state: 'failed', why: what }); };
    w.on('error', (e) => gone(/memory/i.test(String(e && (e.code || e.message))) ? 'its reader needed more memory than the limit allows' : ready ? 'its reader stopped' : String(e && (e.code || e.message) || 'it stopped').slice(0, 120)));
    w.on('exit', () => gone('its reader stopped'));
    w.unref();
    return w;
  }

  // One document. kind: as documentKind() gives it; bytes: the attachment. Returns { state, text?, why?, note? } with
  // state 'read', 'large', 'protected', 'empty' or 'failed' ('unavailable' when the thread itself cannot be
  // started). Never throws, and never takes longer than the limit.
  function read(kind, bytes) {
    const turn = queue.then(() => new Promise((resolve) => {
      if (bytes.length > limits.bytes) { resolve({ state: 'large', why: `it is larger than ${Math.round(limits.bytes / 1e6)} MB` }); return; }
      if (kind === 'locked') { resolve({ state: 'protected', why: 'the file is protected by a password' }); return; }
      if (neverReady >= 2) { resolve({ state: 'unavailable', why: 'the part that reads documents could not be started' }); return; }
      clearTimeout(idle);
      if (!worker) worker = start();
      const id = ++seq; const before = process.memoryUsage.rss();
      job = { id, resolve };
      job.clock = setTimeout(() => stop(`it took longer than ${limits.seconds} seconds to read`), limits.seconds * 1000);
      job.watch = setInterval(() => { if (process.memoryUsage.rss() - before > limits.memory) stop('it needed more memory than the limit allows'); }, 100);
      const copy = new Uint8Array(bytes.length); copy.set(bytes); // the thread gets bytes of its own
      try { worker.postMessage({ id, kind, bytes: copy.buffer, limits }, [copy.buffer]); } catch { stop('it could not be handed to its reader'); }
    })).then((r) => { if (r.state === 'read') counts.read++; idle = setTimeout(() => { if (!job && worker) { const w = worker; worker = null; try { w.removeAllListeners(); w.terminate(); } catch { /* gone */ } } }, 60_000); idle.unref?.(); return r; });
    queue = turn.then(() => {}, () => {});
    return turn;
  }
  function close() { clearTimeout(idle); const w = worker; worker = null; if (w) { try { w.removeAllListeners(); w.terminate(); } catch { /* gone */ } } settle({ state: 'failed', why: 'the connector was stopping' }); }
  return { read, close, counts, limits };
}
