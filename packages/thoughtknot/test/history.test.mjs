// The history of everything (#3509): what changed, who did it, when and why, and putting it back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addComment, listComments } from '../src/core-repo-comments.mjs';
import { updatePlacement } from '../src/core-repo-crud.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { logRevision } from '../src/core-revisions.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';
import { whoMade } from '../web/note-history.js';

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

test('what the window beside an assistant saved is told apart from what the user did', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.add('box');
  const { resources } = (await v.rpc('resources/list')).result;
  const page = (await v.rpc('resources/read', { uri: resources[0].uri })).result.contents[0].text;
  const window_pass = /__TK_WINDOW_PASS__="(\w+)"/.exec(page)[1];
  const record = { id: 'tulips', name: 'Tulips', topic: 'garden' };
  const save = (more, how) => v.rpc('tools/call', { name: 'thoughtknot_app_save', arguments: { collection: 'items', record: { ...record, ...more }, window_pass } }, how); // prettier-ignore
  const newest = (filter = {}) => listHistory(v.db, filter).changes[0]?.by;
  await save({});
  assert.equal(newest(), 'window');
  await v.tool('thoughtknot_app_delete', { collection: 'items', id: 'tulips', window_pass });
  const [gone] = listHistory(v.db, {}).changes;
  assert.deepEqual([gone.by, gone.label], ['window', 'Deleted "Tulips"']);
  const task = { id: 'dig', title: 'Dig', topic: 'garden', status: 'todo' };
  const saveTask = (record, how) => v.rpc('tools/call', { name: 'thoughtknot_app_save', arguments: { collection: 'schedule', record, window_pass } }, how); // prettier-ignore
  const byFor = (label) => listHistory(v.db, {}).changes.find((one) => one.label === label)?.by;
  const made = await saveTask(task);
  assert.ok(!made.result?.isError && !made.error, JSON.stringify(made));
  assert.equal(byFor('Added "Dig"'), 'window');
  await v.tool('thoughtknot_app_delete', { collection: 'schedule', id: 'dig', expectedEtag: 'rev:1', window_pass });
  assert.equal(byFor('Deleted "Dig"'), 'window');
  await saveTask({ ...task, id: 'sow', title: 'Sow' }, { isSignedIn: true });
  assert.equal(byFor('Added "Sow"'), 'me');
  await v.ask('PATCH', '/nodes/roses', { expected_rev: 1, patch: { title: 'Red' } }, { window_pass });
  assert.equal(newest(), 'window');
  assert.ok(listHistory(v.db, { by: 'me' }).changes.every((one) => one.by === 'me'));
  assert.ok(listHistory(v.db, { by: 'window' }).changes.length >= 3);
  assert.equal(listHistory(v.db, { by: 'assistant' }).changes.length, 0);
  // The same tools in the user's own browser, where they signed in.
  await save({ id: 'lilies', name: 'Lilies' }, { isSignedIn: true });
  assert.equal(newest(), 'me');
  const inWindow = listHistory(v.db, { by: 'window' }).changes.length;
  const core = (method, path, body) => v.rpc('tools/call', { name: 'thoughtknot_core_request', arguments: { method, path, body } }, { isSignedIn: true }); // prettier-ignore
  await core('PATCH', '/nodes/roses?by=laptop-01', { expected_rev: 2, patch: { title: 'White' } });
  assert.equal(v.repo.getNode('roses').title, 'White');
  assert.equal(newest({ by: 'me' }), 'me');
  assert.match(listHistory(v.db, { by: 'me' }).changes[0].label, /White/);
  await core('POST', '/comments', { node_id: 'roses', body: 'Lovely' });
  assert.equal(listComments(v.db).comments[0]?.by, 'you');
  assert.equal(listHistory(v.db, { by: 'window' }).changes.length, inWindow);
  // It says "You", so neither an assistant nor the window can put other words in it, or take it away.
  const [mine] = listComments(v.db).comments;
  for (const more of [{}, { window_pass }]) {
    for (const [method, body] of [['PATCH', { body: 'Awful' }], ['DELETE']]) {
      const out = await v.ask(method, `/comments/${mine.id}`, body, more);
      assert.equal(out.structuredContent.ok, false, `${method} ${JSON.stringify(more)}`);
    }
    const record = { id: mine.id, itemId: 'roses', topic: 'garden', body: 'Awful', current_version: 1 };
    await v.tool('thoughtknot_app_save', { collection: 'comments', record, ...more });
    await v.tool('thoughtknot_propose_record', { collection: 'comments', record, ...more });
  }
  assert.deepEqual(
    listComments(v.db).comments.map((one) => one.body),
    ['Lovely'],
  );
  await core('PATCH', `/comments/${mine.id}`, { body: 'Very lovely' });
  assert.equal(listComments(v.db).comments[0].body, 'Very lovely');
  // The window's pass is not enough to pass for the user, whatever a request calls its device.
  for (const [i, name] of ['signed-in', ':signed-in'].entries()) {
    await v.ask('PATCH', `/nodes/roses?by=${name}`, { expected_rev: 3 + i, patch: { title: name } }, { window_pass });
    assert.equal(newest(), 'window');
    assert.equal(v.repo.getNode('roses').title, name);
  }
});

test('an assistant is always shown as one, whatever it calls itself', () => {
  assert.equal(whoMade({ by: 'assistant', who: 'You' }), 'You (an assistant)');
  assert.equal(whoMade({ by: 'assistant', who: null }), 'An assistant');
  assert.equal(whoMade({ by: 'me', who: null }), 'You');
  assert.equal(whoMade({ by: 'window', who: null }), 'In the Antigravity window');
});

test('an assistant can not change what is frozen', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.add('box');
  v.put('box', 'roses');
  const place = () => v.db.db.prepare("SELECT * FROM placements WHERE id = 'p-box-roses'").get();
  const freeze = (id) =>
    v.repo.createSnapshot({ id, rootNodeId: 'roses', payload: { nodes: [v.repo.getNode('roses')] } });
  const patch = async (frozen_snapshot_id, more = {}) => {
    const body = { expected_rev: place().rev, patch: { frozen_snapshot_id, ...more } };
    return (await v.ask('PATCH', `/placements/${place().id}`, body)).structuredContent.ok;
  };
  freeze('one');
  freeze('two');
  assert.equal(await patch('one'), false);
  updatePlacement(v.db, place().id, place().rev, { frozen_snapshot_id: 'one' }, ME);
  for (const copy of [null, 'two']) assert.equal(await patch(copy), false);
  assert.equal(place().frozen_snapshot_id, 'one');
  assert.equal(await patch('one', { x: 5 }), true, 'and it can still move it');
  const copies = () => v.db.db.prepare('SELECT COUNT(*) FROM snapshots').pluck().get();
  const had = copies();
  const asked = { root_node_id: 'roses', freeze: true, placement_id: place().id, expected_placement_rev: place().rev };
  assert.equal((await v.ask('POST', '/snapshots', asked)).structuredContent.code, 'forbidden');
  assert.equal(copies(), had, 'and leaves no copy behind');
  const again = { id: 'p-2', parent_id: 'box', child_id: 'roses', frozen_snapshot_id: 'two' };
  assert.equal((await v.ask('POST', '/placements', again)).structuredContent.ok, false);
  updatePlacement(v.db, place().id, place().rev, { frozen_snapshot_id: null }, ME);
  assert.equal(place().frozen_snapshot_id, null);
});

test('a comment says who wrote it, whatever is written in it', async (t) => {
  const v = openVault(t);
  v.add('roses');
  const content_json = {
    id: 'comment-1',
    itemId: 'roses',
    kind: 'comment',
    status: 'open',
    body: 'Hi',
    from: 'window',
  };
  const node = { id: 'comment-1', role: 'element', kind: 'comments', title: 'Hi', topic: 'garden', content_json };
  assert.equal((await v.ask('POST', '/nodes', node)).structuredContent.ok, true);
  const by = () => listComments(v.db).comments.map((one) => one.by);
  assert.deepEqual(by(), ['assistant']);
  user(() => addComment(v.repo, { node_id: 'roses', body: 'Mine' }, ME));
  assert.deepEqual(by().sort(), ['assistant', 'you']);
});

test('the copy that the app keeps of an assistant’s change is no change of its own', async (t) => {
  const v = openVault(t);
  const note = { id: 'rose', kind: 'note', topic: 'garden', title: 'Rose', note: 'Water it' };
  await v.tool('thoughtknot_propose_container', note);
  const { n } = v.db.db.prepare("SELECT COUNT(*) AS n FROM nodes WHERE kind = 'journal'").get();
  assert.ok(n > 0);
  assert.deepEqual(
    listHistory(v.db, {}).changes.map((one) => one.label),
    ['Added "Rose"'],
  );
});
