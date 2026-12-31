// proves: storage_contract
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PrivateBlobStore, ResearchBlobStore } from '../src/blob-store.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { rehearseDbFile } from '../src/db-rehearsal.mjs';
import { closeEphemeralSurface, sweepEphemeralSurfaces } from '../src/ephemeral-surfaces.mjs';
import { sha256Canonical } from '../src/core-repo-helpers.mjs';
import { exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { PrivateKeyRing, createResearchKeyProvider } from '../src/key-ring.mjs';
import { openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';

const DAY0 = '2026-12-01T00:00:00.000Z';
const DAY31 = '2027-01-02T00:00:00.000Z';

test('Ephemeral Surface 3-tier protection runs fixed-point BFS Strong promotion, Medium pause, and Weak 30d prune', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-ephem-'));
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const studioDb = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider: provider });
  const repo = new CoreRepository(studioDb);

  try {
    const savedRoot = repo.createNode(
      { id: 'saved-root', role: 'container', kind: 'map', title: 'Saved Root', topic: 't', persistence: 'saved' },
      { actorKind: 'human', now: DAY0 },
    );
    const savedEl = repo.createNode(
      { id: 'saved-el', role: 'element', kind: 'note', title: 'Saved Note', topic: 't', persistence: 'saved' },
      { actorKind: 'human', now: DAY0 },
    );
    const aiSaved = repo.createNode(
      { id: 'ai-draft', role: 'container', kind: 'map', title: 'AI Draft', topic: 't', persistence: 'saved' },
      { actorKind: 'ai', now: DAY0 },
    );

    // Chain for fixed-point BFS: savedRoot -> ephemA -> ephemB (both must promote to saved).
    const ephemA = repo.createNode(
      { id: 'ephem-a', role: 'container', kind: 'map', title: 'A', topic: 't', persistence: 'ephemeral' },
      { actorKind: 'human', now: DAY0 },
    );
    const ephemB = repo.createNode(
      { id: 'ephem-b', role: 'container', kind: 'map', title: 'B', topic: 't', persistence: 'ephemeral' },
      { actorKind: 'human', now: DAY0 },
    );
    repo.createPlacement({ parent_id: savedRoot.id, child_id: ephemA.id }, { actorKind: 'human', now: DAY0 });
    repo.createPlacement({ parent_id: ephemA.id, child_id: ephemB.id }, { actorKind: 'human', now: DAY0 });

    // Medium: linked through a Saved human edge -> paused_linked (expiry paused).
    const ephemMed = repo.createNode(
      { id: 'ephem-med', role: 'container', kind: 'map', title: 'Med', topic: 't', persistence: 'ephemeral' },
      { actorKind: 'human', now: DAY0 },
    );
    repo.createEdge({ from_id: savedEl.id, to_id: ephemMed.id, kind: 'links_to' }, { actorKind: 'human', now: DAY0 });
    closeEphemeralSurface(studioDb, { id: ephemMed.id, now: DAY0 });

    // Weak/None: merely displays a Saved Element AND linked by an AI draft -> prunes after 30d TTL!
    const ephemWeak = repo.createNode(
      { id: 'ephem-weak', role: 'container', kind: 'map', title: 'Weak', topic: 't', persistence: 'ephemeral' },
      { actorKind: 'human', now: DAY0 },
    );
    repo.createPlacement({ parent_id: ephemWeak.id, child_id: savedEl.id }, { actorKind: 'human', now: DAY0 });
    repo.createPlacement({ parent_id: aiSaved.id, child_id: ephemWeak.id }, { actorKind: 'ai', now: DAY0 });
    closeEphemeralSurface(studioDb, { id: ephemWeak.id, now: DAY0 });

    const res = sweepEphemeralSurfaces(studioDb, { now: DAY31 });
    assert.deepEqual(res.promotedNodes.map((p) => p.id).sort(), ['ephem-a', 'ephem-b']);
    assert.deepEqual(
      res.pausedNodes.map((p) => p.id),
      ['ephem-med'],
    );
    assert.deepEqual(res.prunedNodes, ['ephem-weak']);

    assert.equal(repo.getNode('ephem-a').persistence, 'saved');
    assert.equal(repo.getNode('ephem-b').persistence, 'saved');
    assert.equal(repo.getNode('ephem-med').bin_state, 'paused_linked');
    assert.equal(repo.getNode('ephem-med').expires_at, null);
    assert.equal(repo.getNode('ephem-weak'), null);
    assert.equal(repo.getNode('ephem-weak', { includeDeleted: true }).deleted_at, DAY31);

    // The history holds everything the sweep did, with what was there before.
    const last = (id) =>
      studioDb.db.prepare('SELECT * FROM revisions WHERE record_id = ? ORDER BY rev_id DESC LIMIT 1').get(id);
    const paused = last('ephem-med');
    assert.deepEqual([paused.actor_kind, paused.record_rev], ['system', repo.getNode('ephem-med').rev]);
    assert.deepEqual(
      JSON.parse(paused.diff_json).map((d) => [d.path, d.after]),
      [
        ['/bin_state', 'paused_linked'],
        ['/expires_at', null],
      ],
    );
    const view = { target_container_id: 'saved-root', persistence: 'ephemeral' };
    const old = repo.createViewOverride({ ...view, id: 'view-old', owner_id: 'one' }, { now: DAY0 });
    closeEphemeralSurface(studioDb, { table: 'view_overrides', id: old.id, now: DAY0 });
    const pinned = { ...view, id: 'view-pinned', owner_id: 'two', deltas_json: { pinned: true } };
    repo.createViewOverride(pinned, { now: DAY0 });
    const again = sweepEphemeralSurfaces(studioDb, { now: DAY31 });
    assert.deepEqual(
      [again.prunedOverrides, again.promotedOverrides.map((o) => o.id)],
      [['view-old'], ['view-pinned']],
    );
    assert.deepEqual([last('view-old').op, last('view-pinned').op], ['delete', 'update']);
  } finally {
    studioDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Canonical Interchange Bundle achieves dbA -> bundle -> dbB exact hash parity with datasets and blobs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-exit-hatch-'));
  const keyHex = crypto.randomBytes(32).toString('hex');
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex });
  const dbA = openResearchDb({ dbPath: path.join(dir, 'a.sqlite'), keyProvider: provider });
  const dbB = openResearchDb({ dbPath: path.join(dir, 'b.sqlite'), keyProvider: provider });
  const blobsA = new ResearchBlobStore(path.join(dir, 'blobs-a'));
  const blobsB = new ResearchBlobStore(path.join(dir, 'blobs-b'));

  try {
    const repoA = new CoreRepository(dbA);
    const root = repoA.createNode(
      { id: 'n-root', role: 'container', kind: 'map', title: 'Atlas', topic: 'geo' },
      { now: DAY0 },
    );
    const leaf = repoA.createNode(
      { id: 'n-leaf', role: 'element', kind: 'note', title: 'Island', topic: 'geo', content_json: { z: 1, a: 2 } },
      { now: DAY0 },
    );
    repoA.createPlacement({ id: 'pl-1', parent_id: root.id, child_id: leaf.id, x: 5, y: 15 }, { now: DAY0 });
    repoA.createEdge({ id: 'ed-1', from_id: leaf.id, to_id: root.id, kind: 'cites' }, { now: DAY0 });
    const blobMeta = blobsA.put(Buffer.from('hello canonical blob'), { mime: 'text/plain', ext: 'txt' });
    repoA.registerBlob(blobMeta, { now: DAY0 });
    repoA.attachBlobToNode(leaf.id, blobMeta.blobId, { now: DAY0 });
    repoA.createSnapshot(
      { id: 'snap-1', rootNodeId: root.id, payload: { b: 2, a: 1 }, blobIds: [blobMeta.blobId] },
      { now: DAY0 },
    );
    repoA.createDataset(
      {
        datasetId: root.id,
        tableName: 'ds_geo_points',
        columns: [
          { header: 'Place', type: 'TEXT' },
          { header: 'Elev', type: 'INTEGER' },
        ],
      },
      { now: DAY0 },
    );
    repoA.insertDatasetRows({ datasetId: root.id, rows: [{ Place: 'Peak, "North"', Elev: 1420 }] }, { now: DAY0 });

    const bundleADir = path.join(dir, 'bundle-a');
    const bundleBDir = path.join(dir, 'bundle-b');
    const manifestA = exportCanonicalBundle(dbA, bundleADir, { blobStore: blobsA });

    importCanonicalBundle(bundleADir, dbB, { blobStore: blobsB });
    const manifestB = exportCanonicalBundle(dbB, bundleBDir, { blobStore: blobsB });

    assert.equal(manifestA.bundle_sha256, manifestB.bundle_sha256);
    assert.deepEqual(manifestA.table_hashes, manifestB.table_hashes);
    assert.deepEqual(manifestA.dataset_hashes, manifestB.dataset_hashes);
    assert.deepEqual(manifestA.blob_hashes, manifestB.blob_hashes);

    // Verify FTS5 works on dbB after import and dataset rows survived intact.
    assert.equal(dbB.db.prepare("SELECT count(*) AS n FROM nodes_fts WHERE nodes_fts MATCH 'Island'").get().n, 1);
    assert.equal(dbB.db.prepare('SELECT c_1, c_2 FROM ds_geo_points WHERE row_id = 1').get().c_1, 'Peak, "North"');

    // A bundle from before the list of fields has no file for it.
    const at = path.join(bundleBDir, 'manifest.json');
    const { bundle_sha256: _sum, ...older } = JSON.parse(fs.readFileSync(at, 'utf8'));
    older.schema_version = '6';
    delete older.table_hashes.fields;
    delete older.row_counts.fields;
    fs.rmSync(path.join(bundleBDir, 'tables', 'fields.jsonl'));
    fs.writeFileSync(at, JSON.stringify({ ...older, bundle_sha256: sha256Canonical(older) }));
    importCanonicalBundle(bundleBDir, dbB, { blobStore: blobsB });
    assert.equal(dbB.db.prepare('SELECT count(*) AS n FROM nodes').get().n, 2);

    // A column name becomes part of a statement, so an unknown one is refused, also when the sums are right.
    const refused = (table, change, message) => {
      const bad = path.join(dir, `bundle-bad-${table}`);
      fs.cpSync(bundleADir, bad, { recursive: true });
      const file = path.join(bad, 'tables', `${table}.jsonl`);
      const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
      fs.writeFileSync(file, `${rows.map((row) => JSON.stringify(change(row))).join('\n')}\n`);
      const { bundle_sha256: _old, ...sums } = JSON.parse(fs.readFileSync(path.join(bad, 'manifest.json'), 'utf8'));
      sums.table_hashes[table] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      const signed = { ...sums, bundle_sha256: sha256Canonical(sums) };
      fs.writeFileSync(path.join(bad, 'manifest.json'), JSON.stringify(signed));
      assert.throws(() => importCanonicalBundle(bad, dbB, { blobStore: blobsB }), message);
      assert.equal(dbB.db.prepare('SELECT count(*) AS n FROM nodes').get().n, 2);
    };
    refused('nodes', (row) => ({ ...row, 'title) --': 1 }), /Unexpected column "title\) --"/);
    const columns = [{ col: 'c_1, c_2', header: 'Place', type: 'TEXT' }];
    refused('datasets', (row) => ({ ...row, columns_json: JSON.stringify(columns) }), /Unexpected column name/);

    // Tampered table file is rejected fail-closed.
    fs.appendFileSync(path.join(bundleADir, 'tables', 'nodes.jsonl'), '\n');
    assert.throws(() => importCanonicalBundle(bundleADir, dbB), /Hash mismatch/);
  } finally {
    dbA.close();
    dbB.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Local DB rehearsal verifies Tier 2 & Tier 1 disposable copies and skips cleanly in CI or missing vault', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-rehearse-'));
  const keyHex = crypto.randomBytes(32).toString('hex');
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex });
  const dbPath = path.join(dir, 'research.sqlite');
  const handle = openResearchDb({ dbPath, keyProvider: provider });

  try {
    const repo = new CoreRepository(handle);
    repo.createNode(
      { id: 'r-1', role: 'element', kind: 'note', title: 'Private-Safe Rehearsal', topic: 'ops' },
      { now: DAY0 },
    );
    handle.close();

    const res2 = rehearseDbFile({ dbPath, privacyTier: 'tier2_research', keyProvider: provider });
    assert.equal(res2.status, 'ok');
    assert.equal(res2.integrityOk, true);
    assert.equal(res2.fkViolations, 0);
    assert.equal(res2.ftsOk, true);
    assert.equal(res2.bundleParityOk, true);
    assert.ok(res2.totalRows > 0);

    // Tier 1 rehearsal with explicit unlocked PrivateKeyRing + zero-wipe cleanup.
    const t1Dir = path.join(dir, 'private');
    fs.mkdirSync(t1Dir, { recursive: true, mode: 0o700 });
    const keyRing = new PrivateKeyRing(t1Dir);
    keyRing.init('Correct-Horse-Battery-Staple-99');
    const t1Path = path.join(t1Dir, 'private.sqlite');
    const t1Db = openPrivateDb({ dbPath: t1Path, keyRing, ownerRole: 'server' });
    const t1Repo = new CoreRepository(t1Db);
    const t1BlobStore = new PrivateBlobStore(path.join(dir, 'blobs'), {
      blobKey: t1Db.subkeys.blobKey,
      blobIdKey: t1Db.subkeys.blobIdKey,
    });
    const t1Blob = t1BlobStore.put(Buffer.from('tier1-secret-bytes'), { mime: 'application/octet-stream' });
    t1Repo.registerBlob(t1Blob, { now: DAY0 });
    t1Db.close();

    const res1 = rehearseDbFile({ dbPath: t1Path, privacyTier: 'tier1_private', keyRing, zeroWipe: true });
    assert.equal(res1.status, 'ok');
    assert.equal(res1.bundleParityOk, true);
    keyRing.lock();

    // CLI skips cleanly in CI=true and when no local vault exists, emitting SCRIPT REPORT footer.
    const scriptPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src/db-rehearsal.mjs');
    const ciOut = execFileSync(process.execPath, [scriptPath], {
      env: { ...process.env, CI: 'true' },
      encoding: 'utf8',
    });
    assert.match(ciOut, /=== SCRIPT REPORT ===/);
    assert.match(ciOut, /Skipped local DB rehearsal in CI/);

    const missingOut = execFileSync(process.execPath, [scriptPath], {
      env: { PATH: process.env.PATH, HOME: dir, THOUGHTKNOT_VAULT_ROOT: path.join(dir, 'missing-vault') },
      encoding: 'utf8',
    });
    assert.match(missingOut, /Skipped local DB rehearsal/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
