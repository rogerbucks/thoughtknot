// "Data from" on the note screen (#3841): a view of one note that shows the items of another. Pressed in the real screen with
// the real routes behind it, so each test also reads what was kept.
import assert from 'node:assert/strict';
import test from 'node:test';
import { attachNodeTags } from '../src/core-repo-tags-focus.mjs';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const rows = (fx, owner) =>
  fx.db.db
    .prepare('SELECT * FROM view_overrides WHERE owner_id = ? AND deleted_at IS NULL ORDER BY rowid')
    .all(owner)
    .map((row) => ({ ...row, deltas: JSON.parse(row.deltas_json) }));
const held = (fx, id) =>
  fx.db.db
    .prepare('SELECT child_id FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx')
    .pluck()
    .all(id);
const text = (fx) =>
  fx
    .all()
    .map((el) => el.textContent ?? '')
    .join('|');

/** garden > jobs > gate and garden > diary. Diary is open, and jobs has one more item. */
async function start(t, more = {}) {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440, ...more });
  const note = (id, role = 'element') => fx.repo.createNode({ id, role, kind: 'note', title: id, topic: 'garden' }, ME);
  note('fence');
  fx.repo.createPlacement({ parent_id: 'jobs', child_id: 'fence', order_idx: 9 }, ME);
  note('plan', 'container');
  note('own');
  fx.repo.createPlacement({ parent_id: 'plan', child_id: 'own', order_idx: 0 }, ME);
  const { ctx } = fx.ws.inner();
  await fx.ws.load();
  const press = async (key) => {
    assert.ok(fx.byKey(key), `there is a button ${key}`);
    await fx.press(key);
    await untilQuiet();
  };
  const open = async (id) => {
    fx.ws.inner().openNote(id);
    await untilQuiet();
  };
  const choose = async (id) => {
    await press('view-add');
    await press('view-data-from');
    await press(`from-note-${id}`);
  };
  const shown = () => (fx.ws.inner().local.itemsIn.get('plan')?.nodes ?? []).map((n) => n.id).sort();
  await open('plan');
  return Object.assign(fx, { pressKeyed: press, open, choose, shown, ctx });
}

test('choosing another note makes a new view with its items, and the first tab stays as it was', async (t) => {
  const fx = await start(t);
  const all = held(fx, 'jobs');
  await fx.choose('jobs');
  const [view] = rows(fx, 'app:view');
  assert.deepEqual([view.target_container_id, view.deltas.from, view.name], ['plan', 'jobs', 'jobs']);
  assert.match(text(fx), /Data from: jobs/);
  assert.deepEqual(fx.ws.inner().local.dataFrom, { note: 'plan', id: 'jobs', isHere: true });
  assert.deepEqual([held(fx, 'jobs'), held(fx, 'plan')], [all, ['own']], 'nothing was moved or copied');
  assert.equal(rows(fx, 'app:options').length, 0);
  await fx.pressKeyed('view-first');
  assert.equal(fx.ws.inner().local.dataFrom, null);
  assert.doesNotMatch(text(fx), /Data from: jobs/);
});

test('a list of notes to choose from has those with items, and not this one or a topic', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed('view-add');
  await fx.pressKeyed('view-data-from');
  const keys = fx.all().flatMap((el) => /^from-note-(.+)$/.exec(el.dataset.k ?? '')?.[1] ?? []);
  assert.ok(keys.includes('jobs'));
  for (const id of ['plan', 'garden', 'own']) assert.ok(!keys.includes(id), id);
});

test('what is added in such a view goes in the note that it shows', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  const before = held(fx, 'jobs').length;
  const { whereToAdd } = await import('../web/stage2-slash-actions.js');
  const { local } = fx.ws.inner();
  assert.equal(whereToAdd(local).id, 'jobs');
  assert.equal(whereToAdd(local, 'plan').id, 'jobs', 'a new row in the table asks for the open note');
  assert.equal(whereToAdd(local, 'gate').id, 'gate');
  const { addExisting } = await import('../web/note-screen-add.js');
  await addExisting(fx.ws.inner(), { id: 'own', title: 'own' });
  assert.equal(held(fx, 'jobs').length, before + 1);
  assert.deepEqual(held(fx, 'plan'), ['own']);
});

test('a filter in such a view is a change of that view, and what is about the items goes with their note', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  const { setOptions } = await import('../web/note-options.js');
  const ctx = fx.ws.inner();
  await setOptions(ctx, 'plan', () => ({ filter: { any: false, rules: [{ field: 'name', op: 'has', value: 'fence' }] } })); // prettier-ignore
  await setOptions(ctx, 'plan', ({ tree }) => ({ tree: { ...tree, under: { fence: 'gate' } } }));
  await untilQuiet();
  const [draft] = rows(fx, 'app:draft');
  assert.equal(draft.deltas.filter.rules[0].value, 'fence');
  const options = rows(fx, 'app:options');
  assert.deepEqual(
    options.map((row) => [row.target_container_id, row.deltas.tree.under]),
    [['jobs', { fence: 'gate' }]],
  );
  assert.doesNotMatch(JSON.stringify(options), /from|"plan"/);
});

test('another source is a change that can be put back, and so is going back to this note', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  await fx.pressKeyed('data-from');
  await fx.pressKeyed('data-from-own');
  assert.equal(rows(fx, 'app:draft')[0].deltas.from, null);
  assert.equal(fx.ws.inner().local.dataFrom, null);
  assert.deepEqual(fx.shown(), []);
  const { putBack, saveView } = await import('../web/note-view-jobs.js');
  await putBack(fx.ws.inner());
  await untilQuiet();
  assert.equal(fx.ws.inner().local.dataFrom.id, 'jobs');
  const { showFrom } = await import('../web/note-view-jobs.js');
  await showFrom(fx.ws.inner(), null);
  await saveView(fx.ws.inner());
  await untilQuiet();
  assert.equal(rows(fx, 'app:view')[0].deltas.from, null);
  assert.equal(rows(fx, 'app:draft').length, 0);
});

test('a source that is not there says one thing for every reason, and the view shows this note', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  const gone = 'What this view showed can’t be opened now, so it shows this note.';
  fx.repo.softDeleteNode('jobs', fx.repo.getNode('jobs').rev, ME);
  await fx.ws.load();
  await untilQuiet();
  assert.ok(text(fx).includes(gone));
  assert.equal(fx.ws.inner().local.dataFrom.isHere, false);
  assert.equal(rows(fx, 'app:view')[0].deltas.from, 'jobs', 'it waits for the note to come back');
  const { whereToAdd } = await import('../web/stage2-slash-actions.js');
  assert.equal(whereToAdd(fx.ws.inner().local).id, 'plan');
});

test('an item that is only shown here gets no place, size or order here', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  const ctx = fx.ws.inner();
  const { savePlaces } = await import('../web/note-screen-size.js');
  const { mapFor } = await import('../web/note-screen-map.js');
  await assert.rejects(savePlaces(ctx, { what: { from: 'plan', nodes: [{ id: 'fence' }] }, el: null }, () => ({})));
  assert.equal(mapFor(ctx, 'plan'), null);
  assert.deepEqual(held(fx, 'plan'), ['own']);
});

test('a dated copy of such a view is of the note that it shows', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  const { copyNow } = await import('../web/kept-copy.js');
  const { openView } = await import('../web/note-views.js');
  const ctx = fx.ws.inner();
  const copy = await copyNow(ctx, 'plan', openView(ctx, 'plan'));
  assert.equal(copy.to, 'jobs');
  assert.equal(fx.db.db.prepare('SELECT root_node_id FROM snapshots WHERE id = ?').pluck().get(copy.kept), 'jobs');
  assert.equal(copy.look.from, undefined);
});

test('what is put in goes where it was started, also when another view is open by then', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  const { capture } = await import('../web/note-files.js');
  const { buildCapturePlan } = await import('../web/uxin-capture-and-tabs.js');
  const ctx = fx.ws.inner();
  const before = [held(fx, 'jobs').length, held(fx, 'plan').length];
  const plan = (title) => buildCapturePlan({ containerId: 'plan', items: [{ kind: 'note', title }] });
  const first = capture(ctx, plan('In jobs'));
  ctx.local.dataFrom = null;
  await first;
  await fx.pressKeyed('view-first');
  const second = capture(ctx, plan('In plan'));
  ctx.local.dataFrom = { note: 'plan', id: 'jobs', isHere: true };
  await second;
  await untilQuiet();
  assert.deepEqual([held(fx, 'jobs').length, held(fx, 'plan').length], [before[0] + 1, before[1] + 1]);
});

test('an item that is in both notes is not changed in the one where it can not be seen', async (t) => {
  const fx = await start(t);
  fx.repo.createPlacement({ parent_id: 'plan', child_id: 'fence', order_idx: 1 }, ME);
  await fx.ws.load();
  await fx.choose('jobs');
  const { local } = fx.ws.inner();
  const { placeOf } = await import('../web/note-screen-pick.js');
  assert.equal(placeOf(local, 'plan', 'fence'), undefined);
  assert.equal(placeOf(local, 'jobs', 'fence').parent_id, 'jobs');
  await fx.pressKeyed('view-first');
  assert.equal(placeOf(local, 'plan', 'fence').parent_id, 'plan');
});

test('a change while the source is in the Bin is a draft too, so the saved view still waits for it', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  fx.repo.softDeleteNode('jobs', fx.repo.getNode('jobs').rev, ME);
  await fx.ws.load();
  const { showFrom } = await import('../web/note-view-jobs.js');
  await showFrom(fx.ws.inner(), null);
  await untilQuiet();
  assert.equal(rows(fx, 'app:view')[0].deltas.from, 'jobs');
  assert.equal(rows(fx, 'app:draft')[0].deltas.from, null);
});

test('a new note in a lane of such a view gets the value of the lane, in the note that it shows', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  const { setOptions } = await import('../web/note-options.js');
  const ctx = fx.ws.inner();
  const { TAGS } = await import('../web/note-groups.js');
  attachNodeTags(fx.db, 'fence', ['blue'], ME);
  await ctx.changeLook({ layout_mode: 'board' });
  await setOptions(ctx, 'plan', () => ({ group: { field: TAGS.id, part: null } }));
  await fx.ws.load();
  const { local } = fx.ws.inner();
  const { groupsIn } = await import('../web/note-options.js');
  const lane = groupsIn(ctx, 'plan').find((one) => one.name.includes('blue'));
  assert.ok(lane, 'there is a lane for the tag');
  local.laneAt = { note: 'plan', key: lane.key };
  await fx.pressKeyed('new-note');
  const id = held(fx, 'jobs').at(-1);
  const tags = fx.db.db.prepare('SELECT tag FROM node_tags WHERE node_id = ?').pluck().all(id);
  assert.deepEqual(tags, ['blue']);
});

test('a row that is typed just before another view opens goes in the note that was showing then', async (t) => {
  const fx = await start(t);
  await fx.choose('jobs');
  const { pickLayout } = await import('../web/note-layout-keep.js');
  const { showView } = await import('../web/note-view-jobs.js');
  const ctx = fx.ws.inner();
  pickLayout(ctx, 'table');
  await untilQuiet();
  const titles = (id) => held(fx, id).map((one) => fx.repo.getNode(one).title);
  /** Types a row, and opens another view before the press that leaves the box is over. */
  const typeAndGo = async (words, to) => {
    await fx.pressKeyed('new-row');
    const box = fx.byKey('box-new-row');
    box.value = words;
    box.oninput();
    box.onblur();
    showView(ctx, to);
    await untilQuiet();
    await new Promise((go) => setTimeout(go, 100));
    await untilQuiet();
  };
  await typeAndGo('For jobs', 'first');
  assert.deepEqual([titles('jobs').includes('For jobs'), titles('plan')], [true, ['own']]);
  pickLayout(ctx, 'table');
  await untilQuiet();
  await typeAndGo('For plan', rows(fx, 'app:view')[0].id);
  assert.deepEqual([titles('jobs').includes('For plan'), titles('plan')], [false, ['own', 'For plan']]);
});

test('Data from under + makes a new view each time, and in the menu of a tab it changes that view', async (t) => {
  const fx = await start(t);
  const note = { role: 'container', kind: 'note', title: 'shed', topic: 'garden' };
  fx.repo.createNode({ id: 'shed', ...note }, ME);
  fx.repo.createPlacement({ parent_id: 'shed', child_id: 'fence', order_idx: 0 }, ME);
  await fx.ws.load();
  await fx.choose('jobs');
  await fx.choose('shed');
  const from = () => rows(fx, 'app:view').map((row) => row.deltas.from);
  const open = fx.ws.inner().local.dataFrom.id;
  assert.deepEqual([from(), open, rows(fx, 'app:draft')], [['jobs', 'shed'], 'shed', []]);
  await fx.pressKeyed('data-from');
  await fx.pressKeyed('from-note-jobs');
  assert.deepEqual([from(), rows(fx, 'app:draft')[0].deltas.from], [['jobs', 'shed'], 'jobs']);
});

test('a file that is put in such a view is filed with the note it goes in, and Find and totals go by what shows', async (t) => {
  const fx = await start(t);
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { topic: 'shed' }, ME);
  await fx.ws.load();
  await fx.choose('jobs');
  const ctx = fx.ws.inner();
  const { capture } = await import('../web/note-files.js');
  const item = { role: 'element', kind: 'note', title: 'Dropped', topic: 'garden', persistence: 'saved' };
  const [node] = await capture(ctx, [{ nodePayload: item, placementPayload: { parent_id: 'plan', order_idx: 20 } }]);
  assert.deepEqual([fx.repo.getNode(node.id).topic, held(fx, 'jobs').at(-1)], ['shed', node.id]);
  const { countUnseen } = await import('../web/note-screen-find.js');
  const { isShort } = await import('../web/note-fields-data.js');
  const { local } = ctx;
  const unseen = (words) => countUnseen(local, 'plan', new Set(), words, {});
  assert.deepEqual([unseen('fence'), unseen('own')], [1, 0]);
  const cut = (id) => ({ local: { ...local, isCut: { nodes: true }, nodes: local.nodes.filter((n) => n.id !== id) } });
  assert.deepEqual([isShort(cut('fence'), 'plan'), isShort(cut('own'), 'plan')], [true, false]);
});

test('a timeline in such a view offers the sounds of the note that shows', async () => {
  const { inTheNote } = await import('../web/note-timeline-sounds.js');
  const sound = (id) => ({
    ...{ id, content_json: { mime: 'audio/mpeg' } },
    representations: JSON.stringify({ original: `${id}.mp3` }),
  });
  const placements = ['plan', 'jobs'].map((id) => ({ parent_id: id, child_id: `in-${id}` }));
  const local = { nodes: [sound('in-plan'), sound('in-jobs')], placements, dataFrom: null };
  const ctx = { local, userApi: () => true, coreBase: () => '/api/core/research' };
  const found = () => inTheNote(ctx, { noteId: 'plan', data: { sounds: [] } }).map((n) => n.id);
  assert.deepEqual(found(), ['in-plan']);
  local.dataFrom = { note: 'plan', id: 'jobs', isHere: true };
  assert.deepEqual(found(), ['in-jobs']);
});
