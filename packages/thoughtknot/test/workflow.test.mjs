// proves: baselines, security_contract
// "Use after I check" (#3553): what an assistant changes is in the note at once, and in no other place before the user looked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { keepChanges, listReview } from '../src/core-repo-review.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { readWorkflow, setWorkflow } from '../src/workflow.mjs';
import { checkedFirst } from '../src/who-writes.mjs';
import { ME, lastStep, openVault, user } from './baseline-vault.mjs';

function checking(t) {
  const v = openVault(t);
  user(() => setWorkflow(v.db, 'check'));
  const keepAll = () =>
    user(() =>
      keepChanges(v.db, { changes: listReview(v.db).changes.map(({ id, seen }) => ({ id, seen })) }, { ...ME }),
    );
  const make = (id, name = id) => v.tool('thoughtknot_propose_note', { id, topic: 'garden', name, note: 'May' });
  return { ...v, keepAll, make, waits: () => listReview(v.db).count };
}

test('a change by an assistant waits also in a note that nobody ticked, and shows after the check', async (t) => {
  const v = checking(t);
  v.add('roses');
  v.type('roses', 'My roses');
  assert.deepEqual([v.says('roses'), v.waits()], ['My roses', 0], 'what the user types shows at once');
  await v.change('roses', { title: 'Its roses' });
  assert.equal(v.repo.getNode('roses').title, 'Its roses');
  assert.deepEqual([v.says('roses'), v.waits()], ['My roses', 1]);
  v.keepAll();
  assert.deepEqual([v.says('roses'), v.waits()], ['Its roses', 0]);
});

test('a new note by an assistant shows nowhere until the user looked, and an undo leaves nothing waiting', async (t) => {
  const v = checking(t);
  v.add('plan');
  // Its topic is new as well the first time.
  await v.make('daisies');
  v.keepAll();
  assert.equal((await v.make('tulips', 'Tulips')).isError, undefined);
  v.put('plan', 'tulips');
  assert.equal(v.repo.getNode('tulips').title, 'Tulips');
  assert.deepEqual([v.show('tulips').state, v.says('plan'), v.waits()], ['new', 'plan', 1]);
  assert.equal(listReview(v.db).changes[0].kind, 'change', 'the review names the change, and not only the note');
  await v.change('tulips', { title: 'Red tulips' });
  assert.equal(v.show('tulips').state, 'new', 'also after a second change');
  v.keepAll();
  assert.deepEqual([v.says('tulips'), v.says('plan'), v.waits()], ['Red tulips', 'plan, Red tulips', 0]);

  await v.make('ferns');
  // It was put in its topic last, and made before that.
  const made = v.db.db.prepare("SELECT tx_id FROM revisions WHERE record_id = 'ferns'").pluck().get();
  for (const step of [lastStep(v.db), made]) user(() => undoStep(v.db, { step }, ME));
  assert.deepEqual([v.show('ferns').state, v.waits()], ['gone', 0]);

  // Taking a note out and bringing it back is no way around the check.
  v.add('mint');
  user(() => v.repo.softDeleteNode('mint'));
  const [{ rev }] = v.db.db.prepare("SELECT rev FROM nodes WHERE id = 'mint'").all();
  v.db.writeImmediate((db) =>
    db.prepare("UPDATE nodes SET deleted_at = NULL, rev = ?, updated_by_kind = 'ai' WHERE id = 'mint'").run(rev + 1),
  );
  assert.equal(v.show('mint').state, 'new');
});

test('what an assistant puts in a note waits too', async (t) => {
  const v = checking(t);
  for (const id of ['plan', 'roses']) v.add(id);
  await v.tool('thoughtknot_propose_placements', { parent_id: 'plan', placements: [{ child_id: 'roses' }] });
  assert.deepEqual([v.says('plan'), v.waits()], ['plan', 1]);
  v.keepAll();
  assert.equal(v.says('plan'), 'plan, roses');
});

test('the setting counts from the next change on, decides nothing by itself, and is in the change log', async (t) => {
  const v = openVault(t);
  assert.equal(readWorkflow(v.db), 'straight');
  v.add('roses');
  await v.change('roses', { title: 'One' });
  assert.equal(v.says('roses'), 'One');
  user(() => setWorkflow(v.db, 'check'));
  assert.equal(v.says('roses'), 'One');
  await v.change('roses', { title: 'Two' });
  user(() => setWorkflow(v.db, 'straight'));
  assert.deepEqual([v.says('roses'), listReview(v.db).count], ['One', 1], 'what waits keeps waiting');
  v.add('ferns');
  await v.change('ferns', { title: 'Three' });
  assert.equal(v.says('ferns'), 'Three');
  // An undo in the way of "check" leaves no mark on the note.
  user(() => setWorkflow(v.db, 'check'));
  await v.change('ferns', { title: 'Four' });
  user(() => undoStep(v.db, { step: lastStep(v.db) }, ME));
  user(() => setWorkflow(v.db, 'straight'));
  await v.change('ferns', { title: 'Five' });
  assert.equal(v.says('ferns'), 'Five');
  const logged = v.db.db.prepare("SELECT actor_kind, diff_json FROM revisions WHERE table_name = 'workflow'").all();
  assert.deepEqual([logged.length, logged.every((one) => one.actor_kind === 'human')], [4, true]);
  assert.match(JSON.stringify(listHistory(v.db, {})), /Changed the setting \\"When changes by assistants show/);
  assert.throws(() => setWorkflow(v.db, 'formal'), { code: 'schema' });
});

test('what an assistant with several workspaces writes waits, also where changes show straight away', async (t) => {
  const v = openVault(t);
  v.add('roses');
  await checkedFirst(() => v.change('roses', { title: 'Carried here' }));
  assert.deepEqual([v.says('roses'), listReview(v.db).count], ['roses', 1]);
});
