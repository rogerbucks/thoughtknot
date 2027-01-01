// Overview (#3851): the notes of a topic as small pictures in the boxes of their groups, and zooming between levels.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bindZoom } from '../web/note-screen-zoom-moves.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** The garden as an Overview, with jobs in the group Beds and the links that are given as `from to`. */
async function openOverview(t, { links = [], at = 'garden', ...more } = {}) {
  const fx = await openRealScreen(t, at, { area: true, width: 1440, scope: 'garden', ...more });
  const { repo } = fx;
  if (!repo.getNode('beds')) {
    repo.createNode({ id: 'beds', role: 'container', kind: 'section', title: 'Beds', topic: 'garden' });
    repo.createPlacement({ id: 'g>beds', parent_id: 'garden', child_id: 'beds', order_idx: 9 });
    repo.createPlacement({ id: 'beds>gate', parent_id: 'beds', child_id: 'gate', order_idx: 0 });
  }
  for (const [from_id, to_id] of links.map((one) => one.split(' ')))
    repo.createEdge({ id: `${from_id}>${to_id}`, from_id, to_id, kind: 'relates_to' });
  repo.updateNode('garden', repo.getNode('garden').rev, { default_layout: 'overview' });
  await fx.ws.load();
  await rest();
  const root = () => fx.all().find((el) => el.classList.contains('is-root'));
  const tiles = (el = root()) => fx.all(el).filter((one) => one.classList.contains('tk-tile'));
  const box = (id) => fx.all(root()).find((el) => el.tagName === 'SECTION' && el.dataset.nodeId === id);
  const zoom = async (way) => {
    fx.ws.inner().screen.zoom.step(way);
    await rest();
  };
  return Object.assign(fx, {
    ...{ root, tiles, box, zoom },
    ids: (el) => tiles(el).map((one) => one.dataset.nodeId),
    lines: () =>
      fx
        .all(root())
        .filter((el) => el.getAttribute?.('data-ends'))
        .map((el) => el.getAttribute('data-ends')),
    isOverview: () => root().classList.contains('layout-overview'),
    at: () => fx.ws.getActiveContainerId(),
  });
}

test('notes are small pictures, and a group is a box around its own', async (t) => {
  const fx = await openOverview(t);
  assert.deepEqual(fx.ids().toSorted(), ['allotment', 'diary', 'gate', 'jobs']);
  assert.deepEqual(fx.ids(fx.box('beds')), ['gate'], 'in the box, whatever layout the group has in a list');
  const jobs = fx.tiles().find((el) => el.dataset.nodeId === 'jobs');
  assert.equal(jobs.getAttribute('aria-label'), 'jobs');
  assert.ok(fx.all(jobs).some((el) => el._text === '2 items'));
  await fx.click(jobs);
  assert.equal(fx.ws.inner().local.selectedNodeId, 'jobs', 'one press selects, as in every layout');
  assert.equal(fx.at(), 'garden');
  await jobs.ondblclick({});
  assert.equal(fx.at(), 'jobs');
});

test('a note says how many views it has', async (t) => {
  const fx = await openOverview(t);
  fx.repo.createViewOverride({
    target_container_id: 'jobs',
    owner_id: 'app:view',
    name: 'Board',
    persistence: 'saved',
    deltas_json: { layout: 'board' },
  });
  await fx.ws.load();
  await rest();
  const jobs = fx.tiles().find((el) => el.dataset.nodeId === 'jobs');
  assert.ok(fx.all(jobs).some((el) => el._text === '2 items · 2 views'));
});

test('a line goes between linked notes, stands out for what is selected, and can be turned off', async (t) => {
  const fx = await openOverview(t, { links: ['gate jobs', 'diary allotment'] });
  assert.deepEqual(fx.lines().toSorted(), ['allotment diary', 'gate jobs'], 'also from one in a group');
  await fx.click(fx.tiles().find((el) => el.dataset.nodeId === 'gate'));
  const on = fx.all(fx.root()).filter((el) => / is-on/.test(el.getAttribute?.('class') ?? ''));
  assert.deepEqual(
    on.map((el) => el.getAttribute('data-ends')),
    ['gate jobs'],
  );
  await fx.press('over-links');
  await rest();
  assert.deepEqual(fx.lines(), []);
  assert.equal(fx.byKey('over-links').attrs['aria-pressed'], 'false');
  await fx.press('over-links');
  await rest();
  assert.equal(fx.lines().length, 2);
});

test('a link to a note that the screen was not given leaves no trace, nor does what is linked only through it', async (t) => {
  const fx = await openOverview(t, { links: ['jobs diary', 'diary allotment'] });
  const { local } = fx.ws.inner();
  // As the server answers someone who may not read the diary, with its links still there by mistake.
  local.nodes = local.nodes.filter((n) => n.id !== 'diary');
  fx.ws.inner().renderStage();
  await rest();
  assert.deepEqual(fx.ids().toSorted(), ['allotment', 'gate', 'jobs']);
  assert.deepEqual(fx.lines(), []);
  assert.ok(!fx.all(fx.root()).some((el) => /diary|hidden/i.test(`${el._text} ${el.getAttribute?.('aria-label')}`)));
});

test('zooming out at the end opens the level above for now, and zooming in goes back', async (t) => {
  const fx = await openOverview(t);
  await fx.zoom('out');
  await fx.zoom('out');
  assert.equal(fx.at(), 'garden', 'first the pictures get smaller');
  await fx.zoom('out');
  assert.equal(fx.at(), '*');
  assert.ok(fx.isOverview());
  assert.ok(fx.ids().includes('garden'));
  await fx.zoom('in');
  assert.equal(fx.at(), 'garden');
  assert.ok(fx.isOverview());
  const { local } = fx.ws.inner();
  assert.equal(local.viewDrafts.length, 0, 'nothing is kept of it');
  assert.equal(local.viewOfAll ?? null, null);
});

test('from inside a note it goes up twice and back twice, and a level reached another way shows as it is kept', async (t) => {
  const fx = await openOverview(t);
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'grid' });
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'overview' });
  await fx.ws.load();
  fx.ws.inner().openNote('jobs');
  await rest();
  for (let i = 0; i < 3; i += 1) await fx.zoom('out');
  assert.deepEqual([fx.at(), fx.isOverview()], ['garden', true]);
  for (let i = 0; i < 3; i += 1) await fx.zoom('out');
  assert.deepEqual([fx.at(), fx.isOverview()], ['*', true]);
  await fx.zoom('in');
  assert.deepEqual([fx.at(), fx.isOverview()], ['garden', true]);
  await fx.zoom('in');
  assert.deepEqual([fx.at(), fx.isOverview()], ['jobs', true]);
  fx.ws.inner().openNote('garden');
  await rest();
  assert.deepEqual([fx.at(), fx.isOverview()], ['garden', false]);
});

test('Back to a level that was zoomed out to shows it as it was left', async (t) => {
  const fx = await openOverview(t);
  for (let i = 0; i < 3; i += 1) await fx.zoom('out');
  fx.ws.inner().openNote('jobs');
  await rest();
  fx.ws.inner().openNote('*', { back: true });
  await rest();
  assert.deepEqual([fx.at(), fx.isOverview()], ['*', true]);
});

test('the wheel goes to the level above only when it is turned well past the end', async (t) => {
  const fx = await openOverview(t);
  const { screen } = fx.ws.inner();
  const passed = [];
  const handlers = {};
  const scroll = {
    addEventListener: (name, fn) => (handlers[name] ??= fn),
    scrollLeft: 0,
    scrollTop: 0,
  };
  const treeHost = { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const doc = { addEventListener() {} };
  bindZoom(
    { doc, ui: { scroll, treeHost }, hostEl: fx.hostEl ?? { classList: { toggle() {} } }, local: fx.ws.inner().local },
    { ...screen.zoom, levels: () => ({ pass: (past) => (passed.push(past), past < 0.74) }) },
  );
  const turn = async (times) => {
    for (let i = 0; i < times; i += 1) {
      handlers.wheel({ ctrlKey: true, deltaY: 100, clientX: 5, clientY: 5, preventDefault() {} });
      await rest(20);
    }
    await rest(400);
  };
  await turn(3);
  assert.ok(passed.at(-1) > 0.9, `inside the zoom: ${passed}`);
  await turn(12);
  assert.ok(passed.at(-1) < 0.74, `past it: ${passed}`);
});
