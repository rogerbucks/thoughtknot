// Placement invariants, note-to-container promotion, auto topic placements & backfill tests (#3262).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { detectPlacementCycle, promoteNodeToContainer } from '../src/core-constraints.mjs';
import { softDeletePlacement } from '../src/core-repo-crud.mjs';
import { CoreRepository, computeConfirmDigest } from '../src/core-repo.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { convertGroup, groupItems } from '../src/core-repo-groups.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { backfillTopicPlacements } from '../src/placement-auto.mjs';
import { Refusal } from '../src/schema.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { readFirst } from './read-first.mjs';
import { VaultStore } from '../src/vault-store.mjs';

const TEST_KEY = crypto.randomBytes(32).toString('hex');
const T0 = '2026-06-01T10:00:00.000Z';

function makeTempVault(prefix = 'tk-place-inv-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const vaultRoot = path.join(root, 'vault');
  const cfgDir = path.join(root, 'cfg');
  fs.mkdirSync(path.join(vaultRoot, 'research'), { recursive: true });
  fs.mkdirSync(cfgDir, { recursive: true });
  return { root, vaultRoot, cfgDir };
}

function openTempCore(prefix = 'tk-core-place-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const studioDb = openResearchDb({
    dbPath: path.join(root, 'research.sqlite'),
    keyProvider: createResearchKeyProvider({ keyHex: TEST_KEY }),
  });
  const repo = new CoreRepository(studioDb);
  return {
    root,
    studioDb,
    repo,
    close: () => {
      studioDb.close();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

async function callTool(mcp, id, name, args = {}) {
  return mcp.handleRequest({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
}

test('self-placement and non-container parent placement are refused with schema Refusal', () => {
  const { repo, close } = openTempCore();
  try {
    const ctr = repo.createNode({ id: 'ctr-1', role: 'container', kind: 'page', title: 'Page', topic: 't1' });
    const note = repo.createNode({
      id: 'note-1',
      role: 'element',
      kind: 'note',
      title: 'Note',
      topic: 't1',
      content_json: { note: 'Body text' },
    });
    const lens = repo.createNode({ id: 'lens-1', role: 'lens', kind: 'livelists', title: 'Lens', topic: 't1' });

    assert.throws(
      () => repo.createPlacement({ parent_id: ctr.id, child_id: ctr.id }),
      (err) => err instanceof Refusal && err.code === 'schema' && /Self-placement/i.test(err.message),
    );
    assert.throws(
      () => repo.createPlacement({ parent_id: note.id, child_id: ctr.id }),
      (err) => err instanceof Refusal && err.code === 'schema' && /container/i.test(err.message),
    );
    assert.throws(
      () => repo.createPlacement({ parent_id: lens.id, child_id: note.id }),
      (err) => err instanceof Refusal && err.code === 'schema' && /container/i.test(err.message),
    );

    const ok = repo.createPlacement({ id: 'p-ok', parent_id: ctr.id, child_id: note.id, order_idx: 0 });
    assert.equal(ok.parent_id, ctr.id);
    assert.equal(ok.child_id, note.id);
  } finally {
    close();
  }
});

test('writeVaultPlacement rejects self-placement and non-container parents', () => {
  const { root, vaultRoot } = makeTempVault('tk-vplc-');
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0 });
  try {
    store.save({
      zone: 'research',
      collection: 'topics',
      id: 't-main',
      record: { id: 't-main', name: 'Main', rev: 1 },
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'i-1',
      record: { id: 'i-1', topic: 't-main', name: 'Item 1', note: 'hi', rev: 1 },
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'i-2',
      record: { id: 'i-2', topic: 't-main', name: 'Item 2', note: 'yo', rev: 1 },
    });

    assert.throws(
      () =>
        store.save({
          zone: 'research',
          collection: 'placements',
          id: 'p-self',
          record: { id: 'p-self', topic: 't-main', parent_id: 'topics/t-main', child_id: 'topics/t-main', rev: 1 },
        }),
      (err) => err instanceof Refusal && err.code === 'schema' && /Self-placement/i.test(err.message),
    );
    assert.throws(
      () =>
        store.save({
          zone: 'research',
          collection: 'placements',
          id: 'p-bad-parent',
          record: { id: 'p-bad-parent', topic: 't-main', parent_id: 'items/i-1', child_id: 'items/i-2', rev: 1 },
        }),
      (err) => err instanceof Refusal && err.code === 'schema' && /container/i.test(err.message),
    );
  } finally {
    coord.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('promoteNodeToContainer upgrades note/items only while preserving content, rev, trust status, and revision history', () => {
  const { studioDb, repo, close } = openTempCore();
  try {
    const note = repo.createNode(
      {
        id: 'note-official',
        role: 'element',
        kind: 'note',
        title: 'Official Summary',
        topic: 't1',
        content_json: { note: 'Verified detail', summary: 'Executive note' },
      },
      { actorKind: 'human', now: T0 },
    );
    const digest = computeConfirmDigest(note);
    const official = repo.updateNode(
      note.id,
      note.rev,
      { trust_status: 'official' },
      { actorKind: 'human', now: T0, confirmDigest: digest },
    );
    const revsBefore = repo.listRevisions({ tableName: 'nodes', recordId: note.id });
    const child = repo.createNode({ id: 'child-el', role: 'element', kind: 'note', title: 'Child', topic: 't1' });
    const media = repo.createNode({ id: 'media-1', role: 'element', kind: 'media', title: 'Clip', topic: 't1' });

    assert.throws(
      () => promoteNodeToContainer(studioDb, repo, media.id, { default_layout: 'flow' }, { actorKind: 'human' }),
      (err) => err instanceof Refusal && err.code === 'schema' && /note\/items/i.test(err.message),
    );

    const promoted = promoteNodeToContainer(
      studioDb,
      repo,
      note.id,
      { default_layout: 'columns' },
      { actorKind: 'human', now: T0 },
    );
    assert.equal(promoted.role, 'container');
    assert.equal(promoted.default_layout, 'columns');
    assert.equal(promoted.rev, official.rev);
    assert.equal(promoted.trust_status, 'official');
    assert.equal(promoted.verified_at, official.verified_at);
    assert.deepEqual(JSON.parse(promoted.content_json), { note: 'Verified detail', summary: 'Executive note' });

    const revsAfter = repo.listRevisions({ tableName: 'nodes', recordId: note.id });
    assert.equal(revsAfter.length, revsBefore.length + 1);
    assert.deepEqual(revsAfter.slice(0, revsBefore.length), revsBefore);
    assert.equal(revsAfter[1].confirm_digest, digest);

    // Idempotent re-promotion returns existing container unchanged.
    const again = promoteNodeToContainer(studioDb, repo, note.id, { default_layout: 'grid' }, { actorKind: 'human' });
    assert.equal(again.default_layout, 'columns');
    assert.equal(again.rev, official.rev);

    // Now child placement succeeds without mutating child content.
    const childBefore = repo.getNode(child.id);
    const plc = repo.createPlacement({ id: 'p-promoted', parent_id: note.id, child_id: child.id, order_idx: 0 });
    assert.equal(plc.parent_id, note.id);
    assert.deepEqual(repo.getNode(child.id), childBefore);

    // Items kind is also promotable.
    const item = repo.createNode({
      id: 'item-1',
      role: 'element',
      kind: 'items',
      title: 'Legacy Item',
      topic: 't1',
      content_json: { note: 'Keep me' },
    });
    const promotedItem = promoteNodeToContainer(studioDb, repo, item.id, {}, { actorKind: 'human' });
    assert.equal(promotedItem.role, 'container');
    assert.equal(promotedItem.default_layout, 'flow');
    assert.equal(promotedItem.rev, item.rev);
    assert.deepEqual(JSON.parse(promotedItem.content_json), { note: 'Keep me' });
  } finally {
    close();
  }
});

test('ensureStarterTopic creates role=container with default_layout=spatial and MCP writes auto-upsert placements', async () => {
  const prevDisable = process.env.THOUGHTKNOT_DISABLE_KEYCHAIN;
  process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
  const { root, vaultRoot, cfgDir } = makeTempVault('tk-auto-plc-');
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0 });
  const mcp = createStudioMcpHandler({
    vaultRoot,
    coordinator: coord,
    store,
    configPath: path.join(cfgDir, 'config.json'),
  });
  try {
    // 1. propose_note creates topic container (role=container, default_layout=spatial) + real AI placement.
    const res1 = await callTool(mcp, 1, 'thoughtknot_propose_note', {
      id: 'note-auto-1',
      topic: 'alpha-topic',
      name: 'First Auto Note',
      note: 'Hello topic container',
      x: 120,
      y: 240,
      order_idx: 3,
    });
    assert.equal(res1.result.isError, undefined);
    const topicNode = coord.researchRepo.getNode('alpha-topic');
    assert.equal(topicNode.role, 'container');
    assert.equal(topicNode.default_layout, 'spatial');

    const itemNode = coord.researchRepo.getNode('note-auto-1');
    assert.equal(itemNode.created_by_kind, 'ai');
    assert.equal(itemNode.trust_status, 'not checked');

    const plcs1 = store.list('research', 'placements');
    assert.equal(plcs1.length, 1);
    assert.equal(plcs1[0].parent_id, 'alpha-topic');
    assert.equal(plcs1[0].child_id, 'note-auto-1');
    assert.equal(plcs1[0].x, 120);
    assert.equal(plcs1[0].y, 240);
    assert.equal(plcs1[0].order_idx, 3);
    const plcRow1 = coord.researchDb.db.prepare('SELECT created_by_kind FROM placements WHERE id = ?').get(plcs1[0].id);
    assert.equal(plcRow1.created_by_kind, 'ai');

    // 2. Re-proposing updates placement coordinates in place (no duplicate row).
    const res2 = await callTool(mcp, 2, 'thoughtknot_propose_note', {
      id: 'note-auto-1',
      topic: 'alpha-topic',
      name: 'First Auto Note v2',
      started_from: coord.researchRepo.getNode('note-auto-1').rev,
      note: 'Updated text',
      x: 300,
      y: 400,
    });
    assert.equal(res2.result.isError, undefined);
    const plcs2 = store.list('research', 'placements');
    assert.equal(plcs2.length, 1);
    assert.equal(plcs2[0].x, 300);
    assert.equal(plcs2[0].y, 400);
    assert.equal(plcs2[0].order_idx, 3);

    // 3. Explicit parent_id rejects non-container without leaving orphan item, accepts container.
    const badParent = await callTool(mcp, 3, 'thoughtknot_propose_note', {
      id: 'note-orphan-check',
      topic: 'alpha-topic',
      name: 'Bad Parent',
      parent_id: 'note-auto-1',
    });
    assert.equal(badParent.result.isError, true);
    assert.equal(coord.researchRepo.getNode('note-orphan-check'), null);

    coord.researchRepo.createNode({
      id: 'custom-ctr',
      role: 'container',
      kind: 'page',
      title: 'Custom Page',
      topic: 'alpha-topic',
    });
    const res3 = await callTool(mcp, 4, 'thoughtknot_propose_note', {
      id: 'note-in-page',
      topic: 'alpha-topic',
      name: 'Placed in Custom Page',
      parent_id: 'custom-ctr',
      x: 50,
      y: 60,
      order_idx: 7,
    });
    assert.equal(res3.result.isError, undefined);
    const pagePlc = store.list('research', 'placements').find((p) => p.child_id === 'note-in-page');
    assert.ok(pagePlc);
    assert.equal(pagePlc.parent_id, 'custom-ctr');
    assert.equal(pagePlc.x, 50);
    assert.equal(pagePlc.y, 60);
    assert.equal(pagePlc.order_idx, 7);

    // 4. thoughtknot_app_save on items also auto-upserts real placement.
    const appRes = await callTool(mcp, 5, 'thoughtknot_app_save', {
      collection: 'items',
      record: {
        id: 'app-note-1',
        topic: 'alpha-topic',
        name: 'Quick Saved Note',
        note: 'From UI',
        x: 15,
        y: 25,
        order_idx: 9,
        rev: 1,
      },
    });
    assert.equal(appRes.result.isError, undefined);
    const appPlc = store.list('research', 'placements').find((p) => p.child_id === 'app-note-1');
    assert.ok(appPlc);
    assert.equal(appPlc.parent_id, 'alpha-topic');
    assert.equal(appPlc.x, 15);
    assert.equal(appPlc.y, 25);
    assert.equal(appPlc.order_idx, 9);

    // 5. Saving a grouped item again, by either tool, neither takes it out of its group nor adds it twice.
    const repo = coord.researchRepo;
    const placesOf = (id) => listPlacements(coord.researchDb, { childId: id }).map((p) => p.parent_id);
    const mine = ['note-auto-1', 'app-note-1'];
    const picked = listPlacements(coord.researchDb, { parentId: 'alpha-topic' }).filter((p) =>
      mine.includes(p.child_id),
    );
    const places = picked.map(({ id, rev }) => ({ id, rev }));
    const { group } = groupItems(repo, { parent_id: 'alpha-topic', places }, { actorKind: 'human', txId: 'g1' });
    const saveBoth = async (more = {}) => {
      const note = { id: 'note-auto-1', topic: 'alpha-topic', name: 'Again', note: 'Words', x: 1, y: 2, ...more };
      const { rev } = store.get('research', 'items', 'app-note-1');
      const record = { id: 'app-note-1', topic: 'alpha-topic', name: 'Again', note: 'Words', x: 3, y: 4, rev: rev + 1 };
      const results = [
        await callTool(mcp, 6, 'thoughtknot_propose_note', readFirst(coord.researchDb.db, note)),
        await callTool(mcp, 7, 'thoughtknot_app_save', readFirst(coord.researchDb.db, { collection: 'items', record })),
      ];
      for (const r of results) assert.equal(r.result.isError, undefined, JSON.stringify(r.result));
    };
    await saveBoth();
    for (const id of mine) assert.deepEqual(placesOf(id), [group.id]);
    // Naming a note to put it in does add it there, and the group keeps its own.
    await saveBoth({ parent_id: 'custom-ctr' });
    assert.deepEqual(placesOf('note-auto-1').sort(), [group.id, 'custom-ctr'].sort());

    // 6. A page that was opened before a note became a group can still save it, and it stays a group.
    const old = store.get('research', 'items', 'app-note-1');
    convertGroup(
      coord.researchDb,
      { id: 'app-note-1', to: 'group', expected_rev: repo.getNode('app-note-1').rev },
      { actorKind: 'human', txId: 'g2' },
    );
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'app-note-1',
      record: { ...old, role: 'element', name: 'Old page', rev: repo.getNode('app-note-1').rev + 1 },
      source: 'host',
    });
    const kept = repo.getNode('app-note-1');
    assert.deepEqual([kept.kind, kept.role, kept.title], ['section', 'container', 'Old page']);
  } finally {
    mcp.close();
    coord.close();
    fs.rmSync(root, { recursive: true, force: true });
    if (prevDisable === undefined) delete process.env.THOUGHTKNOT_DISABLE_KEYCHAIN;
    else process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = prevDisable;
  }
});

test('DAG diamond reuse keeps single canonical node and deleting a placement never deletes child content', () => {
  const { studioDb, repo, close } = openTempCore();
  try {
    const root = repo.createNode({ id: 'root', role: 'container', kind: 'page', title: 'Root', topic: 't1' });
    const ctrA = repo.createNode({ id: 'ctr-a', role: 'container', kind: 'page', title: 'A', topic: 't1' });
    const ctrB = repo.createNode({ id: 'ctr-b', role: 'container', kind: 'page', title: 'B', topic: 't1' });
    const shared = repo.createNode({
      id: 'shared-el',
      role: 'element',
      kind: 'note',
      title: 'Shared',
      topic: 't1',
      content_json: { note: 'Single canonical copy' },
    });

    repo.createPlacement({ id: 'p-ra', parent_id: root.id, child_id: ctrA.id });
    repo.createPlacement({ id: 'p-rb', parent_id: root.id, child_id: ctrB.id });
    const pA = repo.createPlacement({ id: 'p-as', parent_id: ctrA.id, child_id: shared.id });
    const pB = repo.createPlacement({ id: 'p-bs', parent_id: ctrB.id, child_id: shared.id });

    assert.equal(detectPlacementCycle(studioDb.db, ctrB.id, shared.id), false);
    assert.equal(studioDb.db.prepare('SELECT COUNT(*) AS n FROM nodes WHERE id = ?').get('shared-el').n, 1);

    softDeletePlacement(studioDb, pA.id, { actorKind: 'human' });
    const afterDel = repo.getNode('shared-el');
    assert.ok(afterDel);
    assert.deepEqual(JSON.parse(afterDel.content_json), { note: 'Single canonical copy' });
    assert.equal(
      studioDb.db
        .prepare('SELECT COUNT(*) AS n FROM placements WHERE child_id = ? AND deleted_at IS NULL')
        .get(shared.id).n,
      1,
    );

    softDeletePlacement(studioDb, pB.id, { actorKind: 'human' });
    assert.ok(repo.getNode('shared-el'));
  } finally {
    close();
  }
});

test('detectPlacementCycle catches self-cycles, indirect cycles, diamonds, and pre-existing cycles deterministically', () => {
  const { studioDb, repo, close } = openTempCore();
  try {
    for (const id of ['a', 'b', 'c', 'd']) {
      repo.createNode({ id, role: 'container', kind: 'page', title: id.toUpperCase(), topic: 't1' });
    }
    repo.createPlacement({ parent_id: 'a', child_id: 'b' });
    repo.createPlacement({ parent_id: 'b', child_id: 'c' });

    assert.equal(detectPlacementCycle(studioDb.db, 'a', 'a'), true);
    assert.equal(detectPlacementCycle(studioDb.db, 'c', 'a'), true);
    assert.equal(detectPlacementCycle(studioDb.db, 'b', 'a'), true);
    assert.equal(detectPlacementCycle(studioDb.db, 'a', 'c'), false);
    assert.equal(detectPlacementCycle(studioDb.db, 'a', 'd'), false);

    // Pre-existing cycle in DB must still terminate cleanly.
    repo.createPlacement({ parent_id: 'c', child_id: 'a' });
    assert.equal(detectPlacementCycle(studioDb.db, 'd', 'a'), false);
    assert.equal(detectPlacementCycle(studioDb.db, 'c', 'b'), true);
  } finally {
    close();
  }
});

test('backfillTopicPlacements materializes missing placements idempotently without overwriting explicit ones', () => {
  const { root, vaultRoot } = makeTempVault('tk-backfill-');
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0 });
  try {
    store.save({
      zone: 'research',
      collection: 'topics',
      id: 'topic-a',
      record: { id: 'topic-a', name: 'Topic A', rev: 1 },
    });
    store.save({
      zone: 'research',
      collection: 'pages',
      id: 'page-x',
      record: { id: 'page-x', title: 'Page X', topic: 'topic-a', rev: 1 },
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-explicit',
      record: { id: 'item-explicit', topic: 'topic-a', name: 'Explicit', note: 'Already placed', rev: 1 },
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-unplaced-1',
      record: { id: 'item-unplaced-1', topic: 'topic-a', name: 'Unplaced 1', x: 10, y: 20, rev: 1 },
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-grouped-only',
      record: { id: 'item-grouped-only', topic: 'topic-b', name: 'Grouped Only', rev: 1 },
    });
    store.save({
      zone: 'research',
      collection: 'placements',
      id: 'plc-explicit',
      record: {
        id: 'plc-explicit',
        topic: 'topic-a',
        parent_id: 'page-x',
        child_id: 'items/item-explicit',
        x: 77,
        y: 88,
        order_idx: 5,
        rev: 1,
      },
    });
    // Grouping container placement should NOT prevent topic-container backfill.
    coord.researchRepo.createNode({
      id: 'grp-1',
      role: 'container',
      kind: 'grouping',
      title: 'Working Set',
      topic: 'topic-b',
    });
    coord.researchRepo.createPlacement({ id: 'plc-grp', parent_id: 'grp-1', child_id: 'item-grouped-only' });

    const dry = backfillTopicPlacements(store, { zone: 'research', dryRun: true });
    assert.equal(dry.created, 2);
    assert.equal(store.list('research', 'placements').length, 2);

    const run1 = backfillTopicPlacements(store, { zone: 'research' });
    assert.equal(run1.created, 2);
    assert.deepEqual(run1.topicsEnsured, ['topic-b']);
    const topicB = coord.researchRepo.getNode('topic-b');
    assert.equal(topicB.role, 'container');
    assert.equal(topicB.default_layout, 'spatial');

    const explicitAfter = store.get('research', 'placements', 'plc-explicit');
    assert.equal(explicitAfter.parent_id, 'page-x');
    assert.equal(explicitAfter.x, 77);
    assert.equal(explicitAfter.y, 88);
    assert.equal(explicitAfter.order_idx, 5);

    const backfilled1 = store.list('research', 'placements').find((p) => p.child_id === 'item-unplaced-1');
    assert.equal(backfilled1.parent_id, 'topic-a');
    assert.equal(backfilled1.x, 10);
    assert.equal(backfilled1.y, 20);
    const backfilled2 = store.list('research', 'placements').find((p) => p.child_id === 'item-grouped-only');
    assert.equal(backfilled2.parent_id, 'topic-b');

    // Second run is strictly a no-op.
    const run2 = backfillTopicPlacements(store, { zone: 'research' });
    assert.equal(run2.created, 0);
  } finally {
    coord.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('backfillTopicPlacements and ensureStarterTopic work on JSON-backed VaultStore', () => {
  const { root, vaultRoot } = makeTempVault('tk-json-bf-');
  const store = new VaultStore(vaultRoot, { autoLockMs: 0 });
  try {
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'j-1',
      record: { id: 'j-1', topic: 'j-topic', name: 'JSON Note', x: 5, y: 6, rev: 1 },
    });
    const run1 = backfillTopicPlacements(store, { zone: 'research' });
    assert.equal(run1.created, 1);
    const topic = store.get('research', 'topics', 'j-topic');
    assert.equal(topic.role, 'container');
    assert.equal(topic.default_layout, 'spatial');
    const run2 = backfillTopicPlacements(store, { zone: 'research' });
    assert.equal(run2.created, 0);
  } finally {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
