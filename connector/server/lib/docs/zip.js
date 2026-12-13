// The inside of an archive (Word, Excel and PowerPoint files are archives): its list of contents, and one piece of
// it unpacked. The unpacking is done by the system's own unpacker, which is told the most it may give out and stops
// there: a small file made to unpack into gigabytes is stopped at the limit, before it has filled the memory.
// Works on bytes it is given. Opens no file.
import zlib from 'node:zlib';

export class Unreadable extends Error { constructor(why, message) { super(message); this.why = why; } }

// The list of contents: [{ name, method, packed, size, at, locked }]. At most `most` entries are listed.
export function listZip(buf, most = 5000) {
  const from = Math.max(0, buf.length - 66000);
  let end = -1;
  for (let i = buf.length - 22; i >= from; i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Unreadable('damaged', 'the archive has no list of contents');
  const count = buf.readUInt16LE(end + 10); let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let n = 0; n < count && n < most; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) break;
    const nameLen = buf.readUInt16LE(at + 28); const extra = buf.readUInt16LE(at + 30); const comment = buf.readUInt16LE(at + 32);
    out.push({ name: buf.toString('utf8', at + 46, at + 46 + nameLen), method: buf.readUInt16LE(at + 10), packed: buf.readUInt32LE(at + 20), size: buf.readUInt32LE(at + 24), at: buf.readUInt32LE(at + 42), locked: Boolean(buf.readUInt16LE(at + 8) & 1) });
    at += 46 + nameLen + extra + comment;
  }
  return out;
}

// One piece, unpacked: { data, cut }. At most `most` bytes are taken: when the piece is larger, the unpacking is
// stopped there and `cut` is true. What the list says about its size is not believed: the unpacker gives its output
// out a little at a time, and it is ended when the limit is reached, so a piece made to unpack into gigabytes costs
// no more than the limit.
export function readEntry(buf, e, most) {
  return new Promise((resolve, reject) => {
    if (e.locked) { reject(new Unreadable('password', 'the file is protected by a password')); return; }
    const at = e.at;
    if (at + 30 > buf.length || buf.readUInt32LE(at) !== 0x04034b50) { reject(new Unreadable('damaged', 'a piece of the archive is not where its list says')); return; }
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const data = buf.subarray(start, Math.min(buf.length, start + e.packed));
    if (most <= 0) { resolve({ data: Buffer.alloc(0), cut: true }); return; }
    if (e.method === 0) { resolve({ data: data.subarray(0, most), cut: data.length > most }); return; }
    if (e.method !== 8) { reject(new Unreadable('damaged', 'a piece of the archive is packed in a way that is not read')); return; }
    const chunks = []; let total = 0; let done = false;
    const unpacker = zlib.createInflateRaw({ chunkSize: 256 * 1024 });
    const end = (cut) => { if (done) return; done = true; try { unpacker.destroy(); } catch { /* ended */ } resolve({ data: Buffer.concat(chunks, total), cut }); };
    unpacker.on('data', (c) => {
      if (done) return;
      if (total + c.length >= most) { chunks.push(c.subarray(0, most - total)); total = most; end(true); return; }
      chunks.push(c); total += c.length;
    });
    unpacker.on('end', () => end(false));
    unpacker.on('error', () => { if (done) return; done = true; if (total > 0) resolve({ data: Buffer.concat(chunks, total), cut: true }); else reject(new Unreadable('damaged', 'a piece of the archive cannot be unpacked')); });
    unpacker.end(data);
  });
}
