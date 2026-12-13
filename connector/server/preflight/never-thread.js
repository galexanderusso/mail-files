// A stand-in for the reading thread, used by the self-check only: at its first document it goes round for ever
// and never gives an answer. The self-check puts it in the place of the real thread to see, on this computer, that
// a document that never comes to an end is stopped from outside.
import { parentPort } from 'node:worker_threads';
if (parentPort) { parentPort.on('message', () => { for (;;) { /* never returns */ } }); parentPort.postMessage({ ready: true }); }
