// Requirements: privacy_tiers
// A record that says it is private is refused in the research notes, whichever way it comes in.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBackupImport } from '../src/backup-import.mjs';
import { updateViewOverride } from '../src/core-repo-crud.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';

const MARK = { privacy_tier: 'tier1_private' };
const REFUSED = /marked private, so it can’t go in the research notes/;
const NODE = { role: 'element', kind: 'items', title: 'Plan', topic: 'garden' };

test('research takes no record that is marked private, wherever the mark is', async (t) => {
  const v = openVault(t);
  const add = (id, more) => user(() => v.repo.createNode({ ...NODE, id, ...more }, ME));
  const marked = [
    MARK,
    { content_json: { text: 'x', ...MARK } },
    { content_json: { text: 'x', privacy_tier: ' Private ' } },
    { content_json: { properties: MARK } },
    { content_json: { parts: [{ text: 'x', ...MARK }] } },
    { properties_json: MARK },
    { content_json: '{"text":"x","privacy\\u005ftier":"private"}' },
    { properties_json: '{"privacy_tie\\u0072":"\\u0070rivate"}' },
  ];
  for (const [i, more] of marked.entries()) {
    assert.throws(() => add(`n${i}`, more), REFUSED, JSON.stringify(more));
    assert.equal(v.repo.getNode(`n${i}`), null);
  }
  add('open', { content_json: { text: 'x', privacy_tier: 'tier2_research' } });
  const change = (id, patch) => user(() => v.repo.updateNode(id, v.repo.getNode(id).rev, patch, ME));
  assert.throws(() => change('open', { content_json: { text: 'x', ...MARK } }), REFUSED);
  assert.throws(() => change('open', { properties_json: MARK }), REFUSED);
  // One that an older app let in can still be changed, and lose its mark. Then the mark can't come back.
  v.db.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(JSON.stringify({ text: 'x', ...MARK }), 'open');
  change('open', { content_json: { text: 'y', ...MARK } });
  change('open', { content_json: { text: 'y' } });
  assert.throws(() => change('open', { content_json: { text: 'y', ...MARK } }), REFUSED);
});

test('research takes no link or place that is marked private', async (t) => {
  const v = openVault(t);
  v.add('beds');
  v.add('roses');
  const marked = { properties_json: { more: MARK } };
  const link = { from_id: 'beds', to_id: 'roses', kind: 'relates' };
  const place = { parent_id: 'beds', child_id: 'roses' };
  for (const more of [marked, MARK]) {
    assert.throws(() => user(() => v.repo.createEdge({ ...link, ...more }, ME)), REFUSED);
    assert.throws(() => user(() => v.repo.createPlacement({ ...place, ...more }, ME)), REFUSED);
  }
  const made = {
    edges: user(() => v.repo.createEdge({ ...link, id: 'link' }, ME)),
    placements: user(() => v.repo.createPlacement({ ...place, id: 'place' }, ME)),
  };
  for (const [table, { id, rev }] of Object.entries(made)) {
    const out = await v.ask('PATCH', `/${table}/${id}`, { expected_rev: rev, patch: marked });
    assert.match(JSON.stringify(out), REFUSED, table);
  }
});

test('a copy that is loaded leaves out what is marked private, and says why', (t) => {
  const v = openVault(t);
  const store = new SqliteVaultStore(v.vaultRoot, { coordinator: v.coordinator, autoLockMs: 0 });
  const item = (id, more) => ({ id, topic: 'garden', name: id, note: 'x', trust_status: 'not checked', ...more });
  const items = [
    item('open'),
    item('top', MARK),
    item('props', { properties: MARK }),
    item('control', { control: MARK }),
  ];
  const out = applyBackupImport(store, { format: 'thoughtknot-backup', collections: { items } }, { zone: 'research' });
  const names = store.list('research', 'items').map((one) => one.id);
  assert.deepEqual(names, ['open']);
  assert.deepEqual(out.skipped.map((one) => one.id).sort(), ['control', 'props', 'top']);
  assert.match(out.skipped.find((one) => one.id === 'props').reason, REFUSED);
});

test('an assistant that changes something without naming a topic leaves it in its own', async (t) => {
  const v = openVault(t);
  const topicOf = (id) => v.db.db.prepare('SELECT topic FROM nodes WHERE id = ?').pluck().get(id);
  const tools = {
    thoughtknot_propose_container: { id: 'beds', title: 'Beds' },
    thoughtknot_propose_note: { id: 'roses', name: 'Roses', note: 'Red' },
  };
  for (const [tool, args] of Object.entries(tools)) {
    const id = args.id;
    assert.ok(!(await v.tool(tool, { ...args, topic: 'garden' })).isError);
    const { rev } = v.repo.getNode(id);
    assert.ok(!(await v.tool(tool, { ...args, note: 'By the wall', started_from: rev })).isError);
    assert.equal(topicOf(id), 'garden', tool);
    assert.ok(v.repo.getNode(id).rev > rev, tool);
    await v.tool(tool, { ...args, topic: 'house', started_from: v.repo.getNode(id).rev });
    assert.equal(topicOf(id), 'house', `${tool} moves it when asked to`);
    await v.tool(tool, { ...args, id: `new-${id}` });
    assert.equal(topicOf(`new-${id}`), 'workspace-main');
  }
  const link = { id: 'link', from: 'beds', to: 'roses' };
  await v.tool('thoughtknot_propose_connector', { ...link, topic: 'garden' });
  const edge = () => v.db.db.prepare('SELECT * FROM edges WHERE deleted_at IS NULL').get();
  const { rev } = edge();
  const out = await v.tool('thoughtknot_propose_connector', { ...link, label: 'holds', started_from: rev });
  assert.ok(!out.isError, JSON.stringify(out));
  const { topic, label } = JSON.parse(edge().properties_json);
  assert.deepEqual([topic, label], ['garden', 'holds']);
});

test('research takes no saved view that is marked private', async (t) => {
  const v = openVault(t);
  v.add('beds');
  const view = { target_container_id: 'beds' };
  const marked = { v: 1, more: MARK };
  const make = (more) => user(() => v.repo.createViewOverride({ ...view, ...more }, ME));
  assert.throws(() => make({ deltas_json: marked }), REFUSED);
  const { id, rev } = make({ id: 'open', deltas_json: { v: 1 } });
  assert.throws(() => user(() => updateViewOverride(v.db, id, rev, { deltas_json: marked }, ME)), REFUSED);
});
