// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PrivateBlobStore, ResearchBlobStore, computeTier1BlobId, sha256Hex } from '../src/blob-store.mjs';
import { deriveSubkeys } from '../src/key-ring.mjs';
import { validateSpan } from '../src/schema.mjs';

test('ResearchBlobStore stores content-addressed Tier 2 blobs, deduplicates, and verifies SHA-256 on read', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-blob-t2-'));
  try {
    const store = new ResearchBlobStore(dir);
    const payload = Buffer.from('PDF binary payload sample for Tier 2');
    const first = store.put(payload, { mime: 'application/pdf', ext: '.PDF' });
    assert.equal(first.deduped, false);
    assert.equal(first.blobId, sha256Hex(payload));
    assert.equal(first.ext, 'pdf');
    assert.equal(first.relPath, `research/${first.sha256.slice(0, 2)}/${first.sha256}.pdf`);

    // Second write deduplicates.
    const second = store.put(payload, { mime: 'application/pdf', ext: 'pdf' });
    assert.equal(second.deduped, true);

    assert.deepEqual(store.get(first.sha256, { ext: 'pdf' }), payload);

    // Corrupting bytes on disk is detected.
    const diskPath = store.pathFor(first.sha256, 'pdf');
    fs.writeFileSync(diskPath, Buffer.from('tampered bytes'));
    assert.throws(() => store.get(first.sha256, { ext: 'pdf' }), /SHA-256 verification/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('PrivateBlobStore encrypts chunked AES-256-GCM with HMAC filenames and defeats reorder/duplication/truncation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-blob-t1-'));
  try {
    const subkeys = deriveSubkeys(crypto.randomBytes(32), 'tier1_private');
    const store = new PrivateBlobStore(dir, {
      blobKey: subkeys.blobKey,
      blobIdKey: subkeys.blobIdKey,
      chunkSize: 64,
    });

    const payload = Buffer.from('A'.repeat(64) + 'B'.repeat(64) + 'C'.repeat(64) + 'D'.repeat(20));
    const meta = store.put(payload, { mime: 'application/octet-stream' });

    // Filename uses HMAC(blob_id_key, sha256).enc, never plaintext sha256.
    assert.notEqual(meta.blobId, meta.sha256);
    assert.equal(meta.blobId, computeTier1BlobId(subkeys.blobIdKey, meta.sha256));
    assert.equal(meta.relPath, `private/${meta.blobId}.enc`);

    // Ciphertext on disk does not contain plaintext.
    const rawEnc = fs.readFileSync(store.pathFor(meta.blobId));
    assert.equal(rawEnc.includes(Buffer.from('AAAAAAAA')), false);

    // Dedup works for identical Tier 1 content.
    assert.equal(store.put(payload).deduped, true);

    // Clean multi-chunk decrypt in RAM.
    assert.deepEqual(store.get(meta.blobId, { expectedSha256: meta.sha256 }), payload);

    // Empty 0-byte blob also authenticates and round-trips cleanly.
    const emptyMeta = store.put(Buffer.alloc(0));
    assert.deepEqual(store.get(emptyMeta.blobId, { expectedSha256: emptyMeta.sha256 }), Buffer.alloc(0));

    // Parse frames so we can test reorder, duplication, truncation, and trailing-byte attacks.
    const header = rawEnc.subarray(0, 10);
    const frames = [];
    let off = 10;
    while (off < rawEnc.length) {
      const ctLen = rawEnc.readUInt32BE(off);
      const end = off + 4 + 12 + 16 + ctLen;
      frames.push(rawEnc.subarray(off, end));
      off = end;
    }
    assert.equal(frames.length, 4);

    const diskPath = store.pathFor(meta.blobId);

    // 1. Chunk reorder (swap 0 and 1) fails AAD idx check.
    fs.writeFileSync(diskPath, Buffer.concat([header, frames[1], frames[0], frames[2], frames[3]]));
    assert.throws(() => store.get(meta.blobId, { expectedSha256: meta.sha256 }), /failed authentication/);

    // 2. Chunk duplication fails AAD idx check.
    fs.writeFileSync(diskPath, Buffer.concat([header, frames[0], frames[0], frames[1], frames[2], frames[3]]));
    assert.throws(() => store.get(meta.blobId, { expectedSha256: meta.sha256 }), /failed authentication/);

    // 3. Trailing chunk truncation fails AAD is_final check.
    fs.writeFileSync(diskPath, Buffer.concat([header, frames[0], frames[1], frames[2]]));
    assert.throws(() => store.get(meta.blobId, { expectedSha256: meta.sha256 }), /failed authentication/);

    // 4. Appending trailing bytes fails framing/authentication.
    fs.writeFileSync(diskPath, Buffer.concat([rawEnc, Buffer.from([1, 2, 3, 4])]));
    assert.throws(() => store.get(meta.blobId, { expectedSha256: meta.sha256 }), /failed authentication|truncated/);

    // Restore valid blob and remove cleanly.
    fs.writeFileSync(diskPath, rawEnc);
    assert.equal(store.remove(meta.blobId), true);
    assert.equal(store.has(meta.blobId), false);
    subkeys.zeroize();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateSpan accepts media_time spans and rejects invalid timestamps', () => {
  assert.doesNotThrow(() =>
    validateSpan({ span_id: 'sp-1', source_file: 'audio/clip.m4a', type: 'media_time', start_ms: 0, end_ms: 1500 }),
  );
  assert.throws(
    () => validateSpan({ span_id: 'sp-2', source_file: 'audio/clip.m4a', type: 'media_time', start_ms: -5 }),
    /start_ms/,
  );
  assert.throws(
    () =>
      validateSpan({ span_id: 'sp-3', source_file: 'audio/clip.m4a', type: 'media_time', start_ms: 500, end_ms: 100 }),
    /end_ms/,
  );
});
