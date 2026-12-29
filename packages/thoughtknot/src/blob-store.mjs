// External binary media blob stores for Tier 2 (content-addressed) and Tier 1 (chunked AES-256-GCM).
// Tier 1 names blobs by HMAC-SHA256(blob_id_key, sha256).enc with per-chunk authenticated AAD.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './schema.mjs';

const BLOB_MAGIC = Buffer.from('TKBL', 'ascii');
const BLOB_FORMAT_VER = 1;
const DEFAULT_CHUNK_SIZE = 64 * 1024;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 10;
const HEX64_RE = /^[a-f0-9]{64}$/;

/** Computes lowercase 64-hex SHA-256 digest of a Buffer. */
export function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** Sanitises a file extension for Tier 2 content-addressed paths (lowercase alnum, fallback "bin"). */
export function sanitizeExt(rawExt) {
  const clean = String(rawExt || '')
    .replace(/^\.+/, '')
    .toLowerCase();
  return /^[a-z0-9]{1,12}$/.test(clean) ? clean : 'bin';
}

/** Derives the Tier 1 opaque blob filename stem: HMAC-SHA256(blob_id_key, sha256). */
export function computeTier1BlobId(blobIdKey, sha256) {
  if (!Buffer.isBuffer(blobIdKey) || blobIdKey.length !== 32) {
    throw new Refusal('auth', 'blobIdKey must be a 32-byte Buffer.');
  }
  if (!HEX64_RE.test(String(sha256 || ''))) {
    throw new Refusal('schema', 'sha256 must be 64 lowercase hexadecimal characters.');
  }
  return crypto.createHmac('sha256', blobIdKey).update(sha256, 'utf8').digest('hex');
}

function chunkAad(sha256, idx, isFinal) {
  return Buffer.from(`tier1:blob:v1:${sha256}:${idx}:${isFinal ? 1 : 0}`, 'utf8');
}

function atomicWriteFile(filePath, dataBuf, { mode, dirMode }) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: dirMode });
  const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(tmp, dataBuf, { mode });
  fs.renameSync(tmp, filePath);
}

/** Tier 2 content-addressed blob store at blobs/research/<sha256[0:2]>/<sha256>.<ext>. */
export class ResearchBlobStore {
  constructor(blobsRoot) {
    this.root = path.join(path.resolve(blobsRoot), 'research');
  }

  pathFor(sha256, ext = 'bin') {
    if (!HEX64_RE.test(String(sha256 || ''))) {
      throw new Refusal('schema', `Invalid Tier 2 blob sha256: ${String(sha256)}`);
    }
    const safeExt = sanitizeExt(ext);
    return path.join(this.root, sha256.slice(0, 2), `${sha256}.${safeExt}`);
  }

  put(dataBuf, { mime = 'application/octet-stream', ext = 'bin' } = {}) {
    const buf = Buffer.isBuffer(dataBuf) ? dataBuf : Buffer.from(dataBuf);
    const sha256 = sha256Hex(buf);
    const safeExt = sanitizeExt(ext);
    const target = this.pathFor(sha256, safeExt);
    const deduped = fs.existsSync(target);
    if (!deduped) {
      atomicWriteFile(target, buf, { mode: 0o644, dirMode: 0o755 });
    }
    return {
      blobId: sha256,
      sha256,
      byteSize: buf.length,
      mime,
      chunkVer: BLOB_FORMAT_VER,
      ext: safeExt,
      deduped,
      relPath: path.posix.join('research', sha256.slice(0, 2), `${sha256}.${safeExt}`),
    };
  }

  get(sha256, { ext = 'bin' } = {}) {
    const target = this.pathFor(sha256, ext);
    if (!fs.existsSync(target)) {
      throw new Refusal('not_found', `Tier 2 blob not found: ${sha256}`);
    }
    const buf = fs.readFileSync(target);
    if (sha256Hex(buf) !== sha256) {
      throw new Refusal('corrupt', `Tier 2 blob failed SHA-256 verification: ${sha256}`);
    }
    return buf;
  }

  has(sha256, { ext = 'bin' } = {}) {
    return fs.existsSync(this.pathFor(sha256, ext));
  }

  remove(sha256, { ext = 'bin' } = {}) {
    const target = this.pathFor(sha256, ext);
    if (!fs.existsSync(target)) return false;
    fs.unlinkSync(target);
    return true;
  }
}

/** Tier 1 chunked AES-256-GCM blob store at blobs/private/<HMAC-SHA256(blob_id_key, sha256)>.enc. */
export class PrivateBlobStore {
  constructor(blobsRoot, { blobKey, blobIdKey, chunkSize = DEFAULT_CHUNK_SIZE } = {}) {
    if (!Buffer.isBuffer(blobKey) || blobKey.length !== 32) {
      throw new Refusal('auth', 'blobKey must be a 32-byte Buffer.');
    }
    if (!Buffer.isBuffer(blobIdKey) || blobIdKey.length !== 32) {
      throw new Refusal('auth', 'blobIdKey must be a 32-byte Buffer.');
    }
    if (!Number.isInteger(chunkSize) || chunkSize < 16 || chunkSize > 16 * 1024 * 1024) {
      throw new Refusal('schema', 'chunkSize must be an integer between 16 bytes and 16 MiB.');
    }
    this.root = path.join(path.resolve(blobsRoot), 'private');
    this._blobKey = blobKey;
    this._blobIdKey = blobIdKey;
    this.chunkSize = chunkSize;
  }

  pathFor(blobId) {
    if (!HEX64_RE.test(String(blobId || ''))) {
      throw new Refusal('schema', `Invalid Tier 1 blob_id: ${String(blobId)}`);
    }
    return path.join(this.root, `${blobId}.enc`);
  }

  _encryptChunked(plaintextBuf, sha256) {
    const header = Buffer.alloc(HEADER_BYTES);
    BLOB_MAGIC.copy(header, 0);
    header.writeUInt16BE(BLOB_FORMAT_VER, 4);
    header.writeUInt32BE(this.chunkSize, 6);

    const parts = [header];
    const totalChunks = Math.max(1, Math.ceil(plaintextBuf.length / this.chunkSize));

    for (let idx = 0; idx < totalChunks; idx += 1) {
      const start = idx * this.chunkSize;
      const slice = plaintextBuf.subarray(start, Math.min(start + this.chunkSize, plaintextBuf.length));
      const isFinal = idx === totalChunks - 1;
      const iv = crypto.randomBytes(IV_BYTES);
      const cipher = crypto.createCipheriv('aes-256-gcm', this._blobKey, iv);
      cipher.setAAD(chunkAad(sha256, idx, isFinal));
      const ct = Buffer.concat([cipher.update(slice), cipher.final()]);
      const tag = cipher.getAuthTag();
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeUInt32BE(ct.length, 0);
      parts.push(lenBuf, iv, tag, ct);
    }
    return Buffer.concat(parts);
  }

  _decryptChunked(raw, expectedSha256) {
    if (raw.length < HEADER_BYTES + 4 + IV_BYTES + TAG_BYTES) {
      throw new Refusal('sealed_tampered', 'Tier 1 blob file is truncated or malformed.');
    }
    if (!raw.subarray(0, 4).equals(BLOB_MAGIC) || raw.readUInt16BE(4) !== BLOB_FORMAT_VER) {
      throw new Refusal('sealed_invalid', 'Tier 1 blob header magic or version is invalid.');
    }

    let offset = HEADER_BYTES;
    let idx = 0;
    const chunks = [];

    while (offset < raw.length) {
      if (offset + 4 + IV_BYTES + TAG_BYTES > raw.length) {
        throw new Refusal('sealed_tampered', `Tier 1 blob truncated at chunk ${idx}.`);
      }
      const ctLen = raw.readUInt32BE(offset);
      offset += 4;
      const iv = raw.subarray(offset, offset + IV_BYTES);
      offset += IV_BYTES;
      const tag = raw.subarray(offset, offset + TAG_BYTES);
      offset += TAG_BYTES;
      if (offset + ctLen > raw.length) {
        throw new Refusal('sealed_tampered', `Tier 1 blob ciphertext truncated at chunk ${idx}.`);
      }
      const ct = raw.subarray(offset, offset + ctLen);
      offset += ctLen;

      const isFinal = offset === raw.length;
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', this._blobKey, iv);
        decipher.setAAD(chunkAad(expectedSha256, idx, isFinal));
        decipher.setAuthTag(tag);
        chunks.push(Buffer.concat([decipher.update(ct), decipher.final()]));
      } catch {
        throw new Refusal('sealed_tampered', `Tier 1 blob failed authentication at chunk ${idx}.`);
      }
      idx += 1;
    }

    const plaintext = Buffer.concat(chunks);
    if (sha256Hex(plaintext) !== expectedSha256) {
      plaintext.fill(0);
      throw new Refusal('sealed_tampered', 'Tier 1 blob plaintext SHA-256 mismatch.');
    }
    return plaintext;
  }

  put(plaintextBuf, { mime = 'application/octet-stream' } = {}) {
    const buf = Buffer.isBuffer(plaintextBuf) ? plaintextBuf : Buffer.from(plaintextBuf);
    const sha256 = sha256Hex(buf);
    const blobId = computeTier1BlobId(this._blobIdKey, sha256);
    const target = this.pathFor(blobId);
    const deduped = fs.existsSync(target);
    if (!deduped) {
      const sealed = this._encryptChunked(buf, sha256);
      atomicWriteFile(target, sealed, { mode: 0o600, dirMode: 0o700 });
    }
    return {
      blobId,
      sha256,
      byteSize: buf.length,
      mime,
      chunkVer: BLOB_FORMAT_VER,
      deduped,
      relPath: path.posix.join('private', `${blobId}.enc`),
    };
  }

  get(blobId, { expectedSha256 } = {}) {
    const expectedId = computeTier1BlobId(this._blobIdKey, expectedSha256);
    if (expectedId !== blobId) {
      throw new Refusal('sealed_tampered', 'Tier 1 blob_id does not match expected SHA-256 HMAC.');
    }
    const target = this.pathFor(blobId);
    if (!fs.existsSync(target)) {
      throw new Refusal('not_found', `Tier 1 blob not found: ${blobId}`);
    }
    return this._decryptChunked(fs.readFileSync(target), expectedSha256);
  }

  has(blobId) {
    return fs.existsSync(this.pathFor(blobId));
  }

  remove(blobId) {
    const target = this.pathFor(blobId);
    if (!fs.existsSync(target)) return false;
    const size = fs.statSync(target).size;
    if (size > 0) fs.writeFileSync(target, Buffer.alloc(size, 0), { mode: 0o600 });
    fs.unlinkSync(target);
    return true;
  }
}
