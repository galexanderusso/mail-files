// Stands in for Mail while it is open: keeps the made-up index open and adds a message to it every few
// milliseconds, the way Mail writes while mail comes in.   node writer.mjs <index file> <how many> <pause in ms>
import { DatabaseSync } from 'node:sqlite';
const [file, count, pause] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 40');
const subject = Number(db.prepare("INSERT INTO subjects (subject) VALUES ('Arrived while the connector was reading')").run().lastInsertRowid);
const box = db.prepare("SELECT ROWID AS id FROM mailboxes WHERE url LIKE '%0001/INBOX'").get().id;
const sender = db.prepare('SELECT ROWID AS id FROM addresses LIMIT 1').get().id;
const ins = db.prepare('INSERT INTO messages (ROWID, sender, subject, date_sent, date_received, mailbox, read, flagged, deleted, size, conversation_id, global_message_id) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 10, ?, 0)');
console.log('ready');
for (let i = 0; i < count; i++) {
  ins.run(900000 + i, sender, subject, 1790000000 + i, 1790000000 + i, box, 8000000 + i);
  await new Promise((r) => setTimeout(r, pause));
}
console.log('done');
if (process.argv[5] === 'stay') await new Promise((r) => { process.stdin.on('data', r); process.stdin.on('end', r); }); // keeps the index open, as Mail does
db.close();
