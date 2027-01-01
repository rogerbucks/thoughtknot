// proves: baselines, security_contract
// What the user makes of a step (#3573), what follows from it, and how sure the app is of the evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { listHistory } from '../src/core-repo-history.mjs';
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

test('the app is as sure as the weakest part, and never high with something against it', (t) => {
  const v = open(t, 'claim', 'gauge', 'diary', 'guess', 'doubt');
  v.set('claim', { step: 'hypothesis' });
  assert.deepEqual(v.level('claim'), { level: 'low', why: 'nothing' });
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
  v.set('rain', { refute: 'A dry June' });
  v.set('rain', { refute: 'A dry July' });
  assert.deepEqual([v.read('rain').earlier[0].text, v.read('rain').step.refute.text], ['A dry June', 'A dry July']);
  const parts = JSON.stringify(listHistory(v.db, {}));
  assert.match(parts, /"name":"How likely it is","was":"Likely. Wet years","now":"Very unlikely. A dry spring"/);
  assert.match(parts, /"name":"Result","was":"","now":"Refuted. No rain fell"/);
  assert.doesNotMatch(parts, /very_unlikely|statement/);
});
