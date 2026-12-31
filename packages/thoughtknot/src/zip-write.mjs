// Writes a ZIP file as it is sent, one file at a time, with no dependency (#3590). Nothing is put on the disk here. ZIP64
// is used where it is needed: for more than 65,535 files, or more than 4 GB. `src/zip-read.mjs` reads them back.
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const deflate = promisify(zlib.deflateRaw);
const MOST_16 = 0xffff;
const MOST_32 = 0xffffffff;
/** Names are UTF-8. */
const FLAGS = 0x0800;
/** Made on Unix, by version 4.5. A program that opens it then uses the rights below. */
const MADE_BY = (3 << 8) | 45;
/** An ordinary file that only the user can read and change. */
const RIGHTS = 0o100600 * 0x10000;

/** The time as ZIP has it, in steps of two seconds. The exact one goes beside it, in UTC. */
function dosTime(date) {
  const year = Math.min(2107, Math.max(1980, date.getUTCFullYear()));
  const day = ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  const time = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  return ((day << 16) | time) >>> 0;
}

function timeField(date) {
  const field = Buffer.alloc(9);
  field.writeUInt16LE(0x5455, 0);
  field.writeUInt16LE(5, 2);
  field.writeUInt8(1, 4);
  field.writeInt32LE(Math.min(0x7fffffff, Math.max(0, Math.floor(date.getTime() / 1000))), 5);
  return field;
}

function localHeader({ name, method, time, crc, packed, size, extra }) {
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0);
  head.writeUInt16LE(20, 4);
  head.writeUInt16LE(FLAGS, 6);
  head.writeUInt16LE(method, 8);
  head.writeUInt32LE(time, 10);
  head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(packed, 18);
  head.writeUInt32LE(size, 22);
  head.writeUInt16LE(name.length, 26);
  head.writeUInt16LE(extra.length, 28);
  return Buffer.concat([head, name, extra]);
}

function centralHeader({ name, method, time, crc, packed, size, extra, offset }) {
  const isFar = offset >= MOST_32;
  let more = extra;
  if (isFar) {
    const far = Buffer.alloc(12);
    far.writeUInt16LE(1, 0);
    far.writeUInt16LE(8, 2);
    far.writeBigUInt64LE(BigInt(offset), 4);
    more = Buffer.concat([far, extra]);
  }
  const head = Buffer.alloc(46);
  head.writeUInt32LE(0x02014b50, 0);
  head.writeUInt16LE(MADE_BY, 4);
  head.writeUInt16LE(isFar ? 45 : 20, 6);
  head.writeUInt16LE(FLAGS, 8);
  head.writeUInt16LE(method, 10);
  head.writeUInt32LE(time, 12);
  head.writeUInt32LE(crc, 16);
  head.writeUInt32LE(packed, 20);
  head.writeUInt32LE(size, 24);
  head.writeUInt16LE(name.length, 28);
  head.writeUInt16LE(more.length, 30);
  head.writeUInt32LE(RIGHTS, 38);
  head.writeUInt32LE(isFar ? MOST_32 : offset, 42);
  return Buffer.concat([head, name, more]);
}

function endOf({ count, start, length }) {
  const isLarge = count >= MOST_16 || start >= MOST_32 || length >= MOST_32;
  const parts = [];
  if (isLarge) {
    const end64 = Buffer.alloc(56);
    end64.writeUInt32LE(0x06064b50, 0);
    end64.writeBigUInt64LE(44n, 4);
    end64.writeUInt16LE(MADE_BY, 12);
    end64.writeUInt16LE(45, 14);
    for (const [at, value] of [
      [24, count],
      [32, count],
      [40, length],
      [48, start],
    ])
      end64.writeBigUInt64LE(BigInt(value), at);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(start + length), 8);
    locator.writeUInt32LE(1, 16);
    parts.push(end64, locator);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Math.min(count, MOST_16), 8);
  end.writeUInt16LE(Math.min(count, MOST_16), 10);
  end.writeUInt32LE(Math.min(length, MOST_32), 12);
  end.writeUInt32LE(Math.min(start, MOST_32), 16);
  return Buffer.concat([...parts, end]);
}

/** `write(buf)` sends bytes, and resolves once they are gone, so that no more is read than can be sent. */
export function createZip(write) {
  const list = [];
  let at = 0;
  const put = async (buf) => {
    await write(buf);
    at += buf.length;
  };
  return {
    /** Adds a file. `isPacked` is for one that is small already, such as a photo. */
    async add(path, buf, { date = new Date(), isPacked = false } = {}) {
      // Whatever made the name, it may not lead out of the folder that the ZIP is opened in.
      if (/[\\\0]|^\/|(?:^|\/)\.\.?(?:\/|$)/.test(path)) throw new Error('A name in the copy is not safe.');
      const small = isPacked || buf.length === 0 ? null : await deflate(buf);
      const isSmaller = small !== null && small.length < buf.length;
      const data = isSmaller ? small : buf;
      const about = {
        name: Buffer.from(path, 'utf8'),
        method: isSmaller ? 8 : 0,
        time: dosTime(date),
        crc: zlib.crc32(buf),
        packed: data.length,
        size: buf.length,
        extra: timeField(date),
        offset: at,
      };
      await put(localHeader(about));
      if (data.length > 0) await put(data);
      list.push(about);
    },
    async end() {
      const start = at;
      for (let i = 0; i < list.length; i += 1000) {
        await put(Buffer.concat(list.slice(i, i + 1000).map(centralHeader)));
      }
      await put(endOf({ count: list.length, start, length: at - start }));
    },
  };
}
