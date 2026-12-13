// A stand-in for the reading thread that ends by itself in the middle of a document.
import { parentPort } from 'node:worker_threads';
parentPort.on('message', () => { process.exit(3); });
parentPort.postMessage({ ready: true });
