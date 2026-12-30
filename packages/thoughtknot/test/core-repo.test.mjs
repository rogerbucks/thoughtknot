// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CoreRepository, computeConfirmDigest, validateDeclarativeQuery } from '../src/core-repo.mjs';
import { replayRevisions } from '../src/core-revisions.mjs';
import { PrivateKeyRing, createResearchKeyProvider } from '../src/key-ring.mjs';
import { openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';

const T0 = '2026-12-29T10:00:00.000Z';
const T1 = '2026-12-29T10:01:00.000Z';
const T2 = '2026-12-29T10:02:00.000Z';
const T3 = '2026-12-29T12:00:00.000Z';

function makeResearchRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-repo-t2-'));
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const studioDb = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider: provider });
  return { dir, studioDb, repo: new CoreRepository(studioDb) };
}

test('CoreRepository enforces actor_kind write gates, confirm_digest, soft-cascade, and lens-holds-data', () => {
  const { dir, studioDb, repo } = makeResearchRepo();
  try {
    // AI cannot create official records or set source_query or default view_overrides.
    assert.throws(
      () =>
        repo.createNode(
          { id: 'n-ai-off', role: 'element', kind: 'note', title: 'Bad', topic: 'ops', trust_status: 'official' },
          { actorKind: 'ai', now: T0 },
        ),
      /Privileged write requires actor_kind "human"/,
    );
    assert.throws(
      () =>
        repo.createNode(
          {
            id: 'n-ai-lens',
            role: 'lens',
            kind: 'query',
            title: 'AI Lens',
            topic: 'ops',
            source_query: 'topic=ops limit=10',
            query_grammar: 'kv_v1',
          },
          { actorKind: 'ai', now: T0 },
        ),
      /Privileged write requires actor_kind "human"/,
    );

    // Lens must not hold inline content_json data.
    assert.throws(
      () =>
        repo.createNode(
          {
            id: 'n-bad-lens',
            role: 'lens',
            kind: 'query',
            title: 'Bad Lens',
            topic: 'ops',
            content_json: { body: 'illegal data' },
          },
          { actorKind: 'human', now: T0 },
        ),
      /must not hold inline content_json/,
    );

    const container = repo.createNode(
      { id: 'c-1', role: 'container', kind: 'map', title: 'Root Map', topic: 'energy', persistence: 'ephemeral' },
      { actorKind: 'human', now: T0 },
    );
    const note = repo.createNode(
      { id: 'n-1', role: 'element', kind: 'note', title: 'Draft Note', topic: 'energy', content_json: { body: 'v1' } },
      { actorKind: 'ai', now: T0 },
    );

    // AI cannot promote ephemeral -> saved or change trust_status.
    assert.throws(
      () => repo.updateNode(container.id, container.rev, { persistence: 'saved' }, { actorKind: 'ai', now: T1 }),
      /Privileged write requires actor_kind "human"/,
    );
    assert.throws(
      () => repo.updateNode(note.id, note.rev, { trust_status: 'my link' }, { actorKind: 'ai', now: T1 }),
      /Privileged write requires actor_kind "human"/,
    );

    // Human official promotion fails without matching 64-hex confirm_digest, succeeds with exact digest.
    assert.throws(
      () =>
        repo.updateNode(
          note.id,
          note.rev,
          { trust_status: 'official' },
          { actorKind: 'human', now: T1, confirmDigest: '0'.repeat(64) },
        ),
      /confirm_digest/,
    );
    const digest = computeConfirmDigest(note);
    const official = repo.updateNode(
      note.id,
      note.rev,
      { trust_status: 'official' },
      { actorKind: 'human', now: T1, confirmDigest: digest },
    );
    assert.equal(official.trust_status, 'official');
    assert.equal(official.verified_at, T1);

    // AI cannot create default view_override; human can.
    assert.throws(
      () =>
        repo.createViewOverride(
          { target_container_id: container.id, owner_id: 'default', layout_mode: 'grid' },
          { actorKind: 'ai', now: T1 },
        ),
      /Privileged write requires actor_kind "human"/,
    );
    repo.createViewOverride(
      { target_container_id: container.id, owner_id: 'default', layout_mode: 'grid' },
      { actorKind: 'human', now: T1 },
    );

    // Attach dependent records and verify app-controlled soft-cascade.
    repo.createPlacement({ id: 'p-1', parent_id: container.id, child_id: note.id, x: 10, y: 20 }, { now: T1 });
    repo.createEdge({ id: 'e-1', from_id: note.id, to_id: container.id, kind: 'cites' }, { now: T1 });
    repo.createSpan(
      { span_id: 's-1', node_id: note.id, span_type: 'media_time', locator_json: { start_ms: 0, end_ms: 5000 } },
      { now: T1 },
    );
    repo.createInkStrokes(
      [
        {
          stroke_id: 'st-1',
          ink_node_id: note.id,
          seq: 1,
          min_x: 0,
          min_y: 0,
          max_x: 1,
          max_y: 1,
          path_json: [
            [0, 0],
            [1, 1],
          ],
          color: '#000',
        },
      ],
      { now: T1 },
    );
    const track = repo.createTimelineTrack(
      { id: 'tr-1', container_id: container.id, name: 'Walkthrough' },
      { now: T1 },
    );
    repo.createTimelineCue(
      { id: 'cue-1', track_id: track.id, target_node_id: note.id, target_span_id: 's-1', at_ms: 100 },
      { now: T1 },
    );
    repo.registerBlob(
      { blobId: 'a'.repeat(64), sha256: 'a'.repeat(64), byteSize: 12, mime: 'text/plain' },
      { now: T1 },
    );
    repo.attachBlobToNode(note.id, 'a'.repeat(64), { now: T1 });
    assert.deepEqual(repo.setNodeGoals(note.id, ['g-1', 'g-2'], { now: T1 }), ['g-1', 'g-2']);

    const del = repo.softDeleteNode(note.id, { now: T2 });
    assert.equal(del.cascaded.edges, 1);
    assert.equal(del.cascaded.placements, 1);
    assert.equal(del.cascaded.spans, 1);
    assert.equal(del.cascaded.ink_strokes, 1);
    assert.equal(repo.getNode(note.id), null);
    assert.ok(repo.getNode(note.id, { includeDeleted: true }).deleted_at === T2);
  } finally {
    studioDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Declarative query validator bans raw SQL, enforces allowlist/LIMIT/privacy_tier, and hybrid datasets ban AI DDL', () => {
  const { dir, studioDb, repo } = makeResearchRepo();
  try {
    repo.createNode({ id: 'n-sol', role: 'element', kind: 'note', title: 'Solar Array', topic: 'energy' }, { now: T0 });
    repo.createNode(
      { id: 'n-alt', role: 'element', kind: 'altitude_band', title: 'Strategy', topic: 'energy' },
      { now: T0 },
    );

    // Raw SQL banned in both kv_v1 and guard_v1.
    assert.throws(
      () => validateDeclarativeQuery('topic=energy; DROP TABLE nodes', 'kv_v1', { privacyTier: 'tier2_research' }),
      /Raw SQL is banned/,
    );
    assert.throws(
      () => validateDeclarativeQuery('SELECT * FROM nodes LIMIT 5', 'kv_v1', { privacyTier: 'tier2_research' }),
      /Raw SQL is banned/,
    );
    assert.throws(
      () =>
        validateDeclarativeQuery({ where: [{ field: 'secret_col', op: '=', value: 'x' }], limit: 5 }, 'guard_v1', {
          privacyTier: 'tier2_research',
        }),
      /not in the declarative query allowlist/,
    );
    assert.throws(
      () =>
        validateDeclarativeQuery({ where: [{ field: 'topic', op: '=', value: 'energy' }] }, 'guard_v1', {
          privacyTier: 'tier2_research',
        }),
      /requires an integer limit/,
    );

    // Generic query excludes altitude_band automatically.
    const kvRes = repo.queryNodes('topic=energy limit=10', 'kv_v1');
    assert.deepEqual(
      kvRes.map((r) => r.id),
      ['n-sol'],
    );
    const guardRes = repo.queryNodes(
      { where: [{ field: 'title', op: 'contains', value: 'Solar' }], limit: 10 },
      'guard_v1',
    );
    assert.deepEqual(
      guardRes.map((r) => r.id),
      ['n-sol'],
    );

    // Hybrid datasets: AI DDL banned, synthetic c_1..c_n columns, 1 batch revision row.
    const dsNode = repo.createNode(
      { id: 'ds-node-1', role: 'container', kind: 'table', title: 'Bank CSV', topic: 'finance' },
      { now: T0 },
    );
    assert.throws(
      () =>
        repo.createDataset(
          { datasetId: dsNode.id, tableName: 'ds_bank_2026', columns: ['Date', 'Amount'] },
          { actorKind: 'ai', now: T0 },
        ),
      /Privileged write requires actor_kind "human"/,
    );
    assert.throws(
      () =>
        repo.createDataset(
          { datasetId: dsNode.id, tableName: 'bad_name', columns: ['Date'] },
          { actorKind: 'human', now: T0 },
        ),
      /Invalid dataset table_name/,
    );
    const ds = repo.createDataset(
      {
        datasetId: dsNode.id,
        tableName: 'ds_bank_2026',
        columns: [
          { header: 'Post Date', type: 'TEXT' },
          { header: 'Amount ($)', type: 'REAL' },
        ],
      },
      { actorKind: 'human', now: T0 },
    );
    assert.deepEqual(
      ds.columns.map((c) => c.col),
      ['c_1', 'c_2'],
    );

    const batch = repo.insertDatasetRows(
      {
        datasetId: dsNode.id,
        rows: [
          { 'Post Date': '2026-12-01', 'Amount ($)': -42.5 },
          { 'Post Date': '2026-12-02', 'Amount ($)': 1200.0 },
        ],
      },
      { actorKind: 'importer', now: T1 },
    );
    assert.equal(batch.inserted, 2);
    assert.deepEqual(batch.rowIds, [1, 2]);
    const queried = repo.queryDatasetRows({ datasetId: dsNode.id, limit: 10 });
    assert.equal(queried.rows.length, 2);
    assert.equal(queried.rows[0].c_2, -42.5);
    const batchRevs = repo.listRevisions({ tableName: 'ds_bank_2026', recordId: dsNode.id });
    assert.equal(batchRevs.length, 1);
    assert.equal(batchRevs[0].op, 'batch');
  } finally {
    studioDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Revisions support reversible diffs, compaction preserving pinned_reason, and true Tier 1 purge', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-repo-t1-'));
  const keyRing = new PrivateKeyRing(dir);
  keyRing.init('Correct-Horse-Battery-Staple-99');
  const studioDb = openPrivateDb({ dbPath: path.join(dir, 'private.sqlite'), keyRing, ownerRole: 'server' });
  const repo = new CoreRepository(studioDb);

  try {
    let n = repo.createNode(
      {
        id: 'priv-1',
        role: 'element',
        kind: 'note',
        title: 'Secret v1',
        topic: 'health',
        content_json: { body: 'sensitive-token-xyz' },
      },
      { actorKind: 'human', now: T0 },
    );
    const initial = { ...n };
    n = repo.updateNode(n.id, n.rev, { title: 'Secret v2' }, { actorKind: 'human', now: T1 });
    n = repo.updateNode(n.id, n.rev, { title: 'Secret v3' }, { actorKind: 'human', now: T2 });
    const officialDigest = computeConfirmDigest(n);
    n = repo.updateNode(
      n.id,
      n.rev,
      { trust_status: 'official' },
      { actorKind: 'human', now: T2, confirmDigest: officialDigest },
    );

    const revsBefore = repo.listRevisions({ tableName: 'nodes', recordId: n.id });
    const diffRevs = revsBefore.filter((r) => r.op === 'update');
    assert.equal(replayRevisions(initial, diffRevs).title, 'Secret v3');
    assert.equal(replayRevisions(n, diffRevs, { reverse: true }).title, 'Secret v1');

    // Compaction folds T1+T2 unpinned micro-edits while permanently preserving pinned_reason='official'.
    const compact = repo.compactRevisions({ olderThanIso: T3, keepNewest: 0 });
    assert.equal(compact.compactedGroups, 1);
    assert.equal(compact.deletedRows, 1);
    assert.equal(compact.preservedPinned, 1);
    const revsAfter = repo.listRevisions({ tableName: 'nodes', recordId: n.id });
    assert.ok(revsAfter.some((r) => r.pinned_reason === 'official'));

    // Add a soft-deleted ink stroke to ensure Tier 1 purge scrubs it too.
    repo.createInkStrokes(
      [
        {
          stroke_id: 'priv-st-1',
          ink_node_id: n.id,
          seq: 1,
          min_x: 0,
          min_y: 0,
          max_x: 1,
          max_y: 1,
          path_json: [[0, 0]],
          color: '#f00',
        },
      ],
      { actorKind: 'human', now: T2 },
    );
    studioDb.db.prepare('UPDATE ink_strokes SET deleted_at = ? WHERE stroke_id = ?').run(T2, 'priv-st-1');

    // AI cannot purge; human true purge removes prior revisions, node, FTS5 match, and writes content-free tombstone.
    assert.throws(
      () => repo.purgeRecord({ tableName: 'nodes', recordId: n.id, actorKind: 'ai', now: T3 }),
      /Privileged write/,
    );
    const purged = repo.purgeRecord({ tableName: 'nodes', recordId: n.id, actorKind: 'human', now: T3 });
    assert.equal(purged.purged, true);
    assert.equal(repo.getNode(n.id, { includeDeleted: true }), null);
    assert.equal(
      studioDb.db.prepare("SELECT count(*) AS n FROM nodes_fts WHERE nodes_fts MATCH 'sensitive'").get().n,
      0,
    );
    assert.equal(
      studioDb.db.prepare('SELECT count(*) AS n FROM ink_strokes WHERE stroke_id = ?').get('priv-st-1').n,
      0,
    );
    const finalRevs = repo.listRevisions({ tableName: 'nodes', recordId: n.id });
    assert.equal(finalRevs.length, 1);
    assert.equal(finalRevs[0].op, 'purge');
    assert.equal(finalRevs[0].diff_json, '{"purged":true}');
  } finally {
    studioDb.close();
    keyRing.lock();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
