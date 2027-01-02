// The app's own screens in the notes (#3930), such as Strategy. Pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ALWAYS, SCREEN_IDS, STRATEGY, screenViews } from '../web/app-screens.js';
import { readLive } from '../web/live-search.js';
import { factFields, factsIn } from '../web/record-facts.js';
import { forgetDrafts } from '../web/research-drafts.js';
import { groupsIn } from '../web/note-options.js';
import { openView, placesShown, viewsOf } from '../web/note-views.js';
import { copyScreen } from '../web/app-screen-copy.js';
import { datedItems, dropOnDay } from '../web/note-dates.js';
import { linksOn } from '../web/note-tree.js';
import { addWhatIf } from '../web/what-if.js';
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

const EMPTY = ['limits', 'questions', 'terms', 'people'].flatMap((key) => SCREEN_IDS.map((id) => `${id}|${key}`));

test('with nothing in them, only the screens where something first is made show', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  assert.deepEqual(SCREEN_IDS.filter((id) => fx.byKey(`side-${id}`)).sort(), [...ALWAYS].sort());
});

test('each screen shows once there is something in it, and every tab of it can be drawn', async (t) => {
  const fx = await start(t);
  const { ctx } = fx;
  const plan = SCREEN_IDS.find((id) => id.endsWith('plan'));
  assert.ok(fx.byKey('side-*screen:references'), 'the first source is added there');
  const make = (kind, id, content) =>
    fx.repo.createNode(
      {
        ...{ id, role: 'element', kind, title: id, topic: 'garden', content_json: content },
        properties_json: { _mission_store: kind, _legacy_collection: kind },
      },
      { actorKind: 'human', actorId: 'human' },
    );
  const facts = { status: 'open', owner: 'Ana', due: '2027-01-12', impact: 'high', effort: 'low' };
  make('now', 'seed', { ...facts, goal_ids: ['beds'] });
  make('goals', 'beds', { ...facts });
  make('schedule', 'ready', { start_date: '2027-01-05', target_date: '2027-02-10', status: 'open' });
  make('risks', 'hail', { severity: 'high', likelihood: 'low', status: 'open' });
  make('decisions', 'rest', { status: 'accepted', decided_at: '2026-12-20' });
  make('sources', 'book', { ref_type: 'book' });
  make('feeds', 'warning', { status: 'open' });
  await fx.ws.load();
  for (const id of SCREEN_IDS) {
    assert.ok(fx.byKey(`side-${id}`), id);
    ctx.openNote(id);
    await untilQuiet();
    for (const { id: tab } of screenViews(id, 'first').slice(1)) {
      await fx.pressKeyed(`view-${tab}`);
      await untilQuiet();
      assert.equal(openView(ctx, id).id, tab);
      assert.ok(fx.shown().length > 0 || EMPTY.includes(tab), `${tab} has something`);
    }
  }
  ctx.openNote(plan);
  await untilQuiet();
  await fx.pressKeyed(`view-${plan}|workload`);
  await untilQuiet();
  assert.match(fx.words(ctx.ui.treeHost), /Ana/);
});

test('a source is added with its words, and what was typed stays when it is refused', async (t) => {
  const fx = await start(t);
  const { ctx } = fx;
  const asked = [];
  // The route of the app stands beside those of the notes, and has tests of its own.
  const user = ctx.userApi();
  ctx.userApi = () => async (url, more) => {
    if (!url.endsWith('/references/capture')) return user(url, more);
    asked.push([url, more.body]);
    if (asked.length === 1) throw new Error('It holds a secret.');
    return { status: 'captured', record: { title: more.body.title } };
  };
  ctx.openNote('*screen:references');
  await untilQuiet();
  const type = (key, text) => {
    const box = fx.byKey(`source-${key}`);
    box.value = text;
    box.oninput({ target: box });
  };
  await fx.pressKeyed('screen-addSource');
  type('title', 'Letter from the council');
  await fx.pressKeyed('source-add');
  assert.equal(asked.length, 0, 'it needs its words');
  type('bodyText', 'The path closes in May.');
  await fx.pressKeyed('source-add');
  await fx.pressKeyed('screen-addSource');
  assert.equal(fx.byKey('source-bodyText').value, 'The path closes in May.');
  assert.match(fx.words(fx.hostEl), /It goes in the topic /);
  const kept = () => [...ctx.local.researchDrafts.keys()];
  assert.deepEqual(kept(), ['/api/core/research/source/new'], 'it stays when the other vault is opened');
  ctx.local.researchDrafts.set('/api/core/private/source/new', { text: 'x' });
  forgetDrafts(ctx, 'private');
  assert.deepEqual(kept(), ['/api/core/research/source/new'], 'and nothing of Private stays once that is locked');
  await fx.pressKeyed('source-add');
  assert.deepEqual(asked[1], [
    '/api/zones/research/references/capture',
    { title: 'Letter from the council', bodyText: 'The path closes in May.', topic: 'garden' },
  ]);
  await fx.pressKeyed('screen-addSource');
  assert.equal(fx.byKey('source-title').value, '');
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

test('the Dashboard shows what is open, by kind, and leaves out what is finished', async (t) => {
  const fx = await start(t);
  const decision = (id, status) =>
    fx.repo.createNode(
      {
        ...{ id, role: 'element', kind: 'decisions', title: id, topic: 'garden', content_json: { title: id, status } },
        properties_json: { _legacy_collection: 'decisions' },
      },
      ME,
    );
  decision('to-decide', 'proposed');
  decision('decided', 'accepted');
  await fx.ws.load();
  fx.ctx.openNote('*screen:dashboard');
  await untilQuiet();
  const groups = groupsIn(fx.ctx, '*screen:dashboard').filter((one) => one.nodes.length > 0);
  const shown = groups.map((one) => [one.key, one.nodes.map((n) => n.id)]);
  assert.deepEqual(shown, [
    ['goals', ['harvest']],
    ['decisions', ['to-decide']],
    ['risks', ['frost']],
  ]);
});

test('nothing is moved in the map of a screen, and it says why, because a screen keeps nothing', async (t) => {
  const fx = await start(t);
  const { dropInTree, treeUnder } = await import('../web/note-tree.js');
  await fx.pressKeyed(`side-${STRATEGY}`);
  const item = (id) =>
    fx
      .all()
      .find(
        (el) => el.dataset.nodeId === id && (el.classList.contains('tk-mini') || el.classList.contains('tk-band-card')),
      );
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

test('a copy that fails half way leaves no note with only some of the tabs', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed(`side-${STRATEGY}`);
  const { copyScreen } = await import('../web/app-screen-copy.js');
  let [views, note] = [0, null];
  const api = async (url, options) => {
    const answer = await fx.ctx.api(url, options);
    if (options?.method === 'POST') note = answer.node.id;
    return answer;
  };
  const userApi = () => async (url, options) => {
    if (++views === 2) throw new Error('No room left.');
    return fx.ctx.userApi()(url, options);
  };
  await copyScreen({ ...fx.ctx, api, userApi }, STRATEGY);
  await untilQuiet();
  assert.equal(views, 2);
  assert.ok(note);
  assert.ok(!fx.repo.getNode(note) || fx.repo.getNode(note).deleted_at);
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

const kept = (kind, id, content) => ({
  ...{ id, role: 'element', kind, title: id, topic: 'garden', content_json: content },
  properties_json: { _mission_store: kind, _legacy_collection: kind },
});

test('a goal stands on its target date, can be moved there, and is offered no date that it does not have', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });

  for (const one of [
    kept('goals', 'beds', { target_date: '2027-01-05' }),
    kept('now', 'seed', { due: '2026-12-31' }),
    kept('schedule', 'dig', { start_date: '2027-01-03', target_date: '2027-01-08' }),
    kept('issues', 'slugs', {}),
  ])
    fx.repo.createNode(one, ME);
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const PLAN = '*screen:plan';
  const day = (text) => Date.parse(text) / 86_400_000;
  const open = async (tab) => {
    ctx.openNote(PLAN);
    await untilQuiet();
    await fx.press(`view-${tab}`);
    await untilQuiet();
  };
  const node = (id) => ctx.local.nodes.find((one) => one.id === id);
  const stored = (id) => JSON.parse(fx.repo.getNode(id).content_json);
  await open(viewsOf(ctx, PLAN)[0].id);
  const dates = ctx.local.datesIn.get(PLAN);
  assert.equal(dates.start.id, '*fact:start_date');
  assert.deepEqual(Object.fromEntries(datedItems(ctx, PLAN).items.map((one) => [one.node.id, [one.start, one.days]])), {
    beds: [day('2027-01-05'), 1],
    dig: [day('2027-01-03'), 6],
  });
  const move = dropOnDay(ctx, { from: PLAN, nodes: [node('beds')] }, { by: 2 });
  assert.match(move.say, /Target Date/);
  await move.run();
  await untilQuiet();
  assert.equal(stored('beds').target_date, '2027-01-07');
  assert.equal(stored('beds').start_date, undefined);

  await open(`${PLAN}|calendar`);
  assert.deepEqual(
    datedItems(ctx, PLAN)
      .items.map((one) => one.node.id)
      .sort(),
    ['beds', 'seed'],
  );
  await dropOnDay(ctx, { from: PLAN, nodes: [node('seed')] }, { day: day('2027-01-09') }).run();
  await untilQuiet();
  assert.equal(stored('seed').due, '2027-01-09');

  await open(`${PLAN}|tasks`);
  assert.match(fx.words(fx.byKey('cell-beds|*fact:when')), /7/);
  let heard = '';
  ctx.setStatus = (words) => (heard = words);
  const cell = fx.byKey('cell-slugs|*fact:when');
  cell.onkeydown({ key: 'Enter', target: cell, preventDefault() {}, stopPropagation() {} });
  assert.equal(fx.byKey('cell-slugs|*fact:when').querySelector('.tk-t-box') ?? null, null);
  assert.match(heard, /has no Due or Target Date/);
});

test('Due next has the earliest day on top, of work and goals alike', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });

  fx.repo.createNode(kept('goals', 'late', { target_date: '2027-01-05' }), ME);
  fx.repo.createNode(kept('now', 'later', { due: '2027-01-31' }), ME);
  fx.repo.createNode(kept('now', 'soon', { due: '2026-12-31' }), ME);
  fx.repo.createNode(kept('now', 'over', { due: '2026-12-01', status: 'shipped' }), ME);
  await fx.ws.load();
  fx.ws.inner().openNote('*screen:dashboard');
  await untilQuiet();
  await fx.press('view-*screen:dashboard|dueNext');
  await untilQuiet();
  const rows = fx
    .all()
    .map((el) => /^cell-(.+)\|name$/.exec(el.dataset?.k ?? '')?.[1])
    .filter(Boolean);
  assert.deepEqual([...new Set(rows)], ['soon', 'late', 'later']);
});

test('an outcome stands above its goal, whichever way they were linked', () => {
  const nodes = [kept('outcomes', 'full', {}), kept('goals', 'dig', {}), kept('goals', 'sow', {})];
  const edge = (from_id, to_id, kind) => ({ from_id, to_id, kind });
  const on = (...edges) => linksOn({ local: { nodes, edges } }, new Set(['full', 'dig', 'sow']));
  assert.deepEqual(on(edge('dig', 'full', 'relates_to'), edge('full', 'sow', 'relates_to')), [['full', 'dig'], ['full', 'sow']]); // prettier-ignore
  assert.deepEqual(on(edge('dig', 'sow', 'relates_to')), [['dig', 'sow']], 'two of one kind go by the link');
});

test('a second press makes no second copy or what-if, and who has gone on stays there', async (t) => {
  const fx = await start(t);
  const { ctx } = fx;
  const named = (title) => fx.db.db.prepare('SELECT count(*) AS n FROM nodes WHERE title = ?').get(title).n;
  ctx.openNote(STRATEGY);
  await untilQuiet();
  await Promise.all([copyScreen(ctx, STRATEGY), copyScreen(ctx, STRATEGY)]);
  await untilQuiet();
  assert.equal(named('My Strategy'), 1);
  ctx.openNote(STRATEGY);
  await untilQuiet();
  await Promise.all([fx.press('screen-whatIf'), fx.press('screen-whatIf')]);
  await untilQuiet();
  assert.equal(named('What if'), 1, 'two quick presses');
  fx.db.db.prepare("UPDATE nodes SET title = 'Before' WHERE title = 'What if'").run();
  await ctx.loadStage();
  ctx.openNote(STRATEGY);
  await untilQuiet();
  const making = Promise.all([addWhatIf(ctx), addWhatIf(ctx), copyScreen(ctx, STRATEGY)]);
  ctx.openNote('*screen:plan');
  await making;
  await untilQuiet();
  assert.equal(named('What if'), 1);
  assert.equal(ctx.local.activeContainerId, '*screen:plan');
});
