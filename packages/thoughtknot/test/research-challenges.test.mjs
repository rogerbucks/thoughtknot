// proves: security_contract, baselines
// What speaks against a note (#3573): it is opened by the link, stays until the user answers it, and goes up to what rests
// on the note. No assistant reads any of it, or can answer.
import { wordsOf } from '../src/evidence.mjs';
import { sha256Canonical } from '../src/core-repo-helpers.mjs';
import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { guardBaselines } from '../src/baseline-guard.mjs';
import { softDeleteEdge } from '../src/core-repo-crud.mjs';
import { deleteNode, putBackNode } from '../src/core-repo-bin.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { redoStep, undoStep } from '../src/core-repo-undo.mjs';
import { answerChallenge, challengesOf } from '../src/research-challenges.mjs';
import { joinSteps, linksOf, readResearch, standBehind } from '../src/research-links.mjs';
import { keepAsItIs, listRecheck } from '../src/research-recheck.mjs';
import { settle } from '../src/research-settle.mjs';
import { setSteps } from '../src/research-steps.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';

const BY_ME = { ...ME, txId: undefined };
function open(t, ...notes) {
  const v = openVault(t);
  user(() => setSteps(v.db, true));
  for (const id of notes) v.add(id);
  const { db } = v.db;
  const join = (kind, from, to, why = 'So') => user(() => joinSteps(v.repo, { kind, from, to, why }, BY_ME));
  const set = (id, change) => user(() => settle(v.repo, { id, rev: v.repo.getNode(id).rev, change }, BY_ME));
  const suggest = (kind, from, to, name = 'Sara') =>
    writingAs({ kind: 'assistant', name }, () =>
      v.repo.createEdge(
        { from_id: from, to_id: to, kind, properties_json: { why: 'I saw it' } },
        { actorKind: 'ai', actorId: 'mcp' },
      ),
    );
  const on = (note) => challengesOf(db, note);
  const answer = (note, given) => {
    const [one] = on(note);
    return user(() => answerChallenge(v.repo, { note, id: one.id, seen: one.rev, ...given }));
  };
  const causes = (note) => user(() => readResearch(v.db, note)).recheck;
  const keep = (note, why = 'Still fine') =>
    user(() => keepAsItIs(v.repo, { note, why, causes: causes(note).map((one) => `${one.id} ${one.version}`) }));
  const ctx = { ...ME, actorId: 'human/mac' };
  const step = (name, fn) => user(() => fn({ ...ctx, txId: `step/${name}` }));
  const back = (run, name) => assert.equal(user(() => run(v.db, { step: name }, ctx)).status, 'done');
  const states = (note) => on(note).map((one) => one.state);
  return { ...v, sql: db, join, set, suggest, on, answer, causes, keep, states, step, back };
}
const whys = (causes) => causes.map(({ id, why }) => `${id} ${why}`);

test('before the steps were ever used nothing is opened, and turning them on opens what is there', (t) => {
  const v = openVault(t);
  for (const id of ['claim', 'doubt']) v.add(id);
  user(() => v.repo.createEdge({ from_id: 'doubt', to_id: 'claim', kind: 'contradicts' }, BY_ME));
  assert.deepEqual(challengesOf(v.db.db, 'claim'), []);
  assert.equal(v.db.db.prepare("SELECT COUNT(*) FROM revisions WHERE table_name = 'challenges'").pluck().get(), 0);
  user(() => setSteps(v.db, true));
  assert.deepEqual(
    challengesOf(v.db.db, 'claim').map((one) => one.source),
    ['doubt'],
  );
  user(() => setSteps(v.db, false));
  user(() => setSteps(v.db, true));
  assert.equal(challengesOf(v.db.db, 'claim').length, 1, 'and only once');
});

test('a challenge outlives its link and the note that it came from, until the user answers it', (t) => {
  const v = open(t, 'claim', 'doubt', 'other');
  v.join('contradicts', 'doubt', 'claim', 'It was dry');
  assert.deepEqual(v.states('claim'), ['open']);
  user(() => v.repo.softDeleteNode('doubt', BY_ME));
  assert.deepEqual(linksOf(v.db, 'claim'), []);
  assert.deepEqual(v.states('claim'), ['open']);
  user(() => emptyBin(v.db, { asAt: listBin(v.db).as_at, zoneDir: os.tmpdir(), blobsDir: os.tmpdir() }));
  const [one] = v.on('claim');
  assert.deepEqual([one.state, one.source, one.why, one.statement], ['open', 'doubt', 'It was dry', 'claim']);
  assert.equal(user(() => readResearch(v.db, 'claim')).challenges[0].from, null, 'it can’t be opened');
  assert.throws(() => v.answer('claim', { kind: 'keep', why: ' ' }), /Say why/);
  assert.equal(v.answer('claim', { kind: 'keep', why: 'It was one bed' }).state, 'answered');
});

test('deleting a note, undoing that and doing it again answers nothing', (t) => {
  const v = open(t, 'claim', 'doubt');
  v.join('contradicts', 'doubt', 'claim');
  const { entry } = v.step('delete', (ctx) => deleteNode(v.db, 'doubt', ctx));
  for (const run of [undoStep, redoStep, undoStep]) {
    v.back(run, entry);
    assert.deepEqual(v.states('claim'), ['open']);
  }
});

test('undoing a result takes back the answer that it was', (t) => {
  const v = open(t, 'claim', 'doubt');
  v.set('claim', { step: 'hypothesis' });
  v.join('contradicts', 'doubt', 'claim');
  const change = { result: { is: 'supported', why: 'One dry bed' } };
  v.step('settle', (ctx) => settle(v.repo, { id: 'claim', rev: v.repo.getNode('claim').rev, change }, ctx));
  assert.deepEqual(v.states('claim'), ['answered']);
  v.back(undoStep, 'step/settle');
  assert.deepEqual([v.states('claim'), v.on('claim')[0].back], [['open'], 'settled']);
  v.back(redoStep, 'step/settle');
  assert.deepEqual(v.states('claim'), ['answered']);
});

test('a link that an older app made is opened the next time that the vault is', (t) => {
  const v = open(t, 'claim', 'doubt');
  // An older app has none of the watch.
  for (const name of v.sql.prepare("SELECT name FROM sqlite_temp_master WHERE type = 'trigger'").pluck().all())
    v.sql.exec(`DROP TRIGGER temp.${name}`);
  const rev = v.sql.prepare("SELECT value FROM vault_meta WHERE key = 'baselines_rev'").pluck().get();
  v.join('contradicts', 'doubt', 'claim');
  v.sql.prepare("UPDATE vault_meta SET value = ? WHERE key = 'baselines_rev'").run(rev);
  assert.deepEqual(v.states('claim'), []);
  guardBaselines(v.sql);
  assert.deepEqual(v.states('claim'), ['open']);
});

test('the user who takes away their own link has looked at it, and one that they make again is open', (t) => {
  const v = open(t, 'claim', 'doubt');
  const edge = v.join('contradicts', 'doubt', 'claim');
  user(() => softDeleteEdge(v.db, edge.id));
  assert.deepEqual(v.states('claim'), []);
  v.join('contradicts', 'doubt', 'claim', 'Again');
  assert.deepEqual(v.states('claim'), ['open']);
});

test('a change that was not saved opens nothing, also not with the next one', (t) => {
  const v = open(t, 'claim', 'doubt');
  const fail = (db) => {
    db.prepare(
      `INSERT INTO edges (id, from_id, to_id, kind, direction_mode, created_by_kind, rev, created_at)
       VALUES ('lost', 'doubt', 'claim', 'contradicts', 'directed', 'human', 1, '2027-01-01T00:00:00.000Z')`,
    ).run();
    throw new Error('stop');
  };
  assert.throws(() => user(() => v.db.writeImmediate(fail)), /stop/);
  v.type('doubt', 'Something else');
  assert.deepEqual(v.on('claim'), []);
});

test('one that an assistant raised waits for the user, changes nothing, and can’t be closed by it', (t) => {
  const v = open(t, 'claim', 'doubt', 'plan');
  v.set('claim', { step: 'hypothesis' });
  v.join('rests_on', 'plan', 'claim');
  const edge = v.suggest('contradicts', 'doubt', 'claim');
  assert.deepEqual([v.states('claim'), v.on('claim')[0].who, v.causes('plan')], [['check'], 'Sara', []]);
  const as = (fn) => writingAs({ kind: 'assistant', name: 'Sara' }, fn);
  const given = { note: 'claim', id: edge.id, seen: v.on('claim')[0].rev, kind: 'keep', why: 'Fine' };
  assert.throws(() => as(() => answerChallenge(v.repo, given)), /Only you/);
  assert.throws(() => as(() => keepAsItIs(v.repo, { note: 'plan', why: 'Fine' })), /Only you/);
  as(() => softDeleteEdge(v.db, edge.id, { actorKind: 'ai', actorId: 'mcp' }));
  assert.deepEqual(v.states('claim'), ['check'], 'taking the link away again doesn’t hide it');
  const next = v.suggest('contradicts', 'doubt', 'claim');
  user(() => standBehind(v.repo, { id: next.id, rev: next.rev }, BY_ME));
  assert.deepEqual(v.states('claim'), ['check', 'open']);
  assert.deepEqual(whys(v.causes('plan')), ['claim challenged']);
});

test('an answer is asked for again when the statement, the evidence or a decision changes', (t) => {
  const v = open(t, 'claim', 'doubt', 'aside');
  v.join('contradicts', 'doubt', 'claim');
  const keep = () => assert.equal(v.answer('claim', { kind: 'keep', why: 'One bed' }).state, 'answered');
  const back = () => v.on('claim')[0].back;
  keep();
  v.type('aside', 'Something else');
  assert.equal(back(), null);
  v.type('doubt', 'A dry June');
  assert.equal(back(), 'evidence');
  keep();
  v.type('claim', 'Roses always flower');
  assert.equal(back(), 'statement');
  keep();
  v.add('choice', { kind: 'decision' });
  const made = v.suggest('rests_on', 'choice', 'claim');
  assert.equal(back(), null, 'a suggestion doesn’t ask again');
  user(() => standBehind(v.repo, { id: made.id, rev: made.rev }, BY_ME));
  assert.equal(back(), 'decision');
  assert.throws(() => v.answer('claim', { kind: 'later', tests: ['flips'] }), /can’t wait/);
  assert.equal(v.answer('claim', { kind: 'later', until: '2999-01-01' }).state, 'answered');
  assert.equal(v.answer('claim', { kind: 'later', until: '2020-01-01' }).back, 'day');
  keep();
  assert.equal(v.answer('claim', { kind: 'again' }).state, 'open');
  const old = { note: 'claim', id: v.on('claim')[0].id, seen: 1, kind: 'keep', why: 'x' };
  assert.throws(() => user(() => answerChallenge(v.repo, old)), /changed while you were reading/);
});

test('the day to look again is the user’s own day, not the UTC one', (t) => {
  const zone = process.env.TZ;
  t.after(() => (zone === undefined ? delete process.env.TZ : (process.env.TZ = zone)));
  process.env.TZ = 'Australia/Brisbane';
  const v = open(t, 'claim', 'doubt');
  v.join('contradicts', 'doubt', 'claim');
  // Already the 2nd in Brisbane, and still the 1st by UTC.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T20:00:00Z') });
  assert.equal(v.answer('claim', { kind: 'later', until: '2027-01-02' }).back, 'day');
});

test('settling a note with a reason answers what was open, and evidence for a refuted one opens it again', (t) => {
  const v = open(t, 'claim', 'doubt', 'buds');
  v.set('claim', { step: 'hypothesis' });
  v.join('contradicts', 'doubt', 'claim');
  v.set('claim', { result: { is: 'refuted', why: 'No buds' } });
  assert.deepEqual(v.states('claim'), ['answered']);
  v.join('supports', 'buds', 'claim', 'There they are');
  assert.deepEqual(v.states('claim'), ['answered', 'open']);
});

test('what rests on a note that failed is to be looked at again, all the way up, until the user keeps it', (t) => {
  const v = open(t, 'rain', 'beds', 'plan', 'loose');
  v.set('rain', { step: 'hypothesis' });
  v.join('rests_on', 'beds', 'rain');
  v.join('rests_on', 'plan', 'beds');
  assert.deepEqual(listRecheck(v.sql), []);
  v.set('rain', { result: { is: 'refuted', why: 'Dry' } });
  assert.deepEqual([whys(v.causes('beds')), whys(v.causes('plan'))], [['rain refuted'], ['rain refuted']]);
  v.keep('beds', 'They are watered by hand');
  assert.deepEqual([v.causes('beds'), v.causes('plan')], [[], []], 'it stops where the user kept it');
  v.set('rain', { result: { is: 'inconclusive', why: 'Not sure' } });
  assert.deepEqual(whys(v.causes('plan')), ['rain inconclusive'], 'a later result asks again');
  v.set('rain', { result: { is: 'supported', why: 'It rained' } });
  assert.deepEqual(v.causes('plan'), [], 'and it clears when the cause does');
});

test('deleting a note for good doesn’t clear what it was the cause of, and a loop ends', (t) => {
  const v = open(t, 'rain', 'beds', 'plan');
  v.join('rests_on', 'beds', 'rain');
  user(() => v.repo.softDeleteNode('rain', BY_ME));
  assert.deepEqual(whys(v.causes('beds')), ['rain deleted']);
  v.keep('beds');
  user(() => putBackNode(v.db, 'rain', BY_ME));
  user(() => v.repo.softDeleteNode('rain', { ...BY_ME, now: '2999-01-01T00:00:00.000Z' }));
  assert.deepEqual(whys(v.causes('beds')), ['rain deleted'], 'it was deleted again since');
  const [{ version }] = v.causes('beds');
  user(() => emptyBin(v.db, { asAt: listBin(v.db).as_at, zoneDir: os.tmpdir(), blobsDir: os.tmpdir() }));
  assert.deepEqual([whys(v.causes('beds')), v.causes('beds')[0].version], [['rain deleted'], version]);
  v.keep('beds');
  assert.deepEqual(v.causes('beds'), []);
  const mine = { why: 'x', research: { at: '2027-01-01T00:00:00.000Z' } };
  for (const [from_id, to_id] of [
    ['beds', 'plan'],
    ['plan', 'beds'],
  ])
    user(() => v.repo.createEdge({ from_id, to_id, kind: 'rests_on', properties_json: mine }, BY_ME));
  assert.deepEqual(v.causes('beds'), []);
});

test('with the steps off a warning can still be agreed with', (t) => {
  const v = open(t, 'claim', 'doubt');
  const edge = v.suggest('contradicts', 'doubt', 'claim');
  user(() => setSteps(v.db, false));
  user(() => standBehind(v.repo, { id: edge.id, rev: edge.rev }, BY_ME));
  assert.deepEqual(v.states('claim'), ['open']);
});

test('many ways up to the same note are each walked once', (t) => {
  const v = open(t, 'rain');
  v.set('rain', { step: 'hypothesis' });
  let under = ['rain'];
  for (let layer = 0; layer < 12; layer += 1) {
    const here = ['a', 'b', 'c'].map((name) => `${name}${layer}`);
    for (const id of here) {
      v.add(id);
      for (const one of under) v.join('rests_on', id, one);
    }
    under = here;
  }
  v.set('rain', { result: { is: 'refuted', why: 'Dry' } });
  const before = Date.now();
  assert.deepEqual(whys(v.causes('a11')), ['rain refuted']);
  assert.ok(Date.now() - before < 5000, 'half a million ways would take minutes');
});

test('no assistant finds an entry, in the log or anywhere else', async (t) => {
  const v = open(t, 'claim', 'doubt');
  v.join('contradicts', 'doubt', 'claim');
  v.answer('claim', { kind: 'keep', why: 'zebra words' });
  const asked = [
    await v.ask('GET', '/research?note=claim'),
    await v.ask('GET', '/steps'),
    await v.ask('GET', '/review'),
    await v.ask('GET', '/history'),
    await v.ask('GET', '/graph'),
    await v.ask('GET', '/nodes/claim'),
    await v.ask('GET', '/revisions'),
    await v.tool('thoughtknot_search', { query: 'zebra' }),
    await v.tool('thoughtknot_get', { collection: 'notes', id: 'claim' }),
  ];
  for (const one of asked) assert.doesNotMatch(JSON.stringify(one), /zebra words|"challenges"/);
});

test('an answer saved by an earlier version, which took in every key of the source, still stands', (t) => {
  const v = open(t, 'claim', 'doubt');
  v.join('contradicts', 'doubt', 'claim');
  const doubt = () => v.sql.prepare("SELECT * FROM nodes WHERE id = 'doubt'").get();
  v.sql.prepare("UPDATE nodes SET content_json = json_set(content_json, '$.role', 'Aside') WHERE id = 'doubt'").run();
  v.answer('claim', { kind: 'keep', why: 'One bed' });
  const [now, then] = [wordsOf(doubt()), wordsOf(doubt(), { skip: [] })].map((words) => sha256Canonical([words]));
  assert.notEqual(now, then);
  const save = (from, to) =>
    v.sql
      .prepare('UPDATE revisions SET diff_json = replace(diff_json, ?, ?) WHERE instr(diff_json, ?) > 0')
      .run(from, to, from);
  // A new answer is not compared the old way, so words that move out of sight open it again.
  assert.equal(save(now, then).changes, 1);
  assert.equal(v.on('claim')[0].back, 'evidence');
  const changed = save(',"format":2', '');
  assert.equal(changed.changes, 1);
  assert.equal(v.on('claim')[0].back, null);
  v.type('doubt', 'A dry June');
  assert.equal(v.on('claim')[0].back, 'evidence');
});
