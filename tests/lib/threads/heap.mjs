// A stand-in for the reading thread that builds more and more in memory, of the kind the runtime keeps count of.
import { parentPort } from 'node:worker_threads';
parentPort.on('message', () => { const all = []; for (;;) all.push(new Array(100000).fill('x'.repeat(20) + all.length)); });
parentPort.postMessage({ ready: true });
