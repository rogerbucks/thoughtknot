// Two assistants that change the same note at once (#3521). Nothing that one of them did is lost, and where they changed
// the same words the user gets both versions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { createField, deleteField } from '../src/core-repo-fields.mjs';
import { computeConfirmDigest } from '../src/core-repo-helpers.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { compactRevisions, purgeNodes } from '../src/core-revisions.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const NOTE = 'Water weekly.\n\nPrune in July.\n\nFeed in spring.';

async function openVault(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-several-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vaultRoot = path.join(dir, 'vault');
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  t.after(() => coordinator.close());
  const store = new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 0 });
  const settingsStore = new AppSettingsStore({ configDir: path.join(dir, 'config') });
  const { db } = coordinator.researchDb;
  /** An assistant with its own connection, as each app that uses the plugin has. */
  const connect = async (name) => {
    const handler = createStudioMcpHandler({ vaultRoot, store, coordinator, settingsStore });
    const ask = async (method, params) =>
      (await handler.handleRequest({ jsonrpc: '2.0', id: 1, method, params })).result;
    await ask('initialize', { clientInfo: { name, version: '1' } });
    const tool = (tool, args) => ask('tools/call', { name: `thoughtknot_${tool}`, arguments: args });
    const says = async (...call) => {
      const out = await tool(...call);
      assert.ok(!out.isError, JSON.stringify(out.content));
      return out.content.map((one) => one.text).join('\n');
    };
    const read = async (id, collection = 'items') => (await tool('get', { collection, id })).structuredContent.record;
    return { tool, says, read };
  };
  const clashes = () =>
    db
      .prepare("SELECT * FROM revisions WHERE table_name = 'clashes' ORDER BY rev_id")
      .all()
      .map((row) => ({ ...row, ...JSON.parse(row.diff_json) }));
  const [a, b] = [await connect('Sara'), await connect('Grok')];
  await a.says('propose_note', { id: 'roses', topic: 'garden', name: 'Roses', note: NOTE });
  return { db, store, repo: coordinator.researchRepo, research: coordinator.researchDb, connect, clashes, a, b };
}

const noteOf = (v, id = 'roses') => JSON.parse(v.repo.getNode(id).content_json).note;

test('two assistants change other parts of the same note, and both changes are in it', async (t) => {
  const v = await openVault(t);
  const [mine, yours] = [await v.a.read('roses'), await v.b.read('roses')];
  assert.equal(mine.current_version, v.repo.getNode('roses').rev);
  await v.a.says('propose_note', { ...mine, note: NOTE.replace('weekly', 'daily') });
  const said = await v.b.says('propose_note', {
    ...{ id: 'roses', topic: 'garden', name: 'Roses', started_from: yours.current_version },
    note: NOTE.replace('July', 'August'),
  });
  assert.equal(noteOf(v), 'Water daily.\n\nPrune in August.\n\nFeed in spring.');
  assert.equal(v.clashes().length, 0);
  assert.match(said, /Others changed roses too.*Read it again/);
  assert.doesNotMatch(
    said,
    /current_version/,
    'its own copy is not what is there, so it gets no version to go on from',
  );
  const { from_rev: from, agent_name: name } = v.db
    .prepare("SELECT * FROM revisions WHERE table_name = 'nodes' AND record_id = 'roses' ORDER BY rev_id DESC")
    .get();
  assert.deepEqual([from, name], [yours.current_version, 'Grok']);
});

test('they change the same words: what is saved stays, the other is kept, and its writer is told', async (t) => {
  const v = await openVault(t);
  const [mine, yours] = [await v.a.read('roses'), await v.b.read('roses')];
  const why = { change_reason: 'The guide says so.', change_job: 'Check the roses' };
  await v.a.says('propose_note', { ...mine, note: NOTE.replace('July', 'June') });
  const other = NOTE.replace('July', 'August').replace('spring', 'autumn');
  const said = await v.b.says('propose_note', { ...yours, name: 'Roses', note: other, ...why });
  assert.match(said, /Someone else changed the same words/);
  assert.equal(noteOf(v), 'Water weekly.\n\nPrune in June.\n\nFeed in autumn.', 'the rest of the change is saved');
  const [clash, ...more] = v.clashes();
  assert.equal(more.length, 0);
  assert.deepEqual(
    [clash.record_id, clash.stands.trim(), clash.other.trim(), clash.agent_name, clash.why, clash.job, clash.from_rev],
    ['roses', 'Prune in June.', 'Prune in August.', 'Grok', why.change_reason, why.change_job, yours.current_version],
  );
  // The history that assistants can read says nothing of it, and an undo is of the change itself.
  const { structuredContent: read } = await v.a.tool('core_request', { path: '/revisions?limit=500' });
  assert.doesNotMatch(JSON.stringify(read), /clash/);
  const last = v.db.prepare("SELECT tx_id FROM revisions WHERE table_name = 'nodes' ORDER BY rev_id DESC").pluck();
  const by = { actorKind: 'human', actorId: 'human', source: 'web' };
  assert.equal(undoStep(v.research, { step: last.get() }, by).status, 'done');
  assert.equal(noteOf(v), NOTE.replace('July', 'June'));
});

test('a version that the history can not give back is refused, and nothing is written over', async (t) => {
  const v = await openVault(t);
  const { current_version: from } = await v.a.read('roses');
  const late = { id: 'roses', topic: 'garden', name: 'Roses', note: 'Late', started_from: from };
  // As when a field is deleted for good, which leaves no entry.
  v.db.prepare("UPDATE nodes SET rev = rev + 1 WHERE id = 'roses'").run();
  assert.match((await v.b.tool('propose_note', late)).content[0].text, /Read it again/);
  assert.equal(noteOf(v), NOTE);
  const { current_version: now } = await v.a.read('roses');
  await v.a.says('propose_note', { ...late, note: 'One', started_from: now });
  await v.a.says('propose_note', { ...late, note: 'Two', started_from: now + 1 });
  // Tidying an old part of the history makes one entry of several.
  assert.equal(
    compactRevisions(v.research, { olderThanIso: '2999-01-01T00:00:00.000Z', keepNewest: 0 }).deletedRows,
    1,
  );
  assert.match((await v.b.tool('propose_note', { ...late, started_from: now + 1 })).content[0].text, /Read it again/);
  assert.equal(noteOf(v), 'Two');
});

test('a tool that writes a whole record is refused until it says which version it read', async (t) => {
  const v = await openVault(t);
  const record = { id: 'roses', topic: 'garden', name: 'Roses', note: 'Mine' };
  const rev = v.repo.getNode('roses').rev;
  for (const [tool, args] of [
    ['propose_note', record],
    ['propose_note', { ...record, started_from: rev + 5 }],
    ['propose_record', { collection: 'items', id: 'roses', record: { note: 'Mine' } }],
    ['propose_record', { collection: 'items', records: [record] }],
    ['propose_container', { id: 'garden', title: 'Mine', topic: 'garden', kind: 'topic' }],
    ['app_save', { collection: 'items', record: { ...record, rev: 99 } }],
  ]) {
    const out = await v.b.tool(tool, args);
    assert.equal(out.isError, true, tool);
    assert.match(out.content[0].text, /Read it (?:first|again)/, tool);
  }
  assert.deepEqual([v.repo.getNode('roses').rev, noteOf(v)], [rev, NOTE]);
});

test('a patch from an older version is put together too, and one by the user is asked about', async (t) => {
  const v = await openVault(t);
  const { rev, content_json: text } = v.repo.getNode('roses');
  const patch = (note, more) => ({
    ...{ method: 'PATCH', path: '/nodes/roses' },
    body: { expected_rev: rev, patch: { content_json: { ...JSON.parse(text), note }, ...more } },
  });
  await v.a.says('core_request', patch(NOTE.replace('weekly', 'daily')));
  await v.b.says('core_request', patch(NOTE.replace('spring', 'autumn'), { title: 'Red roses' }));
  assert.equal(noteOf(v), 'Water daily.\n\nPrune in July.\n\nFeed in autumn.');
  assert.equal(v.repo.getNode('roses').title, 'Red roses');
  assert.throws(() => v.repo.updateNode('roses', rev, { title: 'Mine' }, { actorKind: 'human' }), /mismatch/);
});

test('many assistants at once: every one of their changes is in the note', async (t) => {
  const v = await openVault(t);
  const parts = Array.from({ length: 8 }, (_, i) => `Part ${i}.`);
  const start = await v.a.read('roses');
  await v.a.says('propose_note', { ...start, note: parts.join('\n\n') });
  const { current_version: from } = await v.a.read('roses');
  const each = async (_, i) => {
    const one = await v.connect(`Assistant ${i}`);
    const note = parts.map((part, at) => (at === i ? `Part ${i}, by ${i}.` : part)).join('\n\n');
    await one.says('propose_note', { id: 'roses', topic: 'garden', name: 'Roses', note, started_from: from });
    await one.says('propose_note', { id: `new-${i}`, topic: 'garden', name: `New ${i}`, note: 'Also' });
  };
  await Promise.all(parts.map(each));
  assert.equal(noteOf(v), parts.map((_, i) => `Part ${i}, by ${i}.`).join('\n\n'));
  assert.equal(v.clashes().length, 0);
});

test('an assistant that read a ticked note can change it, which takes the tick off', async (t) => {
  const v = await openVault(t);
  const node = v.repo.getNode('roses');
  const confirmDigest = computeConfirmDigest(node);
  v.repo.updateNode('roses', node.rev, { trust_status: 'official' }, { actorKind: 'human', confirmDigest });
  const { current_version: from } = await v.b.read('roses');
  const args = { collection: 'items', id: 'roses', record: { note: 'New words' }, started_from: from };
  await v.b.says('propose_record', args);
  assert.deepEqual([noteOf(v), v.repo.getNode('roses').trust_status], ['New words', 'not checked']);
});

test('a link or a place that was changed since is not put together, but read again', async (t) => {
  const v = await openVault(t);
  await v.a.says('propose_note', { id: 'tulips', topic: 'garden', name: 'Tulips', note: 'May' });
  const link = { id: 'link', from: 'items/roses', to: 'items/tulips', topic: 'garden' };
  await v.a.says('propose_connector', { ...link, label: 'near' });
  const { current_version: from } = await v.b.read('link', 'relations');
  await v.a.says('propose_connector', { ...link, label: 'far', started_from: from });
  const late = await v.b.tool('propose_connector', { ...link, label: 'under', started_from: from });
  assert.match(late.content[0].text, /changed since/);
  assert.equal(v.store.get('research', 'relations', 'link').label, 'far');
});

test('goals and the like, which have a store of their own, are put together as well', async (t) => {
  const v = await openVault(t);
  const goal = (note, more) => ({ collection: 'goals', id: 'g1', record: { title: 'Grow', note, ...more } });
  assert.match(await v.a.says('propose_record', goal(NOTE)), /current_version after this change: g1 1\./);
  assert.match((await v.b.tool('propose_record', goal('Mine'))).content[0].text, /Read it first/);
  const { current_version: from } = await v.b.read('g1', 'goals');
  await v.a.says('propose_record', { ...goal(NOTE.replace('weekly', 'daily')), started_from: from });
  const save = { collection: 'goals', record: { id: 'g1', title: 'Grow', note: NOTE.replace('July', 'June') } };
  assert.equal((await v.b.tool('app_save', save)).isError, true);
  await v.b.says('app_save', { ...save, started_from: from });
  assert.equal(noteOf(v, 'g1'), 'Water daily.\n\nPrune in June.\n\nFeed in spring.');
});

test('no way around it: another id beside the record, an older version, or half of a list', async (t) => {
  const v = await openVault(t);
  const record = { id: 'roses', topic: 'garden', name: 'Roses', note: 'Mine', rev: 99 };
  assert.equal((await v.b.tool('app_save', { id: 'zzz', collection: 'items', record })).isError, true);
  const { current_version: from } = await v.a.read('roses');
  await v.a.says('app_save', { collection: 'items', record: { ...record, note: 'Newer' }, started_from: from });
  const versionId = v.store.list('research', 'journal').find((one) => one.before?.note === NOTE).id;
  assert.match((await v.b.tool('app_restore', { versionId })).content[0].text, /"items\/roses" already. Read it first/);
  assert.match((await v.b.tool('app_restore', { versionId, started_from: from })).content[0].text, /Read it again/);
  assert.equal(noteOf(v), 'Newer');
  const { current_version: now } = await v.b.read('roses');
  // What is said on purpose counts before the version that came along with a copy of the record.
  const copied = { ...record, note: 'Again', rev: 100, current_version: from };
  await v.b.says('app_save', { collection: 'items', record: copied, started_from: now });
  assert.equal(noteOf(v), 'Again');
  assert.equal(v.clashes().length, 0);
  const { current_version: last } = await v.b.read('roses');
  await v.b.says('app_restore', { versionId, started_from: last });
  assert.equal(noteOf(v), NOTE);
  const list = { collection: 'items', records: [{ id: 'new', name: 'New', topic: 'garden' }, record] };
  assert.equal((await v.b.tool('propose_record', list)).isError, true);
  assert.equal(v.repo.getNode('new'), null, 'nothing of the list is saved');
  const patch = { method: 'PATCH', path: '/nodes/roses', body: { expected_rev: 1, patch: { content_json: null } } };
  assert.equal((await v.b.tool('core_request', patch)).structuredContent.ok, false);
  assert.equal(noteOf(v), NOTE);
});

test('a status that someone chose, how a list looks and a formula are kept when they clash', async (t) => {
  const v = await openVault(t);
  const both = async (collection, id, base, one, other) => {
    await v.a.says('propose_record', { collection, id, record: { name: id, ...base } });
    const { current_version: from } = await v.b.read(id, collection);
    const change = (record) => ({ collection, id, record: { name: id, ...record }, started_from: from });
    await v.a.says('propose_record', change(one));
    assert.match(await v.b.says('propose_record', change(other)), /Someone else changed the same words/);
    return v.clashes().filter((clash) => clash.record_id.endsWith(id));
  };
  const colour = (status) => ({ properties: { status } });
  const [status] = await both('items', 'pot', colour('open'), colour('red'), colour('blue'));
  assert.deepEqual([status.stands, status.other], ['red', 'blue']);
  const cost = (text) => ({ properties: { _formulas: { cost: { text } } } });
  const formulas = await both('items', 'sum', cost('=1'), cost('=2'), cost('=3'));
  assert.deepEqual([formulas[0].stands, formulas[0].other], ['=2', '=3']);
});

test('the history has what was saved, and the versions name only what the assistant named', async (t) => {
  const v = await openVault(t);
  const read = await v.a.read('roses');
  const change = (note) => ({ collection: 'items', id: 'roses', record: { note }, started_from: read.current_version });
  await v.a.says('propose_record', change('Walnut'));
  await v.b.says('propose_record', change('Hazel'));
  assert.doesNotMatch(JSON.stringify(v.store.list('research', 'journal')), /Hazel/);
  await v.a.says('propose_record', { collection: 'questions', id: 'taken', record: { name: 'Why?' } });
  const said = await v.b.says('propose_record', { collection: 'items', id: 'taken', record: { name: 'Taken' } });
  assert.match(said, /current_version after this change: taken 1\./);
});

test('a tool that replaces a list leaves what another assistant put there', async (t) => {
  const v = await openVault(t);
  for (const id of ['one', 'two', 'three', 'four'])
    v.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'g' });
  v.repo.createNode({ id: 'bed', role: 'container', kind: 'note', title: 'Bed', topic: 'g' });
  const put = (who, ids, more) =>
    who.says('propose_placements', { parent_id: 'bed', placements: ids.map((id) => ({ child_id: id })), ...more });
  await put(v.a, ['one', 'two']);
  await put(v.b, ['three']);
  await put(v.a, ['one'], { mode: 'replace_ai_only' });
  const inside = v.db.prepare("SELECT child_id FROM placements WHERE parent_id = 'bed' AND deleted_at IS NULL").pluck();
  assert.deepEqual(inside.all().toSorted(), ['one', 'three']);
  // Another job of the same assistant can be going on at the same time. One from days ago is over.
  await put(v.a, ['four'], { change_job: 'Spring' });
  await put(v.a, ['one'], { mode: 'replace_ai_only', change_job: 'Autumn' });
  assert.deepEqual(inside.all().toSorted(), ['four', 'one', 'three']);
  v.db.prepare("UPDATE revisions SET recorded_at = '2026-01-01T00:00:00.000Z' WHERE table_name = 'placements'").run();
  await put(v.a, ['one'], { mode: 'replace_ai_only', change_job: 'Autumn' });
  assert.deepEqual(inside.all().toSorted(), ['one', 'three']);
});

test('a page keeps the blocks of another assistant, and says so', async (t) => {
  const v = await openVault(t);
  await v.a.says('propose_note', { id: 'tulips', topic: 'garden', name: 'Tulips', note: 'Red.' });
  const page = (who, id, more) =>
    who.says('propose_page', {
      id: 'plan',
      topic: 'garden',
      title: 'Plan',
      placements: [{ store: 'items', id }],
      ...more,
    });
  await page(v.a, 'roses');
  const { current_version: from } = await v.b.read('plan', 'pages');
  assert.match(await page(v.b, 'tulips', { started_from: from }), /Left in place: 1 block/);
  const blocks = v.store.list('research', 'placements').filter((one) => JSON.stringify(one).includes('plan'));
  assert.equal(blocks.length, 2);
});

test('a field that is removed for good takes the other version of its value with it', async (t) => {
  const v = await openVault(t);
  const me = { actorKind: 'human', source: 'user' };
  const field = createField(v.research, { name: 'Soil', kind: 'text' }, me);
  const row = v.repo.getNode('roses');
  const give = (who, value) => {
    const patch = { properties_json: { ...JSON.parse(row.properties_json), Soil: value } };
    const body = { expected_rev: row.rev, patch };
    return who.says('core_request', { method: 'PATCH', path: '/nodes/roses', body });
  };
  await give(v.a, 'Walnut');
  await give(v.b, 'Hazel');
  assert.equal(v.clashes().length, 1);
  deleteField(v.research, field.id, me);
  emptyBin(v.research, { asAt: listBin(v.research).as_at, zoneDir: os.tmpdir(), blobsDir: os.tmpdir() });
  assert.equal(v.clashes().length, 0);
});

test('a note that is removed for good leaves nothing of a clash', async (t) => {
  const v = await openVault(t);
  const read = await v.a.read('roses');
  await v.a.says('propose_note', { ...read, note: 'Walnut' });
  await v.b.says('propose_note', { ...read, note: 'Hazel' });
  assert.equal(v.clashes().length, 1);
  v.research.writeImmediate((db) => purgeNodes(db, ['roses'], () => {}));
  assert.doesNotMatch(JSON.stringify(v.db.prepare('SELECT * FROM revisions').all()), /Walnut|Hazel/);
});
