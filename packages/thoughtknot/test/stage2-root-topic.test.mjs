// Requirements: storage_contract
// Regression tests for Stage 2 root topic container selection (#3169):
// Main Studio (mirrored topics node) is preferred over newer Ideate notes,
// Ideate notes render inside .tk-container-body with visible body text across
// Flow / Columns / 2D Grid / Map (Spatial), and slash inserts work alongside them.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { pickRootNodeId, withRootFallbackPlacements } from '../web/stage2-slash-actions.js';
import { runSlash } from '../web/stage2-workspace-actions.js';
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
  function makeEl(tag) {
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
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 691, height: 280 }),
    };
    el.classList = makeClassList(el);
    return el;
  }
  doc.createElement = (t) => makeEl(t);
  doc.createElementNS = (_ns, t) => makeEl(t);
  return doc;
}

const MIRRORED_MAIN = {
  id: 'vs-topics-workspace-main',
  role: 'element',
  kind: 'topics',
  title: 'Main Studio',
  topic: 'workspace-main',
  content_json: '{"id":"workspace-main","name":"Main Studio","rev":1}',
  properties_json: '{"_legacy_collection":"topics","_legacy_id":"workspace-main"}',
  rev: 1,
};

const ALPHA_NOTE = {
  id: 'vs-items-note-alpha',
  role: 'element',
  kind: 'items',
  title: 'Alpha Live Note',
  topic: 'workspace-main',
  content_json: '{"id":"note-alpha","topic":"workspace-main","kind":"note","text":"Testing live Stage 2 sync"}',
  properties_json: '{"_legacy_collection":"items","_legacy_id":"note-alpha"}',
  rev: 1,
};

test('pickRootNodeId picks Main Studio topic over newer Ideate note, other topics, and groupings', () => {
  const otherTopic = {
    id: 'vs-topics-side',
    role: 'element',
    kind: 'topics',
    title: 'Side Topic',
    topic: 'side-topic',
    properties_json: '{"_legacy_collection":"topics","_legacy_id":"side-topic"}',
    rev: 1,
  };
  const grouping = {
    id: 'grp-1',
    role: 'container',
    kind: 'grouping',
    title: 'Research Grouping',
    topic: 'workspace-main',
    rev: 1,
  };
  // Ideate note first (newest updated_at DESC), grouping second, other topic third, Main Studio last
  assert.equal(pickRootNodeId([ALPHA_NOTE, grouping, otherTopic, MIRRORED_MAIN]), 'vs-topics-workspace-main');
  // Respects explicit preferredTopic when passed
  assert.equal(pickRootNodeId([ALPHA_NOTE, otherTopic, MIRRORED_MAIN], 'side-topic'), 'vs-topics-side');
  // Matches legacy collection even when kind differs
  const customTopic = {
    id: 'vs-topics-custom',
    role: 'element',
    kind: 'workspace',
    title: 'Main Studio',
    topic: 'workspace-main',
    properties_json: '{"_legacy_collection":"topics","_legacy_id":"workspace-main"}',
    rev: 1,
  };
  assert.equal(pickRootNodeId([ALPHA_NOTE, customTopic]), 'vs-topics-custom');
  // Explicit non-grouping container always wins over mirrored topic nodes
  const explicitContainer = {
    id: 'ctr-explicit',
    role: 'container',
    kind: 'page',
    title: 'Explicit Container',
    topic: 'workspace-main',
    rev: 1,
  };
  assert.equal(pickRootNodeId([ALPHA_NOTE, MIRRORED_MAIN, grouping, explicitContainer]), 'ctr-explicit');
  // Falls back to non-item element before falling back to an Ideate item when no container or topic exists
  const coreNote = { id: 'n-core', role: 'element', kind: 'note', title: 'Core Note', topic: 'workspace-main', rev: 1 };
  assert.equal(pickRootNodeId([ALPHA_NOTE, coreNote]), 'n-core');
  // Falls back to first live node only when nothing else exists
  assert.equal(pickRootNodeId([ALPHA_NOTE]), 'vs-items-note-alpha');
  assert.equal(pickRootNodeId([]), null);
});

test('withRootFallbackPlacements nests Alpha Live Note inside Main Studio and renders body text across layouts', async () => {
  const noteWithBody = {
    id: 'vs-items-note-body',
    role: 'element',
    kind: 'items',
    title: 'Body Field Note',
    topic: 'workspace-main',
    content_json: '{"body":"Body text renders too"}',
    properties_json: '{"_legacy_collection":"items","_legacy_id":"note-body"}',
    rev: 1,
  };
  const nodes = [ALPHA_NOTE, noteWithBody, MIRRORED_MAIN];
  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const aug = withRootFallbackPlacements(
    { rootNodeId: 'vs-topics-workspace-main', nodes, placements: [] },
    nodesById,
    new Map(),
  );
  assert.deepEqual(
    (aug.get('vs-topics-workspace-main') || []).map((p) => p.child_id),
    ['vs-items-note-alpha', 'vs-items-note-body'],
  );

  const doc = makeFakeDoc();
  const host = doc.createElement('div');
  const ws = createStage2Workspace({
    doc,
    hostEl: host,
    getZone: () => 'research',
    api: async (url) => {
      if (url.includes('/nodes?')) return { nodes };
      if (url.includes('/placements?')) return { placements: [] };
      return {};
    },
    setStatus: () => {},
  });
  await ws.load();

  for (const mode of ['flow', 'columns', 'grid', 'spatial']) {
    const sel = host
      .querySelectorAll('.tk-stage2-select')
      .find((s) => s.getAttribute('aria-label') === 'Container layout');
    assert.ok(sel, 'Container layout select must exist');
    sel.value = mode;
    sel.onchange();

    const headerTitle = host.querySelector('.tk-container-title');
    assert.equal(headerTitle.textContent, 'Main Studio', `${mode}: root header must be Main Studio`);

    const body = host.querySelector('.tk-container-body');
    assert.ok(body.classList.contains(`layout-body-${mode}`), `${mode}: body must apply layout-body-${mode}`);
    const cards = body.querySelectorAll('.tk-element');
    assert.equal(cards.length, 2, `${mode}: both Ideate notes must render inside .tk-container-body`);

    const cardTexts = cards.map((c) => c.querySelector('.tk-element-body')?.textContent);
    assert.deepEqual(
      cardTexts,
      ['Testing live Stage 2 sync', 'Body text renders too'],
      `${mode}: note body text (text and body fields) must render visibly`,
    );

    if (mode === 'spatial') {
      const slots = body.querySelectorAll('.tk-slot');
      assert.equal(slots[0].style.left, '40px');
      assert.equal(slots[1].style.left, '300px');
    }
  }
});

test('slash inserts (/text, /note, /data) place cleanly into mirrored Main Studio alongside Ideate notes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-root-topic-'));
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const studioDb = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider: provider });
  const repo = new CoreRepository(studioDb);
  try {
    const mainTopic = { ...MIRRORED_MAIN, role: 'container', default_layout: 'spatial' };
    repo.createNode(mainTopic, { actorKind: 'system', source: 'vault_sync' });
    repo.createNode(ALPHA_NOTE, { actorKind: 'system', source: 'vault_sync' });

    const local = {
      nodes: [ALPHA_NOTE, mainTopic],
      placements: [],
      rootNodeId: 'vs-topics-workspace-main',
      activeContainerId: 'vs-topics-workspace-main',
      selectedNodeId: null,
      focusFilter: null,
      inkVisibility: { globalVisible: true, containerVisible: {} },
    };
    const statuses = [];
    const ctx = {
      local,
      coreBase: () => '/api/core/research',
      setStatus: (m) => statuses.push(m),
      loadStage: async () => {
        local.nodes = studioDb.db
          .prepare('SELECT * FROM nodes WHERE deleted_at IS NULL ORDER BY updated_at DESC, id ASC')
          .all();
        local.placements = listPlacements(studioDb, { limit: 1000 });
      },
      renderStage: () => {},
      applyTemporaryOverride: () => {},
      toggleCalmMode: () => {},
      api: async (url, opts = {}) => {
        if (url === '/api/core/research/nodes' && opts.method === 'POST') {
          return { node: repo.createNode(opts.body, { actorKind: 'human' }) };
        }
        if (url === '/api/core/research/placements' && opts.method === 'POST') {
          return { placement: repo.createPlacement(opts.body, { actorKind: 'human' }) };
        }
        throw new Error(`Unexpected call: ${opts.method} ${url}`);
      },
    };

    for (const cmd of ['/text', '/note', '/data']) await runSlash(ctx, cmd);

    assert.ok(
      statuses.every((s) => s.startsWith('Inserted ')),
      `Unexpected slash status: ${statuses.join('; ')}`,
    );
    assert.equal(local.placements.length, 3);
    assert.ok(local.placements.every((p) => p.parent_id === 'vs-topics-workspace-main'));
    const nodesById = new Map(local.nodes.map((n) => [n.id, n]));
    const rawMap = new Map([['vs-topics-workspace-main', local.placements]]);
    const aug = withRootFallbackPlacements(local, nodesById, rawMap);
    const childIds = aug.get('vs-topics-workspace-main').map((p) => p.child_id);
    assert.equal(childIds.length, 4);
    assert.ok(childIds.includes('vs-items-note-alpha'));
  } finally {
    studioDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
