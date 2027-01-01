// A change of the layout or the columns of a note names the fields that don't show any more (#3457).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createViewOverrideRecord } from '../src/core-repo-entities.mjs';
import { SHOWS } from '../src/core-repo-change-columns.mjs';
import { updateViewOverride } from '../src/core-repo-crud.mjs';
import { createField } from '../src/core-repo-fields.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { listReview } from '../src/core-repo-review.mjs';
import { LAYOUTS } from '../web/layout-picker.js';
import { drawParts } from '../web/note-history.js';
import { ME, openVault, user } from './baseline-vault.mjs';
import { makeFakeDoc } from './fake-dom.mjs';

const step = (txId) => ({ ...ME, txId });
/** A note with two cards and a note in it, each with fields. */
function jobs(t) {
  const v = openVault(t);
  v.add('jobs');
  for (const id of ['gate', 'pond']) v.add(id, { role: 'element' });
  v.add('shed');
  ['gate', 'pond', 'shed'].forEach((id, i) => v.put('jobs', id, i));
  const add = (name, settings) => user(() => createField(v.db, { name, kind: 'text', settings }, ME));
  const [cost, due, owner] = ['Cost', 'Due', 'Owner'].map((name) => add(name));
  add('Never used');
  const fill = (id, properties_json) => user(() => v.repo.updateNode(id, v.repo.getNode(id).rev, { properties_json }));
  fill('gate', { [cost.key]: '12', [due.key]: ' ' });
  fill('pond', { [due.key]: 'May' });
  fill('shed', { [owner.key]: 'Ann' });
  const lay = (txId, default_layout) =>
    user(() => v.repo.updateNode('jobs', v.repo.getNode('jobs').rev, { default_layout }, step(txId)));
  let row = null;
  const choose = (txId, columns) =>
    user(() => {
      const deltas_json = JSON.stringify({ v: 1, ...(columns ? { columns } : {}) });
      const at = { target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved', deltas_json };
      row = row
        ? updateViewOverride(v.db, row.id, row.rev, { deltas_json }, step(txId))
        : createViewOverrideRecord(v.db, at, step(txId));
    });
  const partOf = (txId, name = 'Layout') =>
    listHistory(v.db, {})
      .changes.find((one) => one.step === txId)
      .parts.find((one) => one.name === name);
  const gone = (txId, name) => partOf(txId, name).look?.gone;
  return { v, fill, lay, choose, partOf, gone, cost, due };
}

test('what each layout shows of the fields is known', () => {
  assert.deepEqual([...SHOWS.keys()].toSorted(), LAYOUTS.toSorted());
});

test('a layout names the fields that it stops showing', (t) => {
  const { lay, gone, partOf, fill } = jobs(t);
  lay('table', 'table');
  assert.deepEqual(partOf('table').look, { kind: 'layout', was: null, now: 'table' });
  lay('side', 'compare');
  assert.equal(gone('side'), undefined, 'side by side shows them too');
  lay('board', 'board');
  assert.deepEqual(gone('board'), ['Owner'], 'a card shows its fields, and a note in a note does not');
  lay('list', 'checklist');
  assert.deepEqual(gone('list'), ['Cost', 'Due']);
  lay('tree', 'hierarchy');
  assert.equal(gone('tree'), undefined, 'they did not show before either');
  lay('table again', 'table');
  lay('chart', 'chart');
  assert.deepEqual([partOf('chart').look.gone, partOf('chart').look.isSome], [['Cost', 'Due', 'Owner'], true]);
  // What the items hold later does not change what went then.
  fill('gate', {});
  assert.deepEqual(gone('list'), ['Cost', 'Due']);
});

test('only the columns that were chosen can go, and a first choice names the others', (t) => {
  const { lay, gone, choose, partOf, cost, due } = jobs(t);
  lay('table', 'table');
  choose('first', [cost.id]);
  assert.deepEqual(partOf('first', 'Columns').look, { kind: 'columns', gone: ['Due', 'Owner'], more: 0 });
  choose('next', [due.id]);
  assert.equal(gone('next', 'Columns'), undefined, 'the words show it already');
  lay('tree', 'hierarchy');
  assert.deepEqual(gone('tree'), ['Due']);
  choose('all', null);
  choose('unseen', [cost.id]);
  assert.equal(gone('unseen', 'Columns'), undefined, 'a tree has no columns');
});

test('the history and the review say it in words', async (t) => {
  const { v, lay, partOf } = jobs(t);
  lay('table', 'table');
  v.tick('jobs');
  await v.ask('PATCH', '/nodes/jobs', {
    expected_rev: v.repo.getNode('jobs').rev,
    patch: { default_layout: 'network' },
  });
  const inReview = listReview(v.db).changes[0].parts[0];
  assert.deepEqual(inReview.look.gone, ['Cost', 'Due', 'Owner']);
  lay('table again', 'table');
  lay('chart', 'chart');
  const doc = makeFakeDoc();
  const box = doc.createElement('div');
  box.append(...drawParts({ doc }, { parts: [inReview, partOf('chart')], more: 0 }));
  assert.deepEqual(
    box.querySelectorAll('.tk-look-said').map((one) => one.textContent),
    [
      'Not shown on the items any more: Cost, Due, and Owner. The values are kept.',
      'Only some of these still show: Cost, Due, and Owner. The values are kept.',
    ],
  );
});
