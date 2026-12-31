// The review of what waits since a baseline (#3457): one change at a time, kept or taken back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteNode } from '../src/core-repo-bin.mjs';
import { finishNotes, keepChanges, listReview, openAgain, useOther } from '../src/core-repo-review.mjs';
import { readWriters } from '../src/core-repo-reasons.mjs';
import { redoStep, undoStep } from '../src/core-repo-undo.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { ME, lastStep, openVault, user } from './baseline-vault.mjs';

const only = ({ changes }) => changes.map((one) => [one.label, one.parts.map(({ was, now }) => `${was} > ${now}`)]);
const pick = ({ id, seen }) => ({ id, seen });
const keep = (v, ...changes) => user(() => keepChanges(v.db, { changes: changes.map(pick) }, ME));

test('each change waits by itself, and the baseline moves with the last one', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  assert.equal(listReview(v.db).count, 0);
  await v.change('roses', { title: 'Red roses' });
  await v.change('roses', { content_json: { kind: 'note', name: 'Red roses', note: 'Prune in June' } });
  const { changes } = listReview(v.db);
  assert.deepEqual(only({ changes }), [
    ['Renamed "roses" to "Red roses"', ['roses > Red roses']],
    ['Changed "Red roses"', ['roses > Red roses', 'roses at first > Prune in June']],
  ]);
  assert.equal(keep(v, changes[0]).left, 1);
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting], ['roses', true], 'one is left to decide');
  assert.deepEqual(keep(v, changes[1]), { kept: 1, set: ['roses'], left: 0 });
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting], ['Red roses', false]);
  assert.equal(v.repo.getNode('roses').trust_status, 'official');

  user(() => openAgain(v.db, { id: changes[1].id }, ME));
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting], ['roses', true], 'and it can be opened again');
  assert.deepEqual(
    listReview(v.db).changes.map((one) => one.id),
    [changes[1].id],
  );
});

test('a change that was taken back is not kept, and the rest is what the user stands behind', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  await v.change('roses', { title: 'Red roses' });
  await v.change('roses', { properties_json: { depth: '5 cm' } });
  const [title, depth] = listReview(v.db).changes.sort((a, b) => a.at.localeCompare(b.at));
  keep(v, title);
  assert.equal(user(() => undoStep(v.db, { step: depth.id }, ME)).status, 'done');
  assert.deepEqual(user(() => finishNotes(v.db, ME)).set, ['roses']);
  assert.deepEqual([v.says('roses'), listReview(v.db).count], ['Red roses', 0]);
  assert.equal(JSON.parse(v.repo.getNode('roses').properties_json).depth, undefined);
});

test('when everything is taken back, the note is what it was, with its tick', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  await v.change('roses', { title: 'Red roses' });
  const [one] = listReview(v.db).changes;
  user(() => undoStep(v.db, { step: one.id }, ME));
  user(() => finishNotes(v.db, ME));
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting, listReview(v.db).count], ['roses', false, 0]);
  assert.equal(v.repo.getNode('roses').trust_status, 'official');
  user(() => redoStep(v.db, { step: one.id }, ME));
  assert.equal(v.says('roses'), 'Red roses', 'the user did that');
});

test('an added item and a moved one are kept in one press, and Undo brings the old baseline back', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses', 'extra']) v.add(id);
  v.put('plan', 'roses');
  v.tick('plan');
  await v.tool('thoughtknot_propose_placements', { parent_id: 'plan', placements: [{ child_id: 'extra' }] });
  await v.ask('PATCH', '/placements/p-plan-roses', { expected_rev: 1, patch: { order_idx: 7 } });
  assert.equal(v.says('plan'), 'plan, roses');
  const { changes } = listReview(v.db);
  assert.deepEqual(changes.map((one) => one.is_small).sort(), [false, true]);
  keep(v, ...changes);
  assert.deepEqual([v.says('plan'), v.show('plan').is_waiting], ['plan, extra, roses', false]);
  const tick = lastStep(v.db);
  assert.match(tick, /^review\//);
  user(() => openAgain(v.db, { id: changes[0].id }, ME));
  assert.deepEqual([v.says('plan'), v.show('plan').is_waiting], ['plan, roses', true]);
  assert.equal(listReview(v.db).count, 2, 'both were decided by the same tick');
});

test('an item inside a ticked note is reviewed with that note', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses']) v.add(id);
  v.put('plan', 'roses');
  v.tick('plan');
  await v.change('roses', { title: 'Red roses' });
  const { changes } = listReview(v.db);
  assert.equal(changes[0].note.id, 'plan');
  keep(v, ...changes);
  assert.deepEqual([v.says('plan'), listReview(v.db).count], ['plan, Red roses', 0]);
});

test('nothing is kept that the user has not seen', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  await v.change('roses', { title: 'Red roses' });
  const [first] = listReview(v.db).changes;
  await v.change('roses', { title: 'Blue roses' });
  assert.deepEqual(keep(v, first).set, [], 'the newer change is still open');
  assert.equal(v.says('roses'), 'roses');
  const [second] = listReview(v.db).changes;
  assert.throws(() => keep(v, { ...second, seen: 'x' }), /changed while you were reading/);
  assert.throws(
    () => writingAs({ kind: 'assistant' }, () => keepChanges(v.db, { changes: [second] }, { ...ME, actorKind: 'ai' })),
    /Only the user/,
  );
  for (const at of ['/review', '/history', '/review/keep']) {
    const out = await v.ask(at === '/review/keep' ? 'POST' : 'GET', at, { changes: [pick(second)] });
    assert.equal(out.structuredContent.status, 404, at);
  }
});

test('a note that an assistant deleted stays elsewhere until the user lets it go', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  const ai = { ...ME, actorKind: 'ai', actorId: 'mcp' };
  writingAs({ kind: 'assistant', name: 'Sara' }, () => deleteNode(v.db, 'roses', ai));
  assert.equal(v.says('roses'), 'roses');
  const { changes } = listReview(v.db);
  assert.deepEqual(only({ changes }), [['Deleted "roses"', ['roses > ']]]);
  keep(v, ...changes);
  assert.deepEqual([v.says('roses'), listReview(v.db).count], ['gone', 0]);
  user(() => openAgain(v.db, { id: changes[0].id }, ME));
  assert.deepEqual([v.says('roses'), listReview(v.db).count], ['roses', 1]);
});

test('of two versions of the same words the user picks one, and can change their mind', async (t) => {
  const v = openVault(t);
  await v.tool('thoughtknot_propose_note', {
    id: 'roses',
    topic: 'garden',
    name: 'Roses',
    note: 'Water.\n\nPrune in July.\n\nFeed.',
  });
  const read = async () =>
    (await v.tool('thoughtknot_get', { collection: 'items', id: 'roses' })).structuredContent.record;
  const from = (await read()).current_version;
  const say = (note) =>
    v.tool('thoughtknot_propose_note', {
      id: 'roses',
      topic: 'garden',
      name: 'Roses',
      note,
      started_from: from,
      change_reason: 'The guide',
    });
  await say('Water.\n\nPrune in June.\n\nFeed.');
  await say('Water.\n\nPrune in May.\n\nFeed.');
  const noteNow = () => JSON.parse(v.repo.getNode('roses').content_json).note;
  const [clash] = listReview(v.db).changes;
  assert.deepEqual(
    [clash.kind, clash.versions.stands.trim(), clash.versions.other.trim()],
    ['clash', 'Prune in June.', 'Prune in May.'],
  );
  assert.equal(clash.why, 'The guide');
  const { step } = user(() => useOther(v.repo, pick(clash), ME));
  assert.equal(noteNow(), 'Water.\n\nPrune in May.\n\nFeed.');
  assert.equal(listReview(v.db).count, 0);
  user(() => undoStep(v.db, { step }, ME));
  assert.equal(noteNow(), 'Water.\n\nPrune in June.\n\nFeed.');
  assert.equal(listReview(v.db).count, 1, 'and it is asked again');
  keep(v, clash);
  assert.equal(listReview(v.db).count, 0);
  assert.equal(noteNow(), 'Water.\n\nPrune in June.\n\nFeed.');
});

test('what the window saved is not a change by an assistant to look at', async (t) => {
  const v = openVault(t);
  const window_pass = v.pass();
  const save = (record, more) => v.tool('thoughtknot_app_save', { collection: 'schedule', record: { id: 'dig', topic: 'garden', ...record }, ...more }); // prettier-ignore
  await save({ title: 'Dig' }, { window_pass });
  v.tick('dig');
  await v.change('dig', { title: 'Dig deep' });
  const waiting = () => listReview(v.db).changes.map((one) => one.id);
  const before = waiting();
  assert.equal(before.length, 1);
  await save({ title: 'Dig by the wall', etag: `rev:${v.repo.getNode('dig').rev}` }, { window_pass });
  assert.equal(v.repo.getNode('dig').title, 'Dig by the wall');
  assert.deepEqual(waiting(), before);
});

test('a reason that the user takes from the other version is still by the assistant who wrote it', async (t) => {
  const v = openVault(t);
  await v.rpc('initialize', { clientInfo: { name: 'Sara' } });
  const read = async () =>
    (await v.tool('thoughtknot_get', { collection: 'items', id: 'roses' })).structuredContent.record;
  const note = { id: 'roses', topic: 'garden', name: 'Roses', note: 'Prune.' };
  const say = (why, from) =>
    v.tool('thoughtknot_propose_note', { ...note, reasons: [{ words: 'Prune.', why }], started_from: from });
  await say('It is old');
  const from = (await read()).current_version;
  const own = () => JSON.parse(v.repo.getNode('roses').content_json);
  const [id] = Object.keys(own().reasons);
  user(() => {
    const reasons = { [id]: { words: 'Prune.', why: 'I like it short' } };
    v.repo.updateNode('roses', v.repo.getNode('roses').rev, { content_json: { ...own(), reasons } }, ME);
  });
  const writer = () => readWriters(v.db, ['roses']).writers.roses[id];
  assert.deepEqual(writer(), { by: 'me', who: null });
  await say('The guide says so', from);
  assert.equal(own().reasons[id].why, 'I like it short');
  const clash = listReview(v.db).changes.find((one) => one.kind === 'clash');
  user(() => useOther(v.repo, pick(clash), ME));
  assert.equal(own().reasons[id].why, 'The guide says so');
  assert.deepEqual(writer(), { by: 'assistant', who: 'Sara' });
});
