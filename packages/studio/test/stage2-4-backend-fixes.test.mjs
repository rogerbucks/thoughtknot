// Requirements: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CoreRepository, computeConfirmDigest } from '../src/core-repo.mjs';
import { createObjectAttachedInk, validateMediaBlocks } from '../src/core-repo-multimedia-ink.mjs';
import {
  annotateResearchGrouping,
  createResearchGrouping,
  searchCoreNodes,
} from '../src/core-repo-search-groupings.mjs';
import { attachNodeTags, removeNodeTag } from '../src/core-repo-tags-focus.mjs';
import { closeEphemeralSurface, sweepEphemeralSurfaces } from '../src/ephemeral-surfaces.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';

const DAY0 = '2026-12-01T00:00:00.000Z';
const DAY1 = '2026-12-02T00:00:00.000Z';
const DAY31 = '2027-01-02T00:00:00.000Z';

function withResearchDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-s24-fixes-'));
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const studioDb = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider: provider });
  const repo = new CoreRepository(studioDb);
  try {
    return fn(studioDb, repo);
  } finally {
    studioDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('ephemeral-surfaces: AI placement in saved Research Grouping does not pause expiry', () => {
  withResearchDb((studioDb, repo) => {
    const grp = repo.createNode(
      { id: 'grp-saved', role: 'container', kind: 'grouping', title: 'Saved Set', topic: 't', persistence: 'saved' },
      { actorKind: 'human', now: DAY0 },
    );
    const ephemAiPlaced = repo.createNode(
      { id: 'ephem-ai-grp', role: 'container', kind: 'map', title: 'AI Placed', topic: 't', persistence: 'ephemeral' },
      { actorKind: 'human', now: DAY0 },
    );
    const ephemHumanPlaced = repo.createNode(
      {
        id: 'ephem-human-grp',
        role: 'container',
        kind: 'map',
        title: 'Human Placed',
        topic: 't',
        persistence: 'ephemeral',
      },
      { actorKind: 'human', now: DAY0 },
    );

    repo.createPlacement({ parent_id: grp.id, child_id: ephemAiPlaced.id }, { actorKind: 'ai', now: DAY0 });
    repo.createPlacement({ parent_id: grp.id, child_id: ephemHumanPlaced.id }, { actorKind: 'human', now: DAY0 });
    closeEphemeralSurface(studioDb, { id: ephemAiPlaced.id, now: DAY0 });
    closeEphemeralSurface(studioDb, { id: ephemHumanPlaced.id, now: DAY0 });

    const res = sweepEphemeralSurfaces(studioDb, { now: DAY31 });
    assert.deepEqual(res.prunedNodes, ['ephem-ai-grp']);
    assert.deepEqual(
      res.pausedNodes.map((n) => n.id),
      ['ephem-human-grp'],
    );
    assert.equal(repo.getNode('ephem-ai-grp'), null);
    assert.equal(repo.getNode('ephem-human-grp').bin_state, 'paused_linked');
    assert.equal(repo.getNode('ephem-human-grp').expires_at, null);
  });
});

test('core-repo-multimedia-ink: createObjectAttachedInk rolls back atomically on stroke failures', () => {
  withResearchDb((studioDb, repo) => {
    repo.createNode({ id: 'target-note', role: 'element', kind: 'note', title: 'Target', topic: 'ui' }, { now: DAY0 });

    const seqBefore = studioDb.changeSeq();
    const nodesBefore = studioDb.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n;
    const edgesBefore = studioDb.db.prepare('SELECT COUNT(*) AS n FROM edges').get().n;
    const revsBefore = studioDb.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n;

    // Real SQLite CHECK constraint failure on ink_strokes.coord_unit
    assert.throws(() => {
      createObjectAttachedInk(
        studioDb,
        repo,
        {
          target_id: 'target-note',
          strokes: [
            {
              coord_unit: 'invalid_unit',
              path_json: [
                [0.1, 0.2],
                [0.3, 0.4],
              ],
            },
          ],
        },
        { now: DAY0 },
      );
    });

    assert.equal(studioDb.changeSeq(), seqBefore);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n, nodesBefore);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM edges').get().n, edgesBefore);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n, revsBefore);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM ink_strokes').get().n, 0);

    // Override failure inside repo.createInkStrokes must also roll back node and edge
    const failingRepo = Object.create(repo);
    failingRepo.createInkStrokes = () => {
      throw new Error('simulated stroke write failure');
    };
    assert.throws(
      () => {
        createObjectAttachedInk(
          studioDb,
          failingRepo,
          {
            target_id: 'target-note',
            strokes: [
              {
                path_json: [
                  [0.1, 0.1],
                  [0.5, 0.5],
                ],
              },
            ],
          },
          { now: DAY0 },
        );
      },
      { message: /simulated stroke write failure/ },
    );

    assert.equal(studioDb.changeSeq(), seqBefore);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n, nodesBefore);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM edges').get().n, edgesBefore);

    // Happy path commits node + edge + strokes in ONE change_seq bump and shared tx_id
    const ok = createObjectAttachedInk(
      studioDb,
      repo,
      {
        target_id: 'target-note',
        strokes: [
          {
            path_json: [
              [0.1, 0.2],
              [0.9, 0.8],
            ],
          },
        ],
      },
      { now: DAY0 },
    );
    assert.equal(studioDb.changeSeq(), seqBefore + 1);
    assert.equal(ok.stroke_ids.length, 1);
    const txIds = studioDb.db
      .prepare('SELECT DISTINCT tx_id FROM revisions WHERE rev_id > ?')
      .all(revsBefore)
      .map((r) => r.tx_id);
    assert.equal(txIds.length, 1);
  });
});

test('core-repo-multimedia-ink: validateMediaBlocks blocks private paths across fields and encodings', () => {
  const blockedBlocks = [
    { type: 'image', src: '/private/passport.png' },
    { type: 'image', src: '/PRIVATE/passport.png' },
    { type: 'image', url: 'https://localhost/PrIvAtE/id.pdf' },
    { type: 'file', path: '/vault/private/notes.txt' },
    { type: 'file', href: 'file:///vault/private/keys.json' },
    { type: 'image', src: '/%2fprivate%2fdoc.png' },
    { type: 'image', url: '%252fprivate%252fsecret.png' },
    { type: 'file', path: '%25252fPRIVATE%25252fdeep.pdf' },
    { type: 'file', href: 'C:\\vault\\private\\bank.csv' },
    { type: 'file', path: 'foo%5cPRIVATE%5cfile.pdf' },
    { type: 'image', src: '..%2fprivate%2fbroken%zz.png' },
    { type: 'image', src: '/blobs/ok.png', privacy_tier: 'tier1_private' },
  ];

  for (const block of blockedBlocks) {
    assert.throws(
      () => validateMediaBlocks([block], { privacyTier: 'tier2_research' }),
      (err) => err.code === 'forbidden',
      `Expected block to be refused in tier2_research: ${JSON.stringify(block)}`,
    );
  }

  // Allowed in tier1_private
  const tier1Ok = validateMediaBlocks([{ type: 'image', src: '/private/passport.png' }], {
    privacyTier: 'tier1_private',
  });
  assert.equal(tier1Ok.length, 1);

  // Legitimate tier2 paths with "private" as substring or malformed non-private escape must not throw
  const allowedBlocks = [
    { type: 'image', src: '/blobs/private-notes.png' },
    { type: 'file', url: 'https://example.com/myprivate/guide.pdf' },
    { type: 'file', path: '/blobs/file%zz.png' },
    { type: 'file', href: '/blobs/screenshot-1.png' },
  ];
  const tier2Ok = validateMediaBlocks(allowedBlocks, { privacyTier: 'tier2_research' });
  assert.equal(tier2Ok.length, allowedBlocks.length);
});

test('core-repo-search-groupings: SQL filters apply before LIMIT 2000 and annotate validates target_node_id', () => {
  withResearchDb((studioDb, repo) => {
    const oldTime = '2026-01-01T00:00:00.000Z';
    const newTime = '2026-12-10T00:00:00.000Z';

    const oldRow = {
      id: 'old-needle',
      role: 'container',
      kind: 'decision',
      title: 'Ancient Needle Decision',
      topic: 'needle-topic',
      context_id: 'ctx-old',
      privacy_tier: 'tier2_research',
      lifecycle_status: 'seed',
      trust_status: 'official',
      verified_at: oldTime,
      content_json: '{}',
      properties_json: '{}',
      rev: 1,
    };
    const digest = computeConfirmDigest(oldRow);
    repo.createNode(
      {
        id: oldRow.id,
        role: oldRow.role,
        kind: oldRow.kind,
        title: oldRow.title,
        topic: oldRow.topic,
        context_id: oldRow.context_id,
        lifecycle_status: oldRow.lifecycle_status,
        trust_status: oldRow.trust_status,
        verified_at: oldTime,
      },
      { actorKind: 'human', confirmDigest: digest, now: oldTime },
    );

    const oldText = repo.createNode(
      { id: 'old-text', role: 'element', kind: 'text', title: 'Old Text Note', topic: 'other' },
      { now: oldTime },
    );

    const grp = createResearchGrouping(
      studioDb,
      repo,
      { id: 'grp-old', title: 'Old Grouping', member_ids: ['old-needle'] },
      { now: oldTime },
    ).grouping;

    // Insert 2,050 newer noise rows in a single transaction for speed.
    studioDb.writeImmediate((db) => {
      const stmt = db.prepare(
        `INSERT INTO nodes (
          id, role, kind, title, topic, context_id, privacy_tier, lifecycle_status,
          trust_status, persistence, bin_state, created_by_kind, updated_by_kind, rev, created_at, updated_at
        ) VALUES (?, 'element', 'note', ?, 'noise', 'ctx-noise', 'tier2_research', 'archived', 'not checked', 'saved', 'open', 'human', 'human', 1, ?, ?)`,
      );
      for (let i = 0; i < 2050; i += 1) {
        stmt.run(`noise-${i}`, `Noise Node ${i}`, newTime, newTime);
      }
    });

    const cases = [
      { filter: { grouping_id: grp.id }, expectedId: 'old-needle' },
      { filter: { role: 'container', q: 'Ancient Needle' }, expectedId: 'old-needle' },
      { filter: { topic: 'needle-topic' }, expectedId: 'old-needle' },
      { filter: { context_id: 'ctx-old' }, expectedId: 'old-needle' },
      { filter: { trust_status: 'official' }, expectedId: 'old-needle' },
      { filter: { lifecycle_status: 'seed' }, expectedId: 'old-needle' },
      { filter: { kinds: ['decision'] }, expectedId: 'old-needle' },
      { filter: { kinds: ['note'], q: 'Old Text Note' }, expectedId: oldText.id },
    ];
    for (const { filter, expectedId } of cases) {
      const res = searchCoreNodes(studioDb, filter);
      assert.ok(
        res.results.some((r) => r.id === expectedId),
        `Expected ${expectedId} to be found with filter ${JSON.stringify(filter)}`,
      );
    }

    // Parameterized SQL safety: injection string must yield 0 rows without throwing.
    const injected = searchCoreNodes(studioDb, { topic: "' OR 1=1 --" });
    assert.equal(injected.count, 0);

    // annotateResearchGrouping validates target_node_id exists and is not deleted.
    const deleted = repo.createNode({ id: 'deleted-member', role: 'element', kind: 'note', topic: 't' }, { now: DAY0 });
    repo.softDeleteNode(deleted.id, { now: DAY1 });

    const edgesBefore = studioDb.db.prepare('SELECT COUNT(*) AS n FROM edges').get().n;
    const nodesBefore = studioDb.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n;

    for (const badTarget of ['does-not-exist', deleted.id]) {
      assert.throws(
        () => annotateResearchGrouping(studioDb, repo, grp.id, { text: 'Bad target', target_node_id: badTarget }),
        (err) => err.code === 'not_found',
      );
    }
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM edges').get().n, edgesBefore);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM nodes').get().n, nodesBefore);

    const ann = annotateResearchGrouping(
      studioDb,
      repo,
      grp.id,
      { text: 'Valid target annotation', target_node_id: 'old-needle' },
      { now: DAY1 },
    );
    assert.equal(ann.edge.to_id, 'old-needle');
    assert.equal(ann.edge.anchor_space, 'element');
  });
});

test('core-repo-tags-focus: no-op tag attach/remove skips rev bump and reads fresh row inside tx', () => {
  withResearchDb((studioDb, repo) => {
    repo.createNode({ id: 'n-tag', role: 'element', kind: 'note', title: 'Tagged', topic: 't' }, { now: DAY0 });

    // Missing or deleted nodes return not_found
    assert.throws(
      () => attachNodeTags(studioDb, 'missing-node', ['alpha'], { now: DAY0 }),
      (err) => err.code === 'not_found',
    );
    assert.throws(
      () => removeNodeTag(studioDb, 'missing-node', 'alpha', { now: DAY0 }),
      (err) => err.code === 'not_found',
    );

    // No-op remove on node with no tags key at all: rev must stay 1, no revision logged, no tags:[] churn
    const revsStart = studioDb.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n;
    const noopEmpty = removeNodeTag(studioDb, 'n-tag', 'nonexistent', { now: DAY1 });
    assert.equal(noopEmpty.node.rev, 1);
    assert.equal(noopEmpty.node.properties_json, '{}');
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n, revsStart);

    // Attach 'alpha' bumps rev to 2
    const attached = attachNodeTags(studioDb, 'n-tag', ['Alpha'], { now: DAY1 });
    assert.equal(attached.node.rev, 2);
    assert.deepEqual(attached.tags, ['alpha']);

    // Re-attaching 'alpha' is a no-op: rev stays 2 and no new revision row
    const revsAfterAttach = studioDb.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n;
    const reattach = attachNodeTags(studioDb, 'n-tag', ['alpha'], { now: DAY31 });
    assert.equal(reattach.node.rev, 2);
    assert.equal(reattach.node.updated_at, DAY1);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n, revsAfterAttach);

    // Removing missing tag on node that already has ['alpha'] is a no-op: rev stays 2
    const noopMissing = removeNodeTag(studioDb, 'n-tag', 'beta', { now: DAY31 });
    assert.equal(noopMissing.node.rev, 2);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n, revsAfterAttach);

    // Removing 'alpha' updates properties_json and bumps rev to 3
    const removed = removeNodeTag(studioDb, 'n-tag', 'alpha', { now: DAY31 });
    assert.equal(removed.node.rev, 3);
    assert.deepEqual(removed.tags, []);
    assert.deepEqual(JSON.parse(removed.node.properties_json).tags, []);
  });
});
