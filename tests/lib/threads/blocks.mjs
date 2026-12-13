// A stand-in for the reading thread that takes raw blocks of memory, which the runtime's own limit for a thread
// does not count: 50 MB every tenth of a second, written to so that they are truly taken. It stops taking at
// 1,200 MB and then only holds them, so that a test in which nobody stops it cannot fill the whole Mac.
import { parentPort } from 'node:worker_threads';
parentPort.on('message', () => { const all = []; setInterval(() => { if (all.length < 24) all.push(Buffer.alloc(50_000_000, 7)); }, 100); });
parentPort.postMessage({ ready: true });
