// The history of everything (#3509): what changed, who did it, when and why, and putting it back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { listHistory } from '../src/core-repo-history.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { logRevision } from '../src/core-revisions.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';

test('the history names what changed, who did it and why, and finds it again', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.add('plan');
  v.put('plan', 'roses');
  v.type('roses', 'My roses');
  await v.ask(
    'PATCH',
    '/nodes/roses',
    { expected_rev: 2, patch: { title: 'Red roses' } },
    { change_reason: 'The label says so' },
  );
  const labels = (filter = {}) => listHistory(v.db, filter).changes.map((one) => one.label);
  assert.equal(labels()[0], 'Renamed "My roses" to "Red roses"');
  assert.equal(labels().length, 5);
  const [last] = listHistory(v.db, {}).changes;
  assert.deepEqual([last.by, last.why, last.note.id, last.can], ['assistant', 'The label says so', 'roses', true]);
  assert.deepEqual([last.parts[0].was, last.parts[0].now], ['My roses', 'Red roses']);

  assert.deepEqual(labels({ by: 'assistant' }), ['Renamed "My roses" to "Red roses"']);
  assert.equal(labels({ by: 'me' }).length, 4);
  assert.deepEqual(labels({ kind: 'layout' }), ['Added "Red roses" to "plan"']);
  assert.equal(labels({ words: 'label says' }).length, 1);
  assert.equal(labels({ note: 'plan' }).length, 2);
  assert.equal(labels({ words: '100%' }).length, 0);
  assert.throws(() => labels({ by: 'constructor' }), /not one of the choices/);

  assert.equal(user(() => undoStep(v.db, { step: last.step }, ME)).status, 'done');
  assert.equal(listHistory(v.db, {}).changes.find((one) => one.step === last.step).undone, true);
});

test('a long history opens in pages, each change once, and in good time', (t) => {
  const v = openVault(t);
  v.add('roses');
  v.db.writeImmediate((db) => {
    for (let i = 0; i < 100_000; i += 1) {
      const diff = [{ op: 'replace', path: '/title', before: `Rose ${i}`, after: `Rose ${i + 1}` }];
      const row = { recordRev: i + 2, tableName: 'nodes', recordId: 'roses', op: 'update', diff };
      logRevision(db, { ...row, txId: `step/${Math.floor(i / 2)}`, actorKind: 'human', actorId: 'human' });
    }
  });
  const start = Date.now();
  const first = listHistory(v.db, {});
  const second = listHistory(v.db, { before: first.next });
  const took = Date.now() - start;
  assert.equal(first.changes.length, 50);
  assert.equal(new Set([...first.changes, ...second.changes].map((one) => one.step)).size, 100);
  assert.ok(took < 2000, `${took} ms`);
  assert.equal(listHistory(v.db, { words: 'Rose 77', before: null }).changes.length, 50);
  assert.equal(listHistory(v.db, { words: 'no such thing' }).changes.length, 0);
});
