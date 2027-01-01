// proves: security_contract
// What an assistant suggests for a step (#3573): it counts for nothing until the user takes it over.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MOST_SUGGESTED, readSuggestion } from '../src/research-shape.mjs';
import { readResearch } from '../src/research-links.mjs';
import { setSteps } from '../src/research-steps.mjs';
import { useSuggestion } from '../src/research-suggest.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';

const BY_ME = { ...ME, txId: undefined };
const SUGGESTION = {
  step: 'hypothesis',
  result: { is: 'supported', why: 'It rained' },
  likelihood: { is: 'likely', why: 'Two gauges' },
  missing: 'A dry month',
};

function open(t) {
  const v = openVault(t);
  user(() => setSteps(v.db, true));
  v.add('claim');
  const content = () => JSON.parse(v.repo.getNode('claim').content_json);
  const suggest = (id, suggested) =>
    v.change(id, { content_json: { ...JSON.parse(v.repo.getNode(id).content_json), research_suggested: suggested } });
  const read = () => user(() => readResearch(v.db, 'claim'));
  const use = (part, yes = true) =>
    user(() => useSuggestion(v.repo, { id: 'claim', rev: v.repo.getNode('claim').rev, part, use: yes }, BY_ME));
  return { ...v, content, suggest, read, use };
}

test('a suggestion changes nothing until the user takes it over, part by part', async (t) => {
  const v = open(t);
  await v.suggest('claim', SUGGESTION);
  assert.deepEqual(v.read().suggested, SUGGESTION);
  assert.equal(v.read().step, null);
  assert.throws(() => v.use('result'), /step/i, 'a result needs the step first');
  v.use('step');
  assert.equal(v.read().step.step, 'hypothesis');
  v.use('likelihood');
  assert.equal(v.read().step.likelihood.is, 'likely');
  v.use('result', false);
  v.use('missing', false);
  assert.deepEqual([v.read().suggested, v.content().research_suggested], [null, undefined]);
});

test('only the user takes a suggestion over, and an assistant can’t write the step itself', async (t) => {
  const v = open(t);
  await v.suggest('claim', SUGGESTION);
  const as = (fn) => writingAs({ kind: 'assistant', name: 'Sara' }, fn);
  assert.throws(() => as(() => useSuggestion(v.repo, { id: 'claim', rev: 2, part: 'step', use: true })), /Only you/);
  const held = { ...v.content(), research: { step: 'thesis' } };
  const out = await v.ask('PATCH', '/nodes/claim', {
    expected_rev: v.repo.getNode('claim').rev,
    patch: { content_json: held },
  });
  assert.match(JSON.stringify(out), /research_suggested/, 'the refusal says where to put it');
});

test('no more than so many notes can hold a suggestion of an assistant', async (t) => {
  const v = open(t);
  for (let n = 0; n < MOST_SUGGESTED; n += 1) {
    v.add(`n${n}`);
    await v.suggest(`n${n}`, { step: 'finding' });
  }
  await assert.rejects(v.suggest('claim', { step: 'finding' }), /already hold a suggestion/);
  await v.suggest('n0', { step: 'thesis' });
});

test('what can’t be read is left out', () => {
  assert.equal(readSuggestion({ step: 'proof', likelihood: { is: 'likely' } }), null);
  assert.deepEqual(readSuggestion({ refute: 'A dry June', more: 1 }), { refute: 'A dry June' });
});
