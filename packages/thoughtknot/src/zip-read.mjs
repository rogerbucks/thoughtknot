// Reads the entries of a large ZIP file from disk, one at a time, with no dependency. Handles ZIP64, because the CVE
// list has more files than a plain ZIP can count. Only stored and deflated entries are read.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Refusal } from './schema.mjs';

const END = 0x06054b50;
const END64 = 0x06064b50;
const END64_LOCATOR = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_DIRECTORY_BYTES = 512 * 1024 * 1024;

const bad = (why) => new Refusal('corrupt', `The downloaded ZIP file cannot be read: ${why}.`);

function readAt(fd, offset, length) {
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = fs.readSync(fd, buf, done, length - done, offset + done);
    if (n === 0) throw bad('it ends too early');
    done += n;
  }
  return buf;
}

function findDirectory(fd, size) {
  const tail = readAt(fd, Math.max(0, size - 65_557), Math.min(size, 65_557));
  let at = tail.length - 22;
  while (at >= 0 && tail.readUInt32LE(at) !== END) at -= 1;
  if (at < 0) throw bad('it has no list of files');
  if (at >= 20 && tail.readUInt32LE(at - 20) === END64_LOCATOR) {
    const end64 = readAt(fd, Number(tail.readBigUInt64LE(at - 12)), 56);
    if (end64.readUInt32LE(0) !== END64) throw bad('its list of files is damaged');
    return { length: Number(end64.readBigUInt64LE(40)), offset: Number(end64.readBigUInt64LE(48)) };
  }
  return { length: tail.readUInt32LE(at + 12), offset: tail.readUInt32LE(at + 16) };
}

/** Values too big for 32 bits are in the ZIP64 extra field, in this order, and only when they are needed. */
function readZip64(extra, entry) {
  for (let at = 0; at + 4 <= extra.length; at += 4 + extra.readUInt16LE(at + 2)) {
    if (extra.readUInt16LE(at) !== 1) continue;
    let pos = at + 4;
    for (const field of ['size', 'packed', 'offset']) {
      if (entry[field] !== 0xffffffff) continue;
      entry[field] = Number(extra.readBigUInt64LE(pos));
      pos += 8;
    }
  }
  return entry;
}

function readEntry(fd, entry, maxEntryBytes) {
  if (entry.size > maxEntryBytes) throw bad(`${entry.name} is too big`);
  const head = readAt(fd, entry.offset, 30);
  if (head.readUInt32LE(0) !== LOCAL) throw bad(`${entry.name} is damaged`);
  const packed = readAt(fd, entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), entry.packed);
  if (entry.method === 0) return packed;
  if (entry.method !== 8) throw bad(`${entry.name} is packed in an unknown way`);
  return zlib.inflateRawSync(packed, { maxOutputLength: maxEntryBytes });
}

/** Yields `{ name, data }` for each file whose name passes `match`. */
export function* readZipEntries(file, { match = () => true, maxEntryBytes = 16 * 1024 * 1024 } = {}) {
  const fd = fs.openSync(file, 'r');
  try {
    const where = findDirectory(fd, fs.fstatSync(fd).size);
    if (where.length > MAX_DIRECTORY_BYTES) throw bad('its list of files is too big');
    const dir = readAt(fd, where.offset, where.length);
    for (let at = 0; at + 46 <= dir.length && dir.readUInt32LE(at) === CENTRAL;) {
      const nameEnd = at + 46 + dir.readUInt16LE(at + 28);
      const extraEnd = nameEnd + dir.readUInt16LE(at + 30);
      const entry = readZip64(dir.subarray(nameEnd, extraEnd), {
        name: dir.toString('utf8', at + 46, nameEnd),
        method: dir.readUInt16LE(at + 10),
        packed: dir.readUInt32LE(at + 20),
        size: dir.readUInt32LE(at + 24),
        offset: dir.readUInt32LE(at + 42),
      });
      if (match(entry.name)) yield { name: entry.name, data: readEntry(fd, entry, maxEntryBytes) };
      at = extraEnd + dir.readUInt16LE(at + 32);
    }
  } finally {
    fs.closeSync(fd);
  }
}
