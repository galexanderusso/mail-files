// The reading thread. It is given the bytes of one attachment at a time and gives back its text, or the reason why
// there is none. It runs beside the connector, in the same program, so that the connector can stop it from outside
// when a document takes too long or too much (see reader.js). It is never given the name of a file or a folder,
// and it holds no part that opens files, starts programs or opens connections.
import './quiet.js';
import { parentPort } from 'node:worker_threads';

// What the runtime offers for opening a connection is taken away from this thread before any reader is loaded, so
// that no reader can use it, whatever a document asks for. (A thread has its own set of these; the connector's
// own is not touched, and holds none of them in use either.)
const TAKEN_AWAY = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Request'];
for (const name of TAKEN_AWAY) { try { Object.defineProperty(globalThis, name, { value: undefined, writable: false, configurable: false }); } catch { /* not there */ } }

const { readDocument } = await import('./docs/read.js');

// (Loaded by anything but the connector's reader, this file does nothing.)
if (parentPort) parentPort.on('message', async (job) => {
  try {
    const r = await readDocument(job.kind, Buffer.from(job.bytes), job.limits);
    parentPort.postMessage({ id: job.id, ok: true, text: r.text, note: r.note || '', info: r.info || {} });
  } catch (e) {
    parentPort.postMessage({ id: job.id, ok: false, why: e && typeof e.why === 'string' ? e.why : 'damaged', message: e && typeof e.why === 'string' ? String(e.message) : 'the document cannot be read (its reader gave up)' });
  }
});
if (parentPort) parentPort.postMessage({ ready: true });
