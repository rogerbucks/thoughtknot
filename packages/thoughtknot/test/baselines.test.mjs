// proves: baselines
// What the user stands behind stays as it was until they look again, and so does every place that shows it (#3457).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { guardBaselines } from '../src/baseline-guard.mjs';
import { freezePlace, showPlaces } from '../src/baseline-places.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { deleteNode, putBackNode } from '../src/core-repo-bin.mjs';
import { uncheckItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { updatePlacement } from '../src/core-repo-crud.mjs';
import { setFieldValues } from '../src/core-repo-field-values.mjs';
import { createField, deleteField } from '../src/core-repo-fields.mjs';
import { canonicalJson } from '../src/core-repo-helpers.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { redoStep, undoStep } from '../src/core-repo-undo.mjs';
import { compactRevisions } from '../src/core-revisions.mjs';
import { exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { runIntake } from '../src/intake.mjs';
import { changesSince, stayOn } from '../src/place-changes.mjs';
import { createStudioServer } from '../src/server.mjs';
import { runWatcher } from '../src/watcher-engine.mjs';
import { readingIn, whoWrites, writingAs } from '../src/who-writes.mjs';
import { KEY, ME, lastStep, openVault, stroke, user } from './baseline-vault.mjs';
import { readFirst } from './read-first.mjs';

test('a change by an assistant stays in the note, and no other place shows it until the user ticks again', async (t) => {
  const v = openVault(t);
  v.add('roses');
  assert.equal(v.show('roses').baseline_at, null, 'a note without a tick shows its latest words');
  v.tick('roses');
  await v.change('roses', { title: 'Red roses' });
  assert.equal(v.repo.getNode('roses').title, 'Red roses');
  assert.equal(v.says('roses'), 'roses');
  assert.equal(v.show('roses').is_waiting, true);
  await v.change('roses', { title: 'Blue roses' });
  assert.equal(v.says('roses'), 'roses', 'also after a second change');
  v.tick('roses');
  assert.equal(v.says('roses'), 'Blue roses');
  assert.equal(v.show('roses').is_waiting, false);
});

test('each tool that an assistant can write a note with leaves the baseline', async (t) => {
  const v = openVault(t);
  await v.tool('thoughtknot_propose_note', { id: 'tulips', topic: 'garden', name: 'Tulips', note: 'May' });
  await v.tool('thoughtknot_propose_container', { id: 'beds', topic: 'garden', title: 'Beds', kind: 'section' });
  v.tick('tulips', 'beds');
  const record = { id: 'tulips', topic: 'garden', name: 'Tulips!', note: 'June' };
  const whole = { collection: 'items', id: 'tulips', record };
  assert.equal((await v.tool('thoughtknot_propose_record', whole)).isError, true, 'it has to read the note first');
  const read = (args) => readFirst(v.db.db, args);
  const out = await v.tool('thoughtknot_propose_record', read(whole));
  assert.equal(out.isError, undefined, JSON.stringify(out.content));
  const beds = { id: 'beds', topic: 'garden', title: 'Beds!', kind: 'section' };
  await v.tool('thoughtknot_propose_container', read(beds));
  assert.deepEqual([v.repo.getNode('tulips').title, v.repo.getNode('beds').title], ['Tulips!', 'Beds!']);
  assert.deepEqual([v.says('tulips'), v.says('beds')], ['Tulips', 'Beds']);
  await v.tool('thoughtknot_app_delete', { collection: 'items', id: 'tulips' });
  assert.equal(v.repo.getNode('tulips'), null);
  assert.equal(v.says('tulips'), 'Tulips', 'also when an assistant deletes it');
});

test("the user's own typing counts, before and after, and in their window in Antigravity", async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  v.type('roses', 'My roses');
  assert.equal(v.says('roses'), 'My roses');
  await v.change('roses', { title: 'Its roses' });
  assert.equal(v.says('roses'), 'My roses', 'what the user typed last is what stays');
  v.tick('roses');
  const rev = v.repo.getNode('roses').rev;
  const body = { expected_rev: rev, patch: { title: 'Window roses' } };
  await v.ask('PATCH', '/nodes/roses', body, { window_pass: v.pass() });
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting], ['Window roses', false]);
});

test('an undo of the change leaves nothing waiting', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  await v.change('roses', { title: 'Red roses' });
  user(() => undoStep(v.db, { step: lastStep(v.db) }, ME));
  assert.equal(v.repo.getNode('roses').title, 'roses');
  assert.equal(v.show('roses').is_waiting, false);
  v.type('roses', 'My roses');
  assert.equal(v.says('roses'), 'My roses');
});

test('an undo of one change does not accept another that waits', async (t) => {
  const v = openVault(t);
  for (const id of ['roses', 'extra']) v.add(id);
  v.tick('roses');
  await v.tool('thoughtknot_propose_placements', { parent_id: 'roses', placements: [{ child_id: 'extra' }] });
  await v.change('roses', { title: 'Red roses' });
  user(() => undoStep(v.db, { step: lastStep(v.db) }, ME));
  assert.deepEqual([v.repo.getNode('roses').title, v.repo.getNode('roses').trust_status], ['roses', 'official']);
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting], ['roses', true]);
});

test('an item that an assistant takes out, changes, moves or deletes stays as it was where the user ticked it', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'other', 'roses', 'tulips', 'ferns']) v.add(id);
  ['roses', 'tulips', 'ferns'].forEach((id, i) => v.put('plan', id, i));
  v.tick('plan');
  const before = v.says('plan');
  assert.ok((await v.ask('DELETE', '/placements/p-plan-roses', {})).structuredContent.ok);
  await v.change('roses', { title: 'Its roses' });
  const moved = { expected_rev: 1, patch: { parent_id: 'other' } };
  await v.ask('PATCH', '/placements/p-plan-tulips', moved);
  await v.change('tulips', { title: 'Its tulips' });
  assert.ok((await v.ask('DELETE', '/nodes/ferns', {})).structuredContent.ok);
  assert.deepEqual([v.says('plan'), v.show('plan').is_waiting], [before, true]);
  user(() => putBackNode(v.db, 'ferns', ME));
  user(() => deleteNode(v.db, 'ferns', ME));
  assert.equal(v.says('plan'), 'plan, roses, tulips', 'what the user deletes is gone');
});

test('an undo of taking the tick off accepts nothing that waited, or came since', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses', 'extra']) v.add(id);
  v.put('plan', 'roses');
  v.tick('plan');
  await v.tool('thoughtknot_propose_placements', { parent_id: 'plan', placements: [{ child_id: 'extra' }] });
  await v.change('roses', { title: 'Its roses' });
  const { fingerprint } = withFingerprint(v.repo.getNode('plan'));
  user(() => uncheckItems(v.db, { noteId: 'plan', items: [{ id: 'plan', fingerprint }] }));
  assert.equal(v.says('plan'), 'plan, Its roses, extra');
  user(() => undoStep(v.db, { step: lastStep(v.db) }, ME));
  assert.deepEqual([v.says('plan'), v.show('plan').is_waiting], ['plan, roses', true]);
});

test('undo and redo of ticks accept nothing that waits', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses', 'extra']) v.add(id);
  v.put('plan', 'roses');
  const both = () => [v.says('plan'), v.show('plan').is_waiting];
  const add = (child) =>
    v.tool('thoughtknot_propose_placements', { parent_id: 'plan', placements: [{ child_id: child }] });
  v.tick('plan');
  const untick = () => {
    const { fingerprint } = withFingerprint(v.repo.getNode('plan'));
    user(() => uncheckItems(v.db, { noteId: 'plan', items: [{ id: 'plan', fingerprint }] }));
    return lastStep(v.db);
  };
  const off = untick();
  user(() => undoStep(v.db, { step: off }, ME));
  assert.deepEqual(both(), ['plan, roses', false]);
  user(() => redoStep(v.db, { step: off }, ME));
  assert.deepEqual([v.show('plan').baseline_at, v.says('plan')], [null, 'plan, roses'], 'it is off again');
  await v.change('roses', { title: 'Its roses' });
  user(() => undoStep(v.db, { step: off }, ME));
  assert.deepEqual(both(), ['plan, roses', true], 'and what came while it was off waits');

  v.type('plan', 'My plan');
  v.tick('plan');
  const second = lastStep(v.db);
  assert.deepEqual(both(), ['My plan, Its roses', false]);
  await add('extra');
  user(() => undoStep(v.db, { step: second }, ME));
  assert.deepEqual(both(), ['My plan, Its roses', true], 'what the user typed counts, and the new item waits');
  user(() => redoStep(v.db, { step: second }, ME));
  assert.deepEqual(both(), ['My plan, Its roses', true]);
});

test('a stroke that came while the tick was off waits, and a frozen place says that only the look is newer', async (t) => {
  const v = openVault(t);
  v.add('sketch', { role: 'element', kind: 'ink', content_json: {} });
  for (const id of ['plan', 'roses']) v.add(id);
  v.put('plan', 'roses');
  user(() => v.repo.createInkStrokes([stroke('one')]));
  v.tick('sketch');
  const { fingerprint } = withFingerprint(v.repo.getNode('sketch'));
  user(() => uncheckItems(v.db, { noteId: 'sketch', items: [{ id: 'sketch', fingerprint }] }));
  const off = lastStep(v.db);
  await v.ask('POST', '/ink-strokes', { strokes: [stroke('two')] });
  assert.equal(v.db.db.prepare('SELECT COUNT(*) FROM ink_strokes').pluck().get(), 2);
  user(() => undoStep(v.db, { step: off }, ME));
  assert.deepEqual([v.show('sketch').strokes?.length, v.show('sketch').is_waiting], [1, true]);

  const { kept } = user(() => freezePlace(v.db, { note: 'plan' }, ME));
  assert.equal(v.show('plan', kept).is_newer, false);
  user(() => updatePlacement(v.db, 'p-plan-roses', 1, { properties_json: { size: 'big' } }));
  assert.equal(v.show('plan', kept).is_newer, true);
});

test('an item is held again after the note that it is in was ticked again', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'other', 'tulips']) v.add(id);
  for (const id of ['plan', 'other']) v.put(id, 'tulips');
  v.tick('plan');
  v.tick('other');
  const all = () => ['plan', 'other'].map((id) => [v.says(id), v.show(id).is_waiting]);
  await v.change('tulips', { title: 'Seen' });
  await v.change('plan', { title: 'Plan' });
  v.tick('plan');
  assert.deepEqual(all(), [
    ['Plan, Seen', false],
    ['other, tulips', true],
  ]);
  await v.change('tulips', { title: 'Not seen' });
  await v.change('tulips', { title: 'Not seen either' });
  assert.deepEqual(all(), [
    ['Plan, Seen', true],
    ['other, tulips', true],
  ]);
  await v.change('tulips', { title: 'Seen' });
  assert.deepEqual(all()[0], ['Plan, Seen', false]);
  await v.change('tulips', { title: 'tulips' });
  assert.deepEqual(all(), [
    ['Plan, Seen', true],
    ['other, tulips', true],
  ]);
  await v.change('other', { title: 'Other' });
  v.tick('other');
  assert.deepEqual(all()[1], ['Other, tulips', false]);
});

test('what a deleted field said is in no place, no new frozen copy, and gone with it for good', async (t) => {
  const v = openVault(t);
  v.add('roses');
  const cost = user(() => createField(v.db, { name: 'Cost', kind: 'number' }, ME));
  const sum = user(() => createField(v.db, { name: 'Double', kind: 'number', settings: { formula: '=[Cost]*2' } }, ME));
  const changes = [{ node_id: 'roses', expected_rev: 1, set: { [cost.id]: 4321 } }];
  user(() => setFieldValues(v.repo, { changes }, ME));
  v.tick('roses');
  const freeze = () => user(() => freezePlace(v.db, { note: 'roses' }, ME)).kept;
  const before = freeze();
  await v.change('roses', { title: 'Red roses' });
  const kept = () => JSON.stringify(v.db.db.prepare('SELECT node_json FROM baselines').all());
  const copies = () => v.db.db.prepare('SELECT payload_json FROM snapshots WHERE id = ?').pluck();
  assert.match(kept(), /4321/);
  assert.match(copies().get(before), /8642/, 'the answer is kept beside the notes');
  user(() => deleteField(v.db, sum.id, ME));
  user(() => deleteField(v.db, cost.id, ME));
  assert.equal(v.says('roses'), 'roses');
  assert.doesNotMatch(JSON.stringify(v.show('roses')), /4321|8642/);
  assert.doesNotMatch(copies().get(freeze()), /4321|8642/);
  user(() => emptyBin(v.db, { asAt: listBin(v.db).as_at, zoneDir: os.tmpdir(), blobsDir: os.tmpdir() }));
  assert.doesNotMatch(kept() + copies().get(before), /4321|8642/);
});

test('taking the tick off lets places show the latest words, and an assistant cannot do it', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  const out = await v.ask('PATCH', '/nodes/roses', { expected_rev: 2, patch: { trust_status: 'not checked' } });
  assert.ok(!out.structuredContent.ok || v.show('roses').baseline_at, 'the baseline is there after the attempt');
  const node = withFingerprint(v.repo.getNode('roses'));
  user(() => uncheckItems(v.db, { noteId: 'roses', items: [{ id: 'roses', fingerprint: node.fingerprint }] }));
  assert.equal(v.show('roses').baseline_at, null);
  await v.change('roses', { title: 'Red roses' });
  assert.equal(v.says('roses'), 'Red roses');
});

test('what is inside a ticked note stays too: added, moved, changed and taken out', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses', 'tulips', 'extra']) v.add(id);
  v.put('plan', 'roses', 0);
  v.put('plan', 'tulips', 1);
  v.tick('plan', 'roses');
  const before = 'plan, roses, tulips';
  await v.change('tulips', { title: 'Its tulips' });
  assert.equal(v.says('plan'), before, 'an item without a tick of its own');
  assert.equal(v.says('tulips'), 'Its tulips', 'which shows its latest words by itself');
  await v.tool('thoughtknot_propose_placements', { parent_id: 'plan', placements: [{ child_id: 'extra' }] });
  await v.ask('PATCH', '/placements/p-plan-roses', { expected_rev: 1, patch: { order_idx: 9 } });
  await v.ask('DELETE', '/placements/p-plan-tulips', {});
  assert.equal(v.says('plan'), before);
  assert.equal(v.show('plan').is_waiting, true);
  user(() => updatePlacement(v.db, 'p-plan-roses', 2, { order_idx: 3 }));
  assert.equal(v.says('plan'), before, 'the user moving something does not accept the rest');
});

test('what the user deletes is gone, and comes back as it was', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  await v.change('roses', { title: 'Red roses' });
  user(() => deleteNode(v.db, 'roses', ME));
  assert.equal(v.says('roses'), 'gone');
  user(() => putBackNode(v.db, 'roses', ME));
  assert.equal(v.says('roses'), 'roses');
});

test('a sum changes in a place only once the user has seen what changed it', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses']) v.add(id);
  v.put('plan', 'roses');
  const [cost, total] = user(() => ['Cost', 'Total'].map((name) => createField(v.db, { name, kind: 'number' }, ME)));
  const set = (id, field, value) =>
    setFieldValues(
      v.repo,
      { changes: [{ node_id: id, expected_rev: v.repo.getNode(id).rev, set: { [field.id]: value } }] },
      ME,
    );
  user(() => set('roses', cost, 5));
  user(() => set('plan', total, `=SUM(inside [${cost.id}])`));
  v.tick('plan', 'roses');
  const answer = () => JSON.parse(v.show('plan').node.properties_json)[total.key];
  assert.equal(answer(), 5);
  writingAs({ kind: 'assistant' }, () => set('roses', cost, 9));
  assert.equal(answer(), 5);
  v.tick('roses');
  assert.equal(answer(), 9, 'and then without another tick on the note with the sum');
});

test('strokes that an assistant adds to a ticked drawing stay out of other places', async (t) => {
  const v = openVault(t);
  v.add('sketch', { kind: 'drawing', role: 'element' });
  user(() => v.repo.createInkStrokes([stroke('one')]));
  v.tick('sketch');
  assert.equal(v.show('sketch').strokes, null, 'the ones that are there');
  await v.ask('POST', '/ink-strokes', stroke('two'));
  const count = v.db.db.prepare('SELECT count(*) FROM ink_strokes').pluck().get();
  assert.equal(count, 2, 'the assistant could add one');
  assert.deepEqual(
    v.show('sketch').strokes.map((one) => one.stroke_id),
    ['one'],
  );
  await v.ask('DELETE', '/ink-strokes/two', {});
  assert.equal(v.show('sketch').is_waiting, false);
  user(() => v.repo.createInkStrokes([stroke('three')]));
  await v.ask('POST', '/ink-strokes', stroke('four'));
  const ids = v.show('sketch').strokes.map((one) => one.stroke_id);
  assert.deepEqual(ids, ['one', 'three'], 'what the user drew after that is there');
});

function copyOf(t, v, change = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-base-out-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  exportCanonicalBundle(v.db, dir);
  change(dir);
  const copy = openVault(t);
  importCanonicalBundle(dir, copy.db);
  return copy;
}

test('a copy of the vault still waits with what was added to a note or a drawing', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses', 'tulips']) v.add(id);
  v.add('sketch', { kind: 'drawing', role: 'element' });
  v.put('plan', 'roses');
  user(() => v.repo.createInkStrokes([stroke('one')]));
  v.tick('plan', 'sketch');
  await v.tool('thoughtknot_propose_placements', { parent_id: 'plan', placements: [{ child_id: 'tulips' }] });
  await v.ask('POST', '/ink-strokes', stroke('two'));
  const copy = copyOf(t, v);
  for (const one of [v, copy]) {
    assert.deepEqual([one.says('plan'), one.show('plan').is_waiting], ['plan, roses', true]);
    assert.equal(one.show('sketch').strokes.length, 1);
  }
});

test('a tick that is undone gives the baseline before it back, with what waited', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  await v.change('roses', { title: 'Its roses' });
  v.tick('roses');
  assert.equal(v.says('roses'), 'Its roses');
  const step = lastStep(v.db);
  user(() => undoStep(v.db, { step }, ME));
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting], ['roses', true]);
  user(() => redoStep(v.db, { step }, ME));
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting], ['Its roses', false]);
});

test('an item that was changed before a note was ticked shows there as the user saw it', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'other', 'roses']) v.add(id);
  v.put('plan', 'roses');
  v.tick('plan');
  await v.change('roses', { title: 'Its roses' });
  v.put('other', 'roses');
  v.tick('other');
  assert.deepEqual([v.says('plan'), v.says('other')], ['plan, roses', 'other, Its roses']);
  await v.change('plan', { title: 'Its plan' });
  assert.equal(v.says('plan'), 'plan, roses');
});

test('an item that an assistant moves in from another note waits as well', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'other', 'roses']) v.add(id);
  v.put('other', 'roses');
  v.tick('plan', 'other');
  v.db.writeImmediate((db) => db.prepare("UPDATE placements SET parent_id = 'plan'").run());
  assert.deepEqual([v.says('plan'), v.says('other')], ['plan', 'other, roses']);
});

test('ticks and changes that an older app made are caught up with when the vault opens', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses', 'tulips']) v.add(id);
  v.tick('roses');
  v.tick('tulips');
  user(() => v.type('tulips', 'My tulips'));
  const { db } = v.db;
  // An older app has none of the watch.
  const names = db.prepare("SELECT name FROM sqlite_temp_master WHERE type = 'trigger'").pluck().all();
  for (const name of names) db.exec(`DROP TRIGGER temp.${name}`);
  const rev = db.prepare("SELECT value FROM vault_meta WHERE key = 'baselines_rev'").pluck().get();
  await v.change('roses', { title: 'Its roses' });
  v.tick('plan');
  db.prepare("UPDATE vault_meta SET value = ? WHERE key = 'baselines_rev'").run(rev);
  assert.equal(v.says('roses'), 'Its roses');
  guardBaselines(db);
  assert.deepEqual([v.says('roses'), v.show('roses').is_waiting], ['roses', true]);
  assert.ok(v.show('plan').baseline_at);
  assert.equal(v.says('tulips'), 'My tulips');
});

test('a copy from before baselines gets one for each tick', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  v.db.db.prepare('DELETE FROM baselines').run();
  const copy = copyOf(t, v);
  copy.type('roses', 'My roses');
  await copy.change('roses', { title: 'Its roses' });
  assert.equal(copy.says('roses'), 'My roses');
});

test('what the app reads in by itself is not what the user typed, also when they started it', (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  user(() => readingIn(() => v.repo.updateNode('roses', v.repo.getNode('roses').rev, { title: 'Feed roses' })));
  assert.equal(v.says('roses'), 'roses');
  assert.equal(writingAs({ kind: 'assistant', name: 'Grok' }, () => readingIn(whoWrites)).name, 'Grok');
});

test('the app says who writes: the user in the browser, and nobody for a feed or the inbox', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-base-web-'));
  const secret = crypto.randomUUID();
  const paths = { vaultRoot: path.join(dir, 'vault'), configDir: path.join(dir, 'config') };
  const app = createStudioServer({ spaces: null, ...paths, accessSecret: secret, researchKeyHex: KEY, dbPollMs: 0 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => app.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let headers = { 'content-type': 'application/json' };
  const send = async (method, at, body) => {
    const url = `http://127.0.0.1:${app.server.address().port}/api${at}`;
    const res = await fetch(url, { method, headers, body: JSON.stringify(body) });
    const out = await res.json();
    assert.ok(res.ok, JSON.stringify(out));
    return [out, res];
  };
  const [{ csrf }, res] = await send('POST', '/auth/login', { secret });
  headers = { ...headers, cookie: res.headers.get('set-cookie').split(';')[0], 'x-thoughtknot-csrf': csrf };
  const { researchRepo: repo } = app.coordinator;
  const here = '/core/research';
  await send('POST', `${here}/nodes`, {
    id: 'roses',
    role: 'container',
    kind: 'note',
    title: 'Roses',
    topic: 'garden',
  });
  const { id, fingerprint } = withFingerprint(repo.getNode('roses'));
  await send('POST', `${here}/checks`, { note_id: id, items: [{ id, fingerprint }] });
  const { rev } = repo.getNode('roses');
  await send('PATCH', `${here}/nodes/roses`, { expected_rev: rev, patch: { title: 'My roses' } });
  const [{ places }] = await send('POST', `${here}/places/show`, { places: [{ note: 'roses' }] });
  assert.deepEqual([places[0].node.title, places[0].is_waiting], ['My roses', false]);

  // Neither reads anything here. What counts is as whom they would save it.
  const kinds = [];
  const store = new Proxy(app.store, {
    get: (own, key) => {
      kinds.push(whoWrites().kind);
      return typeof own[key] === 'function' ? own[key].bind(own) : own[key];
    },
  });
  await user(() => runWatcher(store, { watcherId: 'none' })).catch(() => {});
  assert.deepEqual([...new Set(kinds)], ['tool']);
  fs.mkdirSync(path.join(paths.vaultRoot, 'research', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(paths.vaultRoot, 'research', 'inbox', 'soil.md'), 'Test it in March.');
  await user(() => runIntake(store, { zone: 'research', topic: 'garden' }));
  assert.equal(kinds.at(-1), 'tool');
});

test('a big note is not looked at again for each thing that changes in it', async (t) => {
  const v = openVault(t);
  v.add('plan');
  v.db.writeImmediate((db) => {
    const node = db.prepare(
      `INSERT INTO nodes (id, role, kind, title, topic, privacy_tier, created_at, updated_at)
       VALUES (?, 'element', 'note', 'x', 'garden', 'tier2_research', @at, @at)`,
    );
    const place = db.prepare("INSERT INTO placements (id, parent_id, child_id, order_idx) VALUES (?, 'plan', ?, ?)");
    for (let i = 0; i < 1000; i += 1) {
      node.run(`i${i}`, { at: '2026-12-01T00:00:00.000Z' });
      place.run(`p${i}`, `i${i}`, i);
    }
  });
  v.tick('plan');
  let looks = 0;
  v.db.db.function('tk_same', () => (looks += 1) * 0);
  v.db.writeImmediate((db) => {
    const move = db.prepare('UPDATE placements SET order_idx = order_idx + 1 WHERE id = ?');
    for (let i = 0; i < 1000; i += 1) move.run(`p${i}`);
  });
  assert.ok(looks <= 2, `${looks} times`);
  assert.equal(v.show('plan').items[0].place.order_idx, 0);
});

test('a frozen place stays, says when there is something newer, and updates only when asked', async (t) => {
  const v = openVault(t);
  for (const id of ['plan', 'roses']) v.add(id);
  v.put('plan', 'roses');
  v.tick('plan', 'roses');
  // Each request to the server is a step of its own.
  const freeze = () => user(() => freezePlace(v.db, { note: 'plan' }, { ...ME, txId: crypto.randomUUID() })).kept;
  const first = freeze();
  assert.equal(v.show('plan', first).is_newer, false);
  await v.change('roses', { title: 'Its roses' });
  assert.equal(v.show('plan', first).is_newer, false, 'what waits for the user is not newer yet');
  v.type('plan', 'My plan');
  assert.deepEqual([v.says('plan', first), v.show('plan', first).is_newer], ['plan, roses', true]);
  const second = freeze();
  assert.deepEqual([v.says('plan', second), v.says('plan', first)], ['My plan, roses', 'plan, roses']);
  assert.equal(v.show('plan', second).is_newer, false);
  assert.equal(v.show('roses', first).state, 'gone', 'a copy of another note is not a copy of this one');
});

test('an assistant can not see or freeze what places show, and never learns what the user stands behind', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  await v.change('roses', { title: 'Its roses' });
  const body = { places: [{ note: 'roses' }], note: 'roses' };
  for (const at of ['/places/show', '/places/freeze', '/places/changes', '/places/stay']) {
    const { structuredContent: out } = await v.ask('POST', at, body);
    assert.deepEqual([out.ok, out.code], [false, 'not_found'], at);
    const { structuredContent: own } = await v.ask('POST', at, body, { window_pass: v.pass() });
    assert.equal(own.code === 'not_found', false, `${at} is there for the user`);
    if (/show|freeze/.test(at)) assert.equal(own.ok, true, at);
  }
});

test('a decision starts frozen, and anything else follows', (t) => {
  const v = openVault(t);
  v.add('roses');
  v.add('choice', { kind: 'decision' });
  const starts = (inside) => showPlaces(v.db, { places: [], inside }).starts;
  assert.deepEqual([starts('choice'), starts('roses'), starts(null)], ['frozen', 'follows', 'follows']);
});

test('tidying the history leaves baselines, a copy of the vault has them, and removing a note takes them along', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.tick('roses');
  await v.change('roses', { title: 'Its roses' });
  compactRevisions(v.db, { olderThanIso: '2099-01-01T00:00:00.000Z', keepNewest: 0 });
  assert.equal(v.says('roses'), 'roses');
  const all = (db) => canonicalJson(db.db.prepare('SELECT * FROM baselines ORDER BY id').all());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-base-out-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  exportCanonicalBundle(v.db, dir);
  const copy = openVault(t);
  importCanonicalBundle(dir, copy.db);
  assert.equal(all(copy.db), all(v.db));
  assert.equal(copy.says('roses'), 'roses');
  user(() => v.repo.purgeRecord({ tableName: 'nodes', recordId: 'roses' }));
  assert.equal(all(v.db), '[]');
});

test('a file that was replaced since a place was frozen is named, with the file of then', (t) => {
  const v = openVault(t);
  v.add('plan');
  const [first, second] = ['a', 'b'].map((one) => `media/${one.repeat(64)}.sealed.json`);
  const content_json = { ending: '.png', mime: 'image/png', size: 9 };
  v.add('photo', { role: 'element', kind: 'media', representations: { original: first }, content_json });
  v.put('plan', 'photo');
  v.tick('photo');
  v.tick('plan');
  const { kept } = user(() => freezePlace(v.db, { note: 'plan' }, ME));
  user(() => v.repo.updateNode('photo', v.repo.getNode('photo').rev, { representations: { original: second } }));
  v.tick('photo');
  v.tick('plan');
  const { count, changes } = changesSince(v.db, { note: 'plan', kept });
  assert.equal(count, 1);
  assert.deepEqual([changes[0].id, changes[0].parts[0].name, changes[0].by], ['photo', 'File', 'me']);
  assert.equal(changes[0].parts[0].file.was.mark, 'a'.repeat(16));
});

test('what changed since a place was frozen: what matters with its reason, a count of the rest, and what still waits', async (t) => {
  const v = openVault(t);
  v.add('roses');
  v.add('plan');
  v.put('plan', 'roses');
  v.tick('roses');
  v.tick('plan');
  const { kept } = user(() => freezePlace(v.db, { note: 'plan' }, ME));
  const read = () => changesSince(v.db, { note: 'plan', kept });
  assert.deepEqual([read().count, read().rest, read().waiting], [0, 0, []]);

  await v.change('roses', { title: 'Red roses' });
  assert.equal(read().count, 0, 'what nobody looked at is no change yet');
  assert.deepEqual(
    read().waiting.map((one) => [one.id, one.parts.map(({ was, now }) => [was, now])]),
    [['roses', [['roses', 'Red roses']]]],
  );
  v.tick('roses');
  v.tick('plan');
  const { changes, waiting, seen } = read();
  assert.deepEqual([changes.length, changes[0].id, changes[0].state, waiting], [1, 'roses', 'changed', []]);
  assert.deepEqual(
    [changes[0].parts[0].was, changes[0].parts[0].now, changes[0].by],
    ['roses', 'Red roses', 'assistant'],
  );

  const shown = () => v.show('plan', kept);
  assert.deepEqual([shown().is_newer, shown().stays], [true, false]);
  assert.throws(() => user(() => stayOn(v.db, { note: 'plan', kept, seen: 'older' }, ME)), /changed again/);
  user(() => stayOn(v.db, { note: 'plan', kept, seen }, ME));
  assert.deepEqual([shown().is_newer, shown().stays], [true, true], 'it does not ask again');
  user(() => stayOn(v.db, { note: 'plan', kept }, ME));
  assert.equal(shown().stays, false, 'Undo asks again');
  user(() => stayOn(v.db, { note: 'plan', kept, seen }, ME));
  user(() => v.repo.updateNode('roses', v.repo.getNode('roses').rev, { title: 'White roses' }, ME));
  assert.equal(shown().stays, false, 'another change asks again');
  user(() => deleteNode(v.db, 'roses', ME));
  assert.deepEqual(
    read().changes.map((one) => [one.id, one.state]),
    [['roses', 'removed']],
  );
  assert.throws(() => changesSince(v.db, { note: 'plan', kept: 'other' }), /is gone/);
});

test('what only looks different can still be updated or left, and the newest writer is named', async (t) => {
  const v = openVault(t);
  for (const id of ['roses', 'plan', 'later']) v.add(id);
  v.put('plan', 'roses');
  // Each request to the server is a step of its own.
  const freeze = () => user(() => freezePlace(v.db, { note: 'plan' }, { ...ME, txId: crypto.randomUUID() })).kept;
  const read = (kept) => changesSince(v.db, { note: 'plan', kept });
  const move = (patch) =>
    user(() => {
      const { rev } = v.db.db.prepare("SELECT rev FROM placements WHERE id = 'p-plan-roses'").get();
      return updatePlacement(v.db, 'p-plan-roses', rev, patch, { ...ME, txId: `move-${rev}` });
    });
  const draw = (id) => user(() => v.repo.createInkStrokes([{ ...stroke(id), ink_node_id: 'roses' }]));

  let kept = freeze();
  move({ col_span: 2 });
  assert.deepEqual([v.show('plan', kept).is_newer, read(kept).count, read(kept).rest], [true, 0, 1], 'a size');
  kept = freeze();
  const { seen } = read(kept);
  draw('s1');
  assert.deepEqual([v.show('plan', kept).is_newer, read(kept).count, read(kept).rest], [true, 0, 1], 'a drawing');
  assert.throws(() => user(() => stayOn(v.db, { note: 'plan', kept, seen }, ME)), /changed again/);

  kept = freeze();
  const ai = { kind: 'assistant', name: 'Sara', why: 'They are red' };
  writingAs(ai, () =>
    v.repo.updateNode('roses', v.repo.getNode('roses').rev, { title: 'Red' }, { ...ME, actorKind: 'ai' }),
  );
  assert.deepEqual([read(kept).changes[0].by, read(kept).changes[0].why], ['assistant', 'They are red']);
  v.type('roses', 'White');
  assert.deepEqual([read(kept).changes[0].by, read(kept).changes[0].why], ['me', null], 'the words are the user’s now');
  v.put('plan', 'later', 1);
  assert.deepEqual(
    read(kept).changes.map((one) => [one.id, one.state, one.by]),
    [
      ['roses', 'changed', 'me'],
      ['later', 'added', 'me'],
    ],
  );

  move({ frozen_snapshot_id: kept });
  const { changes } = listHistory(v.db, {});
  assert.equal(changes[0].label, 'Changed the version shown of "White"', 'and the history can still be read');
});
