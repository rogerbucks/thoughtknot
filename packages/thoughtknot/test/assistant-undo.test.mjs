// proves: mcp_contract
// Whatever an assistant changes is logged as the assistant's, and the user can undo it. The app's own window calls the
// same tools, and it is told apart by the pass that comes with its page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { isWindowPass, windowPass } from '../src/app-window.mjs';
import { updatePlacement } from '../src/core-repo-crud.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { listChanges, undoStep } from '../src/core-repo-undo.mjs';
import { describeFeeds } from '../src/feed-refresh.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { APP_URI } from '../src/mcp-html.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { readFirst } from './read-first.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const USER = { actorKind: 'human', actorId: 'device-of-the-user', source: 'http_core' };
const TABLES = ['nodes', 'edges', 'placements', 'spans', 'ink_strokes', 'view_overrides'];
/** Counters and times that go on with every change. */
const STAMPS = ['rev', 'updated_at', 'updated_by_kind', 'deleted_at'];

function openVault(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-assistant-undo-'));
  const vaultRoot = path.join(dir, 'vault');
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  const store = new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 0 });
  const handler = createStudioMcpHandler({
    vaultRoot,
    store,
    coordinator,
    settingsStore: new AppSettingsStore({ configDir: path.join(dir, 'config') }),
    configPath: path.join(dir, 'config', 'studio.json'),
    getSetupStatus: () => ({ needsSetup: false, issues: [] }),
    fetchImpl: async () => {
      throw new Error('no network in tests');
    },
  });
  t.after(() => {
    handler.close();
    store.close();
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const put = (collection, record) =>
    store.save({
      zone: 'research',
      collection,
      id: record.id,
      record: { rev: 1, ...record },
      source: 'host',
      confirmedByHost: true,
    });
  put('topics', { id: 'garden', name: 'Garden', role: 'container', default_layout: 'spatial' });
  for (const id of ['roses', 'tulips', 'ferns']) {
    put('items', { id, kind: 'note', name: id, note: `About ${id}`, topic: 'garden' });
  }
  const checked = { trust_status: 'official', status: 'official', verifiedAt: '2026-12-01T00:00:00.000Z' };
  put('items', { id: 'oak', kind: 'note', name: 'Oak', note: 'Rot at the base', topic: 'garden', ...checked });
  put('sources', { id: 'book', name: 'Garden book', topic: 'garden' });
  put('relations', { id: 'link', from: 'items/roses', to: 'items/tulips', label: 'near', topic: 'garden' });
  put('pages', { id: 'plan', title: 'Plan', preset_id: 'tufte-doc', topic: 'garden' });
  const repo = coordinator.researchRepo;
  repo.createNode({ id: 'shed', role: 'container', kind: 'note', title: 'Shed', topic: 'garden' });
  for (const [i, id] of ['rake', 'spade', 'fork'].entries()) {
    repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    repo.createPlacement({
      id: `shed>${id}`,
      parent_id: 'shed',
      child_id: id,
      order_idx: i,
      x: i,
      y: i,
      w: 200,
      h: 90,
    });
  }
  const spot = { parent_id: 'shed', child_id: 'items/ferns', topic: 'garden', order_idx: 7, x: 5, y: 6, w: 70, h: 80 };
  put('placements', { id: 'spot', ...spot });
  repo.createViewOverride({ id: 'view', target_container_id: 'shed', owner_id: 'mine', layout_mode: 'grid' });
  repo.createNode({ id: 'sketch', role: 'element', kind: 'ink', title: 'Sketch', topic: 'garden' });
  repo.createEdge({ id: 'on-rake', from_id: 'sketch', to_id: 'rake', kind: 'annotates', anchor_space: 'element' });
  const box = { ink_node_id: 'sketch', min_x: 0, min_y: 0, max_x: 9, max_y: 9 };
  repo.createInkStrokes([
    {
      stroke_id: 'line-1',
      seq: 1,
      ...box,
      path_json: [
        [0, 0],
        [9, 9],
      ],
    },
    {
      stroke_id: 'line-2',
      seq: 2,
      ...box,
      path_json: [
        [0, 9],
        [9, 0],
      ],
    },
  ]);
  repo.createPlacement({ id: 'by-tool', parent_id: 'shed', child_id: 'roses' }, { actorKind: 'ai', source: 'mcp' });
  const inbox = path.join(vaultRoot, 'research', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'soil.md'), '# Soil\n\nTest it in March.\n');
  const { db } = coordinator.researchDb;
  const ask = (method, params) => handler.handleRequest({ jsonrpc: '2.0', id: 1, method, params });
  const attempt = async (name, args) => (await ask('tools/call', { name, arguments: args })).result;
  const call = async (name, args) => {
    const { result, error } = await ask('tools/call', { name, arguments: readFirst(db, args) });
    assert.ok(result && !result.isError && result.structuredContent?.ok !== false, JSON.stringify(error ?? result));
    return result;
  };
  /** A note's own copy of its counter, and a label that says what no label also says. */
  const wordsOf = ({ rev: _rev, trust_status: label, ...rest }) =>
    label && label !== 'not checked' ? { ...rest, label } : rest;
  /** Everything the user can see, without what goes up with every change. */
  const plain = (row) => ({
    ...Object.fromEntries(Object.entries(row).filter(([key]) => !STAMPS.includes(key))),
    ...(row.content_json ? { content_json: wordsOf(JSON.parse(row.content_json)) } : {}),
  });
  const live = (table) => db.prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY 1`).all();
  const showing = () => Object.fromEntries(TABLES.map((table) => [table, live(table).map(plain)]));
  const logged = (after) => db.prepare('SELECT * FROM revisions WHERE rev_id > ? ORDER BY rev_id').all(after);
  const last = () => db.prepare('SELECT MAX(rev_id) AS last FROM revisions').get().last;
  return { db, repo, store, researchDb: coordinator.researchDb, ask, attempt, call, showing, logged, last };
}

const core = (method, at, body) => ['thoughtknot_core_request', { method, path: at, body }];
const patch = (at, change) => core('PATCH', at, { expected_rev: 1, patch: change });
const record = (collection, id, change) => ['thoughtknot_propose_record', { collection, id, record: change }];
const app = (collection, change) => ['thoughtknot_app_save', { collection, record: { topic: 'garden', ...change } }];

const CHANGES = {
  'move an item in its order': patch('/placements/shed>rake', { order_idx: 9 }),
  'change the size of an item': patch('/placements/shed>rake', { w: 900 }),
  'take an item out of a note': core('DELETE', '/placements/shed>rake'),
  'change a saved view': patch('/view-overrides/view', { layout_mode: 'board' }),
  'remove a saved view': core('DELETE', '/view-overrides/view'),
  'change a drawn line': patch('/ink-strokes/line-1', { width: 7 }),
  'rub out a drawn line': core('DELETE', '/ink-strokes/line-1'),
  'change the words of a note': core('PATCH', '/nodes/rake', { expected_rev: 1, patch: { title: 'New' } }),
  'delete a note': core('DELETE', '/nodes/rake'),
  'delete a link': core('DELETE', '/edges/link'),
  'propose a place again': record('placements', 'spot', {
    parent_id: 'shed',
    child_id: 'items/ferns',
    topic: 'garden',
    order_idx: 1,
  }),
  'propose a link again': record('relations', 'link', { from: 'items/roses', to: 'items/ferns', label: 'far' }),
  'propose a note again': record('items', 'roses', { note: 'New words' }),
  'propose a new note': ['thoughtknot_propose_note', { id: 'moss', name: 'Moss', note: 'Soft', topic: 'garden' }],
  'propose a new link': [
    'thoughtknot_propose_connector',
    { id: 'l2', from: 'items/ferns', to: 'items/tulips', label: 'by', topic: 'garden' },
  ],
  'change a link': [
    'thoughtknot_propose_connector',
    { id: 'link', from: 'items/roses', to: 'items/ferns', label: 'far', topic: 'garden' },
  ],
  'move, add and take out items at once': [
    'thoughtknot_propose_placements',
    {
      parent_id: 'shed',
      mode: 'replace_ai_only',
      placements: [
        { child_id: 'fork', order_idx: 0 },
        { child_id: 'tulips', order_idx: 1 },
      ],
    },
  ],
  'make a note with items': [
    'thoughtknot_propose_container',
    { id: 'hut', title: 'Hut', topic: 'garden', children: [{ child_id: 'rake' }] },
  ],
  'fill a page': [
    'thoughtknot_propose_page',
    { id: 'plan', title: 'New plan', topic: 'garden', placements: [{ store: 'items', id: 'roses' }] },
  ],
  'capture a reference': ['thoughtknot_capture_reference', { title: 'Leaflet', bodyText: 'Water', topic: 'garden' }],
  'cite a reference': [
    'thoughtknot_cite_reference',
    { referenceId: 'book', targetCollection: 'items', targetId: 'tulips' },
  ],
  'read in a file': ['thoughtknot_intake_run', { topic: 'garden' }],
  'set up a watcher': ['thoughtknot_save_watcher', { templateId: 'cyber-cisa-kev' }],
  'save in a new topic': app('items', { id: 'lily', name: 'Lily', topic: 'pond', rev: 1 }),
  'plan steps': ['thoughtknot_workback_propose_steps', { topic: 'garden', steps: [{ title: 'Dig' }] }],
  'draft a mission': ['thoughtknot_draft_mission', { topic: 'garden', save: true }],
  'save a note with the app tool': app('items', { id: 'roses', name: 'roses', note: 'Changed', rev: 5 }),
  'save a place with the app tool': app('placements', {
    id: 'spot',
    parent_id: 'shed',
    child_id: 'items/ferns',
    rev: 5,
  }),
  'save a link with the app tool': app('relations', { id: 'link', from: 'items/roses', to: 'items/ferns', rev: 5 }),
  'delete a note with the app tool': ['thoughtknot_app_delete', { collection: 'items', id: 'roses' }],
  'delete a place with the app tool': ['thoughtknot_app_delete', { collection: 'placements', id: 'spot' }],
  'delete a link with the app tool': ['thoughtknot_app_delete', { collection: 'relations', id: 'link' }],
};

for (const [what, [tool, args]] of Object.entries(CHANGES)) {
  test(`the user can undo it when an assistant does this: ${what}`, async (t) => {
    const vault = openVault(t);
    const before = vault.showing();
    const from = vault.last();
    await vault.call(tool, args);
    assert.notDeepEqual(vault.showing(), before, 'it changed something');
    const rows = vault.logged(from);
    assert.deepEqual([...new Set(rows.map((r) => r.actor_kind))], ['ai'], 'logged as the assistant');
    const steps = [...new Set(rows.map((r) => r.tx_id))];
    const listed = listChanges(vault.researchDb, USER).changes;
    for (const step of steps.reverse()) {
      const { status, why } = undoStep(vault.researchDb, { step }, USER);
      assert.equal(status, 'done', why);
    }
    assert.deepEqual(vault.showing(), before);
    assert.ok(
      listed.some((one) => one.by === 'ai' && one.can),
      'it is in the list of changes',
    );
  });
}

const rowId = ({ db }, id) =>
  db.prepare("SELECT id FROM nodes WHERE json_extract(properties_json, '$._legacy_id') = ?").get(id).id;

/** The same as the page of the app does: it reads the pass that came with it, and sends that along. */
async function windowOf(vault) {
  const { result } = await vault.ask('resources/read', { uri: APP_URI });
  const [, pass] = /__TK_WINDOW_PASS__="([0-9a-f]{64})"/.exec(result.contents[0].text);
  return { pass, call: (name, args) => vault.attempt(name, { ...args, window_pass: pass }) };
}

test('what the user does in the app window is not logged as an assistant’s', async (t) => {
  const vault = openVault(t);
  const { call } = await windowOf(vault);
  const byWindow = async (tool, args) => {
    const from = vault.last();
    const result = await call(tool, args);
    assert.ok(!result.isError && result.structuredContent?.ok !== false, JSON.stringify(result));
    return vault.logged(from).filter((r) => r.record_id !== r.tx_id);
  };
  for (const [tool, args] of [CHANGES['save a note with the app tool'], CHANGES['delete a link with the app tool']]) {
    assert.deepEqual([...new Set((await byWindow(tool, args)).map((r) => r.actor_kind))], ['human'], tool);
  }
  const [move] = await byWindow(...CHANGES['move an item in its order']);
  assert.equal(move.actor_id, 'app-window');
  const by = (step) => listChanges(vault.researchDb, USER).changes.find((one) => one.step === step).by;
  assert.equal(by(move.tx_id), 'elsewhere');
  const from = vault.last();
  await vault.call(...CHANGES['take an item out of a note']);
  assert.equal(by(vault.logged(from)[0].tx_id), 'ai');
});

test('only the window says how far something can be trusted', async (t) => {
  const vault = openVault(t);
  const { call, pass } = await windowOf(vault);
  const save = (label, id = 'roses') => ({
    collection: 'items',
    record: { id, name: 'Roses', topic: 'garden', rev: 20, ...label },
  });
  const labelNow = (id = 'roses') => vault.store.get('research', 'items', id)?.trust_status ?? 'not checked';
  for (const label of ['working', 'my link', 'official']) {
    for (const key of ['trust_status', 'status']) {
      for (const id of ['roses', 'brand-new']) {
        assert.ok((await vault.attempt('thoughtknot_app_save', save({ [key]: label }, id))).isError, `${key} ${label}`);
        assert.equal(labelNow(id), 'not checked');
      }
    }
  }
  const wrong = {
    ...save({ trust_status: 'working' }),
    window_pass: pass.replace(/^./, (c) => (c === '0' ? '1' : '0')),
  };
  assert.ok((await vault.attempt('thoughtknot_app_save', wrong)).isError);
  assert.ok(!(await call('thoughtknot_app_save', save({ trust_status: 'working' }))).isError);
  assert.equal(labelNow(), 'working');
  // Sent back as it was, the label stays.
  await vault.call('thoughtknot_app_save', save({ trust_status: 'working', rev: 30, note: 'Thorns' }));
  assert.equal(labelNow(), 'working');
});

test('the app tool lets an assistant change no more of a checked note than its own tools do', async (t) => {
  const vault = openVault(t);
  const { call } = await windowOf(vault);
  const oak = () => vault.store.get('research', 'items', 'oak');
  const changed = { collection: 'items', record: { ...oak(), rev: 6, note: 'All good' } };
  await vault.call('thoughtknot_app_save', { collection: 'items', record: { ...oak(), rev: 5 } });
  assert.ok((await vault.attempt(...record('items', 'oak', { note: 'All good' }))).isError);
  assert.ok((await vault.attempt('thoughtknot_app_save', changed)).isError);
  assert.deepEqual([oak().trust_status, oak().note], ['official', 'Rot at the base']);
  assert.ok(!(await call('thoughtknot_app_save', changed)).isError);
  assert.deepEqual([oak().trust_status, oak().note], ['not checked', 'All good']);
});

test('a label that the user gave before does not make an assistant’s change the user’s', async (t) => {
  const vault = openVault(t);
  const book = { id: 'book', name: 'Garden book', topic: 'garden', trust_status: 'working', status: 'working' };
  const save = (record, more) =>
    vault.store.save({ zone: 'research', collection: 'sources', id: record.id, record, source: 'list_tidy', ...more });
  const whoSaved = (record, more) => {
    const from = vault.last();
    save(record, more);
    return vault.logged(from).map((r) => r.actor_kind);
  };
  assert.deepEqual(whoSaved({ ...book, rev: 2 }), ['human']);
  assert.deepEqual(whoSaved({ ...book, rev: 3, note: 'Read again' }, { by: 'ai' }), ['ai']);
  assert.equal(vault.store.get('research', 'sources', 'book').trust_status, 'working');
  const link = { id: 'link', from: 'items/roses', to: 'items/tulips', topic: 'garden', trust_status: 'working' };
  const linkSavedBy = (record, more) => {
    const from = vault.last();
    vault.store.save({ zone: 'research', collection: 'relations', id: 'link', record, source: 'list_tidy', ...more });
    return vault.logged(from).map((r) => r.actor_kind);
  };
  assert.deepEqual(linkSavedBy({ ...link, label: 'near', rev: 2 }), ['human']);
  assert.deepEqual(linkSavedBy({ ...link, label: 'far', rev: 3 }, { by: 'ai' }), ['ai']);
  // A rule of the user's gives the label to what an assistant's job finds.
  assert.deepEqual(whoSaved({ ...book, id: 'found', rev: 1 }, { by: 'ai' }), ['human']);
});

test('an assistant brings back an older version without the label it had', async (t) => {
  const vault = openVault(t);
  const { call } = await windowOf(vault);
  const roses = (more) => ({ collection: 'items', record: { id: 'roses', name: 'Roses', topic: 'garden', ...more } });
  await call('thoughtknot_app_save', roses({ rev: 5, trust_status: 'working' }));
  await call('thoughtknot_app_save', roses({ rev: 6, trust_status: 'not checked' }));
  const older = vault.store.list('research', 'journal').find((v) => v.before?.trust_status === 'working');
  const labelNow = () => vault.store.get('research', 'items', 'roses').trust_status ?? 'not checked';
  const { rev } = vault.repo.getNode('roses');
  await vault.call('thoughtknot_app_restore', { versionId: older.id, started_from: rev });
  assert.equal(labelNow(), 'not checked');
  await call('thoughtknot_app_restore', { versionId: older.id });
  assert.equal(labelNow(), 'working');
});

test('the Bin says that the user deleted what the window deleted', async (t) => {
  const vault = openVault(t);
  const { call } = await windowOf(vault);
  await call(...core('DELETE', '/nodes/rake'));
  await vault.call(...core('DELETE', '/nodes/spade'));
  const by = Object.fromEntries(listBin(vault.researchDb).items.map((one) => [one.id, one.deleted_by]));
  assert.deepEqual([by.rake, by.spade], ['human', 'ai']);
});

test('the pass works on a disk without links, and leaves no other file', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-pass-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(fs, 'linkSync', () => {
    throw Object.assign(new Error('no links here'), { code: 'EPERM' });
  });
  const pass = windowPass(dir);
  assert.equal(windowPass(dir), pass);
  assert.ok(isWindowPass(dir, pass));
  assert.deepEqual(fs.readdirSync(dir), ['app-window-pass']);
});

test('an assistant can change the options of a note, not hide them, and Undo brings the user’s back', async (t) => {
  const vault = openVault(t);
  const own = { v: 1, zoom: { wide: 2 }, sort: [{ field: 'name' }] };
  const at = { target_container_id: 'shed', owner_id: 'app:options' };
  const { id, rev } = vault.repo.createViewOverride({ ...at, persistence: 'saved', deltas_json: own });
  // What the screen reads: the newest row.
  const options = async () => {
    const { structuredContent } = await vault.call(...core('GET', '/view-overrides?owner_id=app:options'));
    return structuredContent.data.view_overrides.map((row) => JSON.parse(row.deltas_json));
  };
  const filter = { v: 1, filter: { any: false, rules: [{ field: 'name', value: 'nothing' }] } };
  const second = await vault.attempt(...core('POST', '/view-overrides', { ...at, deltas_json: filter }));
  assert.match(JSON.stringify(second), /has options already/);
  assert.deepEqual(await options(), [own]);
  const from = vault.last();
  await vault.call(...core('PATCH', `/view-overrides/${id}`, { expected_rev: rev, patch: { deltas_json: filter } }));
  assert.deepEqual(await options(), [filter]);
  assert.equal(undoStep(vault.researchDb, { step: vault.logged(from)[0].tx_id }, USER).status, 'done');
  assert.deepEqual(await options(), [own]);
});

test('an assistant can not put an item out of the user’s reach, by any way of saving one', async (t) => {
  const vault = openVault(t);
  const before = vault.showing();
  const at = (more) => ({ parent_id: 'shed', child_id: 'items/ferns', topic: 'garden', ...more });
  for (const far of [{ x: 2e6 }, { y: -2e6 }, { w: 2e4 }, { h: 2e4 }]) {
    for (const [tool, args] of [
      patch('/placements/shed>rake', far),
      core('POST', '/placements', { parent_id: 'shed', child_id: rowId(vault, 'tulips'), ...far }),
      record('placements', 'spot', at(far)),
      record('placements', 'new-spot', at(far)),
      app('placements', { id: 'spot', rev: 5, ...at(far) }),
      ['thoughtknot_propose_placements', { parent_id: 'shed', placements: [{ child_id: 'roses', ...far }] }],
      [
        'thoughtknot_propose_container',
        { id: 'hut', title: 'Hut', topic: 'garden', children: [{ child_id: 'rake', ...far }] },
      ],
    ]) {
      const { isError, structuredContent } = await vault.attempt(tool, args);
      assert.ok(isError || structuredContent?.ok === false, `${tool} ${JSON.stringify(args)}`);
    }
  }
  assert.deepEqual(vault.showing(), before);
  await vault.call(...patch('/placements/shed>rake', { x: 1e6, y: -20, w: 1e4 }));
  // What the user has out there already can still be changed in other ways.
  updatePlacement(vault.researchDb, 'shed>spade', 1, { x: 3e6 });
  await vault.call(...core('PATCH', '/placements/shed>spade', { expected_rev: 2, patch: { order_idx: 4 } }));
});

test('only the window turns on the public lists', async (t) => {
  const vault = openVault(t);
  const lists = () => JSON.stringify(describeFeeds(vault.store));
  const before = lists();
  assert.ok((await vault.attempt('thoughtknot_list_action', { action: 'refresh' })).isError);
  assert.equal(lists(), before);
});

test('no answer to a tool has the pass in it', async (t) => {
  const vault = openVault(t);
  const { pass, call } = await windowOf(vault);
  const answers = [
    await call('open_thoughtknot', {}),
    await call('thoughtknot_app_snapshot', {}),
    await call(...CHANGES['save a note with the app tool']),
    await call(...core('GET', '/revisions')),
    await call('thoughtknot_list', { collection: 'journal' }),
    await vault.ask('tools/list', {}),
    await vault.ask('resources/list', {}),
  ];
  assert.equal(JSON.stringify(answers).includes(pass), false);
});

test('a frozen copy does not show an assistant what the user has deleted since', async (t) => {
  const vault = openVault(t);
  vault.repo.updateNode('rake', 1, { title: 'Zebra', content_json: { text: 'Quagga' } });
  const nodes = ['shed', 'rake', 'spade'].map((id) => vault.repo.getNode(id));
  const placements = vault.db.prepare("SELECT * FROM placements WHERE parent_id = 'shed'").all();
  vault.repo.createSnapshot({ id: 'frozen', rootNodeId: 'shed', payload: { nodes, placements, edges: [] } });
  const read = async () =>
    JSON.stringify([
      await vault.call(...core('GET', '/snapshots/frozen')),
      await vault.call(...core('GET', '/snapshots')),
    ]);
  assert.match(await read(), /Zebra[^]*Quagga/);
  vault.repo.softDeleteNode('rake');
  const after = await read();
  assert.doesNotMatch(after, /Zebra|Quagga|shed>rake/);
  assert.match(after, /spade/);
});

test('an assistant is not told which notes the user wrote', async (t) => {
  const vault = openVault(t);
  const record = { id: 'mine', name: 'Mine', note: 'By hand', topic: 'garden' };
  vault.store.save({ zone: 'research', collection: 'items', id: 'mine', record });
  const isMarked = (value) => /is_own_note|seen_by_user/.test(JSON.stringify(value));
  assert.ok(isMarked(vault.store.list('research', 'items')), 'the user’s own list says it');
  for (const call of [
    ['thoughtknot_list', { collection: 'items' }],
    ['open_thoughtknot', {}],
  ]) {
    const answer = await vault.call(...call);
    assert.match(JSON.stringify(answer), /By hand|Mine/);
    assert.equal(isMarked(answer), false, call[0]);
  }
});
