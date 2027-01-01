// proves: baselines, security_contract
// What the user makes of a step (#3573), what follows from it, and how sure the app is of the evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { listChecksOf } from '../src/core-repo-checks.mjs';
import { listPlacements, softDeleteEdge } from '../src/core-repo-crud.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { redoStep, undoStep } from '../src/core-repo-undo.mjs';
import { joinSteps, readResearch } from '../src/research-links.mjs';
import { revise, settle } from '../src/research-settle.mjs';
import { setSteps } from '../src/research-steps.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';

const BY_ME = { ...ME, txId: undefined };
function open(t, ...notes) {
  const v = openVault(t);
  user(() => setSteps(v.db, true));
  for (const id of notes) v.add(id);
  const set = (id, change) => user(() => settle(v.repo, { id, rev: v.repo.getNode(id).rev, change }, BY_ME));
  const join = (kind, from, to) => user(() => joinSteps(v.repo, { kind, from, to, why: 'So' }, BY_ME));
  const read = (id) => user(() => readResearch(v.db, id));
  return { ...v, set, join, read, state: (id) => read(id).step.state, level: (id) => read(id).confidence };
}

test('a thesis that the user holds gets a baseline, and a step takes no check away', (t) => {
  const v = open(t, 'plan', 'rain');
  const trust = (id) => v.repo.getNode(id).trust_status;
  v.set('plan', { step: 'thesis' });
  assert.equal(trust('plan'), 'not checked');
  v.set('plan', { result: { is: 'held' } });
  assert.deepEqual([v.state('plan'), trust('plan')], ['held', 'official']);
  v.tick('rain');
  v.set('rain', { step: 'hypothesis', refute: 'A dry June' });
  assert.equal(trust('rain'), 'official', 'what was checked says the same');
});

test('a thesis is revised in a new note, and the older one is withdrawn once the new one is held', (t) => {
  const v = open(t, 'plan');
  assert.throws(() => user(() => revise(v.repo, { id: 'plan' }, BY_ME)), /Only a thesis that you hold/);
  v.set('plan', { step: 'thesis', result: { is: 'held' } });
  const { id } = user(() => revise(v.repo, { id: 'plan' }, BY_ME));
  assert.deepEqual([v.state(id), v.state('plan')], ['draft', 'held']);
  v.set(id, { result: { is: 'held' } });
  assert.deepEqual([v.state(id), v.state('plan')], ['held', 'withdrawn']);
  assert.match(v.read('plan').step.result.why, /^Revised: \[plan\]/);
  for (const go of [() => revise(v.repo, { id }), () => settle(v.repo, { id, rev: 1, change: {} })])
    assert.throws(() => writingAs({ kind: 'window' }, go), /Only you/);
});

test('a new draft starts with all the words, and with the evidence and reasons of the user', (t) => {
  const v = open(t, 'gauge', 'doubt', 'base', 'hint');
  const blocks = [
    { type: 'rich_text', text: 'All the words' },
    { type: 'image', src: 'a.png' },
  ];
  const content_json = { summary: 'In short', blocks, reasons: { mine: { why: 'I measured it', at: '2027-01-01' } } };
  v.add('plan', { content_json });
  const reasons = { ...content_json.reasons, theirs: { why: 'I read it', at: '2027-01-01' } };
  const byAssistant = { actorKind: 'ai', actorId: 'mcp' };
  const plan = v.repo.getNode('plan');
  writingAs({ kind: 'assistant', name: 'Sara' }, () =>
    v.repo.updateNode('plan', plan.rev, { content_json: { ...content_json, reasons } }, byAssistant),
  );
  v.set('plan', { step: 'thesis', result: { is: 'held' } });
  v.join('supports', 'gauge', 'plan');
  v.join('contradicts', 'doubt', 'plan');
  v.join('rests_on', 'plan', 'base');
  writingAs({ kind: 'assistant', name: 'Sara' }, () =>
    v.repo.createEdge({ from_id: 'hint', to_id: 'plan', kind: 'supports' }, { actorKind: 'ai', actorId: 'mcp' }),
  );
  const { id } = user(() => revise(v.repo, { id: 'plan' }, BY_ME));
  const { research, ...words } = JSON.parse(v.repo.getNode(id).content_json);
  assert.deepEqual([words, research.step], [content_json, 'thesis']);
  const links = (note) => v.read(note).links.map(({ kind, note: other }) => `${kind} ${other.id}`);
  assert.deepEqual(
    links(id)
      .filter((one) => !one.startsWith('revises'))
      .sort(),
    ['contradicts doubt', 'rests_on base', 'supports gauge'],
  );
  assert.equal(links('plan').length, 4, 'the older one keeps its own');
});

test('a thesis has one draft at a time, with its items, and one that is marked private has none', (t) => {
  const v = open(t, 'plan', 'bed', 'pond');
  v.put('plan', 'bed', 0);
  v.put('plan', 'pond', 1);
  v.add('shed');
  writingAs({ kind: 'assistant', name: 'Sara' }, () =>
    v.repo.createPlacement({ parent_id: 'plan', child_id: 'shed' }, { actorKind: 'ai', actorId: 'mcp' }),
  );
  v.set('plan', { step: 'thesis', result: { is: 'held' } });
  const { id } = user(() => revise(v.repo, { id: 'plan' }, BY_ME));
  assert.deepEqual(
    listPlacements(v.db, { parentId: id }).map((one) => one.child_id),
    ['bed', 'pond'],
  );
  assert.equal(user(() => revise(v.repo, { id: 'plan' }, BY_ME)).id, id, 'the draft that was started');
  v.set(id, { result: { is: 'held' } });
  // A mark from before those were refused.
  v.db.db.prepare('UPDATE nodes SET properties_json = \'{"privacy_tier":"private"}\' WHERE id = ?').run(id);
  assert.throws(() => user(() => revise(v.repo, { id }, BY_ME)), /marked private/);
});

test('undoing that a thesis is held takes its check back too', (t) => {
  const v = open(t, 'plan');
  const ctx = { ...ME, actorId: 'human/mac' };
  const trust = () => v.repo.getNode('plan').trust_status;
  v.set('plan', { step: 'thesis' });
  const step = (name, fn) => user(() => fn({ ...ctx, txId: `step/${name}` }));
  const hold = { id: 'plan', rev: v.repo.getNode('plan').rev, change: { result: { is: 'held' } } };
  step('hold', (one) => settle(v.repo, hold, one));
  assert.deepEqual(listChecksOf(v.db, 'plan'), ['plan'], 'its own tick can take it off');
  assert.deepEqual([v.state('plan'), trust()], ['held', 'official']);
  assert.equal(user(() => undoStep(v.db, { step: 'step/hold' }, ctx)).status, 'done');
  assert.deepEqual([v.state('plan'), trust()], ['draft', 'not checked']);
  assert.equal(user(() => redoStep(v.db, { step: 'step/hold' }, ctx)).status, 'done');
  assert.deepEqual([v.state('plan'), trust()], ['held', 'official']);
});

test('the app is as sure as the weakest part, and never high with something against it', (t) => {
  const v = open(t, 'claim', 'gauge', 'diary', 'guess', 'doubt');
  v.set('claim', { step: 'hypothesis' });
  assert.deepEqual(v.level('claim'), { level: 'low', why: 'nothing' });
  v.join('contradicts', 'diary', 'claim');
  assert.deepEqual(v.level('claim'), { level: 'low', why: 'against' }, 'there is evidence, and it is against it');
  const [against] = v.read('claim').links;
  user(() => softDeleteEdge(v.db, against.id));
  v.join('supports', 'gauge', 'claim');
  assert.deepEqual(v.level('claim'), { level: 'medium', why: 'note', title: 'gauge' });
  v.set('gauge', { step: 'finding', result: { is: 'checked' } });
  assert.equal(v.level('claim').level, 'high');
  v.join('contradicts', 'doubt', 'claim');
  assert.deepEqual(v.level('claim'), { level: 'medium', why: 'against' });
  v.set('guess', { step: 'hypothesis' });
  v.join('rests_on', 'claim', 'guess');
  assert.deepEqual(v.level('claim'), { level: 'low', why: 'note', title: 'guess' });
});

test('earlier likelihoods and results stay, with their reasons, and the history reads in plain words', (t) => {
  const v = open(t, 'rain');
  v.set('rain', { step: 'hypothesis' });
  v.set('rain', { likelihood: { is: 'likely', why: 'Wet years' } });
  v.set('rain', { likelihood: { is: 'very_unlikely', why: 'A dry spring' } });
  assert.deepEqual(
    v.read('rain').earlier.map(({ is, why }) => [is, why]),
    [['likely', 'Wet years']],
  );
  v.set('rain', { result: { is: 'refuted', why: 'No rain fell' } });
  assert.deepEqual(
    v.read('rain').earlier.map(({ part, is }) => [part, is]),
    [
      ['likelihood', 'very_unlikely'],
      ['likelihood', 'likely'],
    ],
  );
  v.add('plan');
  v.set('plan', { step: 'thesis', likelihood: { is: 'likely', why: 'It paid before' } });
  v.set('plan', { result: { is: 'withdrawn', why: 'Too dear' } });
  assert.deepEqual(
    v.read('plan').earlier.map(({ is }) => is),
    ['likely'],
    'how likely a withdrawn thesis was',
  );
  v.add('frost');
  v.set('frost', { step: 'hypothesis', likelihood: { is: 'unlikely', why: 'A warm spring' } });
  user(() => v.repo.updateNode('frost', v.repo.getNode('frost').rev, { title: 'Frost in May' }, BY_ME));
  assert.deepEqual(
    v.read('frost').earlier.map(({ is }) => is),
    ['unlikely'],
    'and one of an earlier statement',
  );
  v.set('rain', { refute: 'A dry June' });
  v.set('rain', { refute: 'A dry July' });
  assert.deepEqual([v.read('rain').earlier[0].text, v.read('rain').step.refute.text], ['A dry June', 'A dry July']);
  v.type('frost', 'Frost in June');
  v.set('frost', { likelihood: { is: 'unlikely', why: 'A warm spring' } });
  const [again] = listHistory(v.db, { note: 'frost' }).changes[0].parts;
  assert.match(`${again.was} > ${again.now}`, /spring \(frost\) > .*spring \(Frost in June\)/);
  const parts = JSON.stringify(listHistory(v.db, {}));
  assert.match(parts, /"name":"How likely it is","was":"Likely. Wet years","now":"Very unlikely. A dry spring"/);
  assert.match(parts, /"name":"Result","was":"","now":"Refuted. No rain fell"/);
  assert.doesNotMatch(parts, /very_unlikely|statement/);
});
