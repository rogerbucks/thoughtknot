// proves: baselines, security_contract
// What supports a statement, contradicts it, and rests on what (#3573). A link that the user stands behind is theirs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { softDeleteEdge, updateEdge } from '../src/core-repo-crud.mjs';
import { logRevision } from '../src/core-revisions.mjs';
import { joinSteps, linksOf, readResearch, standBehind } from '../src/research-links.mjs';
import { setResearch, setSteps } from '../src/research-steps.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';

const AI = { actorKind: 'ai', actorId: 'mcp' };
const BY_ME = { ...ME, txId: undefined };
const DENIED = /only they can change it or take it away/;

function open(t, ...notes) {
  const v = openVault(t);
  user(() => setSteps(v.db, true));
  for (const id of notes) v.add(id);
  const join = (kind, from, to, why = 'So') => user(() => joinSteps(v.repo, { kind, from, to, why }, BY_ME));
  const suggest = (kind, from, to, props = { why: 'Maybe' }) =>
    writingAs({ kind: 'assistant', name: 'Sara' }, () =>
      v.repo.createEdge({ from_id: from, to_id: to, kind, properties_json: props }, AI),
    );
  const told = (id) =>
    linksOf(v.db, id).map((one) => [one.kind, one.isFrom ? 'to' : 'from', one.note.id, one.why, one.isMine]);
  return { ...v, join, suggest, told };
}

test('a note shows what is for and against it, and what it rests on, from both ends', (t) => {
  const v = open(t, 'rain', 'gauge', 'diary', 'plan');
  v.join('supports', 'gauge', 'rain', 'It was full');
  v.join('contradicts', 'diary', 'rain', 'It says dry');
  v.join('rests_on', 'plan', 'rain');
  assert.deepEqual(v.told('rain'), [
    ['supports', 'from', 'gauge', 'It was full', true],
    ['contradicts', 'from', 'diary', 'It says dry', true],
    ['rests_on', 'from', 'plan', 'So', true],
  ]);
  assert.deepEqual(v.told('plan'), [['rests_on', 'to', 'rain', 'So', true]]);
});

test('a link needs a reason, two notes and no circle', (t) => {
  const v = open(t, 'a', 'b', 'c');
  assert.throws(() => v.join('supports', 'a', 'b', ' '), /Say why/);
  assert.throws(() => v.join('supports', 'a', 'a'), /evidence for itself/);
  assert.throws(() => v.join('relates_to', 'a', 'b'), /must be one of/);
  assert.throws(() => v.join('supports', 'a', 'gone'));
  v.join('rests_on', 'a', 'b');
  v.join('rests_on', 'b', 'c');
  assert.throws(() => v.join('rests_on', 'c', 'a'), /rests on this one already/);
  // The same link again changes its reason, and makes no second one.
  v.join('rests_on', 'a', 'b', 'Better');
  assert.deepEqual(v.told('a'), [['rests_on', 'to', 'b', 'Better', true]]);
});

test('what an assistant links counts for nothing until the user stands behind it', (t) => {
  const v = open(t, 'rain', 'gauge');
  user(() => setResearch(v.repo, { id: 'rain', rev: 1, change: { step: 'hypothesis' } }, BY_ME));
  const edge = v.suggest('supports', 'gauge', 'rain');
  const read = () => user(() => readResearch(v.db, 'rain'));
  assert.deepEqual([read().step.state, read().links[0].isMine, read().canChange], ['untested', false, true]);
  assert.equal(writingAs({ kind: 'window' }, () => readResearch(v.db, 'rain')).canChange, false);
  user(() => standBehind(v.repo, { id: edge.id, rev: edge.rev }, BY_ME));
  assert.deepEqual([read().step.state, v.told('rain')[0].slice(3)], ['testing', ['Maybe', true]]);
});

test('nobody else can make, change or take away a link that the user stands behind', async (t) => {
  const v = open(t, 'rain', 'gauge', 'diary');
  const edge = v.join('contradicts', 'diary', 'rain', 'It says dry');
  const own = v.suggest('supports', 'gauge', 'rain');
  const mine = { why: 'x', research: { at: '2027-01-01T00:00:00.000Z' } };
  for (const who of [{ kind: 'assistant', name: 'Sara' }, { kind: 'window' }, { kind: null }]) {
    writingAs(who, () => {
      const change = (patch, { id, rev } = edge) => updateEdge(v.db, id, rev, patch, AI);
      for (const patch of [{ kind: 'supports' }, { properties_json: {} }, { properties_json: mine }])
        assert.throws(() => change(patch), DENIED);
      assert.throws(() => change({ properties_json: mine }, own), DENIED);
      assert.throws(() => softDeleteEdge(v.db, edge.id, AI), DENIED);
      assert.throws(() => v.repo.createEdge({ from_id: 'gauge', to_id: 'diary', kind: 'supports', properties_json: mine }, AI), DENIED); // prettier-ignore
      assert.throws(
        () => joinSteps(v.repo, { kind: 'supports', from: 'gauge', to: 'diary', why: 'x' }, AI),
        /Only you/,
      );
      assert.throws(() => standBehind(v.repo, { id: own.id, rev: own.rev }, AI), /Only you/);
    });
  }
  const said = await v.ask('DELETE', `/edges/${edge.id}`);
  assert.match(JSON.stringify(said), DENIED);
  // Its own it can take away again.
  writingAs({ kind: 'assistant' }, () => softDeleteEdge(v.db, own.id, AI));
  assert.deepEqual(v.told('rain'), [['contradicts', 'from', 'diary', 'It says dry', true]]);
});

test('an assistant can still delete a note, and the link comes back with it', (t) => {
  const v = open(t, 'rain', 'diary');
  v.join('contradicts', 'diary', 'rain');
  writingAs({ kind: 'assistant' }, () => v.repo.softDeleteNode('diary', AI));
  assert.deepEqual(v.told('rain'), []);
  const entry = v.db.db.prepare("SELECT tx_id FROM revisions WHERE record_id = 'diary' ORDER BY rev_id DESC LIMIT 1");
  assert.match(entry.pluck().get(), /^delete/);
  const hidden = v.db.db.prepare('UPDATE edges SET deleted_at = NULL');
  writingAs({ kind: 'assistant' }, () => hidden.run());
  assert.equal(v.db.db.prepare('SELECT COUNT(*) FROM edges WHERE deleted_at IS NULL').pluck().get(), 1);
});

test('a link that an older app let someone change is not taken for the user’s', (t) => {
  const v = open(t, 'rain', 'gauge');
  const edge = v.join('supports', 'gauge', 'rain');
  const diff = [{ op: 'replace', path: '/kind', before: 'contradicts', after: 'supports' }];
  logRevision(v.db.db, {
    tableName: 'edges',
    recordId: edge.id,
    recordRev: 2,
    op: 'update',
    diff,
    ...AI,
    source: 'mcp',
  });
  assert.equal(v.told('rain')[0][4], false);
});

test('with the steps off nothing shows and nothing can be joined, and an assistant can’t ask', async (t) => {
  const v = open(t, 'rain', 'gauge');
  v.join('supports', 'gauge', 'rain');
  const asked = await v.ask('GET', '/research?note=rain');
  assert.notEqual(asked.structuredContent?.ok, true, JSON.stringify(asked));
  user(() => setSteps(v.db, false));
  assert.deepEqual(readResearch(v.db, 'rain'), { isOn: false });
  assert.throws(() => v.join('supports', 'rain', 'gauge'), /are off/);
});

test('a suggestion makes no loop until the user agrees, and then it can’t make one', (t) => {
  const v = openVault(t);
  user(() => setSteps(v.db, true));
  for (const id of ['a', 'b']) v.add(id);
  const suggested = writingAs({ kind: 'assistant', name: 'Sara' }, () =>
    v.repo.createEdge(
      { from_id: 'b', to_id: 'a', kind: 'rests_on', properties_json: { why: 'So' } },
      { actorKind: 'ai', actorId: 'mcp' },
    ),
  );
  user(() => joinSteps(v.repo, { kind: 'rests_on', from: 'a', to: 'b', why: 'It does' }));
  const agree = () => user(() => standBehind(v.repo, { id: suggested.id, rev: suggested.rev }));
  assert.throws(agree, /rests on this one already/);
});
