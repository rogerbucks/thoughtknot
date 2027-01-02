// "Work back" and "Draft goals" on Strategy (#3930), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { draftsIn } from '../web/note-draft-goals.js';
import { openWorkBack } from '../web/note-work-back.js';
import { screenViews } from '../web/app-screens.js';
import { scoresIn } from '../web/record-scores.js';
import { openGoals, workBack } from '../web/work-back.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const record = (kind, id, content) => ({
  ...{ id, role: 'element', kind, title: content.title, topic: 'garden', content_json: content },
  properties_json: { _mission_store: kind, _legacy_collection: kind },
});
const wait = async () => {
  await untilQuiet();
  await new Promise((go) => setTimeout(go, 50));
  await untilQuiet();
};
const GARDEN = [
  record('outcomes', 'soil', { title: 'Better soil' }),
  record('goals', 'beds', { title: 'Dig', outcome_id: 'soil', due: '2027-03-01', duration_days: 20, status: 'active' }),
  record('now', 'spade', { title: 'Buy a spade', goal_id: 'beds', status: 'open', owner: 'Ben' }),
  record('risks', 'rot', { title: 'Rot', goal_id: 'beds', severity: 'medium', status: 'open' }),
];
const names = (list) => list.map(({ node }) => node.title);

test('working back gives the day to start by, and counts an outcome and its goal as one', () => {
  const local = { nodes: GARDEN, edges: [] };
  const plan = workBack(
    local,
    openGoals(local).map(({ id }) => id),
    { today: '2027-01-02' },
  );
  assert.deepEqual(names(plan.first.next), ['Buy a spade']);
  assert.deepEqual(names(plan.first.shared), []);
  assert.equal(plan.first.next[0].node.latestStart, '2027-02-08');
  assert.ok(!plan.nodes.some(({ id }) => id === 'rot'), 'a small risk is no step on the way');
  const sooner = workBack(local, ['beds'], { dates: { beds: '2027-02-01' }, today: '2027-01-02' });
  assert.equal(sooner.first.next[0].node.latestStart, '2027-01-11');
});

test('a high risk holds its goal up', () => {
  const risk = record('risks', 'frost', { title: 'Frost', goal_id: 'beds', severity: 'high', status: 'open' });
  const local = { nodes: [...GARDEN, risk], edges: [] };
  const plan = workBack(local, ['beds'], { today: '2027-01-02' });
  assert.deepEqual(names(plan.first.blocked), ['Dig']);
});

test('a step is added to the work, linked and not checked, and is offered once', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  for (const one of GARDEN) fx.repo.createNode(one, ME);
  await fx.ws.load();
  const ctx = fx.ws.inner();
  ctx.openNote('*screen:strategy');
  await wait();
  await fx.press('screen-workBack');
  const key = 'work-step-wb-prop-set_deadline-soil';
  await fx.press(key);
  await wait();
  const made = ctx.local.nodes.find((node) => node.title === 'Set a date for Better soil');
  assert.equal(made.trust_status, 'not checked');
  assert.equal(made.topic, 'garden');
  assert.ok(ctx.local.edges.some((e) => e.from_id === made.id && e.to_id === 'soil' && e.kind === 'derived_from'));
  await fx.press('screen-workBack');
  assert.equal(fx.byKey(key) ?? null, null);
});

test('a step says nothing of a goal that an assistant may not see', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  const now = (id, goal_ids) => record('now', id, { title: id, goal_ids, status: 'blocked' });
  const goal = (id, topic = 'garden') => ({ ...record('goals', id, { title: id, due: '2027-09-09' }), topic });
  for (const one of [goal('marked'), goal('elsewhere', 'shed'), goal('open'), goal('other')])
    fx.repo.createNode(one, ME);
  for (const one of [now('a', ['marked']), now('b', ['elsewhere', 'open']), now('c', ['open', 'other'])]) {
    fx.repo.createNode(one, ME);
  }
  fx.db.db
    .prepare(
      "UPDATE nodes SET properties_json = json_set(properties_json, '$.privacy_tier', 'tier1_private') WHERE id = ?",
    )
    .run('marked');
  await fx.ws.load();
  const ctx = fx.ws.inner();
  ctx.openNote('*screen:strategy');
  await wait();
  const made = async (id) => {
    await fx.press('screen-workBack');
    await fx.press(`work-step-wb-prop-unblock-${id}`);
    await wait();
    const step = ctx.local.nodes.find((node) => node.title === `Clear the way for ${id}`);
    const { goal_ids, due } = JSON.parse(step.content_json);
    return { goal_ids: goal_ids.toSorted(), hasDay: Boolean(due) };
  };
  assert.deepEqual(await made('a'), { goal_ids: [], hasDay: false });
  assert.deepEqual(await made('b'), { goal_ids: ['open'], hasDay: false });
  assert.deepEqual(await made('c'), { goal_ids: ['open', 'other'], hasDay: true });
});

test('goals are drafted from what was checked, in its own topic, and only once', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  fx.repo.createNode(record('questions', 'when', { title: 'When?', question: 'When is the last frost?' }), ME);
  fx.repo.createNode(record('questions', 'known', { title: 'Who?', question: 'Who digs?', answer: 'Ben' }), ME);
  await fx.ws.load();
  const ctx = fx.ws.inner();
  ctx.openNote('*screen:strategy');
  await wait();
  assert.deepEqual(
    draftsIn(ctx.local).map(({ title }) => title),
    ['No answer yet: When is the last frost?'],
  );
  await fx.press('screen-draftGoals');
  await fx.press('draft-add');
  await wait();
  const made = ctx.local.nodes.find(({ kind }) => kind === 'risks');
  assert.equal(made.topic, 'garden');
  assert.equal(made.trust_status, 'not checked');
  assert.deepEqual(draftsIn(ctx.local), []);
  await fx.toastButton('Undo').onclick({ stopPropagation() {} });
  await wait();
  assert.equal(fx.repo.getNode(made.id), null);
});

test('a note that was not checked drafts nothing, and one that was drafts a goal', () => {
  const note = (id, trust) => ({ id, kind: 'note', role: 'element', title: id, topic: 'garden', trust_status: trust });
  const local = { nodes: [note('a', 'official'), note('b', 'not checked')], edges: [], rootNodeId: '*all' };
  assert.deepEqual(
    draftsIn(local).map(({ title, kind }) => [title, kind]),
    [['a', 'goals']],
  );
});

test('nothing is drafted from what no assistant gets, because a draft repeats its words', () => {
  const note = (id, more = {}) => ({
    ...{ id, kind: 'note', role: 'element', title: id, topic: 'garden', trust_status: 'official' },
    ...more,
  });
  const nodes = [
    note('open'),
    note('row', { kind: 'row_note' }),
    note('marked', { properties_json: JSON.stringify({ a: [{ privacy_tier: ' Private ' }] }) }),
    note('from-row'),
    note('from-that'),
    note('from-open'),
    note('from-gone'),
    note('from-elsewhere'),
    note('elsewhere', { topic: 'money' }),
    note('in-marked'),
    note('in-both'),
  ];
  const edge = (from_id, to_id) => ({ from_id, to_id, kind: 'derived_from' });
  const edges = [
    edge('from-row', 'row'),
    edge('from-that', 'from-row'),
    edge('from-open', 'open'),
    edge('from-gone', 'gone'),
    edge('from-elsewhere', 'elsewhere'),
  ];
  const place = (child_id, parent_id) => ({ child_id, parent_id });
  const placements = [place('in-marked', 'marked'), place('in-both', 'marked'), place('in-both', 'open')];
  const local = { nodes, edges, placements, rootNodeId: 'open' };
  const titles = (how) => draftsIn(local, how).map(({ title }) => title);
  assert.deepEqual(titles(), ['open', 'from-open', 'in-both']);
  assert.equal(titles({ isPrivate: true }).length, 10, 'no assistant reads Private, so there is nothing to keep back');
});

test('another date is tried while it is typed, in the same box', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  for (const one of GARDEN) fx.repo.createNode(one, ME);
  await fx.ws.load();
  const ctx = fx.ws.inner();
  openWorkBack(ctx, null, 'beds');
  const box = fx.byKey('work-date');
  const before = fx.panel('work-back');
  box.value = '2028-02-01';
  box.onchange();
  assert.equal(fx.byKey('work-date'), box);
  assert.notEqual(fx.panel('work-back'), before);
  const after = fx.panel('work-back');
  box.onchange();
  assert.equal(fx.panel('work-back'), after, 'nothing is drawn twice');
});

test('what is due before its goal needs it has to start for its own day', () => {
  const goal = record('goals', 'beds', { title: 'Beds', target_date: '2027-02-10', status: 'open' });
  const spade = (content) => record('now', 'spade', { title: 'Spade', goal_ids: ['beds'], status: 'open', ...content });
  const start = (content) =>
    workBack({ nodes: [goal, spade(content)], edges: [] }, ['beds'], { today: '2027-01-02' }).nodes.find(
      (one) => one.id === 'spade',
    ).latestStart;
  const worked = start({});
  assert.ok(worked > '2027-02-01');
  assert.equal(start({ due: '2027-01-20' }), '2027-01-19');
  assert.equal(start({ due: '2027-06-01' }), worked, 'a later day of its own does not help the goal');
});

test('a step that clears the way makes no loop', () => {
  const nodes = [
    record('goals', 'beds', { title: 'Beds', target_date: '2027-02-10', status: 'open' }),
    record('now', 'dig', { title: 'Dig', goal_ids: ['beds'], status: 'blocked' }),
    record('now', 'clear', { title: 'Clear', goal_ids: ['beds'], status: 'open', source: 'workback_proposal' }),
  ];
  const edges = [
    { from_id: 'clear', to_id: 'dig', kind: 'derived_from' },
    { from_id: 'dig', to_id: 'clear', kind: 'depends_on' },
  ];
  assert.deepEqual(workBack({ nodes, edges }, ['beds'], { today: '2027-01-02' }).cycles, []);
});

test('the same words say that something is finished everywhere', () => {
  const over = screenViews('*screen:dashboard', 'first')[1].look.filter.rules.map((rule) => rule.value);
  for (const word of ['completed', 'shipped', 'decided', 'done', 'archived']) assert.ok(over.includes(word), word);
  const is = (status) => scoresIn({ nodes: [record('goals', 'g', { status, progress: 10 })] }).get('g').value;
  assert.deepEqual(['shipped', 'Completed', 'archived', 'open'].map(is), [100, 100, 10, 10]);
  assert.deepEqual(openGoals({ nodes: [record('goals', 'g', { status: 'cancelled' })] }), []);
});
