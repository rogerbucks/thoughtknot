// Requirements: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { listLayouts } from '../web/layout-registry.js';
import { listExistingToAdd, listHolders, whereItIs } from '../web/note-screen-add.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';
import { makeFakeDoc } from './fake-dom.mjs';

const NODES = [
  { id: 'c-root', role: 'container', kind: 'page', title: 'Garden plan', default_layout: 'grid', rev: 1 },
  { id: 'c-jobs', role: 'container', kind: 'note', title: 'Spring jobs', default_layout: 'grid', rev: 1 },
  { id: 'n-gate', role: 'element', kind: 'note', title: 'Fix the gate', rev: 1 },
  { id: 'n-spare', role: 'element', kind: 'note', title: 'Birdbath', rev: 1 },
];
const PLACEMENTS = [
  { id: 'p-1', parent_id: 'c-root', child_id: 'c-jobs', order_idx: 0, rev: 1 },
  { id: 'p-2', parent_id: 'c-jobs', child_id: 'n-gate', order_idx: 0, rev: 1 },
  { id: 'p-3', parent_id: 'c-root', child_id: 'n-spare', order_idx: 1, rev: 1 },
];

async function openScreen(id) {
  const doc = makeFakeDoc();
  const hostEl = doc.createElement('div');
  const calls = [];
  const notes = [];
  const api = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body });
    if (url.includes('/nodes?')) return { nodes: NODES };
    if (url.includes('/placements?')) return { placements: PLACEMENTS };
    if (opts.method === 'POST' && url.endsWith('/placements')) return { placement: { id: 'p-new' } };
    return {};
  };
  const ws = createStage2Workspace({
    doc,
    hostEl,
    inspectorEl: doc.createElement('div'),
    getZone: () => 'research',
    api,
    host: {
      onClose: () => notes.push('closed'),
      onNewNote: (node) => notes.push(node.id),
      menu: () => [{ label: 'Quick Ideate', wide: true, run: () => notes.push('quick') }],
    },
  });
  await ws.load();
  await ws.focusContainer(id);
  const all = (el = hostEl) => el.children.flatMap((c) => [c, ...all(c)]);
  const byKey = (key) => all().find((el) => el.dataset.k === key);
  const byClass = (name) => all().filter((el) => el.classList.contains(name));
  return { hostEl, calls, notes, all, byKey, byClass };
}

test('every control of the old bars has a place in the note screen', async () => {
  const fx = await openScreen('c-jobs');
  const wanted = [
    ['title', 'back', 'close', 'layout', 'options', 'more', 'add', 'pen', 'search'],
    ['p-menu', 'p-pen', 'p-add', 'p-search', 'p-more', 'p-layout', 'p-options'],
    ['add-note', 'add-text', 'add-holder', 'add-media', 'add-data', 'add-map', 'add-tab', 'add-have'],
    listLayouts().map((l) => `layout-${l.mode}`),
    ['look-boxed', 'look-calm', 'more-details', 'more-timeline', 'more-ink-all', 'more-ink-here'],
    ['more-zoomOut', 'more-zoomPct', 'more-zoomIn', 'more-fit', 'more-fullscreen', 'more-freeze', 'more-commands'],
    ['note-earlier', 'note-archive', 'host-0', 'm-host-0'],
  ].flat();
  assert.deepEqual(
    wanted.filter((key) => !fx.byKey(key)),
    [],
  );
  assert.equal(fx.all().filter((el) => el.dataset.k?.startsWith('tidy-')).length, 4);
});

test('one toolbar and one set of zoom buttons, however many notes are inside', async () => {
  const fx = await openScreen('c-root');
  assert.equal(fx.byClass('tk-note-bar').length, 1);
  assert.equal(fx.byClass('tk-cnav-bar').length, 1);
  assert.ok(fx.byClass('tk-container').length > 1);
});

test('the host buttons act on the open note', async () => {
  const fx = await openScreen('c-jobs');
  await fx.byKey('add-note').onclick({ stopPropagation() {} });
  await fx.byKey('host-0').onclick({ stopPropagation() {} });
  await fx.byKey('close').onclick({ stopPropagation() {} });
  assert.deepEqual(fx.notes, ['c-jobs', 'quick', 'closed']);
});

test('adding something you already have places it, and never offers a loop', async () => {
  const local = { nodes: NODES, placements: PLACEMENTS };
  assert.deepEqual([...listHolders('n-gate', PLACEMENTS)], ['c-jobs', 'c-root']);
  assert.deepEqual(
    listExistingToAdd(local, 'c-jobs').map((n) => n.id),
    ['n-spare'],
  );
  assert.equal(listExistingToAdd(local, 'c-jobs', 'zzz').length, 0);
  assert.equal(whereItIs(local, 'n-spare'), 'in Garden plan');

  const fx = await openScreen('c-jobs');
  await fx.byKey('add-have').onclick({ stopPropagation() {} });
  await fx.byKey('have-n-spare').onclick({ stopPropagation() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const post = fx.calls.find((c) => c.method === 'POST' && c.url.endsWith('/placements'));
  assert.equal(post.body.parent_id, 'c-jobs');
  assert.equal(post.body.child_id, 'n-spare');
});

test('note screen files stay small, safe and in the Antigravity bundle', () => {
  const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  const bundle = read('../src/mcp-stage2-bundle.mjs');
  for (const name of ['', '-add', '-item', '-menus', '-panels']) {
    const file = `note-screen${name}.js`;
    const text = read(`../web/${file}`);
    assert.ok(text.split('\n').length <= 391, `${file} is too long`);
    assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacentHTML|window\.prompt/);
    assert.ok(bundle.includes(file), `${file} is not in the bundle`);
  }
  assert.ok(bundle.includes('note-screen.css'));
});
