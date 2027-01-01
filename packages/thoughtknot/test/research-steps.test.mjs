// proves: baselines, security_contract
// The step of a note in research (#3573): only the signed-in user can set it, whichever way a change comes in.
import assert from 'node:assert/strict';
import test from 'node:test';
import { listHistory } from '../src/core-repo-history.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { compactRevisions, logRevision } from '../src/core-revisions.mjs';
import { evidenceOf } from '../src/evidence.mjs';
import { leaveOutHidden, withoutReasons } from '../src/reasons.mjs';
import { needResearch, startedAgain } from '../src/research-shape.mjs';
import { isMyStep } from '../src/research-mine.mjs';
import { hasSteps, setResearch, setSteps, stepOf } from '../src/research-steps.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { ME, lastStep, openVault, user } from './baseline-vault.mjs';

const AI = { actorKind: 'ai', actorId: 'mcp' };
const DENIED = /Only the user can set or change the research step/;
const contentOf = (node) => JSON.parse(node.content_json);

function steps(t) {
  const v = openVault(t);
  user(() => setSteps(v.db, true));
  const now = (id) => v.repo.getNode(id);
  const set = (id, change) =>
    user(() => setResearch(v.repo, { id, rev: now(id).rev, change }, { ...ME, txId: undefined }));
  const save = (id, content, by = AI) => v.repo.updateNode(id, now(id).rev, { content_json: content }, by);
  const settled = (id) => {
    if (!now(id)) v.add(id);
    set(id, { step: 'hypothesis', refute: 'A dry June' });
    set(id, { likelihood: { is: 'likely', why: 'Three wet years' } });
    return set(id, { result: { is: 'supported', why: 'It rained' } });
  };
  return { ...v, now, set, save, settled, step: (id, more) => stepOf(v.db, now(id), more) };
}

test('the user sets a step, and its state follows from what they said and from the evidence', (t) => {
  const v = steps(t);
  v.add('rain');
  assert.equal(v.step('rain'), null);
  v.set('rain', { step: 'hypothesis', refute: 'A dry June' });
  assert.deepEqual([v.step('rain').state, v.step('rain', { hasEvidence: true }).state], ['untested', 'testing']);
  assert.equal(v.step('rain').refute.text, 'A dry June');
  v.set('rain', { likelihood: { is: 'likely', why: 'Three wet years' } });
  assert.deepEqual([v.step('rain').likelihood.is, v.step('rain').likelihood.isOfNow], ['likely', true]);
  v.set('rain', { result: { is: 'supported', why: 'It rained' } });
  const held = v.step('rain', { hasEvidence: true });
  assert.deepEqual([held.state, held.likelihood, held.result.statement], ['supported', null, 'rain']);
  v.set('rain', { result: null });
  assert.equal(v.step('rain', { hasEvidence: true }).state, 'testing');
  v.set('rain', { step: 'finding', limits: 'One garden' });
  assert.deepEqual([v.step('rain').state, v.step('rain').refute], ['not_checked', null]);
  v.set('rain', { result: { is: 'checked' } });
  assert.equal(v.step('rain').state, 'checked');
  v.set('rain', { step: 'thesis' });
  assert.deepEqual([v.step('rain').state, v.step('rain').limits], ['draft', null]);
  v.set('rain', { step: null });
  assert.equal(v.step('rain'), null);
});

test('a result is not shown as of today when the statement changed since', async (t) => {
  const v = steps(t);
  v.settled('rain');
  await v.change('rain', { title: 'It never rains' });
  const now = v.step('rain');
  assert.deepEqual(
    [now.state, now.result.is, now.result.statement, now.result.isOfNow],
    ['untested', 'supported', 'rain', false],
  );
});

test('what is not whole is refused', (t) => {
  const v = steps(t);
  v.add('rain');
  for (const change of [
    { step: 'proved' },
    { refute: 'A dry June', step: 'thesis', colour: 'red' },
    { step: 'hypothesis', result: { is: 'refuted' } },
    { step: 'hypothesis', result: { is: 'held' } },
    { step: 'hypothesis', likelihood: { is: 'likely' } },
    { step: 'hypothesis', likelihood: { is: 'certain', why: 'So' } },
    { step: 'finding', result: { is: 'withdrawn' } },
    { step: 'finding', limits: 'x'.repeat(4001) },
  ]) {
    assert.throws(
      () => v.set('rain', change),
      (err) => err.code === 'schema',
      JSON.stringify(change),
    );
  }
  assert.throws(() => needResearch({ step: 'finding', likelihood: [] }), /no likelihood/);
  assert.throws(() => needResearch({ step: 'thesis', refute: [] }), /Only a hypothesis/);
  // Nor does a route of the user's own that saves the whole note.
  assert.throws(() => user(() => v.save('rain', { note: 'x', research: { step: 'proved' } }, ME)), /A step must be/);
  assert.equal(v.step('rain'), null);
});

test('nobody else can set, change or take out a step, on any route', async (t) => {
  const v = steps(t);
  await v.tool('thoughtknot_propose_note', { id: 'rain', topic: 'garden', name: 'rain', note: 'May' });
  v.settled('rain');
  v.add('sun');
  const before = contentOf(v.now('rain'));
  const changed = {
    ...before,
    research: { ...before.research, result: [{ ...before.research.result[0], is: 'refuted' }] },
  };
  const others = [{ kind: 'assistant', name: 'Sara' }, { kind: 'window' }, { kind: 'tool' }, { kind: null }];
  for (const who of others) {
    // A row that says the user wrote it is no proof of that.
    for (const by of [AI, ME]) {
      writingAs(who, () => {
        assert.throws(() => v.save('rain', changed, by), DENIED);
        assert.throws(() => v.save('sun', { note: 'x', research: { step: 'finding' } }, by), DENIED);
        assert.throws(() => v.save('sun', '{"\\u0072esearch":{"step":"finding"}}', by), DENIED);
        const made = { role: 'element', kind: 'note', topic: 'garden', title: 'New', content_json: before };
        assert.throws(() => v.repo.createNode(made, by), DENIED);
        assert.throws(() => setResearch(v.repo, { id: 'sun', rev: 1, change: { step: 'finding' } }, by), /Only you/);
        assert.throws(() => setSteps(v.db, false), /Only you/);
      });
    }
  }
  const raw = v.db.db.prepare("UPDATE nodes SET content_json = '{}' WHERE id = 'rain'");
  writingAs(others[0], () => assert.throws(() => raw.run(), DENIED));
  const args = { id: 'rain', topic: 'garden', name: 'rain', note: 'By Sara', started_from: v.now('rain').rev };
  // A tool that names no step leaves it, and one that sends another is refused or has it left out.
  const put = await v.tool('thoughtknot_propose_note', { ...args, research: changed.research });
  assert.deepEqual(contentOf(v.now('rain')).research, before.research, JSON.stringify(put));
  const record = { ...changed, note: 'By Sara' };
  const collection = { collection: 'items', id: 'rain', record, started_from: v.now('rain').rev };
  assert.match(JSON.stringify(await v.tool('thoughtknot_propose_record', collection)), DENIED);
  const patch = { content_json: changed };
  const ask = await v.ask('PATCH', '/nodes/rain', { expected_rev: v.now('rain').rev, patch });
  assert.match(JSON.stringify(ask), DENIED);
  assert.deepEqual(contentOf(v.now('rain')).research, before.research);
  // The user's browser can, also through the tools of the window.
  writingAs({ kind: 'window', isSignedIn: true }, () => v.save('rain', changed));
  assert.equal(v.step('rain').state, 'refuted');
});

test('a save without the step keeps it, and the history does not say that it went', async (t) => {
  const v = steps(t);
  await v.tool('thoughtknot_propose_note', { id: 'rain', topic: 'garden', name: 'rain', note: 'May' });
  v.settled('rain');
  const { research } = contentOf(v.now('rain'));
  writingAs({ kind: 'assistant' }, () =>
    v.save('rain', { ...contentOf(v.now('rain')), note: 'Other words', research: undefined }),
  );
  const logged = v.db.db.prepare('SELECT diff_json FROM revisions ORDER BY rev_id DESC LIMIT 1').pluck().get();
  const [one] = JSON.parse(logged).filter(({ path }) => path === '/content_json');
  assert.deepEqual(JSON.parse(one.after).research, research);
  // Also one that starts from an earlier version, after the user has changed the step.
  const from = v.now('rain').rev;
  v.set('rain', { result: { is: 'refuted', why: 'It was the hose' } });
  const args = { id: 'rain', topic: 'garden', name: 'rain', note: 'By Sara' };
  const said = await v.tool('thoughtknot_propose_note', { ...args, started_from: from });
  assert.ok(!said.isError, JSON.stringify(said));
  assert.deepEqual([v.step('rain').state, contentOf(v.now('rain')).note], ['refuted', 'By Sara']);
  assert.equal(v.db.db.prepare("SELECT COUNT(*) FROM revisions WHERE table_name = 'clashes' AND diff_json LIKE '%research%'").pluck().get(), 0); // prettier-ignore
  // What was hidden from it when it read the note is not missing when it saves.
  const leaveOut = (value) =>
    leaveOutHidden(JSON.parse(JSON.stringify(value).replaceAll('tk:note/secret', 'tk:hidden')));
  v.set('rain', { refute: 'See [it](tk:note/secret)' });
  const all = contentOf(v.now('rain'));
  const read = leaveOut(all);
  assert.deepEqual(Object.keys(read.research), ['result', 'step']);
  writingAs({ kind: 'assistant', leaveOut }, () => v.save('rain', { ...read, note: 'Again' }));
  assert.deepEqual(contentOf(v.now('rain')).research, all.research);
});

test('an undo takes a likelihood back with its reason, and only for the user', (t) => {
  const v = steps(t);
  v.add('rain');
  v.set('rain', { step: 'hypothesis' });
  v.set('rain', { likelihood: { is: 'likely', why: 'Three wet years' } });
  v.set('rain', { likelihood: { is: 'unlikely', why: 'A dry spring' } });
  const step = lastStep(v.db);
  assert.throws(() => writingAs({ kind: 'assistant' }, () => undoStep(v.db, { step }, AI)));
  assert.equal(v.step('rain').likelihood.is, 'unlikely');
  user(() => undoStep(v.db, { step }, ME));
  assert.deepEqual([v.step('rain').likelihood.is, v.step('rain').likelihood.why], ['likely', 'Three wet years']);
});

test('tidying the history keeps each change of a step', (t) => {
  const v = steps(t);
  v.settled('rain');
  for (const title of ['One', 'Two', 'Three', 'rain']) v.type('rain', title);
  const count = () =>
    v.db.db.prepare("SELECT COUNT(*) FROM revisions WHERE record_id = 'rain' AND op = 'update'").pluck().get();
  assert.equal(count(), 7);
  user(() => compactRevisions(v.db, { olderThanIso: '2099-01-01T00:00:00.000Z', keepNewest: 0 }));
  assert.equal(count(), 4, 'the four titles are one entry now');
  const found = v.db.db.prepare("SELECT diff_json FROM revisions WHERE record_id = 'rain'").pluck().all();
  assert.ok(
    found.some((diff) => diff.includes('likely')),
    'the likelihood from before the result',
  );
});

test("a step that an older app let someone else write is not taken for the user's", (t) => {
  const v = steps(t);
  v.settled('rain');
  assert.equal(isMyStep(v.db.db, v.now('rain')), true);
  const was = v.now('rain').content_json;
  const after = JSON.stringify({ ...JSON.parse(was), research: { step: 'thesis' } });
  v.db.db.exec('DROP TRIGGER tk_research_set');
  v.db.db.prepare("UPDATE nodes SET content_json = ? WHERE id = 'rain'").run(after);
  assert.equal(v.step('rain'), null, 'the log does not know of it');
  const diff = [{ op: 'replace', path: '/content_json', before: was, after }];
  logRevision(v.db.db, {
    tableName: 'nodes',
    recordId: 'rain',
    recordRev: 9,
    op: 'update',
    diff,
    ...AI,
    source: 'mcp',
  });
  assert.equal(v.step('rain'), null);
});

test('the window beside an assistant is not the user, and what it wrote with an older app stays hidden', (t) => {
  const v = steps(t);
  const write = (id, actorId) => {
    v.add(id);
    const was = v.now(id).content_json;
    const result = [{ is: 'supported', why: 'x', statement: id, at: '2027-01-01T00:00:00.000Z' }];
    const after = JSON.stringify({ ...JSON.parse(was), research: { step: 'hypothesis', result } });
    writingAs({ kind: 'copy' }, () => v.db.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(after, id));
    const diff = [{ op: 'replace', path: '/content_json', before: was, after }];
    const by = { actorKind: 'human', actorId, source: 'mcp_app' };
    logRevision(v.db.db, { tableName: 'nodes', recordId: id, recordRev: 1, op: 'update', diff, ...by });
  };
  write('pane', 'app-window');
  write('browser', 'app-window/:signed-in');
  assert.deepEqual([v.step('pane'), v.step('browser').state], [null, 'supported']);
  // Nor does it become the user's when they set the step themselves.
  v.set('pane', { step: 'hypothesis', refute: 'A dry June' });
  assert.deepEqual([v.step('pane').state, v.step('pane').result], ['untested', null]);
});

test('a likelihood for a new statement stays when something beside it changes', async (t) => {
  const v = steps(t);
  v.settled('rain');
  await v.change('rain', { title: 'It never rains' });
  v.set('rain', { likelihood: { is: 'unlikely', why: 'It rained' } });
  v.set('rain', { refute: 'A wet June' });
  assert.equal(v.step('rain').likelihood.is, 'unlikely');
});

test('a note that comes back from the Bin, or that gets another role, keeps its step', async (t) => {
  const v = steps(t);
  await v.tool('thoughtknot_propose_note', { id: 'rain', topic: 'garden', name: 'rain', note: 'May' });
  v.settled('rain');
  const save = (more) => {
    const { research: _left, ...record } = { ...v.store.get('research', 'items', 'rain'), ...more };
    record.rev += 1;
    const given = { zone: 'research', collection: 'items', id: 'rain', record, source: 'host' };
    writingAs({ kind: 'tool' }, () => v.store.save(given));
    return [v.now('rain').role, v.step('rain')?.state];
  };
  const was = v.now('rain').role;
  const record = v.store.get('research', 'items', 'rain');
  user(() => v.repo.softDeleteNode('rain', ME));
  assert.deepEqual(save(record), [was, 'supported']);
  assert.deepEqual(save({ role: 'container' }), ['container', 'supported']);
});

test('a step is no evidence and no words of the note, and a copy starts again', (t) => {
  const v = steps(t);
  v.settled('rain');
  assert.ok(!withoutReasons(v.now('rain').content_json).includes('It rained'));
  v.add('claim', {
    content_json: { note: 'x', reasons: { a: { why: 'So', from: '[r](tk:note/rain)', quote: 'It rained' } } },
  });
  assert.equal(evidenceOf(v.db.db, v.now('claim')).a.state, 'missing');
  const { research } = contentOf(v.now('rain'));
  assert.deepEqual(Object.keys(startedAgain(research)).sort(), ['refute', 'step']);
});

test('the switch starts off, is in the history, and leaves the notes as they are', (t) => {
  const v = openVault(t);
  v.add('rain');
  const set = () => user(() => setResearch(v.repo, { id: 'rain', rev: 1, change: { step: 'finding' } }, ME));
  assert.equal(hasSteps(v.db), false);
  assert.throws(set, /are off/);
  user(() => setSteps(v.db, true));
  assert.match(JSON.stringify(listHistory(v.db, {})), /Changed the setting \\"Research steps\\"/);
  set();
  user(() => setSteps(v.db, false));
  assert.equal(contentOf(v.repo.getNode('rain')).research.step, 'finding');
});
