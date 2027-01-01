// Requirements: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { STAGE2_CSS_FILES, stage2JsModules } from '../src/mcp-stage2-bundle.mjs';
import { listLayouts } from '../web/layout-registry.js';
import { listExistingToAdd, listHolders } from '../web/note-screen-add.js';
import { whereItIs } from '../web/note-screen-used.js';
import { useRegion } from '../web/region.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';
import { makeFakeDoc } from './fake-dom.mjs';

const NODES = [
  { id: 'c-root', role: 'container', kind: 'page', title: 'Garden plan', default_layout: 'grid', rev: 1 },
  {
    id: 'c-jobs',
    role: 'container',
    kind: 'note',
    title: 'Spring jobs',
    default_layout: 'grid',
    lifecycle_status: 'active',
    rev: 1,
  },
  { id: 'n-gate', role: 'element', kind: 'note', title: 'Fix the gate', rev: 1 },
  { id: 'n-spare', role: 'element', kind: 'note', title: 'Birdbath', rev: 1 },
];
const PLACEMENTS = [
  { id: 'p-1', parent_id: 'c-root', child_id: 'c-jobs', order_idx: 0, rev: 1 },
  { id: 'p-2', parent_id: 'c-jobs', child_id: 'n-gate', order_idx: 0, rev: 1 },
  { id: 'p-3', parent_id: 'c-root', child_id: 'n-spare', order_idx: 1, rev: 1 },
];

/** An address without the device and the action that the app adds to it. */
const bare = (url) => url.replace(/\?(?:by|step)=[^?]*$/, '');

async function openScreen(id, { nodes = NODES, load = true, host = {} } = {}) {
  const doc = makeFakeDoc();
  const hostEl = doc.createElement('div');
  const calls = [];
  const notes = [];
  const api = async (address, opts = {}) => {
    const url = bare(address);
    // The action that is asking has just made a change.
    if (url.endsWith('/steps')) return { made: `step-${calls.filter((c) => c.method !== 'GET').length}` };
    calls.push({ url, method: opts.method || 'GET', body: opts.body });
    if (url.includes('/nodes?')) return { nodes };
    if (url.includes('/placements?')) return { placements: PLACEMENTS };
    if (opts.method === 'POST' && url.endsWith('/placements')) return { placement: { id: 'p-new' } };
    if (opts.method === 'POST' && url.endsWith('/nodes')) return { node: { id: 'n-new' } };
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
      ...host,
    },
  });
  if (load) {
    await ws.load();
    await ws.focusContainer(id);
  }
  const all = (el = hostEl) => el.children.flatMap((c) => [c, ...all(c)]);
  const byKey = (key) => all().find((el) => el.dataset.k === key);
  const byClass = (name) => all().filter((el) => el.classList.contains(name));
  return { ws, hostEl, calls, notes, all, byKey, byClass };
}

test('the parts that are made once get their names again when the user chooses another language', async (t) => {
  t.after(() => useRegion({}));
  const fx = await openScreen('c-root');
  const names = () =>
    fx
      .all()
      .filter((el) => /\btk-(?:nm|note-bar|note-phone|pen-bar)\b(?!-)/.test(el.className))
      .map((el) => el.getAttribute('aria-label'));
  const before = names();
  assert.ok(before.includes('Pens') && before.includes('Layout'), String(before));
  fx.byKey('layout').onclick({ stopPropagation() {} });
  useRegion({ language: 'en-XA' });
  await fx.ws.load();
  // The made-up language puts its words in brackets.
  assert.deepEqual(
    names().filter((name) => !name?.startsWith('[')),
    [],
  );
  assert.equal(names().length, before.length);
  assert.deepEqual(
    fx.byClass('tk-nm-title').filter((el) => !el.textContent.startsWith('[')),
    [],
  );
  assert.equal(fx.byClass('tk-nm-layout')[0].hidden, false, 'an open panel stays open');
});

test('every control of the old bars has a place in the note screen', async () => {
  const fx = await openScreen('c-jobs');
  const wanted = [
    ['title', 'back', 'close', 'layout', 'options', 'more', 'add', 'pen', 'search'],
    ['p-navigate', 'p-pen', 'p-note', 'p-add', 'p-search', 'p-more', 'p-layout', 'p-options'],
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
  assert.equal(fx.all().filter((el) => el.dataset.k?.startsWith('tidy-')).length, 0, 'only a canvas can be tidied');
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
  const inBundle = [...stage2JsModules(fileURLToPath(new URL('../web', import.meta.url))), ...STAGE2_CSS_FILES];
  for (const name of ['', '-add', '-check', '-item', '-menus', '-panels', '-remove', '-bin', '-undo', 'page']) {
    const file = name === 'page' ? 'note-page.js' : `note-screen${name}.js`;
    const text = read(`../web/${file}`);
    assert.ok(text.split('\n').length <= 391, `${file} is too long`);
    assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacentHTML|window\.prompt/);
    assert.ok(inBundle.includes(file), `${file} is not in the bundle`);
  }
  assert.ok(inBundle.includes('note-screen.css'));
});

const pressNow = async (el) => {
  await el.onclick({ stopPropagation() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
};
const undo = (fx) => pressNow(fx.byClass('tk-undo-toast').at(-1).children.at(-1));

test('Undo takes back just what was added, and an archive', async () => {
  const fx = await openScreen('c-jobs');
  const undone = () => fx.calls.filter((c) => c.url.endsWith('/steps/undo')).map((c) => c.body.step);
  await pressNow(fx.byKey('add-text'));
  await undo(fx);
  assert.deepEqual(undone(), ['step-2']);
  await pressNow(fx.byKey('add-have'));
  await pressNow(fx.byKey('have-n-spare'));
  await undo(fx);
  assert.deepEqual(undone(), ['step-2', 'step-4'], 'one request to undo it, whatever was made');
  await pressNow(fx.byKey('note-archive'));
  await undo(fx);
  assert.deepEqual(undone(), ['step-2', 'step-4', 'step-6']);
});

test('Add opens on its first list again after the chooser was left', async () => {
  const fx = await openScreen('c-jobs');
  await pressNow(fx.byKey('add'));
  await pressNow(fx.byKey('add-have'));
  assert.equal(fx.byKey('add-text'), undefined);
  await pressNow(fx.byKey('add-close'));
  await pressNow(fx.byKey('add'));
  assert.ok(fx.byKey('add-text'));
});

test('an empty vault, and one that is still opening, have every button', async () => {
  const fx = await openScreen('c-jobs', { nodes: [], load: false });
  for (const when of ['opening', 'empty']) {
    for (const key of ['add', 'add-note', 'close', 'p-navigate', 'm-host-0'])
      assert.ok(fx.byKey(key), `${key} ${when}`);
    await fx.ws.load();
  }
});

test('beside an assistant, jobs that only the user can do are not offered', async () => {
  const fx = await openScreen('c-jobs', { host: { userApi: () => null } });
  assert.equal(fx.byKey('note-earlier'), undefined);
  assert.ok(fx.byKey('note-archive'));
});
