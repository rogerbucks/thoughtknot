// End-to-end integration & smoke tests for Elements vs. Containers-with-Layouts (#3265).
// Covers full container lifecycle, non-destructive element reuse, replace_ai_only safety,
// trust-gate enforcement, db:rehearsal round-trip parity, and MCP App / PWA smoke checks.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { extractInlineScripts, stripScriptsAndStyles } from '../scripts/ui-smoke-check.mjs';
import { listPlacements, softDeletePlacement } from '../src/core-repo-crud.mjs';
import { rehearseDbFile } from '../src/db-rehearsal.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { createStudioServer } from '../src/server.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { readFirst } from './read-first.mjs';

const TEST_KEY = crypto.randomBytes(32).toString('hex');
const T0 = '2026-06-20T09:00:00.000Z';

function makeHarness(prefix = 'tk-ctr-e2e-') {
  const prev = process.env.THOUGHTKNOT_DISABLE_KEYCHAIN;
  process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const vaultRoot = path.join(root, 'vault');
  const cfgDir = path.join(root, 'cfg');
  fs.mkdirSync(path.join(vaultRoot, 'research'), { recursive: true });
  fs.mkdirSync(cfgDir, { recursive: true });
  const keyProvider = createResearchKeyProvider({ kind: 'env', keyHex: TEST_KEY });
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0 });
  const mcp = createStudioMcpHandler({
    vaultRoot,
    coordinator: coord,
    store,
    configPath: path.join(cfgDir, 'config.json'),
  });
  return {
    root,
    vaultRoot,
    cfgDir,
    keyProvider,
    coord,
    repo: coord.researchRepo,
    store,
    mcp,
    call: (id, name, args = {}) =>
      mcp.handleRequest({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name, arguments: readFirst(coord.researchDb.db, args) },
      }),
    cleanup: ({ alreadyClosed = false } = {}) => {
      if (!alreadyClosed) {
        mcp.close();
        coord.close();
      }
      fs.rmSync(root, { recursive: true, force: true });
      if (prev === undefined) delete process.env.THOUGHTKNOT_DISABLE_KEYCHAIN;
      else process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = prev;
    },
  };
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
  });
}

function assertCleanRenderedHtml(html, label, { expectBridgeBeforeApp = false } = {}) {
  const scripts = extractInlineScripts(html);
  for (let i = 0; i < scripts.length; i += 1) {
    const s = scripts[i];
    assert.equal(/\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(/.test(s), false, `${label}: unsafe DOM sink`);
    assert.equal(/\bwindow\.prompt\s*\(/.test(s), false, `${label}: window.prompt sink`);
  }
  const visible = stripScriptsAndStyles(html);
  assert.equal(/\bStudio\b/.test(visible), false, `${label}: user-visible legacy Studio copy`);
  if (expectBridgeBeforeApp) {
    const bridgeIdx = scripts.findIndex(
      (s) => s.includes('window.__tkStudioCallTool =') && s.includes('window.__tkHostApi ='),
    );
    const appIdx = scripts.findIndex(
      (s) => s.includes('function initHostAuthBar()') && s.includes('window.__tkStudioUpdate ='),
    );
    assert.ok(bridgeIdx !== -1, `${label}: missing BRIDGE_JS inline script`);
    assert.ok(appIdx !== -1, `${label}: missing APP_JS inline script`);
    assert.ok(bridgeIdx < appIdx, `${label}: BRIDGE_JS (${bridgeIdx}) must appear before APP_JS (${appIdx})`);
  }
}

test('E2E container lifecycle: topic -> elements -> narrative layout switching -> reuse/replace_ai_only -> non-destructive removal -> trust gate', async () => {
  const h = makeHarness('tk-ctr-life-');
  try {
    // 1. Create topic container (role='container', default_layout='spatial').
    const topicRes = await h.call(1, 'thoughtknot_propose_container', {
      id: 'topic-e2e',
      kind: 'topic',
      title: 'Solar Microgrid Study',
      default_layout: 'spatial',
      topic: 'topic-e2e',
    });
    assert.equal(topicRes.result.isError, undefined);
    const topicSc = topicRes.result.structuredContent;
    assert.equal(topicSc.role, 'container');
    assert.equal(topicSc.kind, 'topic');
    assert.equal(topicSc.default_layout, 'spatial');
    assert.equal(topicSc.trust_status, 'not checked');
    assert.equal(topicSc.created_by_kind, 'ai');

    // 2. Propose elements via thoughtknot_propose_note creating real topic placements.
    const noteSpecs = [
      { id: 'note-1', name: 'Battery Sizing', note: 'Baseline kWh sizing notes.', x: 40, y: 80, order_idx: 0 },
      { id: 'note-2', name: 'Inverter Specs', note: 'Grid-forming inverter overview.', x: 320, y: 80, order_idx: 1 },
      { id: 'note-3', name: 'Load Profile', note: 'Seasonal demand curve summary.', x: 600, y: 80, order_idx: 2 },
    ];
    for (let i = 0; i < noteSpecs.length; i += 1) {
      const r = await h.call(10 + i, 'thoughtknot_propose_note', { ...noteSpecs[i], topic: 'topic-e2e' });
      assert.equal(r.result.isError, undefined);
      assert.equal(r.result.structuredContent.trust_status, 'not checked');
    }
    const topicPlacements = listPlacements(h.coord.researchDb, { parentId: 'topic-e2e' });
    assert.equal(topicPlacements.length, 3);
    assert.ok(topicPlacements.every((p) => p.created_by_kind === 'ai'));

    // Snapshot canonical child nodes to prove layout/placement operations never mutate them.
    const canonicalBefore = noteSpecs.map((n) => h.repo.getNode(`items/${n.id}`) || h.repo.getNode(n.id));
    assert.ok(canonicalBefore.every(Boolean));
    assert.ok(
      canonicalBefore.every((n) => n.trust_status === 'not checked' && n.created_by_kind === 'ai'),
      'Proposed note nodes must stay trust_status="not checked" and created_by_kind="ai"',
    );
    const childIds = canonicalBefore.map((n) => n.id);

    // 3. Compose narrative container with ordered children and switch layout: flow -> grid -> tabs.
    const narrativeRes = await h.call(20, 'thoughtknot_propose_container', {
      id: 'page-narrative',
      kind: 'page',
      title: 'Design Narrative',
      summary: 'Cohesive synthesis of sizing, hardware, and demand.',
      topic: 'topic-e2e',
      default_layout: 'flow',
      children: [
        { child_id: childIds[0], order_idx: 0, section: 'Sizing' },
        { child_id: childIds[1], order_idx: 1, section: 'Hardware' },
        { child_id: childIds[2], order_idx: 2, section: 'Demand' },
      ],
    });
    assert.equal(narrativeRes.result.isError, undefined);
    assert.equal(narrativeRes.result.structuredContent.default_layout, 'flow');
    assert.equal(narrativeRes.result.structuredContent.placement_count, 3);

    for (const [idx, nextLayout] of ['grid', 'tabs'].entries()) {
      const sw = await h.call(30 + idx, 'thoughtknot_propose_container', {
        id: 'page-narrative',
        kind: 'page',
        title: 'Design Narrative',
        topic: 'topic-e2e',
        default_layout: nextLayout,
      });
      assert.equal(sw.result.isError, undefined);
      assert.equal(sw.result.structuredContent.action, 'update');
      assert.equal(sw.result.structuredContent.default_layout, nextLayout);
      assert.equal(sw.result.structuredContent.trust_status, 'not checked');
      assert.equal(h.repo.getNode('page-narrative').default_layout, nextLayout);
    }
    const narrativePlcs = listPlacements(h.coord.researchDb, { parentId: 'page-narrative' });
    assert.deepEqual(
      narrativePlcs.map((p) => p.child_id),
      childIds,
    );
    assert.deepEqual(
      childIds.map((cid) => h.repo.getNode(cid)),
      canonicalBefore,
      'Switching container layout must not mutate canonical child nodes',
    );

    // 4. Reuse an element in a second container/grouping with replace_ai_only protecting human placements.
    const grpRes = await h.call(40, 'thoughtknot_propose_container', {
      id: 'grp-shortlist',
      kind: 'grouping',
      title: 'Review Shortlist',
      topic: 'topic-e2e',
      default_layout: 'columns',
      children: [
        { child_id: childIds[0], order_idx: 0 },
        { child_id: childIds[2], order_idx: 1 },
      ],
    });
    assert.equal(grpRes.result.isError, undefined);
    const humanPlc = h.repo.createPlacement(
      { id: 'plc-human-pin', parent_id: 'grp-shortlist', child_id: childIds[1], order_idx: 9, x: 15, y: 25 },
      { actorKind: 'human', now: T0 },
    );

    // Replace AI placements: keep childIds[0], drop childIds[2], attempt to overwrite human placement on childIds[1].
    const repRes = await h.call(41, 'thoughtknot_propose_placements', {
      parent_id: 'grp-shortlist',
      mode: 'replace_ai_only',
      placements: [
        { child_id: childIds[1], order_idx: 99, x: 500 },
        { child_id: childIds[0], order_idx: 0 },
      ],
    });
    assert.equal(repRes.result.isError, undefined);
    const repSc = repRes.result.structuredContent;
    assert.equal(repSc.removed_count, 1);
    assert.deepEqual(repSc.protected_placement_ids, ['plc-human-pin']);
    const grpPlcs = listPlacements(h.coord.researchDb, { parentId: 'grp-shortlist' });
    assert.equal(grpPlcs.length, 2);
    const humanAfter = grpPlcs.find((p) => p.id === 'plc-human-pin');
    assert.equal(humanAfter.order_idx, humanPlc.order_idx);
    assert.equal(humanAfter.x, humanPlc.x);
    assert.equal(humanAfter.created_by_kind, 'human');

    // Reused element childIds[0] appears in topic, narrative, and grouping simultaneously.
    const sharedPlcs = listPlacements(h.coord.researchDb, { childId: childIds[0] });
    assert.deepEqual(sharedPlcs.map((p) => p.parent_id).sort(), ['grp-shortlist', 'page-narrative', 'topic-e2e']);

    // 5. Remove grouping placement without deleting the underlying element.
    const grpAiPlc = grpPlcs.find((p) => p.child_id === childIds[0]);
    assert.ok(grpAiPlc);
    softDeletePlacement(h.coord.researchDb, grpAiPlc.id, { actorKind: 'human', now: T0 });
    assert.ok(h.repo.getNode(childIds[0]), 'Removing grouping placement must never delete the underlying element');
    assert.deepEqual(
      listPlacements(h.coord.researchDb, { childId: childIds[0] })
        .map((p) => p.parent_id)
        .sort(),
      ['page-narrative', 'topic-e2e'],
    );

    // 6. Trust gate: AI actors cannot stamp official on containers, notes, or placements.
    const badCtr = await h.call(50, 'thoughtknot_propose_container', {
      title: 'Blocked Official',
      trust_status: 'official',
    });
    assert.equal(badCtr.result.isError, true);
    const badNote = await h.call(51, 'thoughtknot_propose_note', {
      name: 'Blocked Official Note',
      topic: 'topic-e2e',
      trust_status: 'official',
    });
    assert.equal(badNote.result.isError, true);
    const badPlc = await h.call(52, 'thoughtknot_propose_placements', {
      parent_id: 'page-narrative',
      placements: [{ child_id: childIds[0], properties: { trust_status: 'official' } }],
    });
    assert.equal(badPlc.result.isError, true);

    // Confirm catalog contains container tools as AI-callable.
    const aiTools = THOUGHTKNOT_TOOLS.filter((t) => !t._meta?.ui?.visibility?.includes('app'));
    assert.ok(aiTools.some((t) => t.name === 'thoughtknot_propose_container'));
    assert.ok(aiTools.some((t) => t.name === 'thoughtknot_propose_placements'));
    assert.ok(aiTools.some((t) => t.name === 'thoughtknot_propose_page'));
  } finally {
    h.cleanup();
  }
});

test('E2E db:rehearsal round-trip passes on a populated container/placement SQLite vault', async () => {
  const h = makeHarness('tk-ctr-rehearsal-');
  let closed = false;
  try {
    await h.call(1, 'thoughtknot_propose_container', {
      id: 'topic-rehearsal',
      kind: 'topic',
      title: 'Rehearsal Topic',
      default_layout: 'spatial',
      topic: 'topic-rehearsal',
    });
    const n1 = await h.call(2, 'thoughtknot_propose_note', {
      id: 'r-note-1',
      name: 'Rehearsal Element',
      note: 'Persisted across Canonical Bundle export/import.',
      topic: 'topic-rehearsal',
    });
    assert.equal(n1.result.isError, undefined);
    const nodeId = h.repo.getNode('items/r-note-1')?.id || h.repo.getNode('r-note-1')?.id;
    assert.ok(nodeId);
    const ctr = await h.call(3, 'thoughtknot_propose_container', {
      id: 'ctr-rehearsal',
      kind: 'page',
      title: 'Rehearsal Narrative',
      topic: 'topic-rehearsal',
      default_layout: 'tabs',
      children: [{ child_id: nodeId, order_idx: 0, tab_order: 1 }],
    });
    assert.equal(ctr.result.isError, undefined);

    // Checkpoint/close writer before rehearsing on disposable copy.
    h.mcp.close();
    h.coord.close();
    closed = true;
    const dbPath = path.join(h.vaultRoot, 'research.sqlite');
    const result = rehearseDbFile({
      dbPath,
      privacyTier: 'tier2_research',
      keyProvider: h.keyProvider,
    });
    assert.equal(result.status, 'ok');
    assert.equal(result.integrityOk, true);
    assert.equal(result.fkViolations, 0);
    assert.equal(result.ftsOk, true);
    assert.equal(result.bundleParityOk, true);
    assert.ok(result.totalRows > 0);
  } finally {
    h.cleanup({ alreadyClosed: closed });
  }
});

test('E2E smoke: buildMcpAppHtml and browser PWA /app enforce BRIDGE_JS before APP_JS and zero unsafe DOM sinks', async () => {
  const mcpHtml = buildMcpAppHtml({ mcpBridgeJs: '' });
  assertCleanRenderedHtml(mcpHtml, 'buildMcpAppHtml', { expectBridgeBeforeApp: false });
  assert.match(mcpHtml, /<div[^>]*id="hostAuthBar"[^>]*\bhidden\b/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-ctr-pwa-'));
  const vaultRoot = path.join(tmpDir, 'vault');
  const configDir = path.join(tmpDir, 'config');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  const { server } = createStudioServer({
    spaces: null,
    vaultRoot,
    configDir,
    autoLockMs: 0,
    researchKeyHex: TEST_KEY,
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const rootRes = await httpGet(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    assertCleanRenderedHtml(rootRes.text, 'GET /', { expectBridgeBeforeApp: false });

    const appRes = await httpGet(`${baseUrl}/app`);
    assert.equal(appRes.status, 200);
    assertCleanRenderedHtml(appRes.text, 'GET /app', { expectBridgeBeforeApp: true });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
