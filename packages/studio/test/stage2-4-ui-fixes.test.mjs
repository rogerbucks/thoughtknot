// Requirements: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  bindInkSurfacePointers,
  commitObjectInk,
  createGlobalInkController,
  fetchInkForTarget,
  updateNodeBlocks,
} from '../web/ink-anywhere.js';
import { renderFocusFilterRibbon } from '../web/focus-filter.js';
import { isMediaBlockPrivacyBlocked, renderUnifiedMultimediaBody } from '../web/multimedia-block-view.js';
import { renderSearchFilterBar } from '../web/search-filter-ui.js';
import { makeTreeCallbacks, renderFocusSection } from '../web/stage2-workspace-actions.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';

function makeClassList(el) {
  const tokens = () => new Set((el.className || '').split(/\s+/).filter(Boolean));
  const save = (set) => {
    el.className = [...set].join(' ');
  };
  return {
    add: (...names) => {
      const s = tokens();
      for (const n of names) if (n) s.add(n);
      save(s);
    },
    remove: (...names) => {
      const s = tokens();
      for (const n of names) s.delete(n);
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

function matchesSelector(el, sel) {
  if (!el || !sel) return false;
  if (sel.startsWith('.')) return (el.className || '').split(/\s+/).includes(sel.slice(1));
  if (sel === '[data-node-id]') return Boolean(el.dataset?.nodeId);
  return el.tagName === sel.toUpperCase();
}

function makeFakeDoc() {
  const doc = { activeElement: null };
  function makeEl(tag) {
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      value: '',
      type: '',
      placeholder: '',
      title: '',
      dataset: {},
      style: {},
      attrs: {},
      children: [],
      parentNode: null,
      selectionStart: 0,
      selectionEnd: 0,
      focused: false,
      get textContent() {
        return el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        if (v === '') el.children = [];
      },
      get lastChild() {
        return el.children.length > 0 ? el.children[el.children.length - 1] : null;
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
      appendChild(child) {
        if (child.parentNode && child.parentNode !== el) {
          child.parentNode.removeChild(child);
        } else if (child.parentNode === el) {
          el.children = el.children.filter((c) => c !== child);
        }
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      removeChild(child) {
        el.children = el.children.filter((c) => c !== child);
        if (child.parentNode === el) child.parentNode = null;
        return child;
      },
      replaceWith(next) {
        const parent = el.parentNode;
        if (!parent) return;
        const idx = parent.children.indexOf(el);
        if (idx >= 0) {
          next.parentNode = parent;
          parent.children.splice(idx, 1, next);
          el.parentNode = null;
        }
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const c of node.children || []) {
            if (matchesSelector(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        listeners.set(
          type,
          arr.filter((f) => f !== fn),
        );
      },
      dispatch(type, ev = {}) {
        const payload = { target: el, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of listeners.get(type) || []) fn(payload);
      },
      focus() {
        el.focused = true;
        doc.activeElement = el;
      },
      setSelectionRange(start, end) {
        el.selectionStart = start;
        el.selectionEnd = end;
      },
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 50 }),
    };
    el.classList = makeClassList(el);
    return el;
  }
  doc.createElement = (tag) => makeEl(tag);
  doc.createElementNS = (_ns, tag) => makeEl(tag);
  return doc;
}

function makeWorkspaceFixture(zone = 'private') {
  const doc = makeFakeDoc();
  const hostEl = doc.createElement('div');
  const inspectorEl = doc.createElement('div');
  const calls = [];
  let activeZone = zone;

  const data = {
    nodes: [
      { id: 'c-root', role: 'container', kind: 'page', title: 'Root Page', default_layout: 'flow', rev: 1 },
      {
        id: 'n-mm',
        role: 'element',
        kind: 'note',
        title: 'Private Photo Note',
        topic: 'health',
        rev: 1,
        content_json: JSON.stringify({
          blocks: [
            { type: 'image', src: '/private/scan.png', alt: 'Private scan', privacy_tier: 'tier1_private' },
            { type: 'data', title: 'Vitals', fields: { pulse: 62, status: 'ok' } },
          ],
        }),
        properties_json: '{}',
      },
    ],
    placements: [{ id: 'p-1', parent_id: 'c-root', child_id: 'n-mm', sort_order: 0, rev: 1 }],
    edges: [{ id: 'e-ink', from_id: 'ink-1', to_id: 'n-mm', kind: 'annotates', anchor_space: 'element' }],
    view_overrides: [],
    ink_strokes: [
      {
        stroke_id: 'st-1',
        ink_node_id: 'ink-1',
        coord_unit: 'norm',
        path_json: [
          [0.1, 0.2],
          [0.8, 0.7],
        ],
        color: '#facc15',
        width: 2,
      },
    ],
    timelines: [],
    cues: [],
    tags: [],
  };

  const api = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body });
    if (url.includes('/nodes?')) return { nodes: data.nodes };
    if (url.includes('/placements?')) return { placements: data.placements };
    if (url.includes('/edges?')) return { edges: data.edges };
    if (url.includes('/view-overrides?')) return { view_overrides: data.view_overrides };
    if (url.includes('/ink-strokes?')) return { ink_strokes: data.ink_strokes };
    if (url.includes('/timelines?')) return { timelines: data.timelines };
    if (url.includes('/timeline-cues?')) return { cues: data.cues };
    if (url.includes('/tags?')) return { tags: data.tags };
    return { ok: true };
  };

  const statuses = [];
  const ws = createStage2Workspace({
    doc,
    hostEl,
    inspectorEl,
    getZone: () => activeZone,
    api,
    setStatus: (msg) => statuses.push(msg),
  });
  return { doc, hostEl, inspectorEl, calls, statuses, ws, setZone: (z) => (activeZone = z) };
}

test('Fix 1: stage2-workspace passes activeZone, inkStrokes, and inkVisible into renderContainerTree', async () => {
  const fx = makeWorkspaceFixture('private');
  await fx.ws.load();

  // Private zone must NOT falsely lock Tier 1 private media
  assert.equal(fx.hostEl.querySelectorAll('.tk-mm-privacy-lock').length, 0);
  assert.equal(fx.hostEl.querySelectorAll('.tk-mm-image').length, 1);

  // Element-attached ink badge must render inside unified multimedia block
  const inkBadge = fx.hostEl.querySelector('.tk-mm-ink-attached');
  assert.ok(inkBadge);
  assert.equal(inkBadge.classList.contains('is-hidden'), false);

  // Switching to research zone locks Tier 1 private media
  fx.setZone('research');
  fx.ws.render();
  assert.equal(fx.hostEl.querySelectorAll('.tk-mm-privacy-lock').length, 1);
  assert.equal(fx.hostEl.querySelectorAll('.tk-mm-image').length, 0);

  // Toggling Global Ink off marks element-attached ink badge hidden without deleting strokes
  const globalBtn = fx.hostEl
    .querySelector('.tk-ink-controls')
    .children.find((b) => b.textContent.startsWith('Global Ink:'));
  assert.ok(globalBtn);
  globalBtn.onclick();
  assert.equal(fx.hostEl.querySelector('.tk-mm-ink-attached').classList.contains('is-hidden'), true);
});

test('Fix 2: Global Ink Review drawMode toggle, pointer commit, Stage 4 API helpers & hardened privacy check', async () => {
  const fx = makeWorkspaceFixture('research');
  await fx.ws.load();

  const drawBtn = fx.hostEl.querySelector('.tk-ink-draw-toggle');
  assert.ok(drawBtn);
  assert.equal(drawBtn.textContent, 'Ink Review: Off');
  assert.equal(drawBtn.getAttribute('aria-pressed'), 'false');

  // Toggle draw mode ON via UI button
  drawBtn.onclick();
  const drawBtnOn = fx.hostEl.querySelector('.tk-ink-draw-toggle');
  assert.equal(drawBtnOn.textContent, 'Ink Review: Drawing');
  assert.equal(drawBtnOn.getAttribute('aria-pressed'), 'true');
  assert.equal(fx.hostEl.querySelector('.tk-ink-overlay').classList.contains('is-drawing'), true);
  assert.equal(fx.hostEl.querySelector('.tk-stage2-body').classList.contains('is-ink-drawing'), true);

  // Draw on a card element -> posts normalized stroke to /api/core/research/ink/annotate
  const stageBody = fx.hostEl.querySelector('.tk-stage2-body');
  const card = fx.hostEl.querySelectorAll('[data-node-id]').find((el) => el.dataset.nodeId === 'n-mm');
  assert.ok(card);
  stageBody.dispatch('pointerdown', { target: card, clientX: 20, clientY: 30 });
  stageBody.dispatch('pointermove', { clientX: 60, clientY: 45 });
  stageBody.dispatch('pointerup', {});

  const annotateCall = fx.calls.find((c) => c.url === '/api/core/research/ink/annotate' && c.method === 'POST');
  assert.ok(annotateCall);
  assert.equal(annotateCall.body.target_id, 'n-mm');
  assert.equal(annotateCall.body.anchor_space, 'element');
  assert.equal(annotateCall.body.strokes[0].coord_unit, 'norm');

  // Stage 4 target ink loader & blocks updater
  await fx.ws.loadTargetInk('n-mm', 'element');
  const getInkCall = fx.calls.find((c) => c.url === '/api/core/research/ink/for-target/n-mm?anchor_space=element');
  assert.ok(getInkCall);

  await fx.ws.updateNodeBlocks('n-mm', { expected_rev: 1, append_blocks: [{ type: 'rich_text', text: 'Hi' }] });
  const blocksCall = fx.calls.find((c) => c.url === '/api/core/research/nodes/n-mm/blocks' && c.method === 'POST');
  assert.ok(blocksCall);

  // Standalone helpers & pointer ignore when drawMode is off
  const seen = [];
  const apiStub = async (url, opts) => (seen.push({ url, opts }), {});
  await commitObjectInk(apiStub, '/api/core/research', { target_id: 'x' });
  await fetchInkForTarget(apiStub, '/api/core/research', 'x');
  await updateNodeBlocks(apiStub, '/api/core/research', 'x', { blocks: [] });
  assert.equal(seen.length, 3);

  let committed = 0;
  const ctrl = createGlobalInkController({ onCommitStroke: () => (committed += 1) });
  const surface = fx.doc.createElement('div');
  const unbind = bindInkSurfacePointers({ surfaceEl: surface, inkController: ctrl, getContainerId: () => 'c-root' });
  surface.dispatch('pointerdown', { target: surface, clientX: 1, clientY: 2 });
  surface.dispatch('pointermove', { clientX: 5, clientY: 6 });
  surface.dispatch('pointerup', {});
  assert.equal(committed, 0);
  unbind();

  // Hardened Tier 1 privacy check across src/url/path/href, encoded, uppercase, backslashes
  assert.equal(isMediaBlockPrivacyBlocked({ src: '/%2FPRIVATE%2Fsecret.png' }, { activeZone: 'research' }), true);
  assert.equal(isMediaBlockPrivacyBlocked({ url: '/%252fprivate%252fid.pdf' }, { activeZone: 'research' }), true);
  assert.equal(isMediaBlockPrivacyBlocked({ path: 'vault\\Private\\doc.pdf' }, { activeZone: 'research' }), true);
  assert.equal(isMediaBlockPrivacyBlocked({ href: 'https://x.local/private/a.png' }, { activeZone: 'research' }), true);
  assert.equal(isMediaBlockPrivacyBlocked({ src: '/%E0%A4%A/safe.png' }, { activeZone: 'research' }), false);
  assert.equal(isMediaBlockPrivacyBlocked({ url: '/%2Fprivate%2Fscan.png' }, { activeZone: 'private' }), false);
});

test('Fix 3: search input keeps identity, focus & caret across keystrokes and sibling re-renders', () => {
  const doc = makeFakeDoc();
  const focusHost = doc.createElement('div');
  const local = {
    nodes: [
      { id: 'n1', role: 'element', kind: 'note', title: 'Alpha Brief', topic: 'ops', content_json: '{}' },
      { id: 'n2', role: 'element', kind: 'note', title: 'Beta Notes', topic: 'ops', content_json: '{}' },
      { id: 'g1', role: 'container', kind: 'grouping', title: 'Set A', topic: 'ops', persistence: 'ephemeral' },
    ],
    placements: [{ id: 'p1', parent_id: 'g1', child_id: 'n1' }],
    edges: [],
    tags: [],
    focusFilter: null,
    peekingAll: false,
    searchQuery: '',
    searchParams: { q: '' },
    activeGroupingId: null,
    selectedNodeId: null,
    rootNodeId: 'g1',
    activeContainerId: 'g1',
  };
  const ctx = {
    doc,
    ui: { focusHost },
    local,
    api: async () => ({}),
    coreBase: () => '/api/core/research',
    setStatus: () => {},
    loadStage: async () => {},
    renderStage: () => renderFocusSection(ctx),
  };

  renderFocusSection(ctx);
  const input1 = focusHost.querySelector('.tk-search-input');
  assert.ok(input1);
  input1.focus();
  input1.value = 'Alp';
  input1.setSelectionRange(3, 3);
  input1.oninput();

  const input2 = focusHost.querySelector('.tk-search-input');
  assert.equal(input2, input1);
  assert.equal(doc.activeElement, input1);
  assert.equal(input2.selectionStart, 3);
  assert.equal(input2.selectionEnd, 3);
  assert.equal(focusHost.querySelector('.tk-search-count').textContent, '1 match');
  assert.equal(focusHost.querySelectorAll('.tk-groupings-bar').length, 1);

  // Direct renderFocusFilterRibbon on a shared host leaves sibling search bar intact
  const shared = doc.createElement('div');
  renderFocusFilterRibbon({
    doc,
    targetEl: shared,
    evaluation: { active: false, totalCount: 2, filter: { tags: [], hops: 0 } },
  });
  renderSearchFilterBar({
    doc,
    targetEl: shared,
    params: { q: 'hi' },
    evaluation: { active: true, count: 1, matches: [] },
  });
  const sharedInput = shared.querySelector('.tk-search-input');
  renderFocusFilterRibbon({
    doc,
    targetEl: shared,
    evaluation: { active: false, totalCount: 3, filter: { tags: [], hops: 0 } },
  });
  assert.equal(shared.querySelector('.tk-search-input'), sharedInput);

  // Fallback focus/caret restore when bar must be mounted on a fresh container
  const freshHost = doc.createElement('div');
  renderSearchFilterBar({
    doc,
    targetEl: freshHost,
    params: { q: 'hello' },
    evaluation: { active: true, count: 0, matches: [] },
  });
  assert.equal(doc.activeElement, freshHost.querySelector('.tk-search-input'));
  assert.equal(doc.activeElement.selectionStart, 3);
  assert.equal(doc.activeElement.selectionEnd, 3);
});

test('Fix 4: multimedia-block-view renders data blocks via renderDataFieldsGrid', () => {
  const doc = makeFakeDoc();
  const node = {
    id: 'n-data',
    kind: 'note',
    content_json: JSON.stringify({
      blocks: [
        { type: 'data', title: 'Summary', fields: { score: 98, meta: { env: 'local' } } },
        { type: 'data', data: { unit: 'ms', value: 12 } },
        { type: 'data', label: 'Inline', count: 4 },
        { type: 'data' },
      ],
    }),
  };
  const rendered = renderUnifiedMultimediaBody({ doc, node, activeZone: 'research' });
  const dataBlocks = rendered.querySelectorAll('.tk-mm-data-block');
  assert.equal(dataBlocks.length, 3);
  assert.equal(dataBlocks[0].querySelector('.tk-mm-data-title').textContent, 'Summary');
  assert.ok(dataBlocks[0].querySelectorAll('.tk-mm-field-val').some((d) => d.textContent === '{"env":"local"}'));
  assert.equal(dataBlocks[2].querySelector('.tk-mm-data-title').textContent, 'Inline');
});

test('Fix 5: onEditCell safely parses object, malformed, array, null, and JSON string properties_json', async () => {
  const patches = [];
  const nodes = [
    { id: 'n-obj', rev: 1, properties_json: { owner: 'Alice' } },
    { id: 'n-bad', rev: 2, properties_json: '{not valid json' },
    { id: 'n-arr', rev: 3, properties_json: '[1, 2, 3]' },
    { id: 'n-null', rev: 4, properties_json: null },
    { id: 'n-str', rev: 5, properties_json: '{"role":"lead"}' },
  ];
  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const cbs = makeTreeCallbacks(
    {
      local: {
        activeContainerId: 'c-1',
        activeTabByContainer: new Map(),
        collapsedIds: new Set(),
        unrolledMirrorPaths: new Set(),
        steppedInIds: new Set(),
      },
      api: async (url, opts) => (patches.push({ url, body: opts.body }), { ok: true }),
      coreBase: () => '/api/core/research',
      setStatus: () => {},
      loadStage: async () => {},
      renderStage: () => {},
      renderInspector: () => {},
    },
    nodesById,
    { id: 'c-1' },
  );

  await cbs.onEditCell('n-obj', 'status', 'done');
  await cbs.onEditCell('n-bad', 'status', 'fixed');
  await cbs.onEditCell('n-arr', 'status', 'clean');
  await cbs.onEditCell('n-null', 'status', 'new');
  await cbs.onEditCell('n-str', 'status', 'ok');

  assert.deepEqual(patches[0].body.patch.properties_json, { owner: 'Alice', status: 'done' });
  assert.deepEqual(patches[1].body.patch.properties_json, { status: 'fixed' });
  assert.deepEqual(patches[2].body.patch.properties_json, { status: 'clean' });
  assert.deepEqual(patches[3].body.patch.properties_json, { status: 'new' });
  assert.deepEqual(patches[4].body.patch.properties_json, { role: 'lead', status: 'ok' });
});

test('Guards: edited web files stay <= 390 lines and contain zero unsafe HTML/eval sinks', () => {
  const files = [
    '../web/stage2-workspace.js',
    '../web/stage2-workspace-actions.js',
    '../web/ink-anywhere.js',
    '../web/focus-filter.js',
    '../web/search-filter-ui.js',
    '../web/multimedia-block-view.js',
  ];
  for (const rel of files) {
    const text = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 390, `${rel} has ${lines} lines (> 390)`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(text), false, `${rel} uses unsafe sink`);
  }
});
