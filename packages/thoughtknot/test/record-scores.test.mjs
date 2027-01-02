// Scores of goals, outcomes and targets, and "Show me why" (#3930).
import assert from 'node:assert/strict';
import test from 'node:test';
import { STRATEGY } from '../web/app-screens.js';
import { openScore } from '../web/note-score-panel.js';
import { readAmount, scoresIn } from '../web/record-scores.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const record = (kind, id, content) => ({
  ...{ id, role: 'element', kind, title: content.title ?? id, topic: 'garden' },
  content_json: { title: id, ...content, id },
  properties_json: { _mission_store: kind, _legacy_collection: kind },
});
const score = (kind, content) => scoresIn({ nodes: [record(kind, 'x', content)] }).get('x');

test('an amount is one number with its unit, and nothing is guessed', () => {
  for (const [text, number, unit, limit] of [
    ['40%', 40, '%', ''],
    ['≥ 1,200 kg', 1200, 'kg', 'least'],
    ['<= 5 days', 5, 'days', 'most'],
    [12.5, 12.5, '', ''],
    ['-3', -3, '', ''],
  ])
    assert.deepEqual(readAmount(text), { number, unit, limit }, String(text));
  for (const text of ['', null, 'soon', '3 to 5', '2027-06-01', '1,2 kg', 'Q3 2027'])
    assert.equal(readAmount(text), null, String(text));
});

test('a target scores by how far it has come, and says why when it can not', () => {
  const of = (baseline, current, threshold, target) => score('outcome_specs', { baseline, current, threshold, target });
  const says = (one) => [one.value, one.how];
  assert.deepEqual(says(of('10', '30', '50')), [50, 'fromStart']);
  assert.deepEqual(says(of(undefined, '30', undefined, '40')), [75, 'toGoal']);
  assert.deepEqual(says(of('50 kg', '40 kg', '30 kg')), [50, 'fromStart'], 'down is a way to go too');
  assert.deepEqual(says(of(undefined, '4 days', '<= 5 days')), [100, 'within']);
  assert.deepEqual(says(of(undefined, '10 days', '<= 5 days')), [50, 'over']);
  assert.deepEqual(says(of('10', '80', '50')), [100, 'fromStart'], 'never over 100');
  assert.deepEqual(says(of('10', '5', '50')), [0, 'fromStart']);
  assert.deepEqual(says(of('10', '5 kg', '50')), [null, 'units']);
  assert.deepEqual(says(of('10', 'soon', '50')), [null, 'noNumbers']);
  assert.deepEqual(says(of('5', '4', '5')), [null, 'sameStart']);
  // A limit that was met at the start, and is not any more.
  assert.deepEqual(says(of('0', '50', '<= 5')), [10, 'over']);
  assert.deepEqual(says(of('2', '10', '<= 5')), [50, 'over']);
  assert.deepEqual(says(of('95', '45', '>= 90')), [50, 'toGoal']);
  assert.deepEqual(says(of('20', '10', '<= 5')), [67, 'fromStart'], 'from the wrong side it is a way to go');
  assert.deepEqual(says(of('95', '92', '>= 90')), [100, 'reached']);
  assert.deepEqual(says(of('95', '97', '>= 90')), [100, 'reached']);
  assert.deepEqual(says(of('-9', '-3', '<= -5')), [0, 'over']);
  assert.deepEqual(says(of('3', '-4', '>= 0')), [0, 'toGoal']);
});

test('an outcome is the average of what is part of it, and what has no score does not count', () => {
  const nodes = [
    record('strategic_goals', 'eat', {}),
    record('outcomes', 'full', { strategic_goal_id: 'eat' }),
    record('goals', 'dig', { outcome_id: 'full', progress: 40 }),
    record('goals', 'sow', { outcome_id: 'full', status: 'done', progress: 10 }),
    record('goals', 'wait', { outcome_id: 'full' }),
    record('risks', 'frost', { goal_id: 'full' }),
  ];
  const all = scoresIn({ nodes });
  assert.equal(all.get('full').value, 70);
  assert.deepEqual(all.get('full').parts.map((one) => [one.id, one.value]), [['dig', 40], ['sow', 100], ['wait', null]]); // prettier-ignore
  assert.equal(all.get('eat').value, 70);
  assert.equal(all.has('frost'), false);
  // Two that are part of each other end too.
  const loop = [record('outcomes', 'a', { parent_id: 'b' }), record('outcomes', 'b', { parent_id: 'a' })];
  assert.equal(scoresIn({ nodes: loop }).get('a').value, null);
});

test('one press on a score shows where it comes from, down to what was typed', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  for (const one of [
    record('outcomes', 'full', { title: 'A full cellar' }),
    record('goals', 'dig', { title: 'Dig', outcome_id: 'full', progress: 40 }),
    record('goals', 'wait', { title: 'Wait', outcome_id: 'full' }),
    record('outcome_specs', 'jars', {
      title: 'Jars',
      outcome_id: 'full',
      baseline: '0',
      current: '30',
      threshold: '50',
    }),
  ])
    fx.repo.createNode(one, ME);
  await fx.ws.load();
  const press = async (key) => {
    assert.ok(fx.byKey(key), key);
    await fx.press(key);
    await untilQuiet();
  };
  await press(`side-${STRATEGY}`);
  await press(`view-${STRATEGY}|scores`);
  assert.match(fx.words(fx.byKey('cell-full|*fact:score')), /50\s?%/);
  await press('cell-full|*fact:score');
  assert.match(fx.panel('score'), /A full cellar.*50\s?%.*average.*Dig.*1 part has no score/s);
  await press('score-of-jars');
  assert.match(fx.panel('score'), /60\s?%.*how far it has come.*Started at.*0.*Now.*30.*Has to be.*50/s);
  await press('score-back');
  assert.match(fx.panel('score'), /A full cellar/);
  // It can't be typed, here or through the server.
  const change = { node_id: 'full', expected_rev: fx.repo.getNode('full').rev, set: { '*fact:score': 99 } };
  const ask = fx.api('/api/core/research/fields/values', { method: 'POST', body: { changes: [change] } });
  await assert.rejects(ask, /nothing like that/);
});

test('a zero that is kept as a number counts, and is shown', () => {
  const one = score('outcome_specs', { baseline: 0, current: 0, threshold: 0, target: 9 });
  assert.deepEqual(one.used, { start: 0, now: 0, goal: 0 });
  assert.equal(score('outcome_specs', { baseline: 0, current: 5, threshold: '', target: 10 }).value, 50);
});

test('the panel says what helps: progress only for a goal, and a risk has no score', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  const says = async (...of) => {
    fx.repo.createNode(record(...of), ME);
    await fx.ws.load();
    openScore(fx.ws.inner(), of[1], null);
    return fx.panel('score');
  };
  assert.match(await says('goals', 'dig', {}), /Fill in its progress/);
  assert.doesNotMatch(await says('strategic_goals', 'eat', {}), /Fill in its progress/);
  assert.match(
    await says('outcome_specs', 'jars', { baseline: 0, current: 0, threshold: '5' }),
    /Started at\s*0\s*Now\s*0/,
  );
  assert.match(await says('risks', 'frost', {}), /Only goals, outcomes and targets have a score/);
});

test('a goal that the user links to an outcome, or puts in it, is part of it', () => {
  const nodes = [
    record('outcomes', 'full', {}),
    record('goals', 'dig', { progress: 40 }),
    record('goals', 'sow', { progress: 80 }),
    record('goals', 'first', { progress: 0 }),
  ];
  const edges = [
    { from_id: 'full', to_id: 'dig', kind: 'relates_to' },
    { from_id: 'first', to_id: 'full', kind: 'blocks' },
    { from_id: 'dig', to_id: 'sow', kind: 'relates_to' },
  ];
  const local = { nodes, edges, placements: [{ parent_id: 'full', child_id: 'sow' }] };
  assert.equal(scoresIn(local).get('full').value, 60, 'either way round, and not one that only comes first');
  assert.equal(scoresIn({ ...local, edges: [] }).get('full').value, 80, 'a link that is gone counts no more');
});
