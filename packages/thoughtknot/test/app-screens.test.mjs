// The app's own screens in the notes (#3930), such as Strategy. Pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SCREEN_IDS, STRATEGY, screenViews } from '../web/app-screens.js';
import { readLive } from '../web/live-search.js';
import { factFields, factsIn } from '../web/record-facts.js';
import { placesShown } from '../web/note-views.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const rows = (fx) => fx.db.db.prepare('SELECT * FROM view_overrides WHERE deleted_at IS NULL ORDER BY rowid').all();

async function start(t, more = {}) {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440, ...more });
  const record = (kind, id, content, topic = 'garden') =>
    fx.repo.createNode(
      {
        ...{ id, role: 'element', kind, title: content.title, topic, content_json: { ...content, id } },
        properties_json: { _mission_store: kind, _legacy_collection: kind },
      },
      ME,
    );
  record('strategic_goals', 'eat', { title: 'Eat from the garden' });
  record('outcomes', 'full', { title: 'A full cellar', strategic_goal_id: 'eat' });
  record('goals', 'harvest', { title: 'Harvest', outcome_id: 'full', hill_pos: 40, status: 'active' }, 'shed');
  record('risks', 'frost', { title: 'Frost', severity: 'high', status: 'open' });
  await fx.ws.load();
  const press = async (key) => {
    assert.ok(fx.byKey(key), `there is a button ${key}`);
    await fx.press(key);
    await untilQuiet();
  };
  const shown = () =>
    placesShown(fx.ws.inner().local, fx.ws.inner().local.activeContainerId)
      .map((p) => p.child_id)
      .sort();
  return Object.assign(fx, { pressKeyed: press, shown, ctx: fx.ws.inner() });
}

test('each tab of a screen shows kinds and facts that there are', () => {
  for (const id of SCREEN_IDS)
    for (const { look, name } of screenViews(id, 'first')) {
      const live = readLive(look.from);
      assert.ok(live, `${id} ${name}`);
      const facts = new Set(factFields(live.kinds).map((field) => field.id));
      const named = [...(look.columns ?? []), ...(look.sort ?? []).map((one) => one.field)];
      named.push(
        ...[
          look.group?.field,
          look.measures?.hill,
          look.dates?.start,
          look.dates?.end,
          look.matrix?.x,
          look.matrix?.y,
          look.pivot?.down,
          look.pivot?.across,
        ].filter(Boolean),
      );
      for (const one of named) assert.ok(facts.has(one), `${id} ${name} has ${one}`);
    }
});

test('Strategy opens from the side bar with the records of all topics, and nothing is stored for it', async (t) => {
  const fx = await start(t);
  const before = rows(fx).length;
  await fx.pressKeyed(`side-${STRATEGY}`);
  assert.equal(fx.ctx.local.activeContainerId, STRATEGY);
  assert.deepEqual(fx.shown(), ['eat', 'full', 'harvest']);
  const { treeOf } = await import('../web/note-tree.js');
  const { up } = treeOf(fx.ctx, STRATEGY);
  assert.deepEqual([...up].sort(), [
    ['full', 'eat'],
    ['harvest', 'full'],
  ]);
  await fx.pressKeyed(`view-${STRATEGY}|hill`);
  assert.deepEqual(fx.shown(), ['harvest']);
  await fx.pressKeyed(`view-${STRATEGY}|situations`);
  assert.deepEqual(fx.shown(), ['frost']);
  await fx.pressKeyed(`view-${STRATEGY}|records`);
  assert.equal(fx.shown().length, 4);
  assert.equal(rows(fx).length, before);
});

test('what is tried in it is not stored, and can be put back', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed(`side-${STRATEGY}`);
  await fx.pressKeyed(`view-${STRATEGY}|records`);
  const { setOptions, optionsOf } = await import('../web/note-options.js');
  await setOptions(fx.ctx, STRATEGY, () => ({ columns: ['*fact:status'] }));
  assert.deepEqual(optionsOf(fx.ctx, STRATEGY).columns, ['*fact:status']);
  await fx.ctx.changeLook({ layout: 'flow' });
  await untilQuiet();
  assert.equal(rows(fx).length, 0);
  assert.equal(fx.byKey('view-add'), undefined, 'a built-in screen gets no views');
  await fx.pressKeyed('screen-putBack');
  assert.equal(optionsOf(fx.ctx, STRATEGY).columns.length, 6);
  assert.equal(fx.byKey('screen-putBack'), undefined);
});

test('a copy of it is a note of the user with the same tabs, and one Undo takes it away', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed(`side-${STRATEGY}`);
  await fx.pressKeyed(`view-${STRATEGY}|hill`);
  await fx.pressKeyed('screen-copy');
  const { activeContainerId: id } = fx.ctx.local;
  const note = fx.repo.getNode(id);
  assert.deepEqual([note.title, note.role, note.topic], ['My Strategy', 'container', 'garden']);
  const views = rows(fx).filter((row) => row.target_container_id === id && row.owner_id === 'app:view');
  assert.deepEqual(
    views.map((row) => row.name),
    ['Map', 'Hill', 'Situations', 'Connections', 'Scores', 'Records'],
  );
  const { viewsOf } = await import('../web/note-views.js');
  const all = viewsOf(fx.ctx, id).map((view) => [view.name, Boolean(view.look.from)]);
  assert.deepEqual(all[0], [null, false], 'the first tab is for what the user puts in the note');
  assert.equal(all.length, views.length + 1);
  assert.deepEqual(fx.shown(), ['harvest'], 'the tab that was open is open in the copy');
  const { undoThis } = await import('../web/note-screen-undo.js');
  await undoThis(fx.ctx)();
  await untilQuiet();
  assert.equal(fx.repo.getNode(id), null);
});

test('a new item in it is a record, in the topic that is open', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed(`side-${STRATEGY}`);
  await fx.pressKeyed(`view-${STRATEGY}|hill`);
  await fx.pressKeyed('new-note');
  const made = fx.db.db.prepare("SELECT * FROM nodes WHERE kind = 'goals' AND id <> 'harvest'").all();
  assert.deepEqual(
    made.map((one) => [one.topic, one.title, JSON.parse(one.content_json).title]),
    [['garden', 'New goal', 'New goal']],
  );
});

test('an assistant window can open it and change nothing of it', async (t) => {
  const fx = await start(t, { assistant: true });
  await fx.pressKeyed(`side-${STRATEGY}`);
  assert.equal(fx.shown().length, 3);
  assert.equal(fx.byKey('screen-copy'), undefined);
});

test('what was found in a captured source shows, and can be changed and cleared', async (t) => {
  const fx = await start(t);
  const reference = { ref_type: 'letter', issuer: 'Council', period_end: '2026-12-31' };
  fx.repo.createNode(
    {
      ...{ id: 'ref', role: 'element', kind: 'sources', title: 'Letter', topic: 'garden' },
      content_json: { title: 'Letter', properties: { reference, intake: { kind: 'note' } } },
      properties_json: { _legacy_collection: 'sources' },
    },
    ME,
  );
  const facts = () => factsIn(fx.repo.getNode('ref'));
  const set = (values) =>
    fx.api('/api/core/research/fields/values', {
      method: 'POST',
      body: { changes: [{ node_id: 'ref', expected_rev: fx.repo.getNode('ref').rev, set: values }] },
    });
  assert.equal(facts()['*fact:issuer'], 'Council');
  await set({ '*fact:issuer': 'Town hall' });
  assert.equal(facts()['*fact:issuer'], 'Town hall');
  assert.doesNotMatch(JSON.stringify(fx.repo.getNode('ref')), /Council/, 'what it was before is in no second place');
  await set({ '*fact:issuer': null });
  assert.equal(facts()['*fact:issuer'], undefined);
  assert.equal(facts()['*fact:ref_type'], 'letter');
  const kept = fx.repo.getNode('ref').content_json;
  const { properties } = typeof kept === 'string' ? JSON.parse(kept) : kept;
  assert.deepEqual(properties, {
    reference: { ref_type: 'letter', period_end: '2026-12-31' },
    intake: { kind: 'note' },
  });
});

test('nothing is moved in the map of a screen, and it says why, because a screen keeps nothing', async (t) => {
  const fx = await start(t);
  const { dropInTree, treeUnder } = await import('../web/note-tree.js');
  await fx.pressKeyed(`side-${STRATEGY}`);
  const item = (id) => fx.all().find((el) => el.dataset.nodeId === id && el.classList.contains('tk-mini'));
  const node = fx.ctx.local.nodes.find((n) => n.id === 'harvest');
  const what = { nodes: [node], from: STRATEGY };
  const found = treeUnder(fx.ctx, what, item('eat'), { x: 1, y: 1 });
  const drop = dropInTree(fx.ctx, what, found);
  assert.equal(drop.run, null);
  assert.match(drop.say, /Make your own copy/);
  await fx.click(item('harvest'));
  await fx.press('item-more');
  assert.equal(fx.byKey('item-tree-under'), undefined);
  assert.equal(fx.byKey('item-tree-top'), undefined);
});

test('a tab of a screen can not be dragged, and one of a note can', async (t) => {
  const fx = await start(t);
  const { bindTabDrag } = await import('../web/note-tab-drag.js');
  let press;
  const host = { addEventListener: (type, fn) => type === 'pointerdown' && (press = fn), querySelectorAll: () => [] };
  let move;
  const view = { addEventListener: (type, fn) => type === 'pointermove' && (move = fn), getComputedStyle: () => ({}) };
  const { ctx } = fx;
  bindTabDrag({ ...ctx, doc: { defaultView: view } }, host, { isAcross: true });
  const dragIn = async (id) => {
    await fx.ws.focusContainer(id);
    await untilQuiet();
    const marks = [];
    const el = { dataset: { view: `${id}|one` }, style: {}, classList: { add: (name) => marks.push(name) } };
    const target = { closest: (what) => (what === '[data-view]' ? el : null) };
    press({ target, button: 0, clientX: 0 });
    move({ clientX: 90, preventDefault: () => {} });
    return marks;
  };
  assert.deepEqual(await dragIn(STRATEGY), []);
  fx.repo.createNode({ id: 'shelf', role: 'container', kind: 'note', title: 'Shelf', topic: 'garden' }, ME);
  await fx.ws.load();
  assert.deepEqual(await dragIn('shelf'), ['is-dragged']);
});

test('a fact of a record has no name or kind to change, and can be taken off that record', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed(`side-${STRATEGY}`);
  await fx.pressKeyed(`view-${STRATEGY}|situations`);
  const { openFieldPanel } = await import('../web/note-field-settings.js');
  const button = fx.byKey('options');
  openFieldPanel(fx.ctx, fx.ctx.screen, { nodeId: 'frost', fieldId: '*fact:severity', button });
  for (const key of ['field-name', 'kind-text', 'field-delete', 'choice-new']) assert.equal(fx.byKey(key), undefined);
  await fx.pressKeyed('field-off');
  assert.equal(JSON.parse(fx.repo.getNode('frost').content_json).severity, undefined);
});

test('only records can be added to a screen: of each kind in its list, and in the lane that was pressed', async (t) => {
  const fx = await start(t);
  const count = () => fx.db.db.prepare('SELECT count(*) AS n FROM nodes').get().n;
  await fx.pressKeyed(`side-${STRATEGY}`);
  await fx.pressKeyed('add');
  assert.equal(fx.byKey('add-group'), undefined);
  assert.equal(fx.byKey('add-name'), undefined);
  await fx.pressKeyed('add-record-outcomes');
  const made = fx.db.db.prepare("SELECT * FROM nodes WHERE kind = 'outcomes' AND id <> 'full'").all();
  assert.deepEqual(
    made.map((one) => one.topic),
    ['garden'],
  );
  await fx.ws.focusContainer(STRATEGY);
  await untilQuiet();
  await fx.pressKeyed(`view-${STRATEGY}|situations`);
  const { runSlash } = await import('../web/stage2-workspace-actions.js');
  const before = count();
  await runSlash(fx.ctx, { action: { type: 'create_container', kind: 'section' } });
  assert.equal(count(), before, 'a group would be in no note');
  const { kind } = fx.ctx.local.nodes.find((n) => n.id === 'frost');
  const lane = fx.all().find((el) => el.classList.contains('tk-lane') && /high/i.test(fx.words(el)));
  fx.ctx.local.laneAt = { note: STRATEGY, key: lane.dataset.lane };
  await fx.pressKeyed('new-note');
  const [risk, ...others] = fx.db.db.prepare('SELECT * FROM nodes WHERE kind = ? AND id <> ?').all(kind, 'frost');
  const first = risk ?? fx.db.db.prepare("SELECT * FROM nodes WHERE kind IN ('situations', 'issues')").get();
  assert.equal(others.length, 0);
  assert.equal(JSON.parse(first.content_json).severity, 'high');
});

test('nothing can be drawn on a screen, and it says why', async (t) => {
  const fx = await start(t);
  const { bindInk } = await import('../web/note-screen-ink.js');
  let down;
  const said = [];
  const paper = { addEventListener: (type, fn) => type === 'pointerdown' && (down = fn), style: {} };
  const began = [];
  const ctx = { ...fx.ctx, ui: { ...fx.ctx.ui, stageBody: paper }, setStatus: (words) => said.push(words) };
  bindInk(ctx);
  ctx.inkController.beginStroke = (...all) => began.push(all);
  await fx.pressKeyed(`side-${STRATEGY}`);
  ctx.inkController.toggleDrawMode(true);
  const frame = { dataset: { nodeId: STRATEGY }, closest: () => frame };
  down({ target: frame, button: 0, pointerId: 1, clientX: 5, clientY: 5, preventDefault: () => {} });
  assert.match(said[0], /Make your own copy to draw/);
  assert.deepEqual(began, []);
});

test('More offers nothing for a screen that only a stored note can do', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed(`side-${STRATEGY}`);
  await fx.pressKeyed('more');
  for (const key of ['note-archive', 'note-earlier', 'more-freeze', 'note-delete', 'note-remind', 'note-comments'])
    assert.equal(fx.byKey(key), undefined, key);
  await fx.pressKeyed('more-copy');
  assert.ok(fx.byKey('copy-do'), 'it can be printed');
  await fx.pressKeyed('copy-text');
  assert.ok(fx.byKey('copy-do'));
  const { runSlash } = await import('../web/stage2-workspace-actions.js');
  const asked = [];
  fx.before = (method, at) => void asked.push([method, at]);
  await runSlash(fx.ctx, { action: { type: 'freeze_snapshot' } });
  assert.deepEqual(asked, [], 'nothing is asked of the server for it');
  fx.before = null;
  const { noteAsMarkdown } = await import('../web/note-markdown.js');
  const { screenNote } = await import('../web/app-screens.js');
  const { text } = noteAsMarkdown(fx.ctx, screenNote(STRATEGY), 'hierarchy');
  for (const words of ['# Strategy', 'Eat from the garden', 'Harvest']) assert.ok(text.includes(words), text);
  assert.equal(rows(fx).length, 0);
});

test('a setting that a note keeps beside it is tried with the look, and goes with the copy', async (t) => {
  const fx = await start(t);
  const { setOptions, optionsOf } = await import('../web/note-options.js');
  await fx.pressKeyed(`side-${STRATEGY}`);
  await setOptions(fx.ctx, STRATEGY, ({ linked }) => ({ magnets: false, linked: { ...linked, centre: 'eat' } }));
  assert.equal(optionsOf(fx.ctx, STRATEGY).magnets, false);
  assert.equal(optionsOf(fx.ctx, STRATEGY).linked.centre, 'eat');
  assert.equal(rows(fx).length, 0);
  await fx.pressKeyed(`view-${STRATEGY}|records`);
  await fx.pressKeyed('screen-copy');
  const kept = rows(fx).filter((row) => row.owner_id === 'app:options');
  assert.deepEqual(
    kept.map((row) => JSON.parse(row.deltas_json).magnets),
    [false],
  );
  // The middle is a part of how the one tab looks.
  const [map] = rows(fx).filter((row) => row.owner_id === 'app:view');
  assert.equal(JSON.parse(map.deltas_json).linked.centre, 'eat');
});

test('a list that fills itself is not kept as a dated copy, and it says why', async (t) => {
  const fx = await start(t);
  const { copyNow } = await import('../web/kept-copy.js');
  await fx.pressKeyed(`side-${STRATEGY}`);
  await assert.rejects(copyNow(fx.ctx, STRATEGY), /fills itself/);
});

test('another layout and back again, and Undo of something else, leave the screen open', async (t) => {
  const fx = await start(t);
  const { pickLayout } = await import('../web/note-layout-keep.js');
  const { refresh } = await import('../web/note-screen-undo.js');
  await fx.pressKeyed(`side-${STRATEGY}`);
  for (const mode of ['table', 'hierarchy']) {
    pickLayout(fx.ctx, mode);
    await fx.ctx.local.optionsSaved;
    await untilQuiet();
  }
  assert.equal(fx.byKey('screen-putBack'), undefined, 'it is as it was');
  assert.equal(
    fx.all().filter((el) => el.classList.contains('tk-undo-toast')).length,
    0,
    'there is nothing of it to undo',
  );
  await refresh(fx.ctx);
  await untilQuiet();
  assert.equal(fx.ctx.local.activeContainerId, STRATEGY);
  assert.deepEqual(fx.shown(), ['eat', 'full', 'harvest']);
});
