// Requirements: storage_contract
// Regression tests for live Stage 2-4 bugs (#3167): Ink SVG viewBox/clamping, slash inserts,
// Main Studio mirrored Ideate items, and client/server Type: Note filtering.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CoreRepository } from '../src/core-repo.mjs';
import { searchCoreNodes } from '../src/core-repo-search-groupings.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { buildStage2JsBundle } from '../src/mcp-stage2-bundle.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import {
  bindInkSurfacePointers,
  createGlobalInkController,
  normalizePointsToBounds,
  renderInkOverlay,
  resolveInkTargetFromElement,
} from '../web/ink-anywhere.js';
import { evaluateClientSearch } from '../web/search-filter-ui.js';
import { pickRootNodeId, withRootFallbackPlacements } from '../web/stage2-slash-actions.js';
import { applyAutoLayout, makeTreeCallbacks, runSlash } from '../web/stage2-workspace-actions.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';

function makeClassList(el) {
  const tokens = () => new Set((el.className || '').split(/\s+/).filter(Boolean));
  const save = (s) => (el.className = [...s].join(' '));
  return {
    add: (...names) => {
      const s = tokens();
      names.forEach((n) => n && s.add(n));
      save(s);
    },
    remove: (...names) => {
      const s = tokens();
      names.forEach((n) => s.delete(n));
      save(s);
    },
    contains: (name) => tokens().has(name),
    toggle: (name, force) => {
      const s = tokens();
      const next = typeof force === 'boolean' ? force : !s.has(name);
      if (next) s.add(name);
      else s.delete(name);
      save(s);
      return next;
    },
  };
}

function makeFakeDoc() {
  const doc = { activeElement: null };
  const matches = (el, sel) => {
    if (!el || !sel) return false;
    if (sel.startsWith('.')) return (el.className || '').split(/\s+/).includes(sel.slice(1));
    if (sel === '[data-node-id]') return Boolean(el.dataset?.nodeId);
    return el.tagName === sel.toUpperCase();
  };
  function makeEl(tag, rect = { left: 0, top: 0, width: 691, height: 280 }) {
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      value: '',
      dataset: {},
      style: {},
      attrs: {},
      children: [],
      parentNode: null,
      get textContent() {
        return el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        if (v === '') el.children = [];
      },
      get lastChild() {
        return el.children.at(-1) || null;
      },
      setAttribute(k, v) {
        el.attrs[k] = String(v);
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) {
        return el.attrs[k] ?? null;
      },
      removeAttribute(k) {
        delete el.attrs[k];
      },
      appendChild(c) {
        if (c.parentNode && c.parentNode !== el) c.parentNode.removeChild(c);
        c.parentNode = el;
        el.children.push(c);
        return c;
      },
      append(...nodes) {
        nodes.forEach((n) => el.appendChild(n));
      },
      removeChild(c) {
        el.children = el.children.filter((x) => x !== c);
        if (c.parentNode === el) c.parentNode = null;
        return c;
      },
      replaceWith(next) {
        const p = el.parentNode;
        if (!p) return;
        const i = p.children.indexOf(el);
        if (i >= 0) {
          next.parentNode = p;
          p.children.splice(i, 1, next);
          el.parentNode = null;
        }
      },
      closest(sel) {
        for (let cur = el; cur; cur = cur.parentNode) if (matches(cur, sel)) return cur;
        return null;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (matches(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      addEventListener(t, fn) {
        listeners.set(t, [...(listeners.get(t) || []), fn]);
      },
      removeEventListener(t, fn) {
        listeners.set(
          t,
          (listeners.get(t) || []).filter((f) => f !== fn),
        );
      },
      dispatch(t, ev = {}) {
        const payload = { target: el, preventDefault() {}, stopPropagation() {}, ...ev };
        (listeners.get(t) || []).forEach((fn) => fn(payload));
      },
      getBoundingClientRect: () => rect,
    };
    el.classList = makeClassList(el);
    return el;
  }
  doc.createElement = (t) => makeEl(t);
  doc.createElementNS = (_ns, t) => makeEl(t);
  return doc;
}

function withResearchDb(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-live-bugs-'));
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

test('Bug 1: Ink overlay sets viewBox="0 0 1 1", preserveAspectRatio, non-scaling-stroke & clamps coords [0,1]', () => {
  const doc = makeFakeDoc();
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  renderInkOverlay({
    doc,
    svgEl: svg,
    visibleStrokes: [
      {
        stroke: {
          path_json: [
            [0.1, 0.2],
            [0.8, 0.9],
          ],
          color: '#facc15',
          width: 2.5,
        },
      },
    ],
  });
  assert.equal(svg.getAttribute('viewBox'), '0 0 1 1');
  assert.equal(svg.getAttribute('preserveAspectRatio'), 'none');
  const poly = svg.children[0];
  assert.equal(poly.tagName, 'POLYLINE');
  assert.equal(poly.getAttribute('vector-effect'), 'non-scaling-stroke');
  assert.equal(poly.getAttribute('stroke-width'), '2.5');

  // Out-of-bounds and non-finite coords clamp cleanly to [0, 1]
  const pts = normalizePointsToBounds(
    [
      [-50, -10],
      [345.5, 140],
      [999, 500],
      [Number.NaN, 140],
    ],
    { left: 0, top: 0, width: 691, height: 280 },
  );
  assert.deepEqual(pts, [
    [0, 0],
    [0.5, 0.5],
    [1, 1],
    [0, 0.5],
  ]);

  // Container ink measures full overlay surfaceEl instead of narrow child title element
  const surface = doc.createElement('div');
  surface.getBoundingClientRect = () => ({ left: 100, top: 50, width: 691, height: 280 });
  const container = doc.createElement('section');
  container.dataset.nodeId = 'workspace-main';
  const titleSpan = doc.createElement('span');
  titleSpan.getBoundingClientRect = () => ({ left: 110, top: 55, width: 120, height: 24 });
  container.appendChild(titleSpan);
  surface.appendChild(container);

  const resolved = resolveInkTargetFromElement(titleSpan, 'workspace-main', surface);
  assert.equal(resolved.anchorSpace, 'container');
  assert.equal(resolved.targetId, 'workspace-main');
  assert.equal(resolved.rect.width, 691);

  const committed = [];
  const ctrl = createGlobalInkController({ onCommitStroke: (p) => committed.push(p) });
  ctrl.toggleDrawMode(true);
  bindInkSurfacePointers({ surfaceEl: surface, inkController: ctrl, getContainerId: () => 'workspace-main' });
  surface.dispatch('pointerdown', { target: titleSpan, clientX: 200, clientY: 100 });
  surface.dispatch('pointermove', { clientX: 900, clientY: 400 });
  surface.dispatch('pointerup', {});
  assert.equal(committed.length, 1);
  const pathPts = committed[0].strokes[0].path_json;
  assert.ok(pathPts.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1));

  // stage2.css protects active drawing surface from text selection & touch scroll cancellation
  const css = fs.readFileSync(new URL('../web/stage2.css', import.meta.url), 'utf8');
  assert.match(css, /\.tk-stage2-body\.is-ink-drawing\s*\{[^}]*cursor:\s*crosshair/);

  // createStage2Workspace initializes ui.inkSvg with viewBox="0 0 1 1" and preserveAspectRatio="none"
  const host = doc.createElement('div');
  createStage2Workspace({ doc, hostEl: host, getZone: () => 'research', api: async () => ({}), setStatus: () => {} });
  const overlay = host.querySelector('.tk-ink-overlay');
  assert.equal(overlay.getAttribute('viewBox'), '0 0 1 1');
  assert.equal(overlay.getAttribute('preserveAspectRatio'), 'none');
});

test('Bug 2: /text, /note, /media, /data & other slash commands call create/placement/patch APIs and update state', async () => {
  const calls = [];
  const statuses = [];
  let seq = 0;
  const local = {
    nodes: [
      { id: 'workspace-main', role: 'container', kind: 'page', title: 'Main Studio', topic: 'workspace-main', rev: 1 },
      { id: 'n-existing', role: 'element', kind: 'note', title: 'Existing', topic: 'workspace-main', rev: 2 },
    ],
    placements: [{ id: 'p-existing', parent_id: 'workspace-main', child_id: 'n-existing', order_idx: 0, rev: 1 }],
    rootNodeId: 'workspace-main',
    activeContainerId: 'workspace-main',
    selectedNodeId: 'n-existing',
    focusFilter: null,
    inkVisibility: { globalVisible: true, containerVisible: {} },
  };
  let reloads = 0;
  const ctx = {
    local,
    api: async (url, opts = {}) => {
      calls.push({ url, method: opts.method || 'GET', body: opts.body });
      if (url.endsWith('/nodes') && opts.method === 'POST') {
        const node = { id: `new-${++seq}`, ...opts.body, rev: 1 };
        local.nodes.push(node);
        return { node };
      }
      if (url.includes('/revisions?')) return { revisions: [{ rev_id: 42, record_rev: 1 }] };
      return { ok: true };
    },
    coreBase: () => '/api/core/research',
    setStatus: (m) => statuses.push(m),
    loadStage: async () => (reloads += 1),
    renderStage: () => {},
    applyTemporaryOverride: () => {},
    toggleCalmMode: () => {},
  };

  for (const [cmd, expectedRole, expectedKind] of [
    ['/text', 'element', 'text'],
    ['/note', 'container', 'note'],
    ['/media', 'element', 'media'],
    ['/data', 'element', 'data'],
    ['/map', 'container', 'map'],
    ['/tab add', 'container', 'note'],
  ]) {
    calls.length = 0;
    await runSlash(ctx, cmd);
    const nodePost = calls.find((c) => c.url === '/api/core/research/nodes' && c.method === 'POST');
    const placePost = calls.find((c) => c.url === '/api/core/research/placements' && c.method === 'POST');
    assert.ok(nodePost, `${cmd} must POST /nodes`);
    assert.ok(placePost, `${cmd} must POST /placements`);
    assert.equal(nodePost.body.role, expectedRole);
    assert.equal(nodePost.body.kind, expectedKind);
    assert.equal(placePost.body.parent_id, 'workspace-main');
    assert.equal(local.selectedNodeId, `new-${seq}`);
  }
  assert.equal(reloads, 6);
  assert.ok(statuses.length === 6 && statuses.every((s) => s.startsWith('Inserted ')));

  // /span 2x1, /tab tearoff, /archive, /revert
  local.selectedNodeId = 'n-existing';
  await runSlash(ctx, '/span 2x1');
  assert.deepEqual(calls.at(-1).body.patch, { col_span: 2, row_span: 1 });
  await runSlash(ctx, '/tab tearoff');
  assert.deepEqual(calls.at(-1).body.patch, { col: 1 });
  await runSlash(ctx, '/archive');
  assert.deepEqual(calls.at(-1).body.patch, { lifecycle_status: 'archived' });
  await runSlash(ctx, '/revert');
  assert.deepEqual(calls.at(-1).body, { record_id: 'n-existing', target_rev_id: 42 });

  // Errors update status instead of throwing unhandled rejections
  ctx.api = async () => {
    throw new Error('offline');
  };
  await runSlash(ctx, '/text');
  assert.match(statuses.at(-1), /Slash command failed: offline/);
});

test('Bug 3: Main Studio renders mirrored Ideate items across all 7 layouts without mutating explicit placements', async () => {
  const nodes = [
    { id: 'grp-1', role: 'container', kind: 'grouping', title: 'Group A', topic: 'workspace-main', rev: 1 },
    {
      id: 'workspace-main',
      role: 'container',
      kind: 'topics',
      title: 'Main Studio',
      topic: 'workspace-main',
      default_layout: 'flow',
      rev: 1,
    },
    {
      id: 'vs-items-1',
      role: 'element',
      kind: 'items',
      title: 'Idea One',
      topic: 'workspace-main',
      content_json: '{"kind":"note","note":"First"}',
      properties_json: '{"_legacy_collection":"items"}',
      rev: 1,
    },
    {
      id: 'vs-items-2',
      role: 'element',
      kind: 'items',
      title: 'Idea Two',
      topic: 'workspace-main',
      content_json: '{"note":"Second"}',
      properties_json: '{"_legacy_collection":"items"}',
      rev: 1,
    },
    {
      id: 'vs-risks-1',
      role: 'element',
      kind: 'risks',
      title: 'Risk Record',
      topic: 'workspace-main',
      content_json: '{}',
      properties_json: '{"_legacy_collection":"risks"}',
      rev: 1,
    },
    {
      id: 'vs-items-other',
      role: 'element',
      kind: 'items',
      title: 'Other Topic',
      topic: 'other-topic',
      content_json: '{"kind":"note"}',
      properties_json: '{"_legacy_collection":"items"}',
      rev: 1,
    },
  ];
  const placements = [{ id: 'p-grp', parent_id: 'grp-1', child_id: 'vs-items-1', order_idx: 0, rev: 1 }];
  assert.equal(pickRootNodeId(nodes), 'workspace-main');

  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const rawMap = new Map([['grp-1', placements]]);
  const aug = withRootFallbackPlacements({ rootNodeId: 'workspace-main', nodes, placements }, nodesById, rawMap);
  assert.deepEqual(
    (aug.get('workspace-main') || []).map((p) => p.child_id),
    ['vs-items-1', 'vs-items-2'],
  );

  // Full workspace render across all 7 layouts shows both mirrored Ideate items
  const doc = makeFakeDoc();
  const host = doc.createElement('div');
  const apiCalls = [];
  const ws = createStage2Workspace({
    doc,
    hostEl: host,
    getZone: () => 'research',
    api: async (url, opts = {}) => {
      apiCalls.push({ url, method: opts.method || 'GET' });
      if (url.includes('/nodes?')) return { nodes };
      if (url.includes('/placements?')) return { placements };
      return {};
    },
    setStatus: () => {},
  });
  await ws.load();
  for (const mode of ['flow', 'columns', 'grid', 'spatial', 'tabs', 'table', 'chart']) {
    const sel = host
      .querySelectorAll('.tk-stage2-select')
      .find((x) => x.getAttribute('aria-label') === 'Container layout');
    sel.value = mode;
    sel.onchange();
    const body = host.querySelector('.tk-container-body');
    assert.ok(body.children.length >= 1, `layout ${mode} must render mirrored Ideate items in Main Studio`);
  }

  // Auto-layout and virtual tab tear-off never PATCH virtual placements
  await applyAutoLayout(
    {
      local: { rootNodeId: 'workspace-main', activeContainerId: 'workspace-main', nodes, placements, edges: [] },
      api: async (url, opts) => apiCalls.push({ url, method: opts.method }),
      coreBase: () => '/api/core/research',
      loadStage: async () => {},
      setStatus: () => {},
    },
    'tidy_grid',
  );
  const cbs = makeTreeCallbacks(
    {
      local: { activeContainerId: 'workspace-main' },
      api: async (url, opts) => apiCalls.push({ url, method: opts.method }),
      coreBase: () => '/api/core/research',
      setStatus: () => {},
      loadStage: async () => {},
      renderStage: () => {},
      renderInspector: () => {},
    },
    nodesById,
    nodes[1],
  );
  await cbs.onTearOffTab({ placementId: 'virtual-root-vs-items-1', expectedRev: 0, placementPatch: { col: 1 } });
  assert.equal(
    apiCalls.some((c) => c.method === 'PATCH'),
    false,
  );
});

test('Bug 4: Type: Note filter matches kind:note, kind:text, and Ideate kind:items notes (client + server)', () => {
  const sample = [
    { id: 'n-note', role: 'element', kind: 'note', title: 'Core Note', topic: 't', content_json: '{}' },
    { id: 'n-text', role: 'element', kind: 'text', title: 'Text Block', topic: 't', content_json: '{}' },
    {
      id: 'vs-note',
      role: 'element',
      kind: 'items',
      title: 'Ideate Note',
      topic: 't',
      content_json: '{"kind":"note","note":"hi"}',
      properties_json: '{"_legacy_collection":"items"}',
    },
    {
      id: 'vs-untyped',
      role: 'element',
      kind: 'items',
      title: 'Untyped Item',
      topic: 't',
      content_json: '{"note":"hi"}',
      properties_json: '{"_legacy_collection":"items"}',
    },
    {
      id: 'vs-outcome',
      role: 'element',
      kind: 'items',
      title: 'Outcome Item',
      topic: 't',
      content_json: '{"kind":"outcome"}',
      properties_json: '{"_legacy_collection":"items"}',
    },
    {
      id: 'vs-timeline',
      role: 'element',
      kind: 'items',
      title: 'Timeline Legacy',
      topic: 't',
      content_json: '{}',
      properties_json: '{"_legacy_collection":"timelines"}',
    },
    { id: 'n-outcome', role: 'element', kind: 'outcome', title: 'Outcome', topic: 't', content_json: '{}' },
    { id: 'n-grouping', role: 'container', kind: 'grouping', title: 'Group', topic: 't', content_json: '{}' },
  ];

  const clientIds = evaluateClientSearch({ nodes: sample, params: { kinds: ['note'] } }).matches.map((m) => m.node.id);
  assert.deepEqual(clientIds.sort(), ['n-note', 'n-text', 'vs-note', 'vs-untyped']);

  withResearchDb((studioDb, repo) => {
    for (const s of sample) repo.createNode(s, { actorKind: 'human' });
    const serverIds = searchCoreNodes(studioDb, { kinds: ['note'] })
      .results.map((r) => r.id)
      .sort();
    assert.deepEqual(serverIds, ['n-note', 'n-text', 'vs-note', 'vs-untyped']);
  });

  // MCP Stage 2 inline bundle includes stage2-slash-actions.js in valid topological order
  const bundle = buildStage2JsBundle(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../web'));
  assert.ok(bundle.includes('./stage2-slash-actions.js'));
});
