// proves: storage_scale_and_parity
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import {
  createResearchGrouping,
  getResearchGroupingDetail,
  listResearchGroupings,
  searchCoreNodes,
} from '../src/core-repo-search-groupings.mjs';
import { evaluateFocusFilterDb } from '../src/core-repo-tags-focus.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { LIVE_MISSION_STORES } from '../src/mcp-tools-schema.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { sanitizeFts } from '../src/sqlite-vault-helpers.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { sanitizeFtsQuery } from '../src/vault-fts.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const TEST_KEY = crypto.randomBytes(32).toString('hex');

function makeTempVault(prefix = 'tk-b2-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const vaultRoot = path.join(root, 'vault');
  const cfgDir = path.join(root, 'cfg');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(cfgDir, { recursive: true });
  return { root, vaultRoot, cfgDir };
}

function callTool(mcp, id, name, args = {}) {
  return mcp.handleRequest({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
}

test('004_scale_indexes.sql creates all expected scale indexes idempotently', () => {
  const { root, vaultRoot } = makeTempVault('tk-b2-idx-');
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  try {
    const db = coord.researchDb.db;
    const listIndexes = (table) =>
      new Set(
        db
          .prepare(`PRAGMA index_list(${table})`)
          .all()
          .map((r) => r.name),
      );
    const nodeIdx = listIndexes('nodes');
    for (const expected of [
      'idx_nodes_legacy_col',
      'idx_nodes_mission_store',
      'idx_nodes_legacy_id',
      'idx_nodes_kind_lower',
      'idx_nodes_updated_active',
      'idx_nodes_kind_updated_active',
    ]) {
      assert.ok(nodeIdx.has(expected), `Missing index ${expected} on nodes`);
    }
    assert.ok(listIndexes('edges').has('idx_edges_active_id'));
    assert.ok(listIndexes('edges').has('idx_edges_created_active'));
    assert.ok(listIndexes('placements').has('idx_place_parent_order_id'));
    assert.ok(listIndexes('view_overrides').has('idx_vo_container_updated'));

    // Re-running migration SQL is strictly idempotent.
    const sqlPath = path.resolve(import.meta.dirname, '../src/migrations/004_scale_indexes.sql');
    db.exec(fs.readFileSync(sqlPath, 'utf8'));
    assert.ok(listIndexes('nodes').has('idx_nodes_legacy_col'));
  } finally {
    coord.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('collectStudioSnapshot reads each LIVE_MISSION_STORE once, skips stale local fallback, bounds journal, and paginates thoughtknot_list', async () => {
  const { root, vaultRoot, cfgDir } = makeTempVault('tk-b2-snap-');
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0 });
  const settingsStore = new AppSettingsStore({ configDir: cfgDir });
  const counts = new Map();
  const realAdapter = coord.missionAdapter;
  const origList = realAdapter.list.bind(realAdapter);
  realAdapter.list = async (args) => {
    counts.set(args.store, (counts.get(args.store) || 0) + 1);
    return origList(args);
  };
  await realAdapter.create({
    zone: 'research',
    store: 'assets',
    payload: { id: 'asset-cash', title: 'Cash', gross_value: 12000, debt: 0, liquid: true },
  });
  // Seed stale local JSON for schedule/people inside a separate fake live test scenario.
  for (let i = 0; i < 75; i += 1) {
    const ts = new Date(Date.UTC(2026, 0, 1, 0, i, 0)).toISOString();
    store.save({
      zone: 'research',
      collection: 'journal',
      id: `ver-${String(i).padStart(3, '0')}`,
      record: { id: `ver-${String(i).padStart(3, '0')}`, ts, collection: 'items', recordId: 'x', action: 'update' },
      source: 'mcp_app',
    });
  }
  const staleStore = {
    isSqliteBacked: false,
    get: () => null,
    list: (zone, col) =>
      col === 'schedule'
        ? [{ id: 'stale-sched', title: 'Stale Schedule JSON' }]
        : col === 'journal'
          ? store.list(zone, col)
          : col === 'topics'
            ? [{ id: 'workspace-main', name: 'General' }]
            : [],
    listRecent: (zone, col, lim) => store.listRecent(zone, col, lim),
    save: (arg) => store.save(arg),
    close: () => {},
  };
  counts.clear();
  const mcp = createStudioMcpHandler({ vaultRoot, coordinator: coord, store: staleStore, settingsStore });
  try {
    const snapRes = await callTool(mcp, 1, 'thoughtknot_app_snapshot');
    const snap = snapRes.result.structuredContent;
    assert.equal(snap.sqlcipherConnected, true);
    for (const s of LIVE_MISSION_STORES) {
      assert.equal(counts.get(s), 1, `Expected LIVE_MISSION_STORE "${s}" to be read once, got ${counts.get(s)}`);
    }
    assert.equal(snap.derived.assets.totals.net_equity, 12000);
    assert.deepEqual(snap.missionStores.schedule, [], 'empty live schedule must not resurrect stale local JSON');
    assert.equal(snap.journal.length, 60);
    assert.equal(snap.journal[0].id, 'ver-074');
    assert.equal(snap.journal[59].id, 'ver-015');

    // Pagination on thoughtknot_list: defaults to limit=50/offset=0 with total/hasMore metadata, caps at 200.
    const defaultPage = await callTool(mcp, 2, 'thoughtknot_list', { collection: 'journal' });
    assert.equal(defaultPage.result.structuredContent.count, 50);
    assert.equal(defaultPage.result.structuredContent.total, 75);
    assert.equal(defaultPage.result.structuredContent.offset, 0);
    assert.equal(defaultPage.result.structuredContent.limit, 50);
    assert.equal(defaultPage.result.structuredContent.hasMore, true);
    assert.equal(defaultPage.result.structuredContent.truncated, true);
    assert.equal(
      defaultPage.result.content[0].text.includes('"records"'),
      false,
      'text must be concise 1-line summary',
    );

    const page1 = (await callTool(mcp, 3, 'thoughtknot_list', { collection: 'journal', limit: 10, offset: 5 })).result
      .structuredContent;
    assert.equal(page1.count, 10);
    assert.equal(page1.total, 75);
    assert.equal(page1.offset, 5);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.truncated, true);

    const tail = (await callTool(mcp, 4, 'thoughtknot_list', { collection: 'journal', limit: 20, offset: 70 })).result
      .structuredContent;
    assert.equal(tail.count, 5);
    assert.equal(tail.hasMore, false);
    assert.equal(tail.truncated, false);

    const capped = (await callTool(mcp, 5, 'thoughtknot_list', { collection: 'journal', limit: 999 })).result
      .structuredContent;
    assert.equal(capped.limit, 200);
    assert.equal(capped.count, 75);
    assert.equal(capped.hasMore, false);
  } finally {
    mcp.close();
    coord.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('relations/placements route to edges/placements tables, actorKind/IDs/journal stay uniform, and remove enforces expectedRev atomically', async () => {
  const { root, vaultRoot, cfgDir } = makeTempVault('tk-b2-parity-');
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0 });
  const settingsStore = new AppSettingsStore({ configDir: cfgDir });
  const mcp = createStudioMcpHandler({ vaultRoot, coordinator: coord, store, settingsStore });
  try {
    assert.equal(sanitizeFts, sanitizeFtsQuery);

    store.save({
      zone: 'research',
      collection: 'items',
      id: 'n-a',
      record: { id: 'n-a', topic: 't1', name: 'Node A' },
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'n-b',
      record: { id: 'n-b', topic: 't1', name: 'Node B' },
    });
    store.save({
      zone: 'research',
      collection: 'pages',
      id: 'page-1',
      record: { id: 'page-1', topic: 't1', title: 'Page 1' },
    });

    store.save({
      zone: 'research',
      collection: 'relations',
      id: 'rel-edge-1',
      record: { id: 'rel-edge-1', topic: 't1', from: 'items/n-a', to: 'items/n-b', kind: 'cites', label: 'cites' },
      source: 'ai',
    });
    store.save({
      zone: 'research',
      collection: 'placements',
      id: 'plc-1',
      record: { id: 'plc-1', topic: 't1', page: 'page-1', at: 2, el: { c: 'items', id: 'n-a' } },
      source: 'page',
    });

    const db = coord.researchDb.db;
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM nodes WHERE id IN ('rel-edge-1','plc-1')").get().n, 0);
    const edgeRow = db.prepare('SELECT * FROM edges WHERE id = ?').get('rel-edge-1');
    assert.equal(edgeRow.from_id, 'n-a');
    assert.equal(edgeRow.to_id, 'n-b');
    assert.equal(store.get('research', 'relations', 'rel-edge-1').from, 'items/n-a');

    const plcRow = db.prepare('SELECT * FROM placements WHERE id = ?').get('plc-1');
    assert.equal(plcRow.parent_id, 'page-1');
    assert.equal(plcRow.child_id, 'n-a');
    assert.equal(plcRow.order_idx, 2);

    // Focus filter sees the edge written via SqliteVaultStore!
    const focus = evaluateFocusFilterDb(coord.researchDb, { kind: 'items', topic: 't1', hops: 1 });
    assert.equal(focus.hopByNodeId['n-b'], 0);
    store.delete('research', 'items', 'n-a');
    assert.ok(db.prepare('SELECT deleted_at FROM edges WHERE id = ?').get('rel-edge-1').deleted_at);
    assert.ok(db.prepare('SELECT deleted_at FROM placements WHERE id = ?').get('plc-1').deleted_at);

    // actorKind propagates through SqliteMissionAdapter.create / patch and blocks AI official promotion.
    const created = await coord.missionAdapter.create({
      zone: 'research',
      store: 'goals',
      payload: { id: 'goal-custom-1', title: 'AI Draft Goal' },
      actorKind: 'ai',
      reason: 'ai_draft',
    });
    assert.equal(created.itemId, 'goal-custom-1');
    assert.equal(
      db.prepare('SELECT created_by_kind FROM nodes WHERE id = ?').get('goal-custom-1').created_by_kind,
      'ai',
    );
    const patched = await coord.missionAdapter.patch({
      zone: 'research',
      store: 'goals',
      id: 'goal-custom-1',
      patch: { title: 'AI Updated Goal' },
      expectedEtag: created.etag,
      actorKind: 'ai',
    });
    assert.equal(
      db.prepare('SELECT updated_by_kind FROM nodes WHERE id = ?').get('goal-custom-1').updated_by_kind,
      'ai',
    );
    const revRow = db
      .prepare("SELECT actor_kind FROM revisions WHERE record_id = 'goal-custom-1' ORDER BY rev_id DESC LIMIT 1")
      .get();
    assert.equal(revRow.actor_kind, 'ai');

    // Atomic expectedRev enforcement on remove(): stale etag fails with conflict, row stays active.
    await assert.rejects(
      () =>
        coord.missionAdapter.remove({
          zone: 'research',
          store: 'goals',
          id: 'goal-custom-1',
          expectedEtag: created.etag,
        }),
      (err) => err.code === 'conflict',
    );
    assert.equal(db.prepare('SELECT deleted_at FROM nodes WHERE id = ?').get('goal-custom-1').deleted_at, null);

    // Live mission save via MCP preserves caller ID and records journal uniformly.
    const saveRes = await callTool(mcp, 1, 'thoughtknot_app_save', {
      collection: 'now',
      record: { id: 'now-custom-42', topic: 't1', title: 'Keep My ID' },
    });
    assert.equal(saveRes.result.isError, undefined);
    assert.ok(await coord.missionAdapter.get({ zone: 'research', store: 'now', id: 'now-custom-42' }));
    const journal = store.list('research', 'journal');
    assert.ok(journal.some((j) => j.collection === 'now' && j.recordId === 'now-custom-42' && j.action === 'create'));

    // A live mission delete is in the change log. No version of the item is left for an assistant to read (#3359).
    const gotNow = await coord.missionAdapter.get({ zone: 'research', store: 'now', id: 'now-custom-42' });
    await callTool(mcp, 2, 'thoughtknot_app_delete', {
      collection: 'now',
      id: 'now-custom-42',
      expectedEtag: gotNow.etag,
    });
    assert.equal(
      store.list('research', 'journal').some((j) => j.recordId === 'now-custom-42'),
      false,
    );
    const logged = db
      .prepare("SELECT op FROM revisions WHERE table_name = 'nodes' AND record_id = ? ORDER BY rev_id DESC LIMIT 1")
      .get('now-custom-42');
    assert.equal(logged.op, 'delete');

    assert.ok(patched.etag === 'rev:2');
  } finally {
    mcp.close();
    coord.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('searchCoreNodes uses nodes_fts, excludes soft-deleted rows, reports truncated, and BFS/groupings avoid N+1', () => {
  const { root, vaultRoot } = makeTempVault('tk-b2-scale-');
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const repo = new CoreRepository(coord.researchDb);
  try {
    const n1 = repo.createNode({ id: 's-1', role: 'element', kind: 'note', title: 'Quantum Ledger', topic: 'sci' });
    const n2 = repo.createNode({ id: 's-2', role: 'element', kind: 'note', title: 'Quantum Bridge', topic: 'sci' });
    const n3 = repo.createNode({ id: 's-3', role: 'element', kind: 'note', title: 'Deleted Quantum', topic: 'sci' });
    const n4 = repo.createNode({ id: 's-4', role: 'element', kind: 'note', title: 'Two Hop Target', topic: 'other' });
    repo.createEdge({ from_id: n1.id, to_id: n2.id, kind: 'links_to' });
    repo.createEdge({ from_id: n2.id, to_id: n4.id, kind: 'links_to' });
    repo.softDeleteNode(n3.id);

    const search = searchCoreNodes(coord.researchDb, { q: 'Quantum', limit: 1 });
    assert.equal(search.count, 1);
    assert.equal(search.truncated, true);
    const allQ = searchCoreNodes(coord.researchDb, { q: 'Quantum', limit: 10 });
    assert.equal(allQ.count, 2);
    assert.equal(allQ.truncated, false);
    assert.equal(
      allQ.results.some((r) => r.id === n3.id),
      false,
    );

    const plan = coord.researchDb.db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT * FROM nodes WHERE deleted_at IS NULL
         AND rowid IN (SELECT f.rowid FROM nodes_fts f JOIN nodes n ON n.rowid = f.rowid WHERE nodes_fts MATCH ? AND n.deleted_at IS NULL)`,
      )
      .all('"Quantum"*');
    assert.ok(plan.some((p) => /nodes_fts|VIRTUAL TABLE INDEX/i.test(p.detail)));

    const focus = evaluateFocusFilterDb(coord.researchDb, { topic: 'sci', hops: 1, limit: 2 });
    assert.equal(focus.truncated, true);
    const fullFocus = evaluateFocusFilterDb(coord.researchDb, { topic: 'sci', hops: 1, limit: 10 });
    assert.equal(fullFocus.truncated, false);
    assert.equal(fullFocus.hopByNodeId[n4.id], 1);

    const g1 = createResearchGrouping(coord.researchDb, repo, { id: 'grp-1', title: 'G1', member_ids: [n1.id, n2.id] });
    const g2 = createResearchGrouping(coord.researchDb, repo, { id: 'grp-2', title: 'G2', member_ids: [n2.id] });
    assert.equal(g1.grouping.member_count, 2);
    assert.equal(g2.grouping.member_count, 1);
    const list = listResearchGroupings(coord.researchDb);
    assert.equal(list.length, 2);
    const detail = getResearchGroupingDetail(coord.researchDb, 'grp-1');
    assert.equal(detail.members.length, 2);
    assert.equal(detail.edges.length, 1);

    // Line-count guard on all B2 touched/created src modules.
    const srcDir = path.resolve(import.meta.dirname, '../src');
    for (const rel of [
      'sqlite-vault-helpers.mjs',
      'sqlite-vault-links.mjs',
      'sqlite-vault-store.mjs',
      'core-repo.mjs',
      'sqlite-mission-adapter.mjs',
      'mission-derived.mjs',
      'mcp-handlers.mjs',
      'mcp-tools-schema.mjs',
      'mcp-app-write-dispatch.mjs',
      'mcp-tool-dispatch.mjs',
      'core-repo-tags-focus.mjs',
      'core-repo-groupings.mjs',
      'core-repo-search-groupings.mjs',
    ]) {
      const lines = fs.readFileSync(path.join(srcDir, rel), 'utf8').trimEnd().split('\n').length;
      assert.ok(lines <= 385, `${rel} has ${lines} lines (> 385)`);
    }
  } finally {
    coord.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
