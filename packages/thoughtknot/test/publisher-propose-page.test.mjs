// Tests for thoughtknot_propose_page MCP tool, snapshot parity, and curated Publisher Page rendering (#3255).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { buildCuratedPublisherModel, renderPublisherPage } from '../web/publisher-view.js';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeDomStub() {
  const mkNode = (tag) => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      dataset: {},
      className: '',
      textContent: '',
      children: [],
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        contains: (n) => classes.has(n),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k),
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click() {
        for (const fn of listeners.get('click') || []) fn({ target: node });
      },
    };
    return node;
  };
  return {
    createElement: (tag) => mkNode(tag),
    createElementNS: (_ns, tag) => mkNode(tag),
  };
}

function collectNodes(root, out = []) {
  out.push(root);
  for (const child of root.children || []) collectNodes(child, out);
  return out;
}

test('thoughtknot_propose_page creates, validates, updates, and cleans stale placements without mutating content', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-propose-page-'));
  try {
    const { store, handleRequest, close } = createStudioMcpHandler({
      vaultRoot: dir,
      configPath: path.join(dir, 'no-config.json'),
    });
    try {
      // Seed canonical research records and a livelist
      store.save({
        zone: 'research',
        collection: 'topics',
        id: 'topic-alpha',
        record: { id: 'topic-alpha', name: 'Alpha Research', rev: 1 },
        source: 'page',
      });
      const noteA = store.save({
        zone: 'research',
        collection: 'items',
        id: 'note-a',
        record: { id: 'note-a', topic: 'topic-alpha', kind: 'note', name: 'Note A', note: 'Alpha body', rev: 1 },
        source: 'page',
      }).record;
      store.save({
        zone: 'research',
        collection: 'items',
        id: 'note-b',
        record: { id: 'note-b', topic: 'topic-alpha', kind: 'note', name: 'Note B', note: 'Beta body', rev: 1 },
        source: 'page',
      });
      store.save({
        zone: 'research',
        collection: 'items',
        id: 'note-c',
        record: { id: 'note-c', topic: 'topic-alpha', kind: 'note', name: 'Note C', note: 'Gamma body', rev: 1 },
        source: 'page',
      });
      store.save({
        zone: 'research',
        collection: 'risks',
        id: 'risk-1',
        record: {
          id: 'risk-1',
          topic: 'topic-alpha',
          title: 'Vendor Lock-in Risk',
          severity: 'high',
          trust_status: 'not checked',
          rev: 1,
        },
        source: 'ai',
      });
      store.save({
        zone: 'research',
        collection: 'livelists',
        id: 'll-risks',
        record: {
          id: 'll-risks',
          topic: 'topic-alpha',
          title: 'High Risks',
          query: 'store:risks severity:high',
          view: 'table',
        },
        source: 'page',
      });

      // Tool appears in tools/list
      const tools = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
      assert.ok(tools.result.tools.some((t) => t.name === 'thoughtknot_propose_page'));

      // Refuses private zone
      const priv = await handleRequest({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            zone: 'private',
            title: 'Blocked',
            placements: [{ store: 'items', id: 'note-a' }],
          },
        },
      });
      assert.equal(priv.error.code, -32602);

      // Refuses official trust_status on page and placement
      const offPage = await handleRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            title: 'Spoofed',
            trust_status: 'official',
            placements: [{ store: 'items', id: 'note-a' }],
          },
        },
      });
      assert.equal(offPage.result.isError, true);

      const offPl = await handleRequest({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            title: 'Spoofed Placement',
            placements: [{ store: 'items', id: 'note-a', status: 'official' }],
          },
        },
      });
      assert.equal(offPl.result.isError, true);

      // Rejects missing target records cleanly with zero mutation
      const missing = await handleRequest({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            id: 'page-missing',
            topic: 'topic-alpha',
            title: 'Bad Refs',
            placements: [
              { store: 'items', id: 'note-a' },
              { store: 'items', id: 'does-not-exist' },
            ],
          },
        },
      });
      assert.equal(missing.result.isError, true);
      assert.equal(store.get('research', 'pages', 'page-missing'), null);
      assert.equal(store.list('research', 'placements').length, 0);

      // Rejects private/ store reference
      const privStore = await handleRequest({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            title: 'Private Ref',
            placements: [{ store: 'private/items', id: 'secret-1' }],
          },
        },
      });
      assert.equal(privStore.result.isError, true);

      // Creates page + ordered placements (respects explicit numeric `at`, normalised to 1..N)
      const created = await handleRequest({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            id: 'page-alpha',
            topic: 'topic-alpha',
            title: 'Alpha Reading Guide',
            preset_id: 'magazine-brief',
            summary: 'Ordered briefing for Alpha research.',
            placements: [
              { store: 'items', id: 'note-b', section: 'Background', at: 20 },
              { store: 'items', id: 'note-a', section: 'Overview', at: 10 },
              { store: 'livelists', id: 'll-risks', section: 'Risks', at: 30 },
            ],
          },
        },
      });
      assert.equal(created.result.isError, undefined);
      const sc1 = created.result.structuredContent;
      assert.equal(sc1.action, 'create');
      assert.equal(sc1.trust_status, 'not checked');
      assert.equal(sc1.source, 'ai');
      assert.equal(sc1.page.preset_id, 'magazine-brief');
      assert.deepEqual(
        sc1.placements.map((p) => [p.at, p.section, p.el.c, p.el.id, p.trust_status, p.source]),
        [
          [1, 'Overview', 'items', 'note-a', 'not checked', 'ai'],
          [2, 'Background', 'items', 'note-b', 'not checked', 'ai'],
          [3, 'Risks', 'livelists', 'll-risks', 'not checked', 'ai'],
        ],
      );
      assert.match(created.result.content[0].text, /Proposed page pages\/page-alpha/);

      // Canonical content was NOT mutated
      const noteAAfter = store.get('research', 'items', 'note-a');
      assert.equal(noteAAfter.rev, noteA.rev);
      assert.equal(noteAAfter.name, noteA.name);
      assert.equal(noteAAfter.note, noteA.note);

      // Re-propose with swapped order, new item note-c at position 1, and removed ll-risks/note-b
      const updated = await handleRequest({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            id: 'page-alpha',
            topic: 'topic-alpha',
            title: 'Alpha Reading Guide v2',
            placements: [
              { store: 'items', id: 'note-c', section: 'Summary' },
              { store: 'items', id: 'note-a', section: 'Deep Dive' },
            ],
          },
        },
      });
      assert.equal(updated.result.isError, undefined);
      const sc2 = updated.result.structuredContent;
      assert.equal(sc2.action, 'update');
      assert.equal(sc2.removedPlacementIds.length, 2);
      assert.equal(sc2.page.preset_id, 'magazine-brief');

      const storedPlacements = store
        .list('research', 'placements')
        .filter((p) => p.page === 'page-alpha')
        .sort((a, b) => a.at - b.at);
      assert.equal(storedPlacements.length, 2, 'stale placements removed with zero duplicates');
      assert.deepEqual(
        storedPlacements.map((p) => [p.at, p.section, p.el.id]),
        [
          [1, 'Summary', 'note-c'],
          [2, 'Deep Dive', 'note-a'],
        ],
      );

      // collectStudioSnapshot includes placements, livelists, and layouts
      const snapRes = await handleRequest({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'thoughtknot_app_snapshot', arguments: { topic: 'topic-alpha' } },
      });
      const snap = snapRes.result.structuredContent;
      assert.ok(Array.isArray(snap.placements) && snap.placements.length === 2);
      assert.ok(Array.isArray(snap.livelists) && snap.livelists.length === 1);
      assert.ok(Array.isArray(snap.layouts));
      assert.equal(snap.counts.placements, 2);
      assert.equal(snap.counts.livelists, 1);
      assert.equal(snap.counts.layouts, 0);

      // thoughtknot_compose_page composes the proposed page cleanly
      const composed = await handleRequest({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'thoughtknot_compose_page', arguments: { pageId: 'page-alpha' } },
      });
      assert.equal(composed.result.isError, undefined);
      assert.equal(composed.result.structuredContent.blocks.length, 2);
      assert.equal(composed.result.structuredContent.blocks[0].sourceRef.id, 'note-c');
    } finally {
      close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('thoughtknot_propose_page validates live mission targets through sqlcipher adapter', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-propose-page-sc-'));
  const fakeAdapter = {
    list: async () => [{ itemId: 'goal-live-1', etag: 'e1', payload: { title: 'Live Goal', status: 'active' } }],
    get: async ({ store, id }) =>
      store === 'goals' && id === 'goal-live-1'
        ? { itemId: 'goal-live-1', etag: 'e1', payload: { title: 'Live Goal', status: 'active' } }
        : null,
    backupStatus: async () => ({ count: 0, latest: null }),
  };
  try {
    const { handleRequest, close } = createStudioMcpHandler({
      vaultRoot: dir,
      configPath: path.join(dir, 'no-config.json'),
      sqlcipher: fakeAdapter,
    });
    try {
      const ok = await handleRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            title: 'Live Mission Brief',
            placements: [{ store: 'goals', id: 'goal-live-1', section: 'Goals' }],
          },
        },
      });
      assert.equal(ok.result.isError, undefined);
      assert.equal(ok.result.structuredContent.placements.length, 1);

      const miss = await handleRequest({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_page',
          arguments: {
            title: 'Missing Live Goal',
            placements: [{ store: 'goals', id: 'goal-missing' }],
          },
        },
      });
      assert.equal(miss.result.isError, true);
    } finally {
      close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildCuratedPublisherModel orders sections, switches presets, preserves stubs, clicks records, and falls back to live model', () => {
  const page = {
    id: 'page-topic',
    topic: 'topic-alpha',
    title: 'Alpha Brief',
    summary: 'Curated reading order',
    preset_id: 'tufte-doc',
  };
  const recordsByStore = {
    items: [
      { id: 'n1', name: 'First Note', note: 'Intro text', trust_status: 'not checked' },
      { id: 'n2', name: 'Second Note', note: 'Detail text', private_ref_id: 'priv-42', trust_status: 'my link' },
    ],
    risks: [{ id: 'r1', title: 'High Risk', severity: 'high', trust_status: 'not checked' }],
    boardels: [
      {
        id: 'ink-1',
        kind: 'ink',
        name: 'Sketch',
        pts: [
          [0, 0],
          [50, 20],
        ],
      },
    ],
  };
  const placements = [
    { id: 'pl-3', page: 'page-topic', at: 3, section: 'Risks', el: { c: 'livelists', id: 'll-1' } },
    { id: 'pl-1', page: 'page-topic', at: 1, section: 'Overview', el: { c: 'items', id: 'n1' } },
    { id: 'pl-2', page: 'page-topic', at: 2, section: 'Overview', el: { c: 'items', id: 'n2' } },
    { id: 'pl-4', page: 'page-topic', at: 4, section: 'Sketch', el: { c: 'boardels', id: 'ink-1' } },
  ];
  const livelists = [{ id: 'll-1', title: 'Active Risks', query: 'store:risks severity:high', view: 'table' }];
  const annotations = [{ id: 'a1', store: 'items', itemId: 'n1', kind: 'note', body: 'Check source' }];

  const mag = buildCuratedPublisherModel({
    page,
    placements,
    livelists,
    layouts: [],
    recordsByStore,
    annotations,
    presetId: 'magazine-brief',
  });
  assert.equal(mag.isCurated, true);
  assert.equal(mag.preset.preset_id, 'magazine-brief');
  assert.deepEqual(
    mag.blocks.map((b) => [b.at, b.section, b.title]),
    [
      [1, 'Overview', 'First Note'],
      [2, 'Overview', 'Second Note'],
      [3, 'Risks', 'Active Risks'],
      [4, 'Sketch', 'Sketch'],
    ],
  );
  assert.equal(mag.sections.length, 3, 'consecutive Overview blocks share one section group');
  assert.equal(mag.blocks[0].span, 'half');
  assert.equal(mag.blocks[1].privateStub.private_ref_id, 'priv-42');
  assert.equal(mag.blocks[2].span, 'full');
  assert.equal(mag.blocks[3].span, 'float-left');

  const dash = buildCuratedPublisherModel({
    page,
    placements,
    livelists,
    layouts: [],
    recordsByStore,
    presetId: 'dashboard-grid',
  });
  assert.equal(dash.blocks[0].span, 'third');
  assert.equal(dash.blocks[3].span, 'half');

  const freeform = buildCuratedPublisherModel({
    page,
    placements,
    livelists,
    layouts: [],
    recordsByStore,
    presetId: 'freeform-canvas',
  });
  assert.equal(freeform.preset.preset_id, 'freeform-canvas');
  assert.equal(freeform.blocks[3].span, 'full');

  // Render curated page with DOM stub and verify section headers + clickable blocks & table rows
  const prevDoc = globalThis.document;
  globalThis.document = makeDomStub();
  try {
    const container = globalThis.document.createElement('div');
    const clicks = [];
    renderPublisherPage(container, mag, { onSelectRecord: (store, rec) => clicks.push([store, rec.id]) });
    const allNodes = collectNodes(container);
    const secHeads = allNodes.filter((n) => n.className === 'tk-pub-section-head').map((n) => n.textContent);
    assert.deepEqual(secHeads, ['Overview', 'Risks', 'Sketch']);
    const stubs = allNodes.filter((n) => n.className === 'tk-pub-private-stub');
    assert.equal(stubs.length, 1);
    assert.ok(stubs[0].textContent.includes('Private dependency'));

    const cards = allNodes.filter((n) => n.className.includes('tk-pub-card'));
    cards[0].click();
    cards[3].click();
    const clickableRow = allNodes.find((n) => n.classList.contains('tk-pub-row-clickable'));
    clickableRow.click();
    assert.deepEqual(clicks, [
      ['items', 'n1'],
      ['boardels', 'ink-1'],
      ['risks', 'r1'],
    ]);
  } finally {
    globalThis.document = prevDoc;
  }

  // Fallback to buildLivePublisherModel when no curated page exists
  const fallback = buildCuratedPublisherModel({ page: null, recordsByStore, presetId: 'tufte-doc' });
  assert.equal(fallback.isCurated, false);
  assert.ok(fallback.blocks.some((b) => b.store === 'items' && b.record.id === 'n1'));
});

test('touched files contain zero unsafe DOM sinks or window.prompt calls', () => {
  const files = [
    path.join(PKG_DIR, 'src', 'publisher-mcp.mjs'),
    path.join(PKG_DIR, 'web', 'publisher-view.js'),
    path.join(PKG_DIR, 'web', 'mcp-app.js'),
    path.join(PKG_DIR, 'web', 'app.js'),
  ];
  const forbidden = /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b|window\.prompt\s*\(/;
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  for (const fp of files) {
    const src = stripComments(fs.readFileSync(fp, 'utf8'));
    assert.equal(forbidden.test(src), false, `Forbidden DOM sink or prompt found in ${path.relative(PKG_DIR, fp)}`);
  }
});
