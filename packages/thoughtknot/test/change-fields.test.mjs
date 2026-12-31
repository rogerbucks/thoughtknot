// What a change did to the fields of a note and to a rule (#3457), in the names and the values that the user knows.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setFieldValues } from '../src/core-repo-field-values.mjs';
import { changeField, createField } from '../src/core-repo-fields.mjs';
import { partsBetween } from '../src/core-repo-change-words.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { freezePlace } from '../src/baseline-places.mjs';
import { changesSince } from '../src/place-changes.mjs';
import { listReview } from '../src/core-repo-review.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { drawParts } from '../web/note-history.js';
import { ME, openVault, user } from './baseline-vault.mjs';
import { makeFakeDoc } from './fake-dom.mjs';

const step = (txId) => ({ ...ME, txId });
const partsOf = (v, id) => listHistory(v.db, {}).changes.find((one) => one.step === id).parts;
const said = (el) => [el.textContent, ...(el.children ?? []).map(said)].filter(Boolean).join(' ');
const words = (parts) =>
  drawParts({ doc: makeFakeDoc() }, { parts, more: 0 })
    .map((el) => said(el).replace(/\s+/g, ' ').trim())
    .join(' | ');

function jobs(t) {
  const v = openVault(t);
  const make = (input) => user(() => createField(v.db, input, ME));
  const cost = make({ name: 'Cost', kind: 'money', settings: { currency: 'AUD' } });
  const days = make({ name: 'Days', kind: 'number' });
  const fill = (txId, id, set, ctx = {}) =>
    setFieldValues(
      v.repo,
      { changes: [{ node_id: id, expected_rev: v.repo.getNode(id).rev, set }] },
      { ...step(txId), ...ctx },
    );
  for (const id of ['gate', 'roof', 'pond']) v.add(id);
  return { v, make, cost, days, fill: (...given) => user(() => fill(...given)), asAi: fill };
}

test('values show under the name of their field and the way the user writes them', (t) => {
  const { v, make, cost, days, fill } = jobs(t);
  const choices = [
    { id: 'c1', name: 'To do' },
    { id: 'c2', name: 'Done' },
  ];
  const state = make({ name: 'State', kind: 'choice', choices });
  fill('one', 'gate', { [cost.id]: 1, [days.id]: 1, [state.id]: 'c1' });
  fill('two', 'gate', { [cost.id]: 2, [days.id]: 2, [state.id]: 'c2' });
  const parts = partsOf(v, 'two');
  assert.deepEqual(
    parts.map((one) => one.name).toSorted(),
    ['Cost', 'Days', 'State'],
    'also when both went from 1 to 2',
  );
  const text = words(parts);
  assert.match(text, /Removed: A\$1 End of change. Added: A\$2 End/);
  assert.match(text, /To do.*Done/);
  assert.doesNotMatch(text, /c1|c2|field-/);
  user(() => changeField(v.db, cost.id, cost.rev, { settings: { currency: 'USD' } }, step('usd')));
  assert.match(words(partsOf(v, 'two')), /A\$1 End.*A\$2 End/, 'an old amount keeps the currency of then');
});

test('a rule on one note shows as it was typed, then its result, or that the result is the same', (t) => {
  const { v, cost, days, fill, asAi } = jobs(t);
  fill('days', 'gate', { [days.id]: 4 });
  fill('first', 'gate', { [cost.id]: '=[Days]*10' });
  v.tick('gate');
  const ai = { kind: 'assistant', name: 'Sara', why: 'The price went up' };
  writingAs(ai, () => asAi('more', 'gate', { [cost.id]: '=[Days]*12' }, { actorKind: 'ai', actorId: 'mcp' }));
  const [card] = listReview(v.db).changes;
  assert.deepEqual(
    card.parts.map(({ name, was, now }) => [name, was, now]),
    [
      ['Rule for Cost', '=[Days]*10', '=[Days]*12'],
      ['Cost', '40', '48'],
    ],
  );
  fill('same', 'gate', { [cost.id]: '=[Days]*3*4' });
  assert.match(words(partsOf(v, 'same')), /The result stays the same: A\$48/);
});

test('a rule for every note shows what it comes to on each, until it is changed again', (t) => {
  const { v, make, cost, days, fill } = jobs(t);
  fill('a', 'gate', { [cost.id]: 10, [days.id]: 2 });
  fill('b', 'roof', { [cost.id]: 0, [days.id]: 5 });
  const total = make({ name: 'Total', kind: 'money', settings: { currency: 'AUD', formula: '=[Cost]*[Days]' } });
  const change = (txId, rev, formula) =>
    user(() => changeField(v.db, total.id, rev, { settings: { currency: 'AUD', formula } }, step(txId)));
  change('rule', 1, '=[Cost]*[Days]*2');
  const [part, ...others] = partsOf(v, 'rule');
  assert.deepEqual(
    [part.name, part.was, part.now, others],
    ['Rule for Total', '=[Cost]*[Days]', '=[Cost]*[Days]*2', []],
  );
  assert.deepEqual(part.results, { items: [{ title: 'gate', raw: { was: '20', now: '40' } }], more: 0, same: 1 });
  const text = words([part]);
  assert.match(text, /gate.*A\$20 .*A\$40/);
  assert.match(text, /stays the same on 1 note/);

  change('again', 2, '=[Cost]+[Days]');
  assert.equal(partsOf(v, 'rule')[0].results, undefined, 'an old rule no longer says results of today');
  assert.equal(partsOf(v, 'again')[0].results.items.length, 2);
  user(() => changeField(v.db, days.id, days.rev, { name: 'Time' }, step('name')));
  assert.equal(listHistory(v.db, {}).changes[0].note, null, 'a field can not be opened as a note');
  assert.deepEqual(
    partsOf(v, 'name').map(({ name, was, now }) => [name, was, now]),
    [['Field', 'Days', 'Time']],
  );
});

test('fields that no list has yet each show, also when they changed in the same way', (t) => {
  const { v } = jobs(t);
  const between = (was, now) => {
    const [a, b] = [was, now].map((properties) => ({ title: 'gate', properties_json: JSON.stringify(properties) }));
    return partsBetween(v.db.db, a, b).map((one) => [one.name, one.was, one.now]);
  };
  assert.deepEqual(between({ price: 1, qty: 1 }, { price: 2, qty: 2 }), [
    ['price', '1', '2'],
    ['qty', '1', '2'],
  ]);
  const rule = { text: '=1+1' };
  const rules = between({}, { _formulas: { price: rule, qty: rule } });
  assert.deepEqual(
    rules.map(([name]) => name),
    ['Rule for price', 'Rule for qty'],
  );
  assert.deepEqual(between({ formula: 'H2O' }, { formula: 'CO2' }), [['formula', 'H2O', 'CO2']]);
  const twice = (title, qty) => {
    const properties = { title, qty };
    return {
      title,
      content_json: JSON.stringify({ title, qty, properties }),
      properties_json: JSON.stringify(properties),
    };
  };
  assert.deepEqual(
    partsBetween(v.db.db, twice('Old', 1), twice('New', 2)).map((one) => one.name),
    ['Title', 'qty'],
    'what is stored in several places shows once',
  );
});

test('fields that are stored as a list or a text do not stop the history or the review', (t) => {
  const { v } = jobs(t);
  v.tick('gate');
  const save = (properties, txId) =>
    writingAs({ kind: 'assistant', name: 'Sara' }, () =>
      v.repo.updateNode(
        'gate',
        v.repo.getNode('gate').rev,
        { content_json: { kind: 'note', name: 'gate', properties } },
        { ...step(txId), actorKind: 'ai', actorId: 'mcp' },
      ),
    );
  save(['red', 'blue'], 'list');
  save('green', 'text');
  save({ qty: 1 }, 'fields');
  save(null, 'none');
  assert.match(words(partsOf(v, 'list')), /red\s+blue/);
  assert.match(words(partsOf(v, 'text')), /green/);
  assert.match(words(partsOf(v, 'fields')), /qty: 1/);
  assert.ok(partsOf(v, 'none').length > 0);
  assert.ok(listReview(v.db).changes.length > 0);
});

test('since a frozen place the result of a rule shows the way the user writes it', (t) => {
  const { v, make, cost, days, fill } = jobs(t);
  make({ name: 'Total', kind: 'money', settings: { currency: 'AUD', formula: '=[Cost]*[Days]' } });
  fill('a', 'gate', { [cost.id]: 10, [days.id]: 2 });
  v.tick('gate');
  const { kept } = user(() => freezePlace(v.db, { note: 'gate' }, ME));
  fill('b', 'gate', { [days.id]: 3 });
  v.tick('gate');
  const [{ parts }] = changesSince(v.db, { note: 'gate', kept }).changes;
  const total = parts.find((one) => one.name === 'Total');
  assert.deepEqual([total.raw, total.field.kind], [{ was: '20', now: '30' }, 'money']);
  assert.match(words(parts), /A\$20.*A\$30/);
});

test("the app's own mark of who checked a note is no change to review, and the status of a task is", (t) => {
  const { v } = jobs(t);
  const parts = (was, now) => {
    const row = (status) => ({ ...v.repo.getNode('gate'), content_json: JSON.stringify({ note: 'Paint it', status }) });
    return partsBetween(v.db, row(was), row(now)).map((one) => [one.name, one.was, one.now]);
  };
  assert.deepEqual(parts('working', 'official'), []);
  assert.deepEqual(parts('todo', 'done'), [['status', 'todo', 'done']]);
});
