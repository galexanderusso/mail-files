// A stand-in for the reading thread that never gives an answer: at its first document it goes round for ever.
import { parentPort } from 'node:worker_threads';
parentPort.on('message', () => { for (;;) { /* never returns */ } });
parentPort.postMessage({ ready: true });
