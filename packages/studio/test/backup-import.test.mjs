// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { applyBackupImport } from '../src/backup-import.mjs';
import { VaultStore } from '../src/vault-store.mjs';

test('backup importer enforces strict ISO verifiedAt, seals private history, reports filesSkipped, and is idempotent', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-import-'));
  try {
    const store = new VaultStore(dir, { autoLockMs: 0 });
    const syntheticBackup = {
      format: 'thoughtknot-backup',
      version: 1,
      topics: [{ id: 't1', name: 'Architecture', rev: 1 }],
      items: [
        {
          id: 'i-official',
          topic: 't1',
          name: 'Stamped Fact',
          status: 'official',
          verifiedAt: '2026-12-25T10:00:00Z',
          rev: 2,
        },
        { id: 'i-spoof-bool', topic: 't1', name: 'Truthy Spoof', status: 'official', verifiedAt: true, rev: 1 },
        { id: 'i-unstamped', topic: 't1', name: 'Spoofed Official', status: 'official', rev: 1 },
        { id: 'i-shared', topic: 't1', name: 'Shared Record', shared: true, rev: 1 },
      ],
      relations: [
        { id: 'r1', topic: 't1', from: 'i-official', to: 'i-official', label: 'cites', status: 'my link', rev: 1 },
      ],
      boardels: [
        {
          id: 'b1',
          topic: 't1',
          kind: 'ink',
          pts: [
            [10, 10],
            [50, 40],
          ],
          rev: 1,
        },
      ],
      missions: [{ id: 'm1', topic: 't1', name: 'Local Studio Host', goal: 'Zero vendor lock-in' }],
      placements: [{ id: 'p1', topic: 't1', refId: 'i-official', x: 100, y: 120 }],
      bin: [{ id: 'old-1', collection: 'items', deletedAt: '2026-12-24T00:00:00Z' }],
      versions: [{ id: 'v-1', recordId: 'i-official', rev: 1 }],
      files: [{ id: 'f1', name: 'diagram.png', bytes: 'AAAA' }],
    };

    const dry = applyBackupImport(store, syntheticBackup, { zone: 'research', dryRun: true });
    assert.equal(dry.counts.add, 6);
    assert.equal(dry.counts.skipped, 3);
    assert.equal(dry.counts.filesSkipped, 1);

    const applied = applyBackupImport(store, syntheticBackup, { zone: 'research', dryRun: false });
    assert.equal(applied.counts.added, 6);
    assert.equal(applied.counts.skipped, 3);
    assert.equal(applied.counts.binSaved, 1);
    assert.equal(applied.counts.filesSkipped, 1);
    assert.equal(store.get('research', 'items', 'i-official').trust_status, 'official');
    assert.equal(store.get('research', 'items', 'i-spoof-bool'), null);
    assert.equal(store.get('research', 'items', 'i-unstamped'), null);
    assert.equal(store.get('research', 'items', 'i-shared'), null);

    // Re-running import is cleanly idempotent.
    const second = applyBackupImport(store, syntheticBackup, { zone: 'research', dryRun: true });
    assert.equal(second.counts.add, 0);
    assert.equal(second.counts.unchanged, 6);
    assert.equal(second.counts.skipped, 3);

    // Private import seals bin & versions on disk (never drops them, never writes plaintext).
    store.keyRing.init('private-backup-passphrase-14');
    const privApplied = applyBackupImport(store, syntheticBackup, { zone: 'private', dryRun: false });
    assert.equal(privApplied.counts.binSaved, 1);
    assert.equal(privApplied.counts.versionsSaved, 1);
    const sealedBin = fs.readFileSync(path.join(dir, 'private', '_history', 'bin.sealed.json'), 'utf8');
    assert.equal(sealedBin.includes('old-1'), false);
    assert.equal(sealedBin.includes('aes-256-gcm'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
