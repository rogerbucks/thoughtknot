// Requirements: storage_contract
// The tick box on screen: what it says, what a press covers, and who may press it (#3352).
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTableLayout } from '../web/container-render-views.js';
import { listInside, readCheckState } from '../web/note-screen-check.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';
import { makeFakeDoc } from './fake-dom.mjs';

const EARLY = '2026-12-01T00:00:00.000Z';
const LATE = '2026-12-20T00:00:00.000Z';
const node = (id, on = false, extra = {}) => ({
  id,
  role: 'element',
  kind: 'note',
  title: id,
  rev: 1,
  fingerprint: `fp-${id}`,
  trust_status: on ? 'official' : 'not checked',
  verified_at: on ? EARLY : null,
  ...extra,
});
const holder = (id, on, extra) => node(id, on, { role: 'container', default_layout: 'flow', ...extra });
let order = 0;
const place = (parent, child, at = EARLY) => ({
  id: `${parent}-${child}`,
  parent_id: parent,
  child_id: child,
  created_at: at,
  order_idx: (order += 1),
  rev: 1,
});

test('the box counts everything inside once, at any depth, and says what is new', () => {
  const nodes = [holder('plan', true), holder('jobs', true), node('gate', true), node('seeds')];
  const placements = [
    place('plan', 'jobs'),
    place('jobs', 'gate'),
    place('plan', 'gate'),
    place('jobs', 'seeds', LATE),
    place('jobs', 'plan'),
  ];
  assert.equal(listInside(nodes, placements, 'plan').items.length, 3);
  const s = readCheckState(nodes, placements, nodes[0]);
  assert.deepEqual([s.state, s.text, s.fresh], ['mixed', '2 of 3 checked', 1]);
});

test('the box has a plain name for every state', () => {
  const say = (noteOn, ...items) => {
    const nodes = [holder('plan', noteOn), ...items.map((on, i) => node(`n${i}`, on))];
    const placements = items.map((_, i) => place('plan', `n${i}`));
    const s = readCheckState(nodes, placements, nodes[0]);
    return `${s.state}: ${s.text}`;
  };
  assert.equal(say(false), 'false: Not checked');
  assert.equal(say(true), 'true: Checked');
  assert.equal(say(false, false, false), 'false: Not checked');
  assert.equal(say(true, true, true), 'true: Checked');
  assert.equal(say(false, true, true), 'mixed: Note not checked');
  assert.equal(say(true, false, false), 'mixed: 0 of 2 checked');
});

/** An address without the device and the action that the app adds to it. */
const bare = (url) => url.replace(/\?(?:by|step)=[^?]*$/, '');

async function openNote(nodes, placements, { mine = [], host = {}, focus = 'plan', failOn = null } = {}) {
  const doc = makeFakeDoc();
  const hostEl = doc.createElement('div');
  const posts = [];
  const api = async (address, opts = {}) => {
    const url = bare(address);
    if (url.endsWith('/steps')) return { undo: { step: 'last', label: 'Checked' } };
    if (url.includes('/nodes?')) return { nodes };
    if (url.includes('/placements?')) return { placements };
    if (url.includes('/checks?')) return { ids: mine };
    if (failOn && url.endsWith(failOn)) throw new Error('offline');
    if (opts.method === 'POST') posts.push([url.replace('/api/core/research', ''), opts.body]);
    return { entry: 'e', checked: ['plan'], unchecked: ['plan'], changed: [] };
  };
  const inspectorEl = doc.createElement('div');
  const ws = createStage2Workspace({ doc, hostEl, inspectorEl, getZone: () => 'research', api, host });
  await ws.load();
  await ws.focusContainer(focus);
  const all = (el = hostEl) => el.children.flatMap((c) => [c, ...all(c)]);
  const byKey = (key) => all().find((el) => el.dataset.k === key);
  const toast = () => all().findLast((el) => el.classList.contains('tk-undo-toast'));
  const select = (id) =>
    all()
      .find((el) => el.dataset.nodeId === id)
      .onclick({ target: hostEl, stopPropagation() {} });
  return { posts, byKey, all, toast, select, ws, press: () => byKey('check').onclick() };
}

test('a press sends the note and what is showing, and leaves out what is folded or on a closed tab', async () => {
  const nodes = [
    holder('plan', false),
    node('gate'),
    holder('tabs', false, { default_layout: 'tabs' }),
    node('open'),
    node('closed'),
    holder('shed', false),
    node('rake'),
  ];
  const placements = [
    place('plan', 'gate'),
    place('plan', 'tabs'),
    place('tabs', 'open'),
    place('tabs', 'closed'),
    place('plan', 'shed'),
    place('shed', 'rake'),
  ];
  const fx = await openNote(nodes, placements);
  const shed = fx.all().find((el) => el.dataset.nodeId === 'shed');
  fx.all(shed)
    .find((el) => el.classList.contains('tk-expander'))
    .onclick({ stopPropagation() {} });
  // A busy computer draws a note in several goes, and only what is drawn counts as showing.
  for (let i = 0; i < 200 && !fx.all().some((el) => el.dataset.nodeId === 'open'); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 5));
  await fx.press();
  assert.equal(fx.posts[0][0], '/checks');
  assert.deepEqual(
    fx.posts[0][1].items,
    ['plan', 'gate', 'tabs', 'open'].map((id) => ({ id, fingerprint: `fp-${id}` })),
  );
});

test('more than ten items are counted out loud before anything is saved', async () => {
  const items = Array.from({ length: 12 }, (_, i) => node(`n${i}`));
  const fx = await openNote(
    [holder('plan', false), ...items],
    items.map((n) => place('plan', n.id)),
  );
  await fx.press();
  assert.equal(fx.posts.length, 0);
  assert.equal(fx.byKey('check-go').children[0].textContent, 'Check 13 items');
  await fx.byKey('check-go').onclick();
  assert.equal(fx.posts[0][1].items.length, 13);
});

test('a tick that covers everything comes straight off, and one that does not asks first', async () => {
  const nodes = [holder('plan', true), node('gate', true)];
  const placements = [place('plan', 'gate')];
  const own = await openNote(nodes, placements, { mine: ['plan', 'gate'] });
  await own.press();
  assert.deepEqual(own.posts, [['/checks/off', { note_id: 'plan' }]]);

  const mixed = await openNote(nodes, placements, { mine: ['plan'] });
  await mixed.press();
  assert.equal(mixed.posts.length, 0);
  assert.ok(mixed.byKey('check-off') && mixed.byKey('check-show'));
  assert.equal(mixed.byKey('check-off-all').children[0].textContent, 'Take off all 2 checks');
  await mixed.byKey('check-off-all').onclick();
  assert.equal(mixed.posts[0][1].items.length, 2);
});

test('beside an assistant the box sends nothing and links to the same note', async () => {
  const host = { userApi: () => null, checkUrl: (id) => `http://127.0.0.1:8787/app?note=${id}` };
  const fx = await openNote([holder('plan', false), node('gate')], [place('plan', 'gate')], { host });
  await fx.press();
  assert.equal(fx.posts.length, 0);
  assert.equal(fx.byKey('check-open').href, 'http://127.0.0.1:8787/app?note=plan');
});

test('an area counts and checks the items it shows that no note holds', async () => {
  const area = holder('garden', true, {
    kind: 'topics',
    topic: 'garden',
    properties_json: '{"_legacy_collection":"topics","_legacy_id":"garden"}',
  });
  const loose = ['a', 'b'].map((id) =>
    node(id, false, { kind: 'items', topic: 'garden', properties_json: '{"_legacy_collection":"items"}' }),
  );
  const fx = await openNote([area, ...loose], [], { focus: 'garden' });
  assert.equal(fx.byKey('check').getAttribute('aria-label'), '0 of 2 checked');
  await fx.press();
  assert.deepEqual(
    fx.posts[0][1].items.map((it) => it.id),
    ['a', 'b'],
  );
});

test('a vault too large to load at once never says that everything is checked', () => {
  const nodes = [holder('plan', true), ...Array.from({ length: 999 }, (_, i) => node(`n${i}`, true))];
  const s = readCheckState(nodes, [place('plan', 'n0'), place('plan', 'not-loaded')], nodes[0], true);
  assert.deepEqual([s.state, s.text, s.missing], ['mixed', '1 of 2 checked', 1]);
});

test('a very large vault never says that an area is fully checked, because loose items may not have loaded', () => {
  const area = holder('garden', true, { kind: 'topics', properties_json: '{"_legacy_collection":"topics"}' });
  const nodes = [area, ...Array.from({ length: 999 }, (_, i) => node(`n${i}`, true))];
  const s = readCheckState(nodes, [place('garden', 'n0')], area, true);
  assert.deepEqual([s.state, s.text], ['mixed', '1 of 1 or more checked']);
  assert.equal(readCheckState(nodes, [], area, true).text, 'Items not loaded');
});

test('a second press while the first is saving sends nothing', async () => {
  const fx = await openNote([holder('plan', false)], []);
  await Promise.all([fx.press(), fx.press()]);
  assert.equal(fx.posts.length, 1);
  await fx.press();
  assert.equal(fx.posts.length, 2);
});

test('one item is checked, or has its check taken off, from its own menu', async () => {
  const nodes = [holder('plan', false), node('gate'), node('seeds', true)];
  const fx = await openNote(nodes, [place('plan', 'gate'), place('plan', 'seeds')]);
  for (const [id, path] of [
    ['gate', '/checks'],
    ['seeds', '/checks/off'],
  ]) {
    fx.select(id);
    fx.byKey('item-more').onclick();
    await fx.byKey('item-check').onclick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(fx.posts.pop(), [path, { note_id: id, items: [{ id, fingerprint: `fp-${id}` }] }]);
  }
});

test('items not showing can be checked too, and what is checked is listed and opens where it is', async () => {
  const nodes = [
    holder('plan', true),
    holder('tabs', true, { default_layout: 'tabs' }),
    node('open', true),
    node('closed'),
    node('later', true),
  ];
  const placements = [place('plan', 'tabs'), place('tabs', 'open'), place('tabs', 'closed'), place('tabs', 'later')];
  const fx = await openNote(nodes, placements, { mine: ['plan', 'tabs', 'open', 'later'] });
  await fx.press();
  fx.byKey('check-show').onclick();
  const listed = fx.all().filter((el) => el.dataset.k?.startsWith('checked-'));
  assert.deepEqual(
    listed.map((el) => el.dataset.k),
    ['checked-plan', 'checked-tabs', 'checked-open', 'checked-later'],
  );
  await fx.byKey('checked-later').onclick();
  assert.equal(fx.ws.getActiveContainerId(), 'tabs');

  await fx.ws.focusContainer('plan');
  await fx.press();
  await fx.byKey('check-hidden').onclick();
  assert.deepEqual(fx.posts, [['/checks', { note_id: 'plan', items: [{ id: 'closed', fingerprint: 'fp-closed' }] }]]);
});

test('a table says "checked" in plain words', () => {
  const row = { node: node('gate', true), props: {}, placement: { child_id: 'gate' } };
  const table = renderTableLayout(makeFakeDoc(), { columns: ['trust_status'], rows: [row] }, { callbacks: {} });
  assert.equal(table.querySelector('td').textContent, 'checked');
});

test('beside an assistant with no known address, the box explains and shows no link', async () => {
  const fx = await openNote([holder('plan', false)], [], { host: { userApi: () => null } });
  await fx.press();
  assert.equal(fx.byKey('check-open'), undefined);
  assert.ok(fx.all().some((el) => /Only you can check a note/.test(el.textContent)));
});

test('an Undo that fails says so', async () => {
  const fx = await openNote([holder('plan', false)], [], { failOn: '/steps/undo' });
  await fx.press();
  await fx.toast().children.at(-1).onclick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(fx.toast().children[0].textContent, /could not be undone: offline/);
});
