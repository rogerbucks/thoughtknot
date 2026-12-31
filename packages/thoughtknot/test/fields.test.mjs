// Requirements: container_layouts, storage_contract, privacy_tiers
// The list of fields, setting values, Undo, deleting, and what an assistant can see of it (#3346).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { listFields } from '../src/core-repo-fields.mjs';
import { compactRevisions } from '../src/core-revisions.mjs';
import { hideDeletedFields } from '../src/field-privacy.mjs';
import { dumpVault } from './full-vault-fixture.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const send = (fx, method, at, body) => fx.api(`${HERE}${at}?${by}`, { method, body });
const fieldsOf = async (fx) => (await fx.api(`${HERE}/fields`)).fields;
const named = async (fx, name) => (await fieldsOf(fx)).find((f) => f.name === name);
const props = (fx, id) => JSON.parse(fx.repo.getNode(id, { includeDeleted: true }).properties_json);
const make = async (fx, input) => (await send(fx, 'POST', '/fields', input)).field;
const change = async (fx, { id, rev }, patch) =>
  (await send(fx, 'PATCH', `/fields/${id}`, { expected_rev: rev, patch })).field;
const put = (fx, at, set) =>
  send(fx, 'POST', '/fields/values', { changes: [{ node_id: at, expected_rev: fx.repo.getNode(at).rev, set }] });
const give = (fx, id, values) => fx.repo.updateNode(id, fx.repo.getNode(id).rev, { properties_json: values });

async function step(fx, kind) {
  const next = await fx.api(`${HERE}/steps?${by}`);
  return { label: next[kind].label, ...(await send(fx, 'POST', `/steps/${kind}`, { step: next[kind].step })) };
}
const dir = path.dirname;
const empty = (fx) => {
  const zoneDir = path.join(dir(fx.db.dbPath), 'zone');
  fs.mkdirSync(path.join(zoneDir, 'blobs'), { recursive: true });
  const { last } = fx.db.db.prepare('SELECT MAX(rev_id) AS last FROM revisions').get();
  return emptyBin(fx.db, { asAt: last, zoneDir, blobsDir: path.join(zoneDir, 'blobs') });
};

test('keys that are on notes already are fields, with nothing written', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', {
    Cost: 420,
    cost: 'about 5',
    Due: '2027-01-04',
    Done: true,
    tags: ['x'],
    _own: 1,
    Where: { a: 1 },
  });
  give(fx, 'seeds', { Cost: 3.5, status: 'open', Due: null });
  const count = () => fx.db.db.prepare('SELECT COUNT(*) AS n FROM fields').get().n;
  const list = await fieldsOf(fx);
  assert.deepEqual(
    list.map((f) => [f.name, f.kind, f.used, f.rev]).sort(),
    [
      ['Cost', 'number', 2, 0],
      ['Done', 'yesno', 1, 0],
      ['Due', 'date', 1, 0],
      ['cost', 'text', 1, 0],
    ].sort(),
  );
  assert.equal(count(), 0);
  assert.deepEqual(await fieldsOf(fx), list, 'the ids stay the same');
});

test('renaming a field, or changing its kind, touches no note and can be undone', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Cost: 420 });
  const before = fx.repo.getNode('gate');
  const cost = await named(fx, 'Cost');
  const price = await change(fx, cost, { name: 'Price' });
  assert.deepEqual([price.id, price.key, price.name, price.kind], [cost.id, 'Cost', 'Price', 'number']);
  await assert.rejects(change(fx, price, { kind: 'money' }), /needs a currency/);
  await change(fx, price, { kind: 'money', settings: { currency: 'AUD' } });
  assert.deepEqual(fx.repo.getNode('gate'), before);
  assert.equal((await step(fx, 'undo')).label, 'Changed the field "Price"');
  assert.equal((await named(fx, 'Price')).kind, 'number');
  assert.equal((await step(fx, 'undo')).label, 'Renamed the field "Cost" to "Price"');
  assert.equal((await named(fx, 'Cost')).used, 1);
  await step(fx, 'redo');
  assert.equal((await named(fx, 'Price')).used, 1);
  await assert.rejects(change(fx, cost, { name: 'Other' }), /changed since/);
  await assert.rejects(make(fx, { name: 'price' }), /called "Price" already/);
  // The key is taken for good, so a new field of that name gets another one.
  const next = await make(fx, { name: 'Cost' });
  assert.equal(next.key, next.id);
});

test('trying another kind says what would not fit, and changes nothing', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Size: '12' });
  give(fx, 'seeds', { Size: 'big' });
  const size = await named(fx, 'Size');
  const { used, misfits, examples } = await fx.api(`${HERE}/fields/${size.id}/try?kind=number`);
  assert.deepEqual([used, misfits, examples.map((e) => e.value)], [2, 1, ['big']]);
  const asChoice = await fx.api(`${HERE}/fields/${size.id}/try?kind=choice`);
  assert.deepEqual([asChoice.misfits, asChoice.choices.map((c) => c.name)], [0, ['12', 'big']]);
  assert.deepEqual(await named(fx, 'Size'), size);
  const changed = await change(fx, size, { kind: 'choice' });
  assert.deepEqual(
    changed.choices.map((c) => c.id),
    ['12', 'big'],
  );
  // A choice that is renamed keeps its id, which is what the notes hold.
  await change(fx, changed, { choices: [{ id: 'big', name: 'Large' }, 'Tiny'] });
  await put(fx, 'gate', { [size.id]: 'large' });
  assert.equal(props(fx, 'gate').Size, 'big');
});

test('a value is saved by its kind, takes the check off, and is one step of Undo for many notes', async (t) => {
  const fx = await open(t);
  const cost = await make(fx, { name: 'Cost', kind: 'money', settings: { currency: 'AUD' } });
  fx.db.db.prepare("UPDATE nodes SET trust_status = 'official', verified_at = updated_at WHERE id = 'gate'").run();
  const changes = ['gate', 'seeds', 'diary'].map((id, i) => ({
    node_id: id,
    expected_rev: fx.repo.getNode(id).rev,
    set: { [cost.id]: `$${i + 1},000.10` },
  }));
  const { nodes } = await send(fx, 'POST', '/fields/values', { changes });
  assert.deepEqual(
    nodes.map((n) => JSON.parse(n.properties_json).Cost),
    [1000.1, 2000.1, 3000.1],
  );
  assert.equal(nodes[0].trust_status, 'not checked');
  // Asked for again, because the answer to the first time got lost.
  const again = await send(fx, 'POST', '/fields/values', { changes });
  assert.deepEqual(again.nodes, nodes);
  const stale = [{ ...changes[0], set: { [cost.id]: 7 } }];
  await assert.rejects(send(fx, 'POST', '/fields/values', { changes: stale }), /Revision mismatch/);
  await assert.rejects(put(fx, 'gate', { [cost.id]: 'lots' }), /"lots" is not an amount/);
  const two = [
    { node_id: 'gate', expected_rev: fx.repo.getNode('gate').rev, set: { [cost.id]: 5 } },
    { node_id: 'seeds', expected_rev: fx.repo.getNode('seeds').rev, set: { [cost.id]: 'x' } },
  ];
  await assert.rejects(send(fx, 'POST', '/fields/values', { changes: two }), /not an amount/);
  assert.equal(props(fx, 'gate').Cost, 1000.1, 'all of it or none');
  assert.match((await step(fx, 'undo')).label, /and 2 more/);
  assert.deepEqual(
    ['gate', 'seeds', 'diary'].map((id) => props(fx, id).Cost),
    [undefined, undefined, undefined],
  );
  await step(fx, 'redo');
  await put(fx, 'gate', { [cost.id]: '' });
  assert.equal('Cost' in props(fx, 'gate'), false);
});

test('undoing the first value of a found key leaves the field there', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Size: 1 });
  const size = await named(fx, 'Size');
  await put(fx, 'seeds', { [size.id]: 2 });
  assert.equal((await named(fx, 'Size')).rev, 1);
  await step(fx, 'undo');
  assert.deepEqual([(await named(fx, 'Size')).used, props(fx, 'seeds').Size], [1, undefined]);
  // Its kind is settled now, so one odd value does not turn the whole field into text.
  give(fx, 'seeds', { Size: 'odd' });
  assert.equal((await named(fx, 'Size')).kind, 'number');
});

test('start, end and duration move together, and an end before the start is refused', async (t) => {
  const fx = await open(t);
  const start = await make(fx, { name: 'Start', kind: 'date' });
  const end = await make(fx, { name: 'End', kind: 'date' });
  await assert.rejects(
    make(fx, { name: 'Days', kind: 'duration', settings: { start: start.id, end: 'no' } }),
    /linked/,
  );
  const days = await make(fx, { name: 'Days', kind: 'duration', settings: { start: start.id, end: end.id } });
  await put(fx, 'gate', { [start.id]: '2027-01-04', [days.id]: 3 });
  assert.deepEqual(props(fx, 'gate'), { Start: '2027-01-04', End: '2027-01-06', Days: 3 });
  await assert.rejects(put(fx, 'gate', { [end.id]: '2027-01-01' }), /before the start/);
  await put(fx, 'gate', { [start.id]: '2027-01-05' });
  assert.deepEqual(props(fx, 'gate'), { Start: '2027-01-05', End: '2027-01-07', Days: 3 });
  await step(fx, 'undo');
  assert.deepEqual(props(fx, 'gate'), { Start: '2027-01-04', End: '2027-01-06', Days: 3 });
  // Words where a date should be are kept, and nothing is worked out from them.
  give(fx, 'gate', { Start: 'soon', End: '2027-01-06' });
  await put(fx, 'gate', { [days.id]: 2 });
  assert.deepEqual(props(fx, 'gate'), { Start: 'soon', End: '2027-01-06', Days: 2 });
});

test('a record with a second copy of its properties gets the value in both', async (t) => {
  const fx = await open(t);
  const { rev } = fx.repo.getNode('gate');
  const content = { rev: 4, note: 'Words', properties: { Cost: 420 } };
  fx.repo.updateNode('gate', rev, { content_json: content, properties_json: { Cost: 420 } });
  await put(fx, 'gate', { [(await named(fx, 'Cost')).id]: 500 });
  const now = JSON.parse(fx.repo.getNode('gate').content_json);
  assert.deepEqual([now.properties.Cost, now.rev, now.note, props(fx, 'gate').Cost], [500, 5, 'Words', 500]);
});

test('a deleted field is out of sight, comes back with Undo, and goes for good with the bin', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Code: 'zebra', Cost: 1 });
  give(fx, 'diary', { Code: 'zebra' });
  const code = await named(fx, 'Code');
  await send(fx, 'DELETE', '/nodes/diary');
  assert.equal((await send(fx, 'DELETE', `/fields/${code.id}`)).used, 1);
  assert.equal(await named(fx, 'Code'), undefined);
  assert.equal((await fx.api(`${HERE}/fields?deleted=true`)).fields[0].name, 'Code');
  assert.deepEqual([props(fx, 'gate'), props(fx, 'diary')], [{ Cost: 1 }, {}]);
  const found = async () => (await fx.api(`${HERE}/search?q=zebra`)).count;
  assert.equal(await found(), 0);
  // An edit in between, by something that never saw the value, does not lose it.
  give(fx, 'gate', { Cost: 2 });
  assert.equal((await fx.api(`${HERE}/steps?${by}`)).undo.label, 'Deleted the field "Code"');
  await step(fx, 'undo');
  assert.deepEqual([props(fx, 'gate'), props(fx, 'diary').Code], [{ Code: 'zebra', Cost: 2 }, 'zebra']);
  assert.equal((await named(fx, 'Code')).used, 1);
  assert.equal(await found(), 1);
  fx.repo.createSnapshot({ id: 'frozen', rootNodeId: 'gate', payload: { nodes: [fx.repo.getNode('gate')] } });
  await step(fx, 'redo');
  const gate = fx.repo.getNode('gate');
  empty(fx);
  assert.deepEqual(fx.repo.getNode('gate'), gate);
  assert.deepEqual([listFields(fx.db.db, { deleted: true }), await named(fx, 'Code')], [[], undefined]);
  assert.equal(JSON.stringify(dumpVault(fx.db.db)).includes('zebra'), false, 'nowhere in the vault');
});

test('emptying the bin for a field keeps the check, and a field deleted after the list was read', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Code: 'a', Later: 'b' });
  const fields = await fieldsOf(fx);
  await send(fx, 'DELETE', `/fields/${fields.find((f) => f.name === 'Code').id}`);
  fx.db.db.prepare("UPDATE nodes SET trust_status = 'official', verified_at = updated_at WHERE id = 'gate'").run();
  const { last } = fx.db.db.prepare('SELECT MAX(rev_id) AS last FROM revisions').get();
  await send(fx, 'DELETE', `/fields/${fields.find((f) => f.name === 'Later').id}`);
  const zoneDir = dir(fx.db.dbPath);
  emptyBin(fx.db, { asAt: last, zoneDir, blobsDir: path.join(zoneDir, 'blobs') });
  assert.deepEqual(props(fx, 'gate'), {});
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) AS n FROM fields').get().n, 1);
  await step(fx, 'undo');
  assert.deepEqual(props(fx, 'gate'), { Later: 'b' });
  assert.equal(fx.repo.getNode('gate').trust_status, 'official');
});

test('an assistant can make a field and set values, unchecked, and nothing else', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Cost: 1 });
  const cost = await named(fx, 'Cost');
  const at = `${HERE}/fields/${cost.id}`;
  const no = /requires actor_kind "human"/;
  await assert.rejects(fx.assistant(at, { method: 'PATCH', body: { expected_rev: 0, patch: { name: 'Mine' } } }), no);
  await assert.rejects(fx.assistant(at, { method: 'DELETE' }), no);
  const body = { changes: [{ node_id: 'gate', expected_rev: fx.repo.getNode('gate').rev, set: { [cost.id]: 9 } }] };
  const { nodes } = await fx.assistant(`${HERE}/fields/values`, { method: 'POST', body });
  assert.deepEqual([nodes[0].trust_status, nodes[0].updated_by_kind], ['not checked', 'ai']);
  await fx.api(at, { method: 'DELETE' });
  const { fields } = await fx.assistant(`${HERE}/fields?deleted=true`);
  assert.equal(
    fields.some((f) => f.name === 'Cost'),
    false,
  );
  const { revisions } = await fx.assistant(`${HERE}/revisions`);
  assert.equal(
    revisions.some((r) => r.table_name === 'fields'),
    false,
  );
});

test('an answer to an AI tool never holds the value of a deleted field, however it is packed', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Code: 'zebra', Cost: 1 });
  const node = fx.repo.getNode('gate');
  fx.repo.createSnapshot({
    id: 'frozen',
    rootNodeId: 'gate',
    payload: { nodes: [node], properties: { Code: 'mine' } },
  });
  await send(fx, 'DELETE', `/fields/${(await named(fx, 'Code')).id}`);
  const all = (table) => fx.db.db.prepare(`SELECT * FROM ${table}`).all();
  const packed = () => ({ revisions: all('revisions'), snapshots: all('snapshots'), node: fx.repo.getNode('gate') });
  const shown = () => {
    const result = { structuredContent: packed(), content: [{ type: 'text', text: JSON.stringify(packed()) }] };
    return JSON.stringify(hideDeletedFields(fx.db.db, { id: 1, result }));
  };
  assert.equal(shown().includes('zebra'), false);
  assert.ok(shown().includes('mine'), 'only notes in a copy have fields');
  // A tool that was not shown a newer value would remove it with its next save.
  give(fx, 'gate', { Code: 'lion' });
  const { structuredContent: now } = JSON.parse(shown()).result;
  assert.deepEqual(JSON.parse(now.node.properties_json), { Code: 'lion' });
  assert.match(JSON.stringify(now.revisions), /lion/);
  assert.doesNotMatch(JSON.stringify(now), /zebra/);
});

test('a value that is given after the deletion is a field again, and its frozen copy keeps it', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Code: 'zebra' });
  const old = await named(fx, 'Code');
  await send(fx, 'DELETE', `/fields/${old.id}`);
  give(fx, 'seeds', { Code: 'lion' });
  const found = await named(fx, 'Code');
  assert.notEqual(found.id, old.id);
  await put(fx, 'seeds', { [found.id]: 'tiger' });
  const { id, rev } = await named(fx, 'Code');
  await send(fx, 'PATCH', `/fields/${id}`, { expected_rev: rev, patch: { name: 'New code' } });
  fx.repo.createSnapshot({ id: 'later', rootNodeId: 'seeds', payload: { nodes: [fx.repo.getNode('seeds')] } });
  // Put back, the first one finds its key in use, so its values come under another.
  const { field: back } = await send(fx, 'POST', `/fields/${old.id}/put-back`, {});
  assert.equal(back.name, 'Code');
  assert.deepEqual([props(fx, 'gate'), props(fx, 'seeds')], [{ [back.key]: 'zebra' }, { Code: 'tiger' }]);
  await step(fx, 'undo');
  assert.deepEqual(props(fx, 'gate'), {});
  empty(fx);
  assert.deepEqual(props(fx, 'seeds'), { Code: 'tiger' });
  assert.match(fx.db.db.prepare("SELECT payload_json FROM snapshots WHERE id = 'later'").pluck().get(), /tiger/);
});

test('Undo brings a field back beside another that took its name, and says so for a rename', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Cost: 1, Plot: 2 });
  const { id } = await named(fx, 'Cost');
  await send(fx, 'DELETE', `/fields/${id}`);
  await fx.assistant(`${HERE}/fields`, { method: 'POST', body: { name: 'cost', kind: 'text' } });
  await step(fx, 'undo');
  assert.equal((await fieldsOf(fx)).find((f) => f.id === id).name, 'Cost (2)');
  assert.equal(props(fx, 'gate').Cost, 1);
  const plot = await named(fx, 'Plot');
  await send(fx, 'PATCH', `/fields/${plot.id}`, { expected_rev: 0, patch: { name: 'Bed' } });
  await fx.assistant(`${HERE}/fields`, { method: 'POST', body: { name: 'Plot', kind: 'text' } });
  const out = await step(fx, 'undo');
  assert.equal(out.status, 'stuck');
  assert.match(out.why, /Another field is called "Plot" now/);
});

test('only notes have fields, and not a live list, a journal entry or a record of the app', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Cost: 1 });
  const { id } = await named(fx, 'Cost');
  fx.repo.createNode({ id: 'page', role: 'element', kind: 'journal', title: 'Monday', topic: 'garden' });
  await assert.rejects(put(fx, 'page', { [id]: 2 }), /"Monday" is not a note that can have fields/);
});

test('a value given under the same key after the deletion is never touched, and loses nothing', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Cost: 1 });
  give(fx, 'seeds', { Cost: 2 });
  const { id } = await named(fx, 'Cost');
  await send(fx, 'DELETE', `/fields/${id}`);
  give(fx, 'gate', { Cost: 7 });
  await step(fx, 'undo');
  const { key } = (await fieldsOf(fx)).find((f) => f.id === id);
  assert.notEqual(key, 'Cost');
  assert.deepEqual([props(fx, 'gate'), props(fx, 'seeds')], [{ Cost: 7, [key]: 1 }, { [key]: 2 }]);
  await step(fx, 'redo');
  give(fx, 'gate', { Cost: 8 });
  empty(fx);
  assert.deepEqual([props(fx, 'gate'), props(fx, 'seeds')], [{ Cost: 8 }, {}]);
  assert.equal((await named(fx, 'Cost')).used, 1);
  const log = JSON.stringify(fx.db.db.prepare("SELECT diff_json FROM revisions WHERE record_id = 'seeds'").all());
  assert.equal(log.includes('Cost'), false, 'also what it held under the key it had first');
});

test('Undo of an earlier change does not show or bring back the value of a field that was deleted since', async (t) => {
  for (const door of ['assistant', 'api']) {
    const fx = await open(t);
    give(fx, 'gate', { Code: 'zebra', Plot: 1 });
    const code = await named(fx, 'Code');
    const set = (value) =>
      fx[door](`${HERE}/fields/values?${by}`, {
        method: 'POST',
        body: { changes: [{ node_id: 'gate', expected_rev: fx.repo.getNode('gate').rev, set: { [code.id]: value } }] },
      });
    await set('newer');
    const steps = await fx[door](`${HERE}/steps?${by}`);
    await send(fx, 'DELETE', `/fields/${code.id}`);
    const body = { step: steps.undo.step };
    const out = await fx[door](`${HERE}/steps/undo?${by}`, { method: 'POST', body });
    assert.doesNotMatch(JSON.stringify(out), /zebra|newer/);
    await fx[door](`${HERE}/steps/undo?${by}`, {
      method: 'POST',
      body: { ...body, pick: 'earlier', seen: out.seen },
    }).catch(() => {});
    assert.deepEqual(props(fx, 'gate'), { Plot: 1 });
  }
});

test('going back to an earlier version of a note leaves out a field that was deleted since', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Code: 'zebra', Plot: 1 });
  const [first] = fx.repo.listRevisions({ tableName: 'nodes', recordId: 'gate', limit: 9 }).slice(-1);
  give(fx, 'gate', { Code: 'zebra', Plot: 2 });
  await send(fx, 'DELETE', `/fields/${(await named(fx, 'Code')).id}`);
  await send(fx, 'POST', '/revisions/revert', { record_id: 'gate', target_rev_id: first.rev_id });
  assert.deepEqual(props(fx, 'gate'), { Plot: 1 });
});

test('tidying the change log never joins what a note held before a field was deleted to what came after', async (t) => {
  const fx = await open(t);
  for (const n of [1, 2]) give(fx, 'gate', { Code: 'zebra', Plot: n });
  await send(fx, 'DELETE', `/fields/${(await named(fx, 'Code')).id}`);
  for (const n of [3, 4]) give(fx, 'gate', { Plot: n });
  compactRevisions(fx.db, { olderThanIso: '2999-01-01T00:00:00.000Z', keepNewest: 0 });
  const revisions = fx.repo.listRevisions({ tableName: 'nodes', recordId: 'gate', limit: 9 });
  assert.equal(revisions.filter((r) => r.op === 'update').length, 2);
  const answer = hideDeletedFields(fx.db.db, { result: { revisions } });
  assert.doesNotMatch(JSON.stringify(answer), /zebra/);
});

test('every copy of a value goes and comes back, and a record of the app itself is left alone', async (t) => {
  const fx = await open(t);
  const more = { rev: 4, note: 'Words', properties: { scale: 'x' } };
  fx.repo.updateNode('gate', 1, { content_json: more, properties_json: { scale: 'x' } });
  const band = { id: 'band', role: 'element', kind: 'altitude_band', title: 'Days', topic: 'garden' };
  fx.repo.createNode({ ...band, properties_json: { level: 1, scale: 'days' } });
  await send(fx, 'DELETE', `/fields/${(await named(fx, 'scale')).id}`);
  const content = () => JSON.parse(fx.repo.getNode('gate').content_json);
  assert.deepEqual(content(), { rev: 5, note: 'Words', properties: {} });
  assert.equal(props(fx, 'band').scale, 'days');
  await step(fx, 'undo');
  assert.deepEqual(content(), { rev: 6, note: 'Words', properties: { scale: 'x' } });
});

test('a note that was checked without the value is not checked once the value is back', async (t) => {
  const fx = await open(t);
  give(fx, 'gate', { Cost: 1 });
  await send(fx, 'DELETE', `/fields/${(await named(fx, 'Cost')).id}`);
  const check = (when) =>
    fx.db.db.prepare("UPDATE nodes SET trust_status = 'official', verified_at = ? WHERE id = 'gate'").run(when);
  check('2999-01-01T00:00:00.000Z');
  await step(fx, 'undo');
  assert.deepEqual([fx.repo.getNode('gate').trust_status, props(fx, 'gate').Cost], ['not checked', 1]);
  await step(fx, 'redo');
  check('2020-01-01T00:00:00.000Z');
  await step(fx, 'undo');
  assert.equal(fx.repo.getNode('gate').trust_status, 'official');
});

test('undoing that a field was made waits while notes have values in it', async (t) => {
  const fx = await open(t);
  const at = (more) => `${HERE}${more}?by=window-of-an-assistant`;
  const post = (more, body) => fx.assistant(at(more), { method: 'POST', body });
  const { field } = await post('/fields', { name: 'Budget', kind: 'number' });
  await put(fx, 'gate', { [field.id]: 500 });
  const { undo } = await fx.assistant(at('/steps'));
  const out = undo ? await post('/steps/undo', { step: undo.step }) : { status: 'stuck' };
  assert.equal(out.status, 'stuck');
  assert.equal((await named(fx, 'Budget')).used, 1);
});

test('two durations can not share a date, and typing the same value again is no change', async (t) => {
  const fx = await open(t);
  const ids = [];
  for (const name of ['A', 'B', 'C']) ids.push((await make(fx, { name, kind: 'date' })).id);
  await make(fx, { name: 'One', kind: 'duration', settings: { start: ids[0], end: ids[1] } });
  const two = { name: 'Two', kind: 'duration', settings: { start: ids[1], end: ids[2] } };
  await assert.rejects(make(fx, two), /"One" is linked/);
  const size = await make(fx, { name: 'Size', kind: 'number' });
  give(fx, 'gate', { Size: '5', One: '3 days' });
  const { rev } = fx.repo.getNode('gate');
  await put(fx, 'gate', { [size.id]: 5 });
  assert.equal(fx.repo.getNode('gate').rev, rev);
  await put(fx, 'gate', { [ids[0]]: '2027-01-04' });
  assert.equal(props(fx, 'gate').B, '2027-01-06');
});
