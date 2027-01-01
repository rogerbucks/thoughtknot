// proves: security_contract
// What an assistant suggests for a step (#3573): it counts for nothing until the user takes it over.
import assert from 'node:assert/strict';
import test from 'node:test';
import { challengesOf } from '../src/research-challenges.mjs';
import { listReview } from '../src/core-repo-review.mjs';
import { researchCards } from '../src/research-review.mjs';
import { MOST_SUGGESTED, readSuggestion } from '../src/research-shape.mjs';
import { joinSteps, readResearch } from '../src/research-links.mjs';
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

test('taking a suggestion over or dropping it leaves the user’s own tick', async (t) => {
  const v = open(t);
  v.tick('claim');
  await v.suggest('claim', { step: 'thesis', result: { is: 'held', why: 'So' }, missing: 'A dry month' });
  const trust = () => v.repo.getNode('claim').trust_status;
  assert.equal(trust(), 'official', 'a suggestion changes none of the words');
  v.use('missing', false);
  assert.equal(trust(), 'official');
  v.use('step');
  v.use('result');
  assert.equal(trust(), 'official');
});

test('a suggestion that the user could not see is refused, and no note content breaks the panel', async (t) => {
  const v = open(t);
  for (const bad of [null, {}, { step: ['hypothesis'] }, { step: 'finding', note: 'junk' }])
    await assert.rejects(v.suggest('claim', bad), /holds a step/);
  await v.ask('PATCH', '/nodes/claim', { expected_rev: v.repo.getNode('claim').rev, patch: { content_json: 'null' } });
  assert.equal(v.read().suggested, null);
});

test('what can’t be read is left out', () => {
  assert.equal(readSuggestion({ step: 'proof', likelihood: { is: 'likely' } }), null);
  assert.deepEqual(readSuggestion({ refute: 'A dry June', more: 1 }), { refute: 'A dry June' });
});

test('a part that does not fit the step is refused, and stays', async (t) => {
  const v = open(t);
  await v.suggest('claim', { step: 'finding', likelihood: { is: 'likely', why: 'Two gauges' } });
  v.use('step');
  assert.throws(() => v.use('likelihood'), /does not fit/);
  assert.equal(v.read().suggested.likelihood.is, 'likely');
  v.use('likelihood', false);
});

test('with the steps off nothing can be suggested, and the limit counts a real suggestion only', async (t) => {
  const v = open(t);
  user(() => setSteps(v.db, false));
  await assert.rejects(v.suggest('claim', { step: 'finding' }), /are off/);
  user(() => setSteps(v.db, true));
  for (let n = 0; n < MOST_SUGGESTED; n += 1) {
    v.add(`n${n}`);
    await v.suggest(`n${n}`, { step: 'finding' });
  }
  await v.change('claim', { content_json: { text: 'research_suggested', more: { research_suggested: 1 } } });
  await assert.rejects(v.suggest('claim', { step: 'finding' }), /already hold a suggestion/);
});

test('an assistant that leaves a waiting suggestion out of what it saves does not remove it', async (t) => {
  const v = open(t);
  await v.suggest('claim', { step: 'thesis' });
  await v.change('claim', { content_json: { text: 'New words' } });
  assert.deepEqual(v.content(), { text: 'New words', research_suggested: { step: 'thesis' } });
});

test('a result that was taken over from a suggestion answers no challenge', async (t) => {
  const v = open(t);
  await v.suggest('claim', { step: 'hypothesis', result: { is: 'supported', why: 'It rained' } });
  v.use('step');
  v.add('dry');
  user(() => joinSteps(v.repo, { kind: 'contradicts', from: 'dry', to: 'claim', why: 'No rain' }, BY_ME));
  v.use('result');
  assert.deepEqual(
    challengesOf(v.db.db, 'claim').map((one) => one.state),
    ['open'],
  );
});

test('Review lists the notes that hold a suggestion, until it is taken or dropped', async (t) => {
  const v = open(t);
  await v.suggest('claim', { step: 'thesis' });
  const cards = () => researchCards(v.db.db).filter((one) => one.kind === 'suggestion');
  assert.deepEqual(
    cards().map((one) => one.note.id),
    ['claim'],
  );
  user(() => setSteps(v.db, false));
  assert.deepEqual(cards(), []);
  user(() => setSteps(v.db, true));
  v.use('step', false);
  assert.deepEqual(cards(), []);
});

test('in Review a suggestion comes after what has changed, so that many of them push nothing off the list', async (t) => {
  const v = open(t);
  v.tick('claim');
  v.add('other');
  await v.suggest('other', { step: 'thesis' });
  await v.change('claim', { title: 'A new title' });
  const kinds = user(() => listReview(v.db)).changes.map((one) => one.kind);
  assert.equal(kinds.at(-1), 'suggestion');
  assert.ok(kinds.length > 1);
});
