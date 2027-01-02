// Requirements: container_layouts
// The picker of layouts, and the board (#3488).
import { optionsOf } from '../web/note-options.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutName, suggest } from '../web/layout-picker.js';
import { groupsOf } from '../web/note-groups.js';
import { LAYOUTS } from '../web/layout-list.js';
import { hasLayout } from '../web/layout-registry.js';
import { planSlides } from '../web/note-show-plan.js';
import { headingsIn } from '../web/note-show-slides.js';
import { openRealScreen } from './note-screen-fixture.mjs';
import { draftIn } from './note-table-fixture.mjs';

const CORE = '/api/core/research';
const rest = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));
const post = (fx, path, body) => fx.api(`${CORE}${path}`, { method: 'POST', body });

/** The note "jobs" as a board, with a stage on the gate. */
async function openBoard(t, { isPlain = false } = {}) {
  const fx = await openRealScreen(t, 'jobs');
  if (!isPlain) {
    const choices = ['To do', 'Doing', 'Done'].map((name) => ({ name }));
    const { field } = await post(fx, '/fields', { name: 'Stage', kind: 'choice', choices });
    fx.stage = field;
    const set = { [field.id]: field.choices[0].id };
    await post(fx, '/fields/values', {
      changes: [{ node_id: 'gate', expected_rev: fx.repo.getNode('gate').rev, set }],
    });
  }
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'board' });
  await fx.ws.load();
  await rest();
  fx.lanes = () =>
    fx
      .all()
      .filter((el) => el.dataset.lane !== undefined)
      .map((el) => [
        el.attrs['aria-label'],
        el.children.slice(1).map((slot) => slot.children[0].dataset.nodeId).join(), // prettier-ignore
      ]);
  fx.lane = (name) => fx.all().find((el) => el.dataset.lane !== undefined && el.attrs['aria-label'] === name);
  fx.item = (id) => fx.all().find((el) => el.dataset.nodeId === id);
  fx.valueOf = (id) => JSON.parse(fx.repo.getNode(id).properties_json)[fx.stage.key];
  fx.drag = async (id, to) => {
    await fx.point('pointerdown', fx.item(id));
    await fx.point('pointermove', to, { clientX: 40, clientY: 40 });
    const label = fx.all().find((el) => el.className === 'tk-drag-say')?._text;
    await fx.point('pointerup', to, { clientX: 40, clientY: 40 });
    await rest();
    return label;
  };
  return fx;
}

test('a board has a lane for each choice of its first field, also the ones that are empty', async (t) => {
  const fx = await openBoard(t);
  assert.deepEqual(fx.lanes(), [
    ['To do', 'gate'],
    ['Doing', ''],
    ['Done', ''],
    ['No Stage', 'seeds'],
  ]);
  assert.match(fx.words(fx.byKey('chip-group')), /Lanes by Stage/);
  assert.equal(fx.byKey('chip-group-off'), undefined, 'a board always has lanes');
  assert.deepEqual(
    fx.db.db.prepare("SELECT count(*) AS n FROM view_overrides WHERE owner_id = 'app:options'").get().n,
    0,
  );
});

test('letting go in a lane sets the field, also in an empty one, and Undo puts it back', async (t) => {
  const fx = await openBoard(t);
  assert.equal(await fx.drag('gate', fx.lane('Doing')), 'Set Stage to Doing');
  assert.equal(fx.valueOf('gate'), fx.stage.choices[1].id);
  assert.deepEqual(fx.lanes()[1], ['Doing', 'gate']);
  assert.equal(await fx.drag('gate', fx.lane('No Stage')), 'Clear Stage');
  assert.equal(fx.valueOf('gate') ?? null, null);
  assert.equal(fx.lanes().length, 4, 'the lanes stay when no item has a stage any more');
  fx.ws.inner().local.blankFields.clear();
  await fx.ws.load();
  await rest();
  assert.equal(fx.lanes().length, 4, 'also when the app is opened again');
  await fx.pressKey('z');
  await rest();
  assert.equal(fx.valueOf('gate'), fx.stage.choices[1].id);
});

test('a board keeps its lanes once it was used, also with another field and after a value is cleared elsewhere', async (t) => {
  const fx = await openBoard(t);
  const { field } = await post(fx, '/fields', { name: 'Urgency', kind: 'choice', choices: [{ name: 'High' }] });
  const set = (id, value) =>
    post(fx, '/fields/values', {
      changes: [{ node_id: id, expected_rev: fx.repo.getNode(id).rev, set: value }],
    });
  await set('seeds', { [field.id]: field.choices[0].id });
  await fx.ws.load();
  await rest();
  await fx.drag('gate', fx.lane('Doing'));
  await set('gate', { [fx.stage.id]: null });
  fx.ws.inner().local.blankFields.clear();
  await fx.ws.load();
  await rest();
  assert.deepEqual(
    fx.lanes().map(([name]) => name),
    ['To do', 'Doing', 'Done', 'No Stage'],
  );
});

test('other lanes that are chosen take the place of the kept ones, and Automatic finds them again', async (t) => {
  const fx = await openBoard(t);
  const kept = () => optionsOf(fx.ws.inner(), 'jobs').lanes;
  await fx.drag('gate', fx.lane('Doing'));
  assert.equal(kept(), fx.stage.id);
  await fx.press('options');
  await fx.press('chip-group');
  await fx.press('group-by-tags');
  await rest();
  assert.deepEqual(fx.lanes(), [['No tags', 'gate,seeds']], 'not the lanes that were kept');
  await fx.press('group-none');
  await rest();
  assert.equal(fx.lanes().length, 4);
  assert.equal(kept(), null);
});

test('an item that is put down in its own lane stays, also when the board is inside another note', async (t) => {
  const fx = await openBoard(t);
  await fx.ws.focusContainer('garden');
  await rest();
  for (const to of [fx.lane('No Stage'), fx.item('seeds')]) {
    const label = await fx.drag('seeds', to);
    assert.doesNotMatch(label ?? '', /Move out|garden/);
    assert.deepEqual(
      [fx.inside('garden'), fx.inside('jobs')],
      [
        ['jobs', 'diary'],
        ['gate', 'seeds'],
      ],
    );
  }
  assert.equal(await fx.drag('seeds', fx.lane('Doing')), 'Set Stage to Doing');
});

test('the menu of an item moves it to another lane, as a drag does, and Undo puts it back', async (t) => {
  const fx = await openBoard(t);
  await fx.select('gate');
  await fx.press('item-more');
  const rows = () => fx.all().filter((el) => /^item-lane-/.test(el.dataset.k ?? ''));
  assert.deepEqual(
    rows().map((el) => fx.words(el).trim()),
    ['Set Stage to Doing', 'Set Stage to Done', 'Clear Stage'],
  );
  await fx.click(rows()[0]);
  await rest();
  assert.equal(fx.valueOf('gate'), fx.stage.choices[1].id);
  await fx.pressKey('z');
  await rest();
  assert.equal(fx.valueOf('gate'), fx.stage.choices[0].id);
});

test('an item in a lane gets a height of its own from its menu, and Undo puts it back', async (t) => {
  const fx = await openBoard(t);
  const slot = () => fx.item('gate').parentElement;
  const height = () => fx.db.db.prepare("SELECT properties_json AS p FROM placements WHERE id = 'jobs>gate'").get().p;
  const before = height();
  await fx.select('gate');
  await fx.press('item-more');
  await fx.press('item-size');
  await fx.press('size-fixed');
  await rest();
  assert.ok(slot().parentElement.dataset.lane, 'its box is in a lane');
  assert.ok(slot().classList.contains('has-height'));
  assert.match(height(), /"height"/);
  await fx.click(fx.toastButton('Undo'));
  await rest();
  assert.ok(!slot().classList.contains('has-height'));
  assert.equal(height(), before);
});

test('presenting a board gives each lane that has items a slide', async (t) => {
  const fx = await openBoard(t);
  const body = fx.lane('Doing').parentElement;
  const units = [...headingsIn(body)].flatMap(([slot, heading]) => {
    const id = slot.children[0]?.dataset?.nodeId;
    return id ? [{ id, title: id, heading, top: 0, bottom: 90, place: {} }] : [];
  });
  const slides = planSlides({ title: 'Jobs', mode: 'board', units }, { most: 500 });
  assert.deepEqual(
    slides.map((slide) => [slide.title, slide.units.map((u) => u.id).join()]),
    [
      ['To do', 'gate'],
      ['No Stage', 'seeds'],
    ],
  );
});

test('without such a field the lanes are the tags, and an item with two is in both', async (t) => {
  const fx = await openBoard(t, { isPlain: true });
  assert.deepEqual(fx.lanes(), [['No tags', 'gate,seeds']]);
  await post(fx, '/nodes/gate/tags', { tags: ['soon', 'cheap'] });
  await fx.ws.load();
  await rest();
  assert.deepEqual(fx.lanes(), [
    ['#cheap', 'gate'],
    ['#soon', 'gate'],
    ['No tags', 'seeds'],
  ]);
  assert.equal(await fx.drag('seeds', fx.lane('#soon')), 'Add #soon');
  assert.deepEqual(fx.lanes()[1], ['#soon', 'gate,seeds']);
});

test('other lanes can be chosen, and a lane folds', async (t) => {
  const fx = await openBoard(t);
  await fx.press('options');
  await fx.press('chip-group');
  await fx.press('group-by-tags');
  await rest();
  assert.deepEqual(fx.lanes(), [['No tags', 'gate,seeds']]);
  await fx.press('group-none');
  await rest();
  assert.equal(fx.lanes().length, 4, 'automatic again');
  await fx.click(fx.all(fx.lane('No Stage')).find((el) => el.className === 'tk-g-fold'));
  assert.deepEqual(fx.lanes().at(-1), ['No Stage', '']);
  assert.ok(!fx.lane('No Stage').classList.contains('is-empty'), 'a folded lane stays in sight, to open it again');
});

test('yes and no are two lanes, and what is worked out by the tick box has no empty one', () => {
  const ready = { id: 'ready', name: 'Ready', kind: 'yesno', settings: {} };
  const names = (field, nodes) => groupsOf({ field, part: null }, nodes, { hasEmpty: true }).map((group) => group.name);
  assert.deepEqual(names(ready, []), ['Yes', 'No', 'No Ready']);
  assert.deepEqual(groupsOf({ field: ready, part: null }, []), []);
});

const tiles = (fx, start) => fx.all().filter((el) => el.classList.contains('tk-lay-one') && el.dataset.k.startsWith(start)).map((el) => el.dataset.k.slice(start.length)); // prettier-ignore
const type = (fx, words, key = null) => {
  const box = fx.byKey('find-layout');
  box.value = words;
  box.oninput();
  if (key) box.onkeydown({ key, preventDefault() {} });
};

test('the picker knows other words, and Enter takes the first', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  await fx.press('layout');
  assert.equal(tiles(fx, 'layout-').length, 34);
  type(fx, 'kanban');
  assert.deepEqual(tiles(fx, 'layout-'), ['board']);
  type(fx, 'zebra');
  assert.match(fx.panel('layout'), /No layout matches\./);
  type(fx, 'excel', 'Enter');
  await rest();
  assert.ok(fx.byKey('layout-table').classList.contains('is-on'));
  type(fx, '');
  await fx.press('kind-numbers');
  assert.deepEqual(tiles(fx, 'layout-'), ['table', 'dashboard', 'compare', 'pivot', 'chart', 'scatter', 'blocks']);
  await fx.press('layout');
  await fx.press('layout');
  assert.equal(tiles(fx, 'layout-').length, 34, 'it opens with all of them again');
});

test('the layouts that suit the items come first, with the reason', () => {
  const field = (id, kind) => ({ id, key: id, name: id, kind, settings: {}, choices: [] });
  const items = (values, tags = []) =>
    values.map((held, i) => ({ id: `n${i}`, role: 'element', kind: 'note', properties_json: { ...held, tags } }));
  const ctx = (fields, edges = []) => ({ coreBase: () => '', local: { fields, edges, blankFields: new Map() } });
  const costs = [1, 2, 3].map((Cost) => ({ Cost }));
  assert.deepEqual(suggest(ctx([field('Cost', 'money')]), items(costs)), [['table', 'amounts'], ['chart', 'amounts']]); // prettier-ignore
  assert.deepEqual(suggest(ctx([field('Cost', 'money')]), items(costs.slice(1))), []);
  const dated = [{ Due: '2027-01-02' }, { Due: '2027-01-03' }, { Due: '2027-01-04' }];
  assert.deepEqual(suggest(ctx([field('Due', 'date')]), items(dated)), [['calendar', 'dates']]);
  assert.deepEqual(suggest(ctx([field('Due', 'date')]), items(dated.slice(1))), []);
  const lasting = dated.map((one) => ({ ...one, Takes: 2 }));
  assert.deepEqual(suggest(ctx([field('Due', 'date'), field('Takes', 'duration')]), items(lasting)), [
    ['calendar', 'dates'],
    ['schedule', 'start and end'],
  ]);
  assert.deepEqual(suggest(ctx([]), items([{}, {}], ['todo'])), [['checklist', 'things to do'], ['board', 'things to do']]); // prettier-ignore
  const edges = [[0, 1], [1, 2], [2, 0]].map(([a, b]) => ({ from_id: `n${a}`, to_id: `n${b}` })); // prettier-ignore
  assert.deepEqual(suggest(ctx([], edges), items([{}, {}, {}])), [
    ['spatial', 'links'],
    ['hierarchy', 'links'],
    ['mind', 'links'],
  ]);
});

test('every layout can be drawn, and assistants can use it', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const all = tiles(fx, 'layout-');
  for (const mode of all) assert.ok(hasLayout(mode), mode);
  assert.deepEqual([...LAYOUTS].sort(), all.sort());
  assert.equal(layoutName('from-a-newer-app'), 'List');
});

test('a layout that is picked is kept as a draft, the note stays as it was, and Undo goes back', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const kept = () => fx.repo.getNode('jobs').default_layout || 'flow';
  const shown = () => fx.ws.inner().screen.lastView.eff;
  const was = kept();
  await fx.press('layout');
  await fx.press('layout-board');
  await fx.press('layout-grid');
  await rest(120);
  assert.equal(draftIn(fx).layout, 'grid', 'the last one of two');
  assert.equal(kept(), was);
  assert.equal(shown().isOverridden, false, 'and nothing asks to keep it');
  // The panel has the cursor in its search box.
  fx.ws.inner().doc.activeElement?.blur?.();
  await fx.pressKey('z');
  await rest(80);
  assert.match(fx.said(), /Undone: Changed a view of/);
  await fx.pressKey('z');
  await rest(80);
  assert.equal(draftIn(fx), null);
  assert.equal(shown().layout_mode, was);
});

test('a layout that can not be kept still shows, and other borders that are tried out stay', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const { applyTemporaryOverride, local } = fx.ws.inner();
  applyTemporaryOverride({ chrome: 'boxed' });
  await fx.press('layout');
  await fx.press('layout-grid');
  await rest(80);
  assert.equal(draftIn(fx).layout, 'grid');
  assert.equal(local.activeOverride.chrome, 'boxed');
  fx.ws.inner().userApi = () => null;
  await fx.press('layout-table');
  await rest(80);
  assert.equal(draftIn(fx).layout, 'grid');
  assert.equal(fx.ws.inner().screen.lastView.eff.layout_mode, 'table');
});

test('Undo of a layout also shows in a calm view', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const { toggleCalmMode, screen } = fx.ws.inner();
  const was = screen.lastView.eff.layout_mode;
  toggleCalmMode();
  await fx.press('layout');
  await fx.press('layout-grid');
  await rest(120);
  assert.equal(screen.lastView.eff.layout_mode, 'grid');
  fx.ws.inner().doc.activeElement?.blur?.();
  await fx.pressKey('z');
  await rest(80);
  assert.deepEqual([screen.lastView.eff.layout_mode, screen.lastView.eff.calmMode], [was, true]);
});

test('the + button puts a new note in the lane of the selected item, or in the lane that was pressed', async (t) => {
  const fx = await openBoard(t);
  const plus = () => fx.byKey('new-note').title;
  const press = async (el) => {
    el.closest('.tk-note-scroll').dispatch('click', { target: el });
    await rest();
  };
  const inJobs = () =>
    fx.ws
      .inner()
      .local.placements.filter((p) => p.parent_id === 'jobs' && !p.deleted_at)
      .map((p) => p.child_id);
  assert.equal(plus(), 'New note in "jobs"');
  await fx.select('gate');
  assert.equal(plus(), 'New note in "jobs", in the lane "To do"');
  await fx.select('seeds');
  assert.equal(plus(), 'New note in "jobs"', 'nothing to set for what has no stage');
  fx.ws.inner().selectItem(null);
  await press(fx.lane('Doing'));
  assert.equal(plus(), 'New note in "jobs", in the lane "Doing"', 'an empty lane can be pressed');
  assert.ok(fx.lane('Doing').classList.contains('is-for-new'));
  const before = inJobs();
  await fx.press('new-note');
  await rest(150);
  const [made, ...others] = inJobs().filter((id) => !before.includes(id));
  assert.equal(others.length, 0);
  assert.equal(fx.valueOf(made), fx.stage.choices[1].id);
  assert.equal(fx.ws.inner().local.activeContainerId, made, 'it opens');
  assert.ok(
    fx.all().some((el) => /tk-write-here|tk-edit-box/.test(el.className)),
    'ready to type in, also with a value',
  );
  fx.doc.activeElement = null;
  await fx.pressKey('z');
  await rest(150);
  assert.deepEqual(inJobs(), before, 'one Undo takes back the note and its lane');
});
