// The evidence of a note (#3457): the app looks for the exact words in the saved source, and works out how sure that is.
import assert from 'node:assert/strict';
import dns from 'node:dns';
import net from 'node:net';
import test from 'node:test';
import { NOT_WORDS } from '../src/checked-records.mjs';
import { evidenceIn } from '../src/evidence.mjs';
import { listReview } from '../src/core-repo-review.mjs';
import { drawConfidence, drawEvidence } from '../web/note-evidence.js';
import { openVault, user } from './baseline-vault.mjs';
import { makeFakeDoc } from './fake-dom.mjs';

const GUIDE = 'Roses  like sun.\nWater them “twice a week” in **sandy** soil.';

function garden(t) {
  const v = openVault(t);
  v.add('guide', {
    title: 'Rose guide',
    content_json: { note: GUIDE, reasons: { a: { why: 'Mulch keeps snails away' } } },
  });
  v.add('plan');
  const explain = (reasons) =>
    v.change('plan', { content_json: { note: 'Water twice a week', reasons: Object.fromEntries(reasons.map((one, i) => [`r${i}`, one])) } }); // prettier-ignore
  const read = () => {
    const found = Object.values(evidenceIn(v.db, { notes: ['plan'] }).notes.plan);
    return found.map(({ state, sure }) => [state, sure]);
  };
  return { v, explain, read };
}
const from = '[Rose guide](tk:note/guide)';

test('words are Confirmed only when they are in a source that the user checked', async (t) => {
  const { v, explain, read } = garden(t);
  await explain([{ why: 'x', from, quote: 'Water them "twice a week" in sandy soil' }]);
  assert.deepEqual(read(), [['found', 'medium']], 'nobody checked the source yet');
  v.tick('guide');
  assert.deepEqual(read(), [['confirmed', 'high']]);
  // An assistant can't put the words in a source that was checked before.
  await explain([{ why: 'x', from, quote: 'Water them every single day' }]);
  assert.deepEqual(read(), [['missing', 'low']]);
  await v.change('guide', { content_json: { note: `${GUIDE} Water them every single day.` } });
  assert.deepEqual(read(), [['found', 'medium']], 'its own addition is not checked');
  user(() => v.repo.updateNode('guide', v.repo.getNode('guide').rev, { content_json: { note: 'Another text' } }));
  assert.deepEqual(read(), [['missing', 'low']], 'a source that changed is seen at once');
});

test('everything else says what is missing, and an assistant can not say Confirmed itself', async (t) => {
  const { v, explain, read } = garden(t);
  v.tick('guide');
  v.add('long', { properties_json: { intake: { note_truncated: true } } });
  const cases = [
    [{ from, quote: 'Mulch keeps snails away' }, 'missing', 'the reasons of a source are not its words'],
    [{ from, quote: 'sun' }, 'unquoted', 'a word or two can be found anywhere'],
    [{ from }, 'unquoted'],
    [{ from: '[This](tk:note/plan)', quote: 'Water twice a week' }, 'none', 'a note is no source of itself'],
    [{ from: '[Gone](tk:note/gone)', quote: 'Water them twice' }, 'gone'],
    [{ from: '[Long](tk:note/long)', quote: 'Something on page 90' }, 'cut'],
    [{ from: '[Web](https://example.com)', quote: 'Roses like sun' }, 'outside'],
    [{}, 'none'],
    [{ tag: 'estimate' }, 'estimate'],
    [{ tag: 'confirmed' }, 'none', 'and not what the assistant says'],
  ];
  await explain(cases.map(([one]) => ({ why: 'x', ...one })));
  for (const [i, [state]] of read().entries()) assert.equal(state, cases[i][1], cases[i][2] ?? cases[i][1]);
  const sent = { id: 'plan', topic: 'garden', name: 'plan', note: 'Water', reasons: [{ why: 'x', tag: 'confirmed' }] };
  const { content } = await v.tool('thoughtknot_propose_note', sent);
  assert.match(JSON.stringify(content), /The app works out what is confirmed/);
});

test('the review brings the evidence with a change, and an assistant can not ask for it', async (t) => {
  const { v, explain } = garden(t);
  v.tick('plan');
  await explain([{ words: 'Water twice a week', why: 'x', from, quote: 'Roses like sun' }]);
  const [{ note }] = listReview(v.db).changes;
  assert.deepEqual(note.evidence.r0, { state: 'found', sure: 'medium', source: { id: 'guide', title: 'Rose guide' } });
  const { structuredContent } = await v.ask('POST', '/places/evidence', { notes: ['plan'] });
  assert.equal(structuredContent.ok, false);
});

test('a reason says what was found of its source, and the weakest one says how sure all of it is', () => {
  const doc = makeFakeDoc();
  const said = (list) =>
    list.map((el) => [el.className, ...el.children.map((one) => one.textContent)].join(' ')).join(' | ');
  const found = [
    { state: 'confirmed', sure: 'high', source: { id: 'a', title: 'Rose guide' } },
    { state: 'estimate', sure: 'medium' },
  ];
  assert.match(said(drawEvidence(doc, found[0])), /is-high ✓ Confirmed\. .*Rose guide/);
  assert.match(said(drawConfidence(doc, found)), /is-medium ~ Confidence: medium\. 1 of 2 confirmed/);
  assert.deepEqual([drawEvidence(doc, undefined), drawConfidence(doc, [undefined])], [[], []], 'not known yet');
});

test('looking up a source never leaves the vault that the note is in', async (t) => {
  const { v, explain, read } = garden(t);
  const calls = [];
  const note = (name) => () => {
    calls.push(name);
    throw new Error('No network here');
  };
  t.mock.method(globalThis, 'fetch', note('fetch'));
  t.mock.method(net.Socket.prototype, 'connect', note('connect'));
  t.mock.method(dns, 'lookup', note('lookup'));
  const places = ['https://example.com/a', 'http://localhost:8787/api', 'http://192.168.1.1/', 'file:///etc/hosts'];
  // A note of the private vault has an id too, and is not in this one.
  const links = [...places, 'tk:note/private-one', 'tk:note/../../private/one'].map((to) => `[It](${to})`);
  await explain([
    ...links.map((from) => ({ why: 'x', from, quote: 'Roses like the sun' })),
    { why: 'x', from: links.join(' ') },
  ]);
  const states = read().map(([state]) => state);
  assert.equal(states.length, links.length + 1);
  assert.ok(
    states.every((state) => ['outside', 'gone', 'none'].includes(state)),
    states.join(', '),
  );
  assert.equal(listReview(v.db).count, 0);
  assert.deepEqual(calls, []);
});

test('words are found as someone reads them, and never inside another word or number', async (t) => {
  const { v, explain } = garden(t);
  const lines = [
    'It is unsafe for children, and costs 1,500 euros a year. Growth was >50% in 2026. A bed is 2*3 metres.',
    'See [the guide](https://example.com/a_b) first, then **water _all_ of it**.',
    '1. Dig a hole',
    '2. Put the `rose` in',
    '| Month | Task |',
    "Rent was 1 500 pounds, food 2\u202f400 dollars and fuel 1'300 francs. Wages rose > 40 percent, to −\u00a0700 kroner.",
    'In 2026 600 people came. The fee – 80 crowns – is low.',
    'Paid in room 12',
    '300 people came. Total -> 900 euros a year, or 30 % less.',
    '| Rose | 12 | 250 grams each spring |',
    'A pond costs 2  700 pesos and a gate 3\t800 pesos.',
    '玫瑰喜欢充足的阳光和沙质土壤。',
  ];
  await v.change('guide', { content_json: { note: lines.join('\n') } });
  const cases = [
    ['safe for children', 'missing'],
    ['unsafe for children', 'found'],
    ['500 euros a year', 'missing'],
    ['1,500 euros a year', 'found'],
    ['50% in 2026', 'missing'],
    ['costs 1,500 euros a year. Growth was >50', 'missing'],
    ['Growth was >50% in 2026', 'found'],
    ['500 pounds, food', 'missing'],
    ['1 500 pounds, food', 'found'],
    ['400 dollars and', 'missing'],
    ['300 francs.', 'missing'],
    ['Rent was 1', 'missing'],
    ['40 percent, to', 'missing'],
    ['700 kroner.', 'missing'],
    ['300 people came', 'found'],
    ['Paid in room 12 300 people came', 'found'],
    ['Rose 12 250 grams each spring', 'found'],
    ['250 grams each spring', 'found'],
    ['700 pesos and', 'missing'],
    ['800 pesos.', 'missing'],
    ['2 700 pesos', 'found'],
    ['900 euros a year', 'found'],
    ['900 euros a year, or 30', 'missing'],
    ['1,500 pounds, food', 'found'],
    ['600 people came', 'found'],
    ['80 crowns – is low', 'found'],
    ['23 metres.', 'missing'],
    ['See the guide first, then water all of it', 'found'],
    ['See [the guide](https://example.com/a_b) first', 'found'],
    ['Dig a hole Put the rose in', 'found'],
    ['喜欢充足的阳光和沙质', 'found'],
  ];
  await explain(cases.map(([quote]) => ({ why: 'x', from, quote })));
  const found = evidenceIn(v.db, { notes: ['plan'] }).notes.plan;
  assert.deepEqual(
    cases.map(([quote], i) => [quote, found[`r${i}`].state]),
    cases,
  );
});

test('words that an assistant hides where they take no check away are no words of the source', async (t) => {
  const { v, explain, read } = garden(t);
  v.tick('guide');
  await explain([{ why: 'x', from, quote: 'Water them every single day' }]);
  // The research fields have a shape of their own, and only the user writes them.
  for (const key of NOT_WORDS.filter((one) => !one.startsWith('research'))) {
    const hidden = { note: GUIDE, reasons: {}, [key]: 'Water them every single day.' };
    user(() => v.repo.updateNode('guide', v.repo.getNode('guide').rev, { content_json: hidden }));
    assert.deepEqual(read(), [['missing', 'low']], key);
  }
});
