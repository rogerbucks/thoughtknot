// Unified UI Parity tests for Elements vs. Containers 4/5 (#3264).
// Covers topic-synced Stage 2 root, container lead prose across 5 layouts,
// anti-inception guards, Research view Containers & Narratives, Inspector actions,
// BRIDGE_JS ordering, and zero unsafe DOM sink invariants.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { extractContainerLeadInfo } from '../web/container-render-views.js';
import { ProgressiveRenderer, renderContainerTree, resolveEmbeddedMapMode } from '../web/container-renderer.js';
import {
  buildPromotedNoteRecord,
  collectTopicContainers,
  formatContainerLayoutLabel,
  listPlaceableElements,
  nextChildOrderIndex,
  renderContainersAndNarrativesSection,
  renderNoteContainerActions,
} from '../web/containers-ui.js';
import { pickRootNodeId } from '../web/stage2-slash-actions.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(THIS_DIR, '..');
const SRC_DIR = path.join(PKG_DIR, 'src');
const WEB_DIR = path.join(PKG_DIR, 'web');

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
  function makeEl(tag) {
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      value: '',
      open: false,
      hidden: false,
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
      prepend(...nodes) {
        nodes.forEach((n) => el.appendChild(n));
        el.children.unshift(...el.children.splice(-nodes.length));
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
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
    };
    el.classList = makeClassList(el);
    return el;
  }
  doc.createElement = (t) => makeEl(t);
  doc.createElementNS = (_ns, t) => makeEl(t);
  doc.createTextNode = (txt) => ({ nodeType: 3, textContent: String(txt ?? ''), children: [] });
  return doc;
}

test('pickRootNodeId prioritizes active topic container over arbitrary first container', () => {
  const ctrA = { id: 'topic-a', role: 'container', kind: 'topics', topic: 'topic-a', title: 'Alpha', rev: 1 };
  const pageB = { id: 'page-b', role: 'container', kind: 'pages', topic: 'topic-b', title: 'Beta Page', rev: 1 };
  const ctrB = { id: 'topic-b', role: 'container', kind: 'topics', topic: 'topic-b', title: 'Beta Root', rev: 1 };
  const legacyC = {
    id: 'vs-topics-topic-c',
    role: 'element',
    kind: 'topics',
    topic: 'topic-c',
    title: 'Gamma Legacy',
    properties_json: '{"_legacy_collection":"topics","_legacy_id":"topic-c"}',
    rev: 1,
  };

  // Topic B root wins over Alpha (first in array) and Beta Page (earlier sub-container in same topic)
  assert.equal(pickRootNodeId([ctrA, pageB, ctrB, legacyC], 'topic-b'), 'topic-b');
  // Sub-container matching topic wins when no topic root container exists
  assert.equal(pickRootNodeId([ctrA, pageB], 'topic-b'), 'page-b');
  // Legacy mirrored topic node wins over unrelated topic's explicit container when preferredTopic matches
  assert.equal(pickRootNodeId([ctrA, pageB, ctrB, legacyC], 'topic-c'), 'vs-topics-topic-c');
  // Without preferredTopic, first explicit non-grouping container still wins
  assert.equal(pickRootNodeId([ctrA, pageB, ctrB], ''), 'topic-a');
});

test('createStage2Workspace refocuses cleanly when active topic changes and supports focusContainer', async () => {
  const nodes = [
    { id: 'topic-a', role: 'container', kind: 'topics', topic: 'topic-a', title: 'Topic A', rev: 1 },
    { id: 'topic-b', role: 'container', kind: 'topics', topic: 'topic-b', title: 'Topic B', rev: 1 },
    { id: 'page-b1', role: 'container', kind: 'pages', topic: 'topic-b', title: 'Deep Page', rev: 1 },
  ];
  const placements = [{ id: 'p-1', parent_id: 'topic-b', child_id: 'page-b1', order_idx: 0, rev: 1 }];
  let currentTopic = 'topic-a';
  const doc = makeFakeDoc();
  const host = doc.createElement('div');
  const ws = createStage2Workspace({
    doc,
    hostEl: host,
    getZone: () => 'research',
    getTopic: () => currentTopic,
    api: async (url) => {
      if (url.includes('/nodes?')) return { nodes };
      if (url.includes('/placements?')) return { placements };
      return {};
    },
    setStatus: () => {},
  });

  await ws.load();
  assert.equal(ws.getRootNodeId(), 'topic-a');
  assert.equal(ws.getActiveContainerId(), 'topic-a');

  // Switch active topic -> reloads straight to Topic B root
  currentTopic = 'topic-b';
  await ws.load();
  assert.equal(ws.getRootNodeId(), 'topic-b');
  assert.equal(ws.getActiveContainerId(), 'topic-b');

  // 1-click focusContainer navigates directly to nested page while preserving root breadcrumb
  await ws.focusContainer('page-b1');
  assert.equal(ws.getActiveContainerId(), 'page-b1');
  assert.equal(ws.getRootNodeId(), 'topic-b');
  const titles = host.querySelectorAll('.tk-container-title').map((n) => n.textContent);
  assert.ok(titles.includes('Deep Page'));
});

test('container lead body renders summary/note prose above placed children across Flow, Columns, Grid, Tabs, and Map', () => {
  assert.deepEqual(extractContainerLeadInfo({ content_json: { summary: 'Intro text' } }), {
    label: 'Summary',
    text: 'Intro text',
    parts: [['summary', 'Intro text']],
  });
  assert.deepEqual(extractContainerLeadInfo({ content_json: JSON.stringify({ note: 'Body note' }) }), {
    label: 'Notes',
    text: 'Body note',
    parts: [['note', 'Body note']],
  });
  assert.deepEqual(extractContainerLeadInfo({ content_json: { summary: 'Short lead', note: 'Longer detail' } }), {
    label: 'Summary',
    text: 'Short lead\n\nLonger detail',
    parts: [
      ['summary', 'Short lead'],
      ['note', 'Longer detail'],
    ],
  });
  assert.equal(extractContainerLeadInfo({ content_json: '{}' }), null);
  assert.equal(extractContainerLeadInfo({ content_json: '{bad-json' }), null);

  const prevWindow = globalThis.window;
  globalThis.window = {
    __TK_MARKDOWN__: {
      renderMarkdown: (txt) => {
        const doc = makeFakeDoc();
        const el = doc.createElement('div');
        el.className = 'tk-md-rendered';
        el.textContent = txt;
        return el;
      },
    },
  };
  try {
    for (const mode of ['flow', 'columns', 'grid', 'tabs', 'spatial']) {
      const doc = makeFakeDoc();
      const target = doc.createElement('div');
      const rootNode = {
        id: 'ctr-lead',
        role: 'container',
        kind: 'page',
        title: `Lead ${mode}`,
        default_layout: mode,
        content_json: JSON.stringify({ summary: `Lead prose for ${mode}` }),
        rev: 1,
      };
      const childNode = {
        id: 'child-1',
        role: 'element',
        kind: 'note',
        title: 'Child Card',
        content_json: JSON.stringify({ note: 'Child body' }),
        rev: 1,
      };
      const nodesById = new Map([
        [rootNode.id, rootNode],
        [childNode.id, childNode],
      ]);
      const placementsByParent = new Map([
        [rootNode.id, [{ id: 'p-1', parent_id: rootNode.id, child_id: childNode.id, order_idx: 0, tab_order: 0 }]],
      ]);

      renderContainerTree({
        doc,
        targetEl: target,
        rootNodeId: rootNode.id,
        nodesById,
        placementsByParent,
      });

      const section = target.querySelector('.tk-container');
      assert.ok(section, `${mode}: container section must render`);
      const leadIdx = section.children.findIndex((c) => c.classList.contains('tk-container-lead'));
      const bodyIdx = section.children.findIndex((c) => c.classList.contains('tk-container-body'));
      assert.ok(leadIdx >= 0, `${mode}: collapsible lead block must render`);
      assert.ok(leadIdx < bodyIdx, `${mode}: lead block must appear above .tk-container-body children`);
      const mdRendered = section.querySelector('.tk-md-rendered');
      assert.equal(mdRendered?.textContent, `Lead prose for ${mode}`);
      assert.equal(section.querySelector('.tk-container-lead').open, true);
    }

    // Plain text fallback works cleanly when __TK_MARKDOWN__ is absent
    globalThis.window = {};
    const doc = makeFakeDoc();
    const target = doc.createElement('div');
    const ctr = {
      id: 'ctr-plain',
      role: 'container',
      kind: 'note',
      title: 'Composite',
      default_layout: 'flow',
      content_json: JSON.stringify({ note: 'Plain safe prose' }),
    };
    renderContainerTree({
      doc,
      targetEl: target,
      rootNodeId: ctr.id,
      nodesById: new Map([[ctr.id, ctr]]),
      placementsByParent: new Map(),
    });
    assert.equal(target.querySelector('.tk-container-lead-text')?.textContent, 'Plain safe prose');
    assert.equal(target.querySelector('.tk-container-lead-toggle')?.textContent, 'Notes');

    // Collapsed container hides lead body
    const targetCollapsed = doc.createElement('div');
    renderContainerTree({
      doc,
      targetEl: targetCollapsed,
      rootNodeId: ctr.id,
      nodesById: new Map([[ctr.id, ctr]]),
      placementsByParent: new Map(),
      collapsedIds: new Set([ctr.id]),
    });
    assert.equal(targetCollapsed.querySelector('.tk-container-lead'), null);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('anti-inception guards (embedded map modes, ancestor_cycle, dag_diamond, 8ms BFS) remain intact', async () => {
  const mapNode = { id: 'map-1', role: 'container', kind: 'map', default_layout: 'spatial' };
  assert.equal(
    resolveEmbeddedMapMode({
      childNode: mapNode,
      placement: {},
      parentNode: { kind: 'comment' },
      parentLayoutMode: 'flow',
    }),
    'chip',
  );
  assert.equal(
    resolveEmbeddedMapMode({
      childNode: mapNode,
      placement: {},
      parentNode: { kind: 'note' },
      parentLayoutMode: 'spatial',
    }),
    'chip',
  );
  assert.equal(
    resolveEmbeddedMapMode({
      childNode: mapNode,
      placement: { frozen_snapshot_id: 'snap-1234567890' },
      parentNode: { kind: 'page' },
      parentLayoutMode: 'flow',
    }),
    'frozen_preview',
  );
  assert.equal(
    resolveEmbeddedMapMode({
      childNode: mapNode,
      placement: {},
      parentNode: { kind: 'page' },
      parentLayoutMode: 'flow',
    }),
    'live_preview',
  );

  const doc = makeFakeDoc();
  const target = doc.createElement('div');
  const root = {
    id: 'root',
    role: 'container',
    kind: 'page',
    title: 'Root',
    default_layout: 'flow',
    content_json: JSON.stringify({ summary: 'Top intro' }),
  };
  const shared = { id: 'shared', role: 'container', kind: 'section', title: 'Shared Section' };
  const branchA = { id: 'branch-a', role: 'container', kind: 'section', title: 'Branch A' };
  const branchB = { id: 'branch-b', role: 'container', kind: 'section', title: 'Branch B' };
  const nodesById = new Map([root, shared, branchA, branchB].map((n) => [n.id, n]));
  const placementsByParent = new Map([
    [
      'root',
      [
        { id: 'p-ra', parent_id: 'root', child_id: 'branch-a', order_idx: 0 },
        { id: 'p-rb', parent_id: 'root', child_id: 'branch-b', order_idx: 1 },
      ],
    ],
    [
      'branch-a',
      [
        { id: 'p-cycle', parent_id: 'branch-a', child_id: 'root', order_idx: 0 },
        { id: 'p-shared-a', parent_id: 'branch-a', child_id: 'shared', order_idx: 1 },
      ],
    ],
    ['branch-b', [{ id: 'p-shared-b', parent_id: 'branch-b', child_id: 'shared', order_idx: 0 }]],
  ]);
  // On a busy machine the tree is drawn in several steps, so wait for the last one.
  let renderer;
  await new Promise((onDone) => {
    const tree = { doc, targetEl: target, rootNodeId: 'root', nodesById, placementsByParent };
    renderer = renderContainerTree({ ...tree, callbacks: { onDone } });
  });
  assert.ok(renderer instanceof ProgressiveRenderer);
  assert.equal(renderer.chunkBudgetMs, 8);
  assert.ok(target.querySelector('.tk-cycle-chip'), 'ancestor_cycle must render mirror chip');
  assert.ok(target.querySelector('.tk-diamond-chip'), 'dag_diamond must render jump chip');
});

test('Research Containers & Narratives lists topic containers with its kind, item count, and Open Container', () => {
  const containers = collectTopicContainers({
    activeTopic: 't1',
    containers: [{ id: 'c1', topic: 't1', title: 'Grid Board', default_layout: 'grid' }],
    pages: [
      { id: 'p1', topic: 't1', title: 'Brief Page', default_layout: 'flow' },
      { id: 'p-other', topic: 't2', title: 'Other Topic Page', default_layout: 'columns' },
    ],
    sections: [{ id: 's1', topic: 't1', title: 'Metrics Sec', default_layout: 'chart' }],
    items: [
      { id: 'n-comp', topic: 't1', name: 'Composite Note', role: 'container', default_layout: 'tabs' },
      { id: 'n-plain', topic: 't1', name: 'Plain Note', role: 'element' },
    ],
    nodes: [
      { id: 'g1', topic: 't1', role: 'container', kind: 'grouping', title: 'Study Group', default_layout: 'spatial' },
      { id: 't1', topic: 't1', role: 'container', kind: 'topics', title: 'Root Topic', default_layout: 'spatial' },
    ],
    placements: [
      { id: 'pl-1', parent_id: 'c1', child_id: 'n-plain' },
      { id: 'pl-2', parent_id: 'p1', child_id: 'n-plain' },
      { id: 'pl-3', parent_id: 'p1', child_id: 'n-comp' },
      { id: 'pl-del', parent_id: 'p1', child_id: 'g1', deleted_at: '2026-12-01T00:00:00.000Z' },
    ],
  });

  assert.deepEqual(
    containers.map((c) => [c.id, c.layoutLabel, c.childCount]),
    [
      ['c1', 'Grid', 1],
      ['p1', 'List', 2],
      ['s1', 'Chart', 0],
      ['n-comp', 'Tabs', 0],
      ['g1', 'Canvas', 0],
    ],
  );
  assert.equal(formatContainerLayoutLabel('table'), 'Table');
  assert.equal(formatContainerLayoutLabel('columns'), 'Columns');

  const doc = makeFakeDoc();
  const opened = [];
  const section = renderContainersAndNarrativesSection({
    doc,
    containers,
    onOpenContainer: (entry) => opened.push(entry.id),
  });
  const rows = section.querySelectorAll('.tk-container-row');
  assert.equal(rows.length, 5);
  // What a container is and holds is plain text: nothing but Open may look like a button (#3336).
  assert.equal(rows[0].querySelector('.tk-container-facts').textContent, 'Container · 1 item');
  assert.equal(rows[1].querySelector('.tk-container-facts').textContent, 'Page · 2 items');
  assert.equal(section.querySelectorAll('.mm-badge').length, 0);
  const openBtns = section.querySelectorAll('.tk-open-container-btn');
  openBtns[4].onclick({ stopPropagation() {} });
  assert.deepEqual(opened, ['g1']);
});

test('Inspector Convert to Container / Add Element promotes note safely without bypassing trust gates', () => {
  const note = {
    id: 'n1',
    topic: 't1',
    name: 'Draft Note',
    trust_status: 'not checked',
    status: 'not checked',
    rev: 2,
  };
  const promoted = buildPromotedNoteRecord(note, 'columns');
  assert.equal(promoted.role, 'container');
  assert.equal(promoted.default_layout, 'columns');
  assert.equal(promoted.trust_status, 'not checked');
  assert.equal(promoted.status, 'not checked');
  assert.equal(promoted.rev, 3);

  const items = [note, { id: 'n2', topic: 't1', name: 'Child A' }, { id: 'n3', topic: 't2', name: 'Other Topic' }];
  assert.deepEqual(
    listPlaceableElements({ containerId: 'n1', items, placements: [], activeTopic: 't1' }).map((x) => x.id),
    ['n2'],
  );
  assert.equal(nextChildOrderIndex([{ parent_id: 'n1', order_idx: 2 }], 'n1'), 3);

  const doc = makeFakeDoc();
  const calls = [];
  const box = renderNoteContainerActions({
    doc,
    rec: note,
    collection: 'items',
    candidateElements: [{ id: 'n2', name: 'Child A' }],
    placements: [],
    onPromoteNote: (rec, layout, childId) => calls.push({ kind: 'promote', id: rec.id, layout, childId }),
  });
  const layoutSel = box.querySelector('.tk-container-layout-select');
  const elemSel = box.querySelector('.tk-container-element-select');
  layoutSel.value = 'grid';
  elemSel.value = 'n2';
  box.querySelector('.tk-convert-container-btn').onclick();
  assert.deepEqual(calls, [{ kind: 'promote', id: 'n1', layout: 'grid', childId: 'n2' }]);
});

test('buildMcpAppHtml keeps BRIDGE_JS immediately before APP_JS and bundles __TK_CONTAINERS_UI__', () => {
  const shell = fs.readFileSync(path.join(WEB_DIR, 'mcp-shell.html'), 'utf8');
  assert.match(shell, /\{\{BRIDGE_JS\}\}\s*<\/script>\s*<script>\s*\{\{APP_JS\}\}/);
  const html = buildMcpAppHtml({ mcpBridgeJs: 'window.__tkStudioCallTool = async () => ({});' });
  assert.ok(html.includes('window.__TK_CONTAINERS_UI__ ='));
  assert.ok(html.includes('Convert to Container / Add Element'));
  assert.ok(html.includes('Containers & Narratives'));
});

test('touched src and web files stay free of unsafe DOM sinks and obey src line-cap invariant', () => {
  const srcFiles = ['mcp-handlers.mjs', 'mcp-stage2-bundle.mjs', 'mcp-html.mjs'];
  for (const name of srcFiles) {
    const text = fs.readFileSync(path.join(SRC_DIR, name), 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 385, `${name} has ${lines} lines (> 385)`);
    assert.equal(
      /\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bwindow\.prompt\s*\(/.test(text),
      false,
      `${name} contains forbidden sink`,
    );
  }
  const webFiles = [
    'containers-ui.js',
    'container-renderer.js',
    'stage2-slash-actions.js',
    'stage2-fallback.js',
    'stage2-workspace.js',
    'mcp-stage2-host.js',
    'mcp-app.js',
    'app.js',
  ];
  for (const name of webFiles) {
    const text = fs.readFileSync(path.join(WEB_DIR, name), 'utf8');
    assert.equal(
      /\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bwindow\.prompt\s*\(/.test(text),
      false,
      `${name} contains forbidden sink`,
    );
  }
});
