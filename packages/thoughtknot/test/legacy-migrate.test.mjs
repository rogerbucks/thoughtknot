// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PrivateBlobStore, ResearchBlobStore } from '../src/blob-store.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { migrateLegacyVault, rollbackLegacyMigration, verifyMigratedDb } from '../src/legacy-migrate.mjs';
import { openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { VaultStore } from '../src/vault-store.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRATE_CLI = path.resolve(THIS_DIR, '../src/legacy-migrate.mjs');
const TEST_KEY = crypto.randomBytes(32).toString('hex');

function seedLegacyVault(vaultRoot) {
  const store = new VaultStore(vaultRoot, { autoLockMs: 0 });
  store.save({
    zone: 'research',
    collection: 'topics',
    id: 'topic-alpha',
    record: { name: 'Alpha Research', rev: 1 },
    source: 'host',
  });
  // Write a real Tier 2 asset referenced by representations.
  const assetsDir = path.join(vaultRoot, 'research', 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const pdfBytes = Buffer.from('%PDF-1.4 deterministic migration sample\n', 'utf8');
  fs.writeFileSync(path.join(assetsDir, 'sample.pdf'), pdfBytes);

  store.save({
    zone: 'research',
    collection: 'items',
    id: 'note-1',
    record: {
      topic: 'topic-alpha',
      kind: 'note',
      name: 'Quantum Lattice Findings',
      note: 'Verified experimental observation.',
      trust_status: 'official',
      verifiedAt: '2026-12-01T10:00:00.000Z',
      rev: 1,
      ['classification']: { goal_ids: ['goal-1', 'goal-2'], topics: ['topic-alpha'], status: 'active' },
      representations: { original: 'assets/sample.pdf' },
      spans: [
        {
          span_id: 'sp-1',
          type: 'text_block_range',
          source_file: 'assets/sample.pdf',
          start_line: 1,
          end_line: 3,
        },
      ],
    },
    source: 'restore',
  });
  store.save({
    zone: 'research',
    collection: 'items',
    id: 'note-2',
    record: {
      topic: 'topic-alpha',
      kind: 'note',
      name: 'Secondary Catalyst Evidence',
      rev: 1,
    },
    source: 'host',
  });
  store.save({
    zone: 'research',
    collection: 'relations',
    id: 'rel-1',
    record: {
      topic: 'topic-alpha',
      from: 'note-1',
      to: 'note-2',
      label: 'supports',
      rev: 1,
    },
    source: 'host',
  });
  store.save({
    zone: 'research',
    collection: 'placements',
    id: 'pl-1',
    record: {
      topic: 'topic-alpha',
      parent_id: 'topic-alpha',
      child_id: 'note-1',
      x: 120,
      y: 80,
      order_idx: 1,
      rev: 1,
    },
    source: 'host',
  });

  // Seed sealed Tier 1 private vault.
  store.keyRing.init('private-migration-passphrase-14');
  store.save({
    zone: 'private',
    collection: 'topics',
    id: 'priv-topic',
    record: { name: 'Private Estate', rev: 1 },
    source: 'host',
  });
  store.save({
    zone: 'private',
    collection: 'items',
    id: 'priv-note-1',
    record: {
      topic: 'priv-topic',
      kind: 'note',
      name: 'Private Estate Deed Summary',
      rev: 1,
      ['classification']: { goal_ids: ['priv-goal-1'], topics: ['priv-topic'], status: 'active' },
    },
    source: 'host',
  });
  return { store, pdfBytes };
}

test('legacy-migrate imports JSON vaults + :8788 mission stores deterministically, verifies counts/FTS5, archives, and rolls back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-leg-mig-'));
  const keyProvider = new EnvKeyProvider({ keyHex: TEST_KEY });
  const { store, pdfBytes } = seedLegacyVault(dir);

  const missionStores = {
    goals: [{ itemId: 'goal-1', etag: 'e1', payload: { id: 'goal-1', title: 'Ship Stage 2 Core', status: 'active' } }],
    risks: [{ itemId: 'risk-1', etag: 'e2', payload: { id: 'risk-1', title: 'Stale Handle Risk', level: 'medium' } }],
  };

  try {
    // 1. Dry-run is deterministic and does not mutate the vault.
    const dryA = await migrateLegacyVault({
      vaultRoot: dir,
      keyProvider,
      keyRing: store.keyRing,
      includePrivate: true,
      missionStores,
      dryRun: true,
    });
    const dryB = await migrateLegacyVault({
      vaultRoot: dir,
      keyProvider,
      keyRing: store.keyRing,
      includePrivate: true,
      missionStores,
      dryRun: true,
    });
    assert.equal(dryA.tiers[0].bundleSha256, dryB.tiers[0].bundleSha256);
    assert.equal(dryA.tiers[1].bundleSha256, dryB.tiers[1].bundleSha256);
    assert.equal(fs.existsSync(path.join(dir, 'research.sqlite')), false);
    assert.equal(fs.existsSync(path.join(dir, 'private.sqlite')), false);

    // 2. Live cutover archives legacy JSON folders and writes verified encrypted SQLite3MC DBs.
    const cut = await migrateLegacyVault({
      vaultRoot: dir,
      keyProvider,
      keyRing: store.keyRing,
      includePrivate: true,
      missionStores,
      dryRun: false,
    });
    assert.ok(cut.rollbackArchive);
    assert.equal(fs.existsSync(path.join(dir, 'research.sqlite')), true);
    assert.equal(fs.existsSync(path.join(dir, 'private.sqlite')), true);
    assert.equal(fs.existsSync(path.join(dir, 'research', 'items')), false);
    assert.equal(fs.existsSync(path.join(cut.rollbackArchive, 'research', 'items')), true);

    const rDb = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
    try {
      const check = verifyMigratedDb(rDb);
      assert.equal(check.counts.nodes, 5); // topic-alpha, note-1, note-2, goal-1, risk-1
      assert.equal(check.counts.edges, 1);
      assert.equal(check.counts.placements, 1);
      assert.equal(check.counts.spans, 1);
      assert.equal(check.counts.blobs, 1);
      assert.equal(check.counts.node_blobs, 1);
      assert.equal(check.counts.node_goals, 2);
      const blobRow = rDb.db.prepare('SELECT * FROM blobs').get();
      const blobStore = new ResearchBlobStore(path.join(dir, 'blobs'));
      assert.deepEqual(blobStore.get(blobRow.sha256, { ext: 'bin' }), pdfBytes);
    } finally {
      rDb.close();
    }

    const pDb = openPrivateDb({
      dbPath: path.join(dir, 'private.sqlite'),
      keyRing: store.keyRing,
      ownerRole: 'server',
    });
    try {
      const pCheck = verifyMigratedDb(pDb);
      assert.equal(pCheck.counts.nodes, 2);
      assert.equal(pCheck.counts.node_goals, 1);
      assert.ok(
        new PrivateBlobStore(path.join(dir, 'blobs'), {
          blobKey: pDb.subkeys.blobKey,
          blobIdKey: pDb.subkeys.blobIdKey,
        }),
      );
    } finally {
      pDb.close();
    }

    // 3. Rollback restores legacy JSON folders and stashes SQLite files without deletion.
    const rb = rollbackLegacyMigration({ vaultRoot: dir });
    assert.equal(rb.rolledBack, true);
    assert.equal(fs.existsSync(path.join(dir, 'research', 'items', 'note-1.json')), true);
    assert.equal(fs.existsSync(path.join(dir, 'private', 'items', 'priv-note-1.sealed.json')), true);
    assert.equal(fs.existsSync(path.join(dir, 'research.sqlite')), false);
    assert.equal(fs.existsSync(path.join(cut.rollbackArchive, 'rolled-back-db', 'research.sqlite')), true);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('legacy-migrate CLI supports --dry-run, cutover, --verify, and --rollback with aggregate SCRIPT REPORT', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-leg-cli-'));
  const { store } = seedLegacyVault(dir);
  store.close();
  const env = { ...process.env, THOUGHTKNOT_RESEARCH_KEY: TEST_KEY };

  try {
    const dryOut = execFileSync(process.execPath, [MIGRATE_CLI, '--vault', dir, '--dry-run'], {
      encoding: 'utf8',
      env,
    });
    assert.match(dryOut, /=== SCRIPT REPORT ===/);
    assert.match(dryOut, /Status: OK \(exit 0\)/);
    assert.equal(dryOut.includes('Quantum Lattice Findings'), false);

    const cutOut = execFileSync(process.execPath, [MIGRATE_CLI, '--vault', dir], { encoding: 'utf8', env });
    assert.match(cutOut, /Cutover passed:/);

    const verOut = execFileSync(process.execPath, [MIGRATE_CLI, '--vault', dir, '--verify'], { encoding: 'utf8', env });
    assert.match(verOut, /Verified research\.sqlite:/);

    const rbOut = execFileSync(process.execPath, [MIGRATE_CLI, '--vault', dir, '--rollback'], {
      encoding: 'utf8',
      env,
    });
    assert.match(rbOut, /Rolled back archive/);
    assert.equal(fs.existsSync(path.join(dir, 'research', 'items', 'note-1.json')), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
