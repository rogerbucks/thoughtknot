// Requirements: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { attachNodeTags, getNodeTags, removeNodeTag } from '../src/core-repo-tags-focus.mjs';
import { createStudioServer } from '../src/server.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import {
  applyFocusFilterToCreate,
  applyFocusFilterVisuals,
  bindPeekAllKeyboard,
  evaluateFocusFilter,
  formatFocusSummary,
  renderFocusFilterRibbon,
} from '../web/focus-filter.js';
import { extractNodeTags, filterTagSuggestions, normalizeClientTag, renderTagEditor } from '../web/tags-ui.js';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startTestServer() {
  const dir = makeTmpDir('tk-tags-focus-');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const accessSecret = 'tags-focus-secret-0123456789';
  const srv = createStudioServer({
    spaces: null,
    vaultRoot: path.join(dir, 'vault'),
    configDir: path.join(dir, 'config'),
    accessSecret,
    researchKeyHex,
    dbPollMs: 0,
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    dir,
    baseUrl,
    accessSecret,
    async close() {
      await new Promise((resolve) => srv.server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function login(baseUrl, secret) {
  const r = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret }),
  });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const { csrf } = await r.json();
  return { cookie, csrf };
}

async function reqJson(baseUrl, pathname, { method = 'GET', body, cookie, csrf } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (csrf) headers['x-thoughtknot-csrf'] = csrf;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}

function makeEl(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    value: '',
    dataset: {},
    attrs: {},
    children: [],
    classList: {
      add(c) {
        if (!el.className.split(' ').includes(c)) el.className = `${el.className} ${c}`.trim();
      },
      remove(c) {
        el.className = el.className
          .split(' ')
          .filter((x) => x !== c)
          .join(' ');
      },
      toggle(c, force) {
        if (force) this.add(c);
        else this.remove(c);
      },
      contains(c) {
        return el.className.split(' ').includes(c);
      },
    },
    setAttribute(k, v) {
      el.attrs[k] = String(v);
    },
    removeAttribute(k) {
      delete el.attrs[k];
    },
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) el.appendChild(n);
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (sel === '[data-node-id]' && ch.dataset?.nodeId) out.push(ch);
          else if (sel.startsWith('.') && ch.className.split(' ').includes(sel.slice(1))) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
  };
  return el;
}

test('HTTP API #3116 & #3117: system-wide tags CRUD/autocomplete and 0-3 hop Focus Filter', async () => {
  const env = await startTestServer();
  try {
    const { cookie, csrf } = await login(env.baseUrl, env.accessSecret);

    // Create a chain of 4 connected nodes: n0 -> n1 -> n2 -> n3, plus unrelated n4
    for (const [id, topic] of [
      ['n0', 'mission-1'],
      ['n1', 'mission-1'],
      ['n2', 'mission-2'],
      ['n3', 'mission-2'],
      ['n4', 'mission-3'],
    ]) {
      const r = await reqJson(env.baseUrl, '/api/core/research/nodes', {
        method: 'POST',
        cookie,
        csrf,
        body: { id, role: 'element', kind: 'text', title: `Node ${id}`, topic },
      });
      assert.equal(r.status, 201);
    }
    for (const [from_id, to_id] of [
      ['n0', 'n1'],
      ['n1', 'n2'],
      ['n2', 'n3'],
    ]) {
      await reqJson(env.baseUrl, '/api/core/research/edges', {
        method: 'POST',
        cookie,
        csrf,
        body: { from_id, to_id, kind: 'links_to' },
      });
    }

    // Attach normalized tags to n0 and n1
    const t0 = await reqJson(env.baseUrl, '/api/core/research/nodes/n0/tags', {
      method: 'POST',
      cookie,
      csrf,
      body: { tags: ['#Pricing', 'High Priority'] },
    });
    assert.equal(t0.status, 200);
    assert.deepEqual(t0.data.tags, ['high-priority', 'pricing']);
    assert.deepEqual(JSON.parse(t0.data.node.properties_json).tags, ['high-priority', 'pricing']);

    await reqJson(env.baseUrl, '/api/core/research/nodes/n1/tags', {
      method: 'POST',
      cookie,
      csrf,
      body: { tag: 'pricing' },
    });

    // Invalid tag refused
    const badTag = await reqJson(env.baseUrl, '/api/core/research/nodes/n0/tags', {
      method: 'POST',
      cookie,
      csrf,
      body: { tag: '!!!' },
    });
    assert.equal(badTag.status, 400);

    // Autocomplete list ordered by usage count
    const allTags = await reqJson(env.baseUrl, '/api/core/research/tags?q=pri', { cookie });
    assert.equal(allTags.status, 200);
    assert.equal(allTags.data.tags[0].tag, 'pricing');
    assert.equal(allTags.data.tags[0].count, 2);

    // Focus Filter: direct (0 hops) on topic=mission-1 + tag=high-priority -> only n0
    const f0 = await reqJson(env.baseUrl, '/api/core/research/focus-filter', {
      method: 'POST',
      cookie,
      csrf,
      body: { topic: 'mission-1', tags: ['high-priority'], hops: 0 },
    });
    assert.equal(f0.status, 200);
    assert.equal(f0.data.directCount, 1);
    assert.equal(f0.data.visibleCount, 1);
    assert.equal(f0.data.totalCount, 5);

    // 1 hop -> n0 (0) + n1 (1)
    const f1 = await reqJson(env.baseUrl, '/api/core/research/focus-filter', {
      method: 'POST',
      cookie,
      csrf,
      body: { topic: 'mission-1', tags: ['high-priority'], hops: 1 },
    });
    assert.equal(f1.data.visibleCount, 2);
    assert.equal(f1.data.hopByNodeId.n0, 0);
    assert.equal(f1.data.hopByNodeId.n1, 1);

    // 3 hops -> n0, n1, n2, n3 (still excludes unrelated n4)
    const f3 = await reqJson(env.baseUrl, '/api/core/research/focus-filter', {
      method: 'POST',
      cookie,
      csrf,
      body: { topic: 'mission-1', tags: ['high-priority'], hops: 3 },
    });
    assert.equal(f3.data.visibleCount, 4);
    assert.equal(f3.data.hopByNodeId.n3, 3);
    assert.equal(f3.data.hopByNodeId.n4, undefined);

    // Invalid hops refused
    const badHops = await reqJson(env.baseUrl, '/api/core/research/focus-filter', {
      method: 'POST',
      cookie,
      csrf,
      body: { topic: 'mission-1', hops: 4 },
    });
    assert.equal(badHops.status, 400);

    // Remove tag
    const rm = await reqJson(env.baseUrl, '/api/core/research/nodes/n0/tags/high-priority', {
      method: 'DELETE',
      cookie,
      csrf,
    });
    assert.equal(rm.status, 200);
    assert.deepEqual(rm.data.tags, ['pricing']);
  } finally {
    await env.close();
  }
});

test('Frontend #3116 & #3117: tag autocomplete, auto-attach on create, 0-3 hop evaluation, ribbon, tinted border & Alt peek-all', () => {
  assert.equal(normalizeClientTag(' #Pricing Plan '), 'pricing-plan');
  assert.equal(normalizeClientTag('!!!'), '');

  const nodes = [
    { id: 'a', topic: 'm1', kind: 'text', properties_json: '{"tags":["pricing","q4"]}' },
    { id: 'b', topic: 'm2', kind: 'text', properties_json: '{"tags":["ops"]}' },
    { id: 'c', topic: 'm2', kind: 'text', properties_json: '{}' },
    { id: 'd', topic: 'm3', kind: 'text', properties_json: '{}' },
  ];
  const edges = [
    { from_id: 'a', to_id: 'b', kind: 'links_to' },
    { from_id: 'b', to_id: 'c', kind: 'links_to' },
  ];

  assert.deepEqual(extractNodeTags(nodes[0]), ['pricing', 'q4']);
  const suggestions = filterTagSuggestions(
    [
      { tag: 'pricing', count: 5 },
      { tag: 'privacy', count: 2 },
    ],
    'pri',
    ['pricing'],
  );
  assert.deepEqual(
    suggestions.map((s) => s.tag),
    ['privacy'],
  );

  // Focus filter evaluation across hops
  const ev0 = evaluateFocusFilter({
    nodes,
    edges,
    placements: [],
    filter: { topic: 'm1', tags: ['pricing'], hops: 0 },
  });
  assert.equal(ev0.directCount, 1);
  assert.equal(ev0.visibleCount, 1);
  assert.equal(ev0.hiddenCount, 3);
  assert.ok(formatFocusSummary(ev0).includes('showing 1 of 4'));
  assert.equal(formatFocusSummary({ active: false, totalCount: 1 }), 'Showing the only item');
  assert.equal(formatFocusSummary({ active: false, totalCount: 4 }), 'Showing all 4 items');

  const ev2 = evaluateFocusFilter({
    nodes,
    edges,
    placements: [],
    filter: { topic: 'm1', tags: ['pricing'], hops: 2 },
  });
  assert.equal(ev2.visibleCount, 3);
  assert.equal(ev2.hopByNodeId.get('a'), 0);
  assert.equal(ev2.hopByNodeId.get('b'), 1);
  assert.equal(ev2.hopByNodeId.get('c'), 2);
  assert.equal(ev2.hopByNodeId.has('d'), false);

  // Auto-attach on create inherits exact-match criteria
  const created = applyFocusFilterToCreate(
    { role: 'element', kind: 'text', title: 'New note', topic: 'default', properties_json: {} },
    { topic: 'm1', context_id: 'ctx-1', tags: ['pricing', 'q4'], hops: 1 },
  );
  assert.equal(created.nodePayload.topic, 'm1');
  assert.equal(created.nodePayload.context_id, 'ctx-1');
  assert.deepEqual(created.nodePayload.properties_json.tags, ['pricing', 'q4']);
  assert.deepEqual(created.inheritedChips, ['topic:m1', 'context:ctx-1', '#pricing', '#q4']);

  // Ribbon, tag editor, viewport tint & hold-Alt Peek All
  const doc = { createElement: (t) => makeEl(t) };
  const ribbonHost = doc.createElement('div');
  renderFocusFilterRibbon({ doc, targetEl: ribbonHost, evaluation: ev2, topics: ['m1', 'm2'], allTags: ['pricing'] });
  const pill = ribbonHost.querySelector('.tk-focus-pill');
  assert.equal(pill.textContent, 'Showing 3 of 4 — filtered');

  const tagHost = doc.createElement('div');
  renderTagEditor({ doc, targetEl: tagHost, node: nodes[0], allTags: [{ tag: 'privacy', count: 2 }] });
  assert.equal(tagHost.querySelectorAll('.tk-tag-chip').length, 2);

  const stageEl = doc.createElement('div');
  const treeEl = doc.createElement('div');
  for (const id of ['a', 'b', 'd']) {
    const card = doc.createElement('div');
    card.dataset.nodeId = id;
    treeEl.appendChild(card);
  }
  applyFocusFilterVisuals({ hostEl: stageEl, treeHost: treeEl, evaluation: ev2, peekingAll: false });
  assert.equal(stageEl.classList.contains('is-focus-filtered'), true);
  assert.equal(treeEl.children[0].classList.contains('tk-focus-direct'), true);
  assert.equal(treeEl.children[1].classList.contains('tk-focus-hop'), true);
  assert.equal(treeEl.children[2].classList.contains('tk-focus-hidden'), true);

  applyFocusFilterVisuals({ hostEl: stageEl, treeHost: treeEl, evaluation: ev2, peekingAll: true });
  assert.equal(stageEl.classList.contains('is-focus-peeking'), true);
  assert.equal(treeEl.children[2].classList.contains('tk-focus-peeked'), true);

  // Hold-Alt keyboard binding
  const listeners = {};
  const fakeWin = {
    addEventListener: (k, fn) => (listeners[k] = fn),
    removeEventListener: (k) => delete listeners[k],
  };
  let peekState = false;
  const unbind = bindPeekAllKeyboard({ win: fakeWin, isActive: () => true, onPeekChange: (v) => (peekState = v) });
  listeners.keydown({ key: 'Alt' });
  assert.equal(peekState, true);
  listeners.keyup({ key: 'Alt' });
  assert.equal(peekState, false);
  unbind();
});

test('adding or removing a tag keeps the tags that only the properties of a note hold', (t) => {
  const dir = makeTmpDir('tk-tags-kept-');
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, keyHex: 'c3'.repeat(32) });
  t.after(() => {
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { researchDb: db, researchRepo: repo } = coordinator;
  const tags = ['Raised Beds', 'soil', 'what?'];
  repo.createNode({
    id: 'beds',
    role: 'container',
    kind: 'note',
    title: 'Beds',
    topic: 'garden',
    properties_json: { tags },
  });
  const stored = () => JSON.parse(repo.getNode('beds').properties_json).tags;
  assert.deepEqual(attachNodeTags(db, 'beds', 'spring').tags, ['raised-beds', 'soil', 'spring']);
  assert.deepEqual(stored(), ['raised-beds', 'soil', 'spring', 'what?']);
  assert.deepEqual(removeNodeTag(db, 'beds', 'soil').tags, ['raised-beds', 'spring']);
  assert.deepEqual(stored(), ['raised-beds', 'spring', 'what?']);
  assert.deepEqual(getNodeTags(db, 'beds'), ['raised-beds', 'spring']);
});
