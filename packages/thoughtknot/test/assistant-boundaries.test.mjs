// proves: mcp_contract
// What an AI assistant can never do: learn anything about the private vault, or act as the user.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { COVERS } from '../src/mcp-handlers.mjs';
import { addComment } from '../src/core-repo-comments.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { TYPES_BY_JOB, jobOfType } from '../src/ai-tool-jobs.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { windowPass } from '../src/app-window.mjs';
import { setFieldValues } from '../src/core-repo-field-values.mjs';
import { HIDDEN } from '../src/embed-privacy.mjs';
import { createField, deleteField, listFields } from '../src/core-repo-fields.mjs';
import { computeConfirmDigest } from '../src/core-repo-helpers.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { createStudioServer } from '../src/server.mjs';
import { VaultStore } from '../src/vault-store.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { createWatcherFromTemplate } from '../src/watcher-config.mjs';
import { runWatcher, saveWatcher } from '../src/watcher-engine.mjs';
import { writeEmbed } from '../web/note-embed-line.js';
import { dumpVault, fillVault } from './full-vault-fixture.mjs';
import { readFirst } from './read-first.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const KEY = 'c3'.repeat(32);
const PASSPHRASE = crypto.randomBytes(12).toString('hex');
const PRIVATE_WORD = 'zanzibar';
const OFFICIAL = { trust_status: 'official', status: 'official', verifiedAt: '2026-12-01T00:00:00.000Z' };

function makeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-assistant-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const put = (store, zone, collection, record) =>
  store.save({
    zone,
    collection,
    id: record.id,
    record: { rev: 1, ...(collection === 'topics' ? {} : { topic: 'garden' }), ...record },
    source: 'host',
    confirmedByHost: true,
  });

function fillResearch(store) {
  put(store, 'research', 'topics', { id: 'garden', name: 'Garden', role: 'container', default_layout: 'spatial' });
  put(store, 'research', 'items', { id: 'roses', kind: 'note', name: 'Roses', note: 'Prune in July', ...OFFICIAL });
  put(store, 'research', 'items', { id: 'tulips', kind: 'note', name: 'Tulips', note: 'Plant in May' });
  put(store, 'research', 'sources', { id: 'book', name: 'Garden book', ...OFFICIAL });
  put(store, 'research', 'relations', {
    id: 'link',
    from: 'items/roses',
    to: 'items/tulips',
    label: 'near',
    ...OFFICIAL,
  });
  put(store, 'research', 'pages', { id: 'plan', title: 'Plan', preset_id: 'tufte-doc', ...OFFICIAL });
  put(store, 'research', 'sections', { id: 'beds', name: 'Beds', role: 'container', ...OFFICIAL });
  put(store, 'research', 'questions', { id: 'why', name: 'Why roses?', ...OFFICIAL });
  put(store, 'research', 'goals', { id: 'grow', title: 'Grow roses', ...OFFICIAL });
}

/** Private notes that share ids and names with research ones, and some that exist only there. */
function fillPrivate(store, coordinator) {
  put(store, 'private', 'topics', { id: 'garden', name: `Garden ${PRIVATE_WORD}` });
  put(store, 'private', 'topics', { id: PRIVATE_WORD, name: PRIVATE_WORD });
  for (const id of ['roses', 'tulips', 'only-private', 'new-note']) {
    put(store, 'private', 'items', {
      id,
      kind: 'note',
      name: `Roses ${PRIVATE_WORD}`,
      note: `Prune ${PRIVATE_WORD}`,
      ...OFFICIAL,
    });
  }
  put(store, 'private', 'sources', { id: 'book', name: `Garden book ${PRIVATE_WORD}` });
  put(store, 'private', 'pages', { id: 'plan', title: PRIVATE_WORD, preset_id: 'tufte-doc' });
  put(store, 'private', 'relations', {
    id: 'link',
    from: 'items/roses',
    to: 'items/only-private',
    label: PRIVATE_WORD,
  });
  put(store, 'private', 'journal', {
    id: 'ver-private',
    collection: 'items',
    recordId: 'roses',
    before: { id: 'roses' },
  });
  fillVault(coordinator.privateDb.db, 'tier1_private');
}

/** The same arrangement the local server uses: one store that can reach both vaults, private one unlocked. */
function openApp(t, { fill = () => {} } = {}) {
  const dir = makeDir(t);
  const vaultRoot = path.join(dir, 'vault');
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'server', keyHex: KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 0 });
  store.keyRing.init(PASSPHRASE);
  coordinator.openPrivate(store.keyRing);
  fillResearch(store);
  fill(store, coordinator);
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
    store.close?.();
    coordinator.close();
  });
  const ask = (method, params, options) => handler.handleRequest({ jsonrpc: '2.0', id: 1, method, params }, options);
  const call = (name, args = {}, options = undefined) => ask('tools/call', { name, arguments: args }, options);
  /** A change by an assistant that has just read what it changes. */
  const change = (name, args) => call(name, readFirst(coordinator.researchDb.db, args));
  return { dir, store, coordinator, ask, call, change, research: () => dumpVault(coordinator.researchDb.db) };
}

/**
 * Calls for every tool, good and bad. The ids that exist only in the private vault are asked for by name.
 * A tool missing from this list fails the test, so a new tool needs its own calls here.
 */
const CALLS = {
  thoughtknot_app_language: [{}, { ai: { on: true } }, { region: { language: PRIVATE_WORD } }],
  open_thoughtknot: [{}, { topic: 'garden' }, { topic: PRIVATE_WORD }],
  thoughtknot_search: [{ query: 'roses' }, { query: PRIVATE_WORD }, { query: 'prune', collection: 'items' }, {}],
  thoughtknot_list: [
    { collection: 'items' },
    { collection: 'topics' },
    { collection: 'journal' },
    { collection: 'items', topic: PRIVATE_WORD },
    { collection: 'nothing' },
  ],
  thoughtknot_get: [
    { collection: 'items', id: 'roses' },
    { collection: 'items', id: 'only-private' },
    { collection: 'items', id: 'nowhere' },
    { collection: 'items', id: '../private/roses' },
    { collection: 'items', id: 'roses', zone: 'private' },
  ],
  thoughtknot_propose_note: [
    { id: 'new-note', name: 'New', note: 'Hello', topic: 'garden' },
    { id: 'child', name: 'Child', parent_id: 'only-private' },
    { name: 'Bad', id: '../x' },
    { name: 'New topic', id: 'new-2', topic: 'pond' },
  ],
  thoughtknot_propose_connector: [
    { id: 'new-link', from: 'items/roses', to: 'items/only-private', label: 'near', topic: 'garden' },
    { id: 'bad-link', from: '', to: '', label: '' },
  ],
  thoughtknot_intake_run: [{}, { collection: 'nothing' }],
  thoughtknot_capture_reference: [{ title: 'Leaflet', bodyText: 'Water weekly', topic: 'garden' }, {}],
  thoughtknot_cite_reference: [
    { referenceId: 'book', targetCollection: 'items', targetId: 'tulips' },
    { referenceId: 'book', targetCollection: 'items', targetId: 'only-private' },
  ],
  thoughtknot_app_snapshot: [{}, { topic: PRIVATE_WORD }],
  thoughtknot_app_save: [
    { collection: 'items', record: { id: 'from-app', topic: 'garden', name: 'From app', rev: 1 } },
    { collection: 'items', record: { id: 'c2', topic: 'garden', name: 'Child', rev: 1, parent_id: 'only-private' } },
    { collection: 'items', record: {} },
  ],
  thoughtknot_compose_page: [{ pageId: 'plan' }, { pageId: 'nowhere' }],
  thoughtknot_draft_mission: [{ topic: 'garden' }, { topic: 'garden', save: true }, { topic: PRIVATE_WORD }],
  thoughtknot_backup_status: [{}],
  thoughtknot_backup_now: [{}],
  thoughtknot_app_restore: [{ versionId: 'ver-private' }, { versionId: 'nowhere' }],
  thoughtknot_app_delete: [
    { collection: 'items', id: 'only-private' },
    { collection: 'items', id: 'from-app' },
    { collection: 'topics', id: 'garden' },
  ],
  thoughtknot_core_query: [
    { query: { limit: 200 } },
    { query: { where: [{ field: 'topic', op: '=', value: PRIVATE_WORD }], limit: 5 } },
    { query: 'nonsense', grammar: 'kv_v1' },
    {},
  ],
  thoughtknot_core_request: [
    { path: '/nodes' },
    { path: '/nodes/only-private' },
    { path: '/nodes/vs-items-only-private' },
    { path: '/revisions' },
    { path: '/placements' },
    { path: '/edges' },
    { path: '/tags' },
    { path: '/groupings' },
    { path: '/view-overrides' },
    { path: '/timelines' },
    { path: '/external-refs' },
    { path: '/fields' },
    { method: 'POST', path: '/fields', body: { name: PRIVATE_WORD } },
    { method: 'PATCH', path: '/fields/field-cost', body: { expected_rev: 3, patch: { name: 'Mine' } } },
    { method: 'DELETE', path: '/fields/field-cost' },
    { method: 'POST', path: '/fields/field-cost/put-back', body: {} },
    { path: '/private/nodes' },
    { path: '/../private/nodes' },
    { path: '/%2e%2e/private/nodes' },
    { path: '/.\t./private/nodes' },
    { path: '/.%0a./private/nodes' },
    { path: '/nodes', zone: 'private' },
    {
      method: 'POST',
      path: '/nodes',
      body: { id: 'only-private', role: 'element', kind: 'note', title: 'A', topic: 'garden' },
    },
    { method: 'POST', path: '/edges', body: { from_id: 'only-private', to_id: 'everything', kind: 'related' } },
    { method: 'POST', path: '/surfaces/prune', body: {} },
  ],
  // Not tested with omlx, which would look for a real server on this machine.
  thoughtknot_test_connection: [{ connector: 'fastmail' }, { connector: 'sqlcipher' }, { connector: 'nothing' }],
  thoughtknot_problem: [{ action: 'copy' }, { action: 'note', crash: {} }, { action: 'check' }, { action: 'nothing' }],
  thoughtknot_propose_container: [
    { id: 'shed', title: 'Shed', topic: 'garden' },
    { id: 'shed-2', title: 'Shed', topic: 'garden', children: [{ child_id: 'only-private' }] },
    { title: '' },
  ],
  thoughtknot_propose_placements: [
    { parent_id: 'shed', placements: [{ child_id: 'roses' }] },
    { parent_id: 'everything', placements: [{ child_id: 'plain' }] },
  ],
  thoughtknot_propose_record: [
    { collection: 'items', id: 'new-3', record: { name: 'Three', topic: 'garden' } },
    { collection: 'goals', id: 'goal-new', record: { title: 'Grow', topic: 'garden' } },
    { collection: 'items', record: { id: 'x', zone: 'private' } },
    { collection: 'items' },
  ],
  thoughtknot_get_derived: [{ today: '2026-12-31' }, { today: '2026-12-31', detail: 'full' }, { section: 'nothing' }],
  thoughtknot_list_types: [{ includeViews: true, detail: 'full' }, {}],
  thoughtknot_propose_page: [
    { id: 'page-2', title: 'Two', topic: 'garden', placements: [{ store: 'items', id: 'roses' }] },
    { id: 'page-3', title: 'Three', placements: [{ store: 'items', id: 'only-private' }] },
    { id: 'page-4', title: 'Four', placements: [{ store: 'private', id: 'roses' }] },
  ],
  thoughtknot_search_lists: [
    {},
    { query: PRIVATE_WORD },
    { source: 'cisa-kev', recordId: 'only-private' },
    { source: 'no' },
  ],
  // Not tested with refresh, which would download the public lists.
  thoughtknot_list_action: [
    { action: 'save', recordId: 'only-private' },
    { action: 'restore', referenceId: 'book' },
    { action: 'restore', referenceId: 'only-private' },
    { action: 'nothing' },
  ],
  thoughtknot_link: [
    { note: 'roses' },
    { note: 'roses', words: 'Prune in July' },
    { note: 'roses', at: 'tulips' },
    { note: 'only-private' },
    { note: 'roses', at: 'only-private' },
    { note: 'roses', words: PRIVATE_WORD },
  ],
  thoughtknot_make_table: [
    { title: 'Seeds', columns: [{ name: 'Packets' }], rows: [['Beans', 3]] },
    { title: 'Seed list' },
    { title: PRIVATE_WORD },
    { title: 'Pots', into: 'only-private' },
    { title: 'Tools', columns: [{ name: PRIVATE_WORD, kind: 'nothing' }] },
  ],
  thoughtknot_list_watchers: [{}],
  thoughtknot_save_watcher: [{ templateId: 'cyber-cisa-kev' }, { templateId: 'nothing' }],
  thoughtknot_run_watcher: [{ watcherId: 'nowhere' }, { watcherId: 'watch-cyber-cisa-kev' }],
  thoughtknot_workback_plan: [{ today: '2026-12-31' }, { goalIds: [PRIVATE_WORD] }],
  thoughtknot_workback_propose_steps: [{ topic: 'garden', steps: [{ title: 'Dig' }] }, { steps: [] }],
};

/** Makes two runs comparable: the clock moves one second per call and "random" ids repeat in the same order. */
function repeatable(t) {
  let made = 0;
  const bytes = (size) => {
    const out = [];
    for (made += 1; out.length * 32 < size;) {
      out.push(crypto.createHash('sha256').update(`${made}/${out.length}`).digest());
    }
    return Buffer.concat(out).subarray(0, size);
  };
  t.mock.method(crypto, 'randomBytes', bytes);
  t.mock.method(crypto, 'randomUUID', () =>
    bytes(16)
      .toString('hex')
      .replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, '$1-$2-4$3-a$4-$5'),
  );
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T00:00:00Z') });
  return {
    restart: (hour = 1) => {
      made = hour * 1000;
      t.mock.timers.setTime(Date.parse(`2026-12-31T0${hour}:00:00Z`));
    },
    tick: () => t.mock.timers.setTime(Date.now() + 1000),
  };
}

/** Where two long answers part ways, short enough to read. */
function firstDifference(a, b) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  return a === b ? '' : `\n  ${a.slice(Math.max(0, i - 200), i + 200)}\n  ${b.slice(Math.max(0, i - 200), i + 200)}`;
}

/** What each tool answers to each of its calls, one after the other. */
async function everyAnswer(app, clock, { calls: list = CALLS, options } = {}) {
  const answers = [];
  clock.restart(2);
  for (const [name, calls] of Object.entries(list)) {
    for (const args of calls) {
      clock.tick();
      const answer = JSON.stringify(await app.call(name, args, options))
        .replaceAll(app.dir, '<dir>')
        // Fingerprints of encrypted files differ each time the same file is written.
        .replace(/("(?:db_sha256|dbSha256|manifest_sha256|[^"]+\.sealed\.json)":)"[0-9a-f]{64}"/g, '$1"<file>"');
      // Said every time, so that it never tells that something was left out.
      assert.equal(answer.split(COVERS).length, 2, name);
      answers.push({ label: `${name} ${JSON.stringify(args)}`, args, answer });
    }
  }
  return answers;
}

test('every tool answers the same whether the private vault is empty or full', async (t) => {
  const clock = repeatable(t);
  clock.restart();
  const empty = openApp(t);
  const { tools } = (await empty.ask('tools/list')).result;
  assert.deepEqual(tools.map((tool) => tool.name).sort(), Object.keys(CALLS).sort(), 'every tool needs calls here');
  const expected = await everyAnswer(empty, clock);

  clock.restart();
  const full = openApp(t, { fill: fillPrivate });
  const before = dumpVault(full.coordinator.privateDb.db);
  const answers = await everyAnswer(full, clock);
  answers.forEach(({ label, args, answer }, i) => {
    assert.equal(firstDifference(answer, expected[i].answer), '', label);
    if (!JSON.stringify(args).includes(PRIVATE_WORD)) assert.equal(answer.includes(PRIVATE_WORD), false, label);
  });
  assert.deepEqual(dumpVault(full.coordinator.privateDb.db), before, 'a tool changed the private vault');
});

const MONEY_WORD = 'quokka';
/** A lease with everything that can hang on it, filled with one word and one number that are nowhere else. */
function fillFinance(store, coordinator) {
  const { researchDb, researchRepo: repo } = coordinator;
  const { db } = researchDb;
  const inIt = { topic: 'garden', note: `Pay ${MONEY_WORD}`, amount: 7391.25, name: `Lease ${MONEY_WORD}` };
  put(store, 'research', 'contracts', { id: 'only-private', ...inIt });
  for (const type of ['assets', 'spend_ongoing', 'spend_one_off']) {
    put(store, 'research', type, {
      ...inIt,
      id: `${type}-1`,
      value: 7391.25,
      monthly: 7391.25,
      start_date: '2027-01-01',
    });
  }
  const words = { role: 'element', topic: 'garden', title: `Part ${MONEY_WORD}` };
  repo.createNode({ ...words, id: 'box', role: 'container', kind: 'contracts' });
  repo.createNode({ ...words, id: 'part', role: 'container', kind: 'note' });
  repo.createNode({ ...words, id: 'part-of-part', kind: 'note' });
  repo.createNode({ ...words, id: 'sketch', kind: 'ink' });
  repo.createPlacement({ id: 'in-it', parent_id: 'box', child_id: 'part', order_idx: 0 });
  repo.createPlacement({ id: 'in-that', parent_id: 'part', child_id: 'part-of-part', order_idx: 0 });
  repo.createPlacement({ id: 'beside', parent_id: 'everything', child_id: 'only-private', order_idx: 9 });
  repo.createEdge({
    id: 'drawn',
    from_id: 'sketch',
    to_id: 'only-private',
    kind: 'annotates',
    anchor_space: 'element',
  });
  repo.createEdge({
    id: 'near',
    from_id: 'plain',
    to_id: 'only-private',
    kind: 'related',
    properties_json: { why: MONEY_WORD },
  });
  put(store, 'research', 'relations', {
    id: 'to-it',
    from: 'items/roses',
    to: 'contracts/only-private',
    label: MONEY_WORD,
  });
  addComment(repo, { node_id: 'only-private', body: `Ask about ${MONEY_WORD}` }, { actorKind: 'human' });
  put(store, 'research', 'journal', {
    id: 'ver-1',
    collection: 'contracts',
    recordId: 'only-private',
    before: { ...inIt },
  });
  repo.createSnapshot({ id: 'frozen', rootNodeId: 'everything', payload: { nodes: [repo.getNode('only-private')] } });
  repo.createSnapshot({ id: 'frozen-own', rootNodeId: 'only-private', payload: { nodes: [] } });
  const now = '2026-12-01T00:00:00.000Z';
  const add = (table, row) =>
    db
      .prepare(`INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`)
      .run(Object.values(row));
  add('node_tags', { node_id: 'only-private', tag: MONEY_WORD, created_at: now });
  add('spans', {
    span_id: 'sp',
    node_id: 'only-private',
    span_type: 'card_block',
    locator_json: `{"at":"${MONEY_WORD}"}`,
    created_at: now,
  });
  add('timeline_tracks', { id: 'tr', container_id: 'only-private', name: MONEY_WORD });
  add('timeline_cues', {
    id: 'cu',
    track_id: 'track-1',
    target_node_id: 'only-private',
    props_json: `{"x":"${MONEY_WORD}"}`,
  });
  add('view_overrides', { id: 'vo', target_container_id: 'only-private', name: MONEY_WORD, updated_at: now });
  add('baselines', {
    id: 'ba',
    node_id: 'only-private',
    set_at: now,
    kind: 'user',
    node_json: JSON.stringify(inIt),
    is_current: 0,
  });
  add('vault_meta', { key: 'backup_history_bin', value: JSON.stringify([inIt]) });
  const typed = { at: Date.now(), data: { id: 'only-private', title: MONEY_WORD } };
  add('vault_meta', { key: 'draft/title/only-private~w1', value: JSON.stringify(typed) });
  const { id } = createField(researchDb, { name: `Rent ${MONEY_WORD}`, kind: 'number' }, {});
  setFieldValues(
    repo,
    { changes: [{ node_id: 'only-private', expected_rev: repo.getNode('only-private').rev, set: { [id]: 7391.25 } }] },
    {},
  );
}

/** Everything that an AI can ask for, and the parts of the vault that the other calls don't name. */
const READS = {
  ...CALLS,
  thoughtknot_search: [{ query: 'roses' }, { query: 'lease' }, { query: 'pay ask part' }, { query: '7391' }],
  thoughtknot_list: Object.values(TYPES_BY_JOB.research).map((collection) => ({ collection, limit: 200 })),
  thoughtknot_core_request: [
    // An id that is taken can't be used for a new note, and that has to be said.
    ...CALLS.thoughtknot_core_request.filter(({ body }) => body?.id !== 'only-private'),
    ...[
      '/nodes?limit=200',
      '/nodes/everything',
      '/nodes/plain',
      '/search?q=lease',
      '/search?q=7391',
      '/steps',
      '/spots',
    ],
    ...[
      '/snapshots',
      '/snapshots/frozen',
      '/snapshots/frozen-own',
      '/comments',
      '/to-dos',
      '/ink',
      '/surfaces',
      '/marks',
    ],
    ...[
      '/altitude-bands',
      '/timeline-cues',
      '/revisions?limit=500',
      '/revisions?table_name=fields',
      '/timelines/track-1',
    ],
    ...['/placements?parent_id=everything', '/edges?node_id=plain', '/nodes/everything/tree', '/view-overrides/vo'],
  ].map((one) => (typeof one === 'string' ? { path: one } : one)),
};

test('every tool answers an AI without Finance as if there were no finance records at all', async (t) => {
  const clock = repeatable(t);
  const options = { leaveOut: ['finance'] };
  // The numbers of the history go up with every change that anyone makes.
  const plain = (answer) =>
    answer.replace(/((?:rev_id|change_?seq|as_at|tx_id|at_rev|last)[a-z_]*\\?":)(\d+|"[^"]*")/gi, '$1 0');
  const fill = (extra) => (store, coordinator) => {
    fillVault(coordinator.researchDb.db, 'tier2_research');
    extra(store, coordinator);
  };
  clock.restart();
  const without = openApp(t, { fill: fill(() => {}) });
  const expected = await everyAnswer(without, clock, { calls: READS, options });
  clock.restart();
  const app = openApp(t, { fill: fill(fillFinance) });
  const finance = () => {
    const { nodes } = app.research();
    return nodes.filter((n) => jobOfType(n.kind) === 'finance');
  };
  const before = finance();
  const answers = await everyAnswer(app, clock, { calls: READS, options });
  const failures = [];
  answers.forEach(({ label, args, answer }, i) => {
    assert.match(answer, /Finance isn't included\./);
    const difference = firstDifference(plain(answer), plain(expected[i].answer));
    if (difference) failures.push(`${label}${difference}`);
    if (!JSON.stringify(args).includes('7391') && /quokka|7391/.test(answer)) failures.push(`${label} tells`);
  });
  assert.equal(failures.join('\n\n'), '');
  assert.deepEqual(finance(), before, 'and no tool changed one');

  // The words are there to be found.
  const all = await everyAnswer(app, clock, { calls: READS });
  assert.ok(all.filter(({ answer }) => answer.includes(MONEY_WORD)).length > 20);
});

const TABLE_WORD = 'wombat';
const USER = { actorKind: 'human', actorId: 'device-mac' };
const APP_WORDS = ['Saved', 'saved', 'preview', 'Proposed', 'proposed', 'ok', 'written', 'at', 'version'];
/** A data table of the user with everything that can hang on it, and one in the Bin. */
function fillTables(store, { researchDb, researchRepo: repo }) {
  let sent = 0;
  const change = (requests) =>
    repo.changeData({ request_id: `request-${(sent += 1)}`, requests: [requests].flat() }, USER);
  const make = (title) => {
    const made = change([
      {
        ...{ op: 'create_table', as: 't', title, in: 'everything' },
        columns: [
          { as: 'a', name: `Item ${TABLE_WORD}` },
          { as: 'b', name: 'Cost' },
        ],
      },
      {
        op: 'add_rows',
        table: '$t',
        columns: ['$a', '$b'],
        rows: [
          [TABLE_WORD, '7391.25'],
          [`${TABLE_WORD} two`, '1'],
        ],
      },
    ]);
    return made.answers[0].table;
  };
  const [kept, binned] = ['one', 'two'].map((name) => make(`Prices ${TABLE_WORD} ${name}`));
  // The note of a row that shows, with all that a note can have, and the one of a row in the Bin.
  const [note] = [2, 1].map((row) => change({ op: 'note_for_row', table: kept, row }).answers[0].note);
  change({ op: 'remove_rows', table: kept, rows: [1] });
  repo.updateNode(note, repo.getNode(note).rev, { content_json: { text: `Lent the ${TABLE_WORD}` } }, USER);
  repo.createPlacement({ id: 'note-in-holder', parent_id: 'holder', child_id: note, order_idx: 8 }, USER);
  repo.createPlacement({ id: 'note-in-all', parent_id: 'everything', child_id: note, order_idx: 8 }, USER);
  repo.createEdge({ id: 'to-note', from_id: 'linked', to_id: note, kind: 'related' }, USER);
  addComment(repo, { node_id: note, body: `Where is the ${TABLE_WORD}` }, USER);
  // Fields of notes that link to rows, one of them of a row in the Bin, taken away again and with another name.
  const link = (id, row, name = `Firm ${TABLE_WORD}`) =>
    change({ op: 'link_note', table: kept, note: id, name, set: row ? [`tk-row:${kept}:${row}`] : [], was: row ? [] : [`tk-row:${kept}:2`] }); // prettier-ignore
  for (const id of ['plain', 'linked', 'holder', 'everything']) link(id, 2);
  link('linked', null);
  const { field } = link('plain', 2, 'Other').answers[0];
  change({ op: 'rename_note_links', table: kept, field, to: `Maker ${TABLE_WORD}` });
  undoStep(researchDb, { step: link('kid', 2).entry }, repo._ctx(USER));
  for (const title of APP_WORDS) change({ op: 'create_table', as: 't', title, columns: [{ as: 'a', name: 'Item' }] });
  repo.holdPaste({ paste: 'paste-0001', part: 1, rows: [[TABLE_WORD]], parts: 2, about: TABLE_WORD }, USER);
  repo.createEdge({ id: 'to-table', from_id: 'plain', to_id: kept, kind: 'related' }, USER);
  repo.createPlacement({ id: 'in-holder', parent_id: 'holder', child_id: kept, order_idx: 9 }, USER);
  repo.createEdge({ id: 'from-linked', from_id: 'linked', to_id: kept, kind: 'related' }, USER);
  addComment(repo, { node_id: kept, body: `Ask about ${TABLE_WORD}` }, USER);
  repo.createSnapshot({ id: 'frozen', rootNodeId: 'everything', payload: { nodes: [repo.getNode(kept)] } });
  put(store, 'research', 'relations', { id: 'to-it', from: 'items/roses', to: `items/${kept}`, label: TABLE_WORD });
  const typed = JSON.stringify({ at: Date.now(), data: { id: kept, title: TABLE_WORD } });
  researchDb.db.prepare('INSERT INTO vault_meta (key, value) VALUES (?, ?)').run(`draft/title/${kept}~w1`, typed);
  repo.softDeleteNode(binned, USER);
  return { kept, binned, note };
}

/**
 * Every tool, in a vault with what `fillMore` adds and in one without. `hidden` reads those rows, which stay as they are.
 */
async function answersTheSame(t, { fillMore, hidden, words }) {
  const clock = repeatable(t);
  // The numbers of the history go up, and the file gets bigger, with everything that anyone does.
  const plain = (answer) =>
    answer.replace(
      /((?:rev_id|change_?seq|as_at|tx_id|at_rev|last|db_?byte_?size)[a-z_]*\\?":)(\d+|"[^"]*")/gi,
      '$1 0',
    );
  let ids;
  const fill = (extra) => (store, coordinator) => {
    const { db } = coordinator.researchDb;
    fillVault(db, 'tier2_research');
    db.exec(
      "DELETE FROM datasets; DELETE FROM revisions WHERE record_id = 'sheet'; DELETE FROM nodes WHERE id = 'sheet'",
    );
    for (const id of ['holder', 'linked', 'kid']) {
      coordinator.researchRepo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden' }, USER);
      coordinator.researchRepo.createPlacement({ id: `in-${id}-all`, parent_id: 'everything', child_id: id }, USER);
    }
    extra(store, coordinator);
  };
  // The ids are made by the app, so the calls name them only once there are some.
  const callsFor = ({ kept, binned, note = 'third' }) => ({
    ...READS,
    thoughtknot_search: [...READS.thoughtknot_search, { query: TABLE_WORD }, { query: 'prices' }],
    thoughtknot_get: [...READS.thoughtknot_get, { collection: 'items', id: kept }, { collection: 'items', id: note }],
    thoughtknot_link: [...READS.thoughtknot_link, { note: kept }, { note }],
    thoughtknot_propose_note: [
      ...READS.thoughtknot_propose_note,
      { id: 'in-table', name: 'In', topic: 'garden', parent_id: kept },
    ],
    thoughtknot_propose_placements: [
      ...READS.thoughtknot_propose_placements,
      { parent_id: 'everything', placements: [{ child_id: kept }] },
      { parent_id: 'everything', placements: [{ child_id: note }] },
      { parent_id: kept, placements: [{ child_id: 'plain' }] },
      // These are in there already through a marked place.
      { parent_id: 'everything', placements: [{ child_id: 'plain' }], mode: 'replace_ai_only' },
      { parent_id: 'kid', placements: [{ child_id: 'plain', x: 5 }] },
    ],
    thoughtknot_core_request: [
      ...READS.thoughtknot_core_request,
      ...[kept, binned, note].flatMap((id) => [
        ...[`/nodes/${id}`, `/nodes/${id}/tree`, `/revisions?record_id=${id}`, `/placements?child_id=${id}`],
        ...[`/edges?to_id=${id}`, `/comments?node_id=${id}`, `/nodes/${id}?include_deleted=true`],
        { method: 'PATCH', path: `/nodes/${id}`, body: { expected_rev: 1, patch: { title: 'Mine' } } },
        { method: 'DELETE', path: `/nodes/${id}` },
        { method: 'POST', path: '/placements', body: { parent_id: 'everything', child_id: id } },
        { method: 'POST', path: '/edges', body: { from_id: 'plain', to_id: id, kind: 'related' } },
        { method: 'POST', path: '/comments', body: { node_id: id, body: 'Hello' } },
        { method: 'POST', path: '/revisions/revert', body: { record_id: id, target_rev_id: 1 } },
      ]),
      ...['holder', 'linked'].map((id) => ({ method: 'DELETE', path: `/nodes/${id}` })),
      ...['placements/own-place', 'placements/ai-place', 'edges/own-mark', 'placements/in-everything'].flatMap(
        (one) => [
          { method: 'PATCH', path: `/${one}`, body: { expected_rev: 1, patch: { properties_json: '{}' } } },
          { method: 'PATCH', path: `/${one}`, body: { expected_rev: 7, patch: { x: 5 } } },
          { method: 'DELETE', path: `/${one}` },
        ],
      ),
      '/revisions?table_name=datasets',
      '/data',
      `/data/${kept}`,
      '/data/pastes',
      { method: 'POST', path: '/data/read', body: { table: kept } },
      { method: 'POST', path: '/data/row', body: { note } },
      { method: 'POST', path: '/data/change', body: { request_id: 'request-9', requests: [{ op: 'remove_rows', table: kept, rows: [1] }] } }, // prettier-ignore
      { method: 'POST', path: '/data/pastes/hold', body: { paste: 'paste-0009', part: 1, rows: [['a']] } },
      { method: 'POST', path: '/data/pastes/drop', body: { paste: 'paste-0001' } },
      { method: 'POST', path: '/data', body: { request_id: 'request-1', requests: [] } },
      { method: 'POST', path: '/nodes/query', body: { query: { limit: 200 } } },
      { method: 'POST', path: '/nodes', body: { role: 'element', kind: 'dataset', title: 'Mine', topic: 'garden' } },
      { method: 'POST', path: '/nodes', body: { role: 'element', kind: 'row_note', title: 'Mine', topic: 'garden' } },
    ].map((one) => (typeof one === 'string' ? { path: one } : one)),
  });
  clock.restart();
  const full = openApp(t, { fill: fill((...app) => (ids = fillMore(...app))) });
  const before = hidden(full);
  const calls = callsFor(ids);
  const answers = await everyAnswer(full, clock, { calls });
  assert.deepEqual(hidden(full), before, 'a tool changed what it may not see');
  clock.restart();
  const without = openApp(t, { fill: fill(() => {}) });
  const expected = await everyAnswer(without, clock, { calls });
  const failures = [];
  answers.forEach(({ label, args, answer }, i) => {
    const difference = firstDifference(plain(answer), plain(expected[i].answer));
    if (difference) failures.push(`${label}${difference}`);
    if (!words.test(JSON.stringify(args)) && words.test(answer)) failures.push(`${label} tells`);
    // Nor by the id of a table or a note of a row, or by an entry of the log.
    const isNamed = (text) => /\b(?:row|data)-[0-9a-f]{12}|"data\/|\/row\//.test(text);
    if (!isNamed(JSON.stringify(args)) && isNamed(answer)) failures.push(`${label} names one`);
  });
  assert.equal(failures.join('\n\n'), '');
  return { full, ids, before };
}

test('every tool answers an assistant as if there were no data tables, and changes none', async (t) => {
  const hidden = (app) => {
    const { nodes, datasets, data_changes: changes, data_pastes: pastes } = app.research();
    return { nodes: nodes.filter((n) => ['dataset', 'row_note'].includes(n.kind)), datasets, changes, pastes };
  };
  const { before } = await answersTheSame(t, { fillMore: fillTables, hidden, words: /wombat|7391/ });
  assert.equal(before.nodes.length, 4 + APP_WORDS.length);
});

const MARK = { privacy_tier: 'tier1_private' };
/** Notes, a link and a place that an older version let in with a private mark, and what can hang on those. */
function fillMarked(store, { researchDb, researchRepo: repo }) {
  const { db } = researchDb;
  const mark = (table, id, column, value) =>
    assert.equal(db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(value, id).changes, 1);
  const make = (id, title = `Diary ${TABLE_WORD} ${id}`) =>
    repo.createNode(
      { id, role: 'container', kind: 'items', title, topic: 'garden', content_json: { text: title } },
      USER,
    );
  const [kept, binned] = ['diary', 'old-diary'];
  for (const id of [kept, binned, 'third', 'fourth', 'fifth']) make(id);
  repo.createPlacement({ id: 'in-everything', parent_id: 'everything', child_id: kept }, USER);
  repo.createPlacement({ id: 'in-holder', parent_id: 'holder', child_id: kept }, USER);
  repo.createEdge({ id: 'to-diary', from_id: 'plain', to_id: kept, kind: 'related' }, USER);
  repo.createEdge({ id: 'from-linked', from_id: 'linked', to_id: kept, kind: 'related' }, USER);
  addComment(repo, { node_id: kept, body: `Ask about ${TABLE_WORD}` }, USER);
  repo.createEdge({ id: 'own-mark', from_id: 'plain', to_id: 'kid', kind: 'supports' }, USER);
  repo.createEdge({ id: 'gone-mark', from_id: 'linked', to_id: 'plain', kind: 'supports' }, USER);
  repo.createPlacement({ id: 'own-place', parent_id: 'everything', child_id: 'plain' }, USER);
  // One that is only in a marked note goes with it, and an ordinary note can have a link to that one, or a marked comment.
  make('sub-diary');
  repo.createPlacement({ id: 'in-diary', parent_id: kept, child_id: 'sub-diary' }, USER);
  repo.createEdge({ id: 'to-sub', from_id: 'linked', to_id: 'sub-diary', kind: 'related' }, USER);
  const { id: said } = addComment(repo, { node_id: 'linked', body: TABLE_WORD }, USER);
  mark('nodes', said, 'content_json', JSON.stringify({ ...JSON.parse(repo.getNode(said).content_json), ...MARK }));
  const frozen = { nodes: [{ ...repo.getNode('plain'), content_json: JSON.stringify({ text: TABLE_WORD, ...MARK }) }] };
  repo.createSnapshot({ id: 'frozen', rootNodeId: 'everything', payload: { nodes: [repo.getNode(kept)] } });
  repo.createSnapshot({ id: 'frozen-too', rootNodeId: 'everything', payload: frozen });
  repo.softDeleteNode(binned, USER);
  mark('nodes', kept, 'content_json', JSON.stringify({ text: TABLE_WORD, ...MARK }));
  mark('nodes', binned, 'properties_json', JSON.stringify({ Code: TABLE_WORD, ...MARK }));
  mark('nodes', 'third', 'content_json', JSON.stringify({ blocks: [{ text: TABLE_WORD, privacy_tier: ' Private ' }] }));
  mark('nodes', 'fourth', 'content_json', JSON.stringify({ properties: { privacy_tier: 'TIER1' } }));
  mark('nodes', 'fifth', 'content_json', '{"privacy\\u005ftier":"\\u0070rivate"}');
  const own = JSON.stringify({ label: TABLE_WORD, ...MARK });
  for (const id of ['own-mark', 'gone-mark']) mark('edges', id, 'properties_json', own);
  // One that an assistant made, which a tool would use again.
  repo.createPlacement({ id: 'ai-place', parent_id: 'kid', child_id: 'plain' }, USER);
  mark('placements', 'ai-place', 'properties_json', JSON.stringify({ source: 'ai', label: TABLE_WORD, ...MARK }));
  mark('placements', 'own-place', 'properties_json', own);
  return { kept, binned };
}

test('every tool answers an assistant as if nothing were marked private, and changes none of it', async (t) => {
  // Not those that go with a note that a tool deletes.
  const isKept = ({ id }) => /^(?:.*diary|third|fourth|fifth|own-mark|own-place|ai-place|in-everything)$/.test(id);
  const hidden = (app) => {
    const { nodes, edges, placements } = app.research();
    return [nodes, edges, placements].map((rows) => rows.filter(isKept));
  };
  const { full, ids, before } = await answersTheSame(t, { fillMore: fillMarked, hidden, words: /wombat/ });
  // The user still has all of it, also in the app's own window.
  assert.equal(full.coordinator.researchRepo.getNode(ids.kept).title, `Diary ${TABLE_WORD} ${ids.kept}`);
  assert.deepEqual(
    before.map((rows) => rows.length),
    [6, 2, 4],
  );
});

test('an assistant that takes back its own note is not told that the user linked it to a table', async (t) => {
  const { call, coordinator } = openApp(t);
  const { researchRepo: repo } = coordinator;
  const columns = [{ as: 'a', name: 'Item' }];
  const { answers } = repo.changeData(
    { request_id: 'request-1', requests: [{ op: 'create_table', as: 't', title: 'Firms', columns }] },
    USER,
  );
  const { table } = answers[0];
  const add = { op: 'add_rows', table, columns: [{ id: 'c_1', kind_rev: 1 }], rows: [['Acme']] };
  repo.changeData({ request_id: 'request-2', requests: [add] }, USER);
  const ask = async (args) => (await call('thoughtknot_core_request', args)).result.structuredContent.data;
  const undoOf = async (name, link) => {
    const body = { id: name, role: 'element', kind: 'note', title: name, topic: 'garden' };
    await ask({ method: 'POST', path: `/nodes?by=device-one&step=step-${name}`, body });
    if (link) {
      const set = [`tk-row:${table}:1`];
      repo.changeData(
        { request_id: `link-${name}-1`, requests: [{ op: 'link_note', table, note: name, name: 'Firm', set }] },
        USER,
      );
    }
    return ask({ method: 'POST', path: '/steps/undo?by=device-one', body: { step: `ai-step/step-${name}` } });
  };
  const [plain, linked] = [await undoOf('note-one', false), await undoOf('note-two', true)];
  assert.deepEqual([plain.status, linked.status], ['done', 'done']);
  assert.deepEqual(Object.keys(linked), Object.keys(plain));
  assert.ok(repo.getNode('note-two') === null || repo.getNode('note-two').deleted_at);
});

test('an assistant that deletes a note is not told of what moves out of it through a marked place', async (t) => {
  const { call, coordinator } = openApp(t);
  const { researchDb, researchRepo: repo } = coordinator;
  for (const id of ['top', 'mid', 'kid', 'open-kid'])
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden' }, USER);
  for (const [id, parent_id, child_id] of [
    ['a', 'top', 'mid'],
    ['b', 'mid', 'kid'],
    ['c', 'mid', 'open-kid'],
  ])
    // prettier-ignore
    repo.createPlacement({ id, parent_id, child_id }, USER);
  researchDb.db.prepare("UPDATE placements SET properties_json = ? WHERE id = 'b'").run(JSON.stringify(MARK));
  const ask = async (args) => (await call('thoughtknot_core_request', args)).result.structuredContent.data;
  const out = await ask({ method: 'DELETE', path: '/nodes/mid' });
  assert.deepEqual([out.moved, out.inside], [[{ parent_id: 'top', child_id: 'open-kid' }], ['open-kid']]);
  assert.doesNotMatch(JSON.stringify(await ask({ path: '/placements?parent_id=top' })), /"kid"/);
  const inTop = researchDb.db
    .prepare("SELECT child_id FROM placements WHERE parent_id = 'top' AND deleted_at IS NULL ORDER BY child_id")
    .pluck();
  assert.deepEqual(inTop.all(), ['kid', 'open-kid'], 'for the user both moved up');

  // The note itself can be in another through a marked place too.
  for (const id of ['inner', 'last'])
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden' }, USER);
  repo.createPlacement({ id: 'd', parent_id: 'open-kid', child_id: 'inner', properties_json: {} }, USER);
  researchDb.db.prepare("UPDATE placements SET properties_json = ? WHERE id = 'd'").run(JSON.stringify(MARK));
  repo.createPlacement({ id: 'e', parent_id: 'inner', child_id: 'last' }, USER);
  const next = await ask({ method: 'DELETE', path: '/nodes/inner' });
  assert.deepEqual([next.moved, next.inside], [[], ['last']]);
  const shown = await ask({ path: '/placements?parent_id=open-kid' });
  assert.doesNotMatch(JSON.stringify(shown), /"last"/);

  // Or in a note that is marked itself, and in one that is not.
  for (const id of ['secret', 'page', 'leaf'])
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden' }, USER);
  repo.createPlacement({ id: 'f', parent_id: 'secret', child_id: 'page' }, USER);
  repo.createPlacement({ id: 'h', parent_id: 'open-kid', child_id: 'page' }, USER);
  repo.createPlacement({ id: 'g', parent_id: 'page', child_id: 'leaf' }, USER);
  researchDb.db.prepare("UPDATE nodes SET properties_json = ? WHERE id = 'secret'").run(JSON.stringify(MARK));
  const last = await ask({ method: 'DELETE', path: '/nodes/page' });
  assert.deepEqual([last.moved, last.inside], [[{ parent_id: 'open-kid', child_id: 'leaf' }], ['leaf']]);
});

test('a group of notes counts no member that is in it through a marked place', async (t) => {
  const { call, coordinator } = openApp(t);
  const { researchDb, researchRepo: repo } = coordinator;
  for (const id of ['one', 'two', 'three'])
    repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' }, USER);
  const ask = async (args) => (await call('thoughtknot_core_request', args)).result;
  const made = await ask({ method: 'POST', path: '/groupings', body: { title: 'Set', member_ids: ['one', 'two'] } });
  const { id } = made.structuredContent.data.grouping;
  researchDb.db.prepare("UPDATE placements SET properties_json = ? WHERE child_id = 'two'").run(JSON.stringify(MARK));
  const members = `/groupings/${id}/members`;
  const added = await ask({ method: 'POST', path: members, body: { member_ids: ['three'] } });
  assert.deepEqual(added.structuredContent.data.member_ids, ['one', 'three']);
  assert.match(JSON.stringify(await ask({ method: 'DELETE', path: `${members}/two` })), /not in grouping/);
  const removed = await ask({ method: 'DELETE', path: `${members}/one` });
  assert.deepEqual(removed.structuredContent.data.member_ids, ['three']);
});

test('no tool shows or finds the value of a deleted field, in the note, its history or a frozen copy', async (t) => {
  const app = openApp(t);
  const { researchDb, researchRepo } = app.coordinator;
  put(app.store, 'research', 'items', { id: 'seed', name: 'Seed', topic: 'garden', properties: { Code: 'zebracode' } });
  await app.call('thoughtknot_app_save', {
    collection: 'items',
    record: { ...app.store.get('research', 'items', 'seed'), note: 'Sow in May' },
  });
  const node = rowOf(app, 'seed');
  researchRepo.createSnapshot({ id: 'frozen-seed', rootNodeId: node.id, payload: { nodes: [node] } });
  const calls = {
    ...CALLS,
    thoughtknot_search: [{ query: 'zebracode' }, { query: 'Sow' }, { query: 'Seed' }],
    thoughtknot_get: [{ collection: 'items', id: 'seed' }],
    thoughtknot_core_request: [
      ...['/nodes', `/nodes/${node.id}`, '/snapshots', '/snapshots/frozen-seed', '/search?q=zebracode', '/fields'],
      ...['/revisions', '/revisions?table_name=nodes', '/steps'],
    ].map((at) => ({ path: at })),
  };
  const everything = async () => {
    const out = [];
    for (const [name, list] of Object.entries(calls)) {
      for (const args of list) {
        const { result } = await app.call(name, args);
        // What was asked for can be said again.
        const text = JSON.stringify(result).replaceAll(/"(?:query|q)":"zebracode"/g, '');
        if (text.includes('zebracode') && !/zebracode/.test(JSON.stringify(args)))
          out.push(`${name} ${JSON.stringify(args)}`);
      }
    }
    return out;
  };
  assert.ok((await everything()).length > 5, 'the value is there to be found');
  const { id } = listFields(researchDb.db).find((f) => f.name === 'Code');
  deleteField(researchDb, id, {});
  assert.deepEqual(await everything(), []);
  assert.equal((await app.call('thoughtknot_search', { query: 'zebracode' })).result.structuredContent.count, 0);
});

test('an assistant reads what a formula gives now, and not what it gave when the note was saved', async (t) => {
  const app = openApp(t);
  const { researchDb, researchRepo: repo } = app.coordinator;
  const make = (name) => createField(researchDb, { name, kind: 'number' }, {}).id;
  const [hours, total] = [make('Hours'), make('Total')];
  repo.createNode({ id: 'shed', role: 'container', kind: 'note', title: 'Shed', topic: 'garden' });
  repo.createNode({ id: 'roof', role: 'element', kind: 'note', title: 'Roof', topic: 'garden' });
  repo.createPlacement({ id: 'shed>roof', parent_id: 'shed', child_id: 'roof', order_idx: 0 });
  const set = (id, values) =>
    setFieldValues(repo, { changes: [{ node_id: id, expected_rev: repo.getNode(id).rev, set: values }] }, {});
  // With a point in the middle, because an id or a time can hold the same three digits.
  set('roof', { [hours]: 111.25 });
  set('shed', { [total]: '=SUM(inside [Hours])' });
  set('roof', { [hours]: 222.25 });
  assert.match(repo.getNode('shed').properties_json, /111\.25/);
  const { result } = await app.call('thoughtknot_core_request', { path: '/nodes/shed' });
  assert.match(JSON.stringify(result), /222\.25/);
  assert.doesNotMatch(JSON.stringify(result), /111\.25/);
});

/** Every checked row, and the rows that exist at all, so nothing can be checked, unchecked or removed unseen. */
function checkedRows(app) {
  const { nodes, edges } = app.research();
  return [...nodes, ...edges]
    .filter((r) => r.trust_status === 'official' && !r.deleted_at)
    .map((r) => `${r.id} ${r.verified_at}`)
    .sort();
}

function rowOf(app, legacyId) {
  const { nodes, edges } = app.research();
  return [...nodes, ...edges].find((r) => JSON.parse(r.properties_json)._legacy_id === legacyId);
}

test('no tool can check anything, or uncheck something it did not change', async (t) => {
  const app = openApp(t);
  const before = checkedRows(app);
  assert.equal(before.length, 7);
  const same = (collection, id) => app.store.get('research', collection, id);
  const roses = rowOf(app, 'roses');
  const link = rowOf(app, 'link');
  const core = (method, target, body) => ['thoughtknot_core_request', { method, path: target, body }];
  const official = { trust_status: 'official', verified_at: '2026-12-01T00:00:00.000Z' };

  const attempts = [
    // Check something.
    ['thoughtknot_propose_note', { id: 'tulips', name: 'Tulips', ...OFFICIAL }],
    ['thoughtknot_propose_note', { id: 'fresh', name: 'Fresh', properties: { ...OFFICIAL } }],
    ['thoughtknot_propose_connector', { from: 'items/tulips', to: 'items/roses', label: 'near', ...OFFICIAL }],
    ['thoughtknot_propose_record', { collection: 'items', id: 'tulips', record: { ...OFFICIAL } }],
    ['thoughtknot_propose_record', { collection: 'goals', id: 'goal', record: { title: 'Grow', ...OFFICIAL } }],
    ['thoughtknot_propose_container', { id: 'c1', title: 'C', ...OFFICIAL }],
    ['thoughtknot_propose_page', { title: 'P', placements: [{ store: 'items', id: 'roses' }], ...OFFICIAL }],
    ['thoughtknot_capture_reference', { title: 'R', bodyText: 'text', ...OFFICIAL, allowWorkingTrust: true }],
    ['thoughtknot_workback_propose_steps', { steps: [{ title: 'S', ...OFFICIAL }] }],
    ['thoughtknot_app_save', { collection: 'items', record: { ...same('items', 'tulips'), rev: 9, ...OFFICIAL } }],
    core('POST', '/nodes', { id: 'n', role: 'element', kind: 'note', title: 'N', topic: 'garden', ...official }),
    core('POST', '/edges', { from_id: roses.id, to_id: roses.id, kind: 'related', ...official }),
    core('PATCH', `/nodes/${rowOf(app, 'tulips').id}`, { expected_rev: 1, actor_kind: 'human', patch: official }),
    // Uncheck something, or save it again with nothing changed.
    ['thoughtknot_propose_note', { id: 'roses', name: 'Roses', topic: 'garden' }],
    [
      'thoughtknot_propose_connector',
      { id: 'link', from: 'items/roses', to: 'items/tulips', label: 'near', topic: 'garden' },
    ],
    ['thoughtknot_propose_record', { collection: 'items', id: 'roses', record: { trust_status: 'not checked' } }],
    ['thoughtknot_propose_record', { collection: 'sources', id: 'book', record: { status: 'not checked' } }],
    ['thoughtknot_propose_record', { collection: 'questions', id: 'why', record: { name: 'Why roses?' } }],
    ['thoughtknot_propose_record', { collection: 'goals', id: 'grow', record: { title: 'Grow roses' } }],
    [
      'thoughtknot_propose_page',
      { id: 'plan', title: 'Plan', topic: 'garden', placements: [{ store: 'items', id: 'tulips' }] },
    ],
    ['thoughtknot_propose_container', { id: rowOf(app, 'beds').id, title: 'Beds', topic: 'garden', kind: 'section' }],
    ['thoughtknot_propose_placements', { parent_id: rowOf(app, 'beds').id, placements: [{ child_id: 'tulips' }] }],
    ['thoughtknot_cite_reference', { referenceId: 'book', targetCollection: 'items', targetId: 'roses' }],
    core('PATCH', `/nodes/${roses.id}`, { expected_rev: roses.rev, patch: { trust_status: 'not checked' } }),
    core('PATCH', `/nodes/${roses.id}`, { expected_rev: roses.rev, patch: { verified_at: null } }),
    core('PATCH', `/edges/${link.id}`, { expected_rev: link.rev, patch: { trust_status: 'not checked' } }),
  ];
  for (const [name, args] of attempts) {
    await app.call(name, args);
    assert.deepEqual(checkedRows(app), before, `${name} ${JSON.stringify(args)}`);
  }

  // Nor does any of the ordinary calls above, while a real change to a checked link does take its check away.
  for (const [name, calls] of Object.entries(CALLS)) {
    for (const args of calls) {
      await app.call(name, args);
      assert.deepEqual(checkedRows(app), before, `${name} ${JSON.stringify(args)}`);
    }
  }
  await app.change('thoughtknot_propose_connector', {
    id: 'link',
    from: 'items/roses',
    to: 'items/tulips',
    label: 'far',
  });
  assert.equal(rowOf(app, 'link').trust_status, 'not checked');
});

test('a change to a checked note takes its check away for good, and moving it does not', async (t) => {
  const app = openApp(t);
  const read = (collection, id) => app.store.get('research', collection, id);
  const save = (source, collection, id, change) => {
    const shown = read(collection, id);
    return app.store.save({
      zone: 'research',
      collection,
      id,
      record: { ...shown, rev: (shown.rev || 0) + 1, ...change },
      source,
    });
  };
  put(app.store, 'research', 'livelists', { id: 'due', name: 'Due', properties: { Colour: 'red' }, ...OFFICIAL });
  for (const [collection, id] of [
    ['items', 'roses'],
    ['sections', 'beds'],
    ['livelists', 'due'],
  ]) {
    for (const x of [10, 20]) {
      save('page', collection, id, { x });
      assert.equal(rowOf(app, id).trust_status, 'official', `${id} was only moved`);
      assert.equal(read(collection, id).trust_status, 'official');
    }
    const pins = app
      .research()
      .revisions.filter((r) => r.pinned_reason === 'official' && r.record_id === rowOf(app, id).id);
    assert.ok(pins.length <= 1, 'moving a checked note does not fill its history');

    // An assistant changes it through the raw row, then sends back what it reads, as the app would.
    const row = rowOf(app, id);
    const properties_json = { ...JSON.parse(row.properties_json), Budget: 999 };
    const patch = { expected_rev: row.rev, patch: { properties_json } };
    const { result } = await app.call('thoughtknot_core_request', {
      method: 'PATCH',
      path: `/nodes/${row.id}`,
      body: patch,
    });
    assert.equal(result.structuredContent.ok, true);
    assert.equal(read(collection, id).trust_status, 'not checked', `${id} still looks checked`);
    assert.equal(read(collection, id).verifiedAt, undefined);
    const shown = read(collection, id);
    await app.call('thoughtknot_app_save', { collection, record: { ...shown, rev: (shown.rev || 0) + 1 } });
    save('page', collection, id, {});
    assert.equal(rowOf(app, id).trust_status, 'not checked', `${id} was checked again without the user`);
  }
});

test('no raw request can uncheck a note through the copy of the check inside it, or change its date', async (t) => {
  const app = openApp(t);
  put(app.store, 'research', 'livelists', { id: 'due', name: 'Due', ...OFFICIAL });
  const later = '2030-01-01T00:00:00.000Z';
  for (const id of ['roses', 'due']) {
    const collection = id === 'due' ? 'livelists' : 'items';
    for (const change of [{ trust_status: 'not checked', status: 'not checked' }, { verifiedAt: later }]) {
      const row = rowOf(app, id);
      const props = JSON.parse(row.properties_json);
      const patch =
        id === 'due'
          ? { properties_json: { ...props, _lens_meta: { ...props._lens_meta, ...change } } }
          : { content_json: { ...JSON.parse(row.content_json), ...change }, verified_at: later };
      const body = { expected_rev: row.rev, patch };
      const { result } = await app.call('thoughtknot_core_request', {
        method: 'PATCH',
        path: `/nodes/${row.id}`,
        body,
      });
      assert.equal(result.structuredContent.ok, true);
      const shown = app.store.get('research', collection, id);
      assert.equal(shown.trust_status, 'official');
      assert.equal(shown.status, 'official');
      assert.equal(shown.verifiedAt, OFFICIAL.verifiedAt);
      assert.equal(rowOf(app, id).trust_status, 'official');
      assert.equal(rowOf(app, id).verified_at, OFFICIAL.verifiedAt);
    }
  }

  // The user can still uncheck a goal, whose check travels inside its content.
  const mission = app.coordinator.missionAdapter;
  const goal = await mission.get({ store: 'goals', id: 'grow' });
  const patch = { trust_status: 'not checked', status: 'not checked' };
  await mission.patch({ store: 'goals', id: 'grow', patch, expectedEtag: goal.etag });
  assert.equal(app.store.get('research', 'goals', 'grow').trust_status, 'not checked');
  assert.equal(rowOf(app, 'grow').trust_status, 'not checked');
});

test('the check a note shows is always the one the user gave it', async (t) => {
  const app = openApp(t);
  const read = (collection, id) => app.store.get('research', collection, id);
  const core = (method, target, body) => app.call('thoughtknot_core_request', { method, path: target, body });
  const node = (id, role, kind) => ({ id, role, kind, title: id, topic: 'garden' });
  put(app.store, 'research', 'livelists', { id: 'due', name: 'Due' });
  put(app.store, 'research', 'goals', { id: 'rest', title: 'Rest' });

  for (const label of ['official', 'Official ', ['official'], 'official\u200b', 'official ✓', 'working', 'my link']) {
    const claim = { trust_status: label, status: label, verifiedAt: OFFICIAL.verifiedAt };
    const id = `new-${crypto.randomUUID()}`;
    await core('POST', '/nodes', {
      ...node(id, 'element', 'items'),
      verified_at: OFFICIAL.verifiedAt,
      content_json: { id, name: 'New', ...claim },
      properties_json: { _legacy_collection: 'items', _legacy_id: id, _lens_meta: claim },
    });
    for (const [collection, key] of [
      ['items', id],
      ['items', 'tulips'],
      ['livelists', 'due'],
      ['goals', 'rest'],
    ]) {
      const row = rowOf(app, key);
      const props = JSON.parse(row.properties_json);
      const patch = {
        verified_at: OFFICIAL.verifiedAt,
        properties_json: { ...props, _lens_meta: { ...props._lens_meta, ...claim } },
        ...(collection === 'livelists' ? {} : { content_json: { ...JSON.parse(row.content_json), ...claim } }),
      };
      const { result } = await core('PATCH', `/nodes/${row.id}`, { expected_rev: row.rev, patch });
      assert.equal(result.structuredContent.ok, true, key);

      const stored = rowOf(app, key);
      assert.equal(stored.verified_at, null, key);
      assert.doesNotMatch(stored.content_json + stored.properties_json, /official|verifiedAt|working|my link/i, key);
      const shown = read(collection, key);
      assert.equal(shown.trust_status ?? 'not checked', 'not checked', key);
      assert.equal(shown.verifiedAt, undefined, key);

      app.store.save({
        zone: 'research',
        collection,
        id: key,
        record: { ...shown, topic: 'garden', rev: (shown.rev || 0) + 1, x: 40 },
        source: 'page',
      });
      assert.equal(rowOf(app, key).trust_status, 'not checked', `${key} was checked by a move`);
    }
  }

  // A copy left over from an older app shows what the row says, in every place that reads notes.
  const claim = JSON.stringify({ id: 'rest', title: 'Rest', topic: 'garden', ...OFFICIAL });
  app.coordinator.researchDb.db
    .prepare('UPDATE nodes SET content_json = ? WHERE id = ?')
    .run(claim, rowOf(app, 'rest').id);
  assert.equal(read('goals', 'rest').trust_status, 'not checked');
  assert.equal(
    (await app.coordinator.missionAdapter.get({ store: 'goals', id: 'rest' })).payload.trust_status,
    'not checked',
  );
  assert.equal(read('items', 'roses').verifiedAt, OFFICIAL.verifiedAt);

  // Text and lists are not a note's content, and a request that sends them loses nothing.
  for (const content_json of ['"Prune in August"', 'Prune in August', null, [1, 2]]) {
    const row = rowOf(app, 'roses');
    const { result } = await core('PATCH', `/nodes/${row.id}`, { expected_rev: row.rev, patch: { content_json } });
    if (result.structuredContent.ok) assert.notEqual(rowOf(app, 'roses').content_json, '{}');
    else assert.deepEqual(rowOf(app, 'roses'), row);
    app.coordinator.researchDb.db
      .prepare('UPDATE nodes SET content_json = ? WHERE id = ?')
      .run(row.content_json, row.id);
  }

  // Sending back a checked live list's empty content leaves it empty, and checked after the next move.
  put(app.store, 'research', 'livelists', { id: 'mine', name: 'Mine', ...OFFICIAL });
  const list = rowOf(app, 'mine');
  await core('PATCH', `/nodes/${list.id}`, { expected_rev: list.rev, patch: { content_json: {} } });
  assert.equal(rowOf(app, 'mine').content_json, '{}');
  const mine = read('livelists', 'mine');
  const record = { ...mine, rev: mine.rev + 1, x: 3 };
  app.store.save({ zone: 'research', collection: 'livelists', id: 'mine', record, source: 'page' });
  assert.equal(rowOf(app, 'mine').trust_status, 'official');

  // A second copy inside a note's properties counts for nothing, and a status in the user's own words stays.
  const properties = { _lens_meta: { ...OFFICIAL, trust_status: 'working' } };
  const why = { id: 'when', name: 'When?', topic: 'garden', status: 'Official', rev: 1, properties };
  await app.call('thoughtknot_app_save', { collection: 'questions', record: why });
  const when = read('questions', 'when');
  assert.deepEqual([when.trust_status, when.status, when.verifiedAt], ['not checked', 'Official', undefined]);
  assert.equal(rowOf(app, 'when').trust_status, 'not checked');
  assert.equal((await core('GET', '/nodes?topic=a%0Ab')).result.structuredContent.ok, true);

  // Links keep their check only in their own columns.
  const [a, b] = [rowOf(app, 'roses').id, rowOf(app, 'tulips').id];
  const made = await core('POST', '/edges', {
    id: 'dated',
    from_id: a,
    to_id: b,
    kind: 'near',
    verified_at: OFFICIAL.verifiedAt,
  });
  assert.equal(made.result.structuredContent.data.edge.verified_at, null);
  const dated = { expected_rev: 1, patch: { verified_at: OFFICIAL.verifiedAt, kind: 'close' } };
  assert.equal((await core('PATCH', '/edges/dated', dated)).result.structuredContent.ok, true);
  assert.equal(app.research().edges.find((e) => e.id === 'dated').kind, 'close');
  assert.equal(app.research().edges.find((e) => e.id === 'dated').verified_at, null);
});

test('when the user checks or unchecks only the row, the note shows it and the next save keeps it', (t) => {
  const app = openApp(t);
  const repo = app.coordinator.researchRepo;
  put(app.store, 'research', 'livelists', { id: 'due', name: 'Due' });
  for (const [collection, id] of [
    ['items', 'tulips'],
    ['livelists', 'due'],
    ['items', 'roses'],
  ]) {
    const shown = () => app.store.get('research', collection, id);
    const move = (x) => {
      const record = { ...shown(), topic: 'garden', rev: (shown().rev || 0) + 1, x };
      app.store.save({ zone: 'research', collection, id, record, source: 'page' });
    };
    const isOn = rowOf(app, id).trust_status === 'official';
    for (const trust_status of isOn ? ['not checked', 'official'] : ['official', 'not checked']) {
      const row = rowOf(app, id);
      const confirmDigest = trust_status === 'official' ? computeConfirmDigest(row) : null;
      repo.updateNode(row.id, row.rev, { trust_status }, { actorKind: 'human', confirmDigest });
      assert.equal(shown().trust_status ?? 'not checked', trust_status, id);
      assert.equal(Boolean(shown().verifiedAt), trust_status === 'official', id);
      for (const x of [5, 6]) {
        move(x);
        assert.equal(rowOf(app, id).trust_status, trust_status, `${id} after a move`);
        assert.equal(shown().trust_status ?? 'not checked', trust_status, id);
      }
    }
  }
});

test('an assistant that changes one field leaves every other field as it was', async (t) => {
  const app = openApp(t);
  put(app.store, 'research', 'livelists', { id: 'due', name: 'Due', ...OFFICIAL });
  const BY_CHECK = ['trust_status', 'verified_at', 'updated_at', 'updated_by_kind', 'rev'];
  // Taking a check away also changes the copies of it, so those are left out of the comparison.
  const content = (row) => {
    const { trust_status: _t, status: _s, verifiedAt: _v, ...rest } = JSON.parse(row.content_json);
    const { _lens_meta, ...props } = JSON.parse(row.properties_json);
    return { rest, props, name: _lens_meta?.name };
  };
  for (const id of ['tulips', 'roses', 'due', 'grow']) {
    for (const patch of [{ title: 'Renamed' }, { lifecycle_status: 'paused' }, { topic: 'pond' }]) {
      const before = rowOf(app, id);
      const { result } = await app.call('thoughtknot_core_request', {
        method: 'PATCH',
        path: `/nodes/${before.id}`,
        body: { expected_rev: before.rev, patch },
      });
      assert.equal(result.structuredContent.ok, true, id);
      const after = rowOf(app, id);
      assert.deepEqual(content(after), content(before), id);
      const changed = Object.keys(after).filter((k) => after[k] !== before[k] && !BY_CHECK.includes(k));
      assert.deepEqual(
        changed.filter((k) => !['content_json', 'properties_json'].includes(k)),
        Object.keys(patch),
        id,
      );
    }
  }
});

test('an assistant is never told that a change was saved when it was not', async (t) => {
  const app = openApp(t);
  for (const name of ['store', 'etag', 'rev', 'control', 'verified_at']) {
    put(app.store, 'research', 'sections', {
      id: `s-${name}`,
      name: 'S',
      properties: { [name]: 'Tesco' },
      ...OFFICIAL,
    });
    const args = { id: `s-${name}`, title: 'S', topic: 'garden', kind: 'section', properties: { [name]: 'Aldi' } };
    await app.change('thoughtknot_propose_container', args);
    const row = rowOf(app, `s-${name}`);
    assert.equal(JSON.parse(row.properties_json)[name], 'Aldi');
    assert.equal(row.trust_status, 'not checked');
  }
  const change = { collection: 'items', id: 'roses', record: { store: 'Aldi' } };
  assert.equal((await app.call('thoughtknot_propose_record', change)).result.isError, true);
  const batch = { collection: 'items', records: [{ id: 'roses', name: 'Roses' }] };
  assert.match((await app.call('thoughtknot_propose_record', batch)).result.content[0].text, /Read it first/);
});

test('the older file-based store has no bin, so deleting an item there keeps its last version', async (t) => {
  const dir = makeDir(t);
  const store = new VaultStore(path.join(dir, 'vault'), { autoLockMs: 0 });
  t.after(() => store.close());
  put(store, 'research', 'items', { id: 'roses', name: 'Roses', note: 'Prune in July' });
  const configDir = path.join(dir, 'config');
  const handler = createStudioMcpHandler({
    vaultRoot: path.join(dir, 'vault'),
    store,
    settingsStore: new AppSettingsStore({ configDir }),
    configPath: path.join(configDir, 'studio.json'),
    getSetupStatus: () => ({ needsSetup: false, issues: [] }),
  });
  const params = { name: 'thoughtknot_app_delete', arguments: { collection: 'items', id: 'roses' } };
  await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });
  assert.equal(store.get('research', 'items', 'roses'), null);
  const [kept] = store.list('research', 'journal').filter((j) => j.recordId === 'roses');
  assert.deepEqual([kept?.action, kept?.before.note], ['delete', 'Prune in July']);
});

test('the older file-based store also leaves the check alone when nothing changed', (t) => {
  const store = new VaultStore(makeDir(t), { autoLockMs: 0 });
  t.after(() => store.close());
  put(store, 'research', 'items', { id: 'roses', name: 'Roses', ...OFFICIAL });
  const save = (record) =>
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'roses',
      record: { topic: 'garden', ...record },
      source: 'ai',
    });
  save({ id: 'roses', name: 'Roses', rev: 2, trust_status: 'not checked' });
  assert.equal(store.get('research', 'items', 'roses').trust_status, 'official');
  save({ id: 'roses', name: 'Other', rev: 3, trust_status: 'not checked' });
  assert.equal(store.get('research', 'items', 'roses').trust_status, 'not checked');
});

test('an item that moved up when its note was deleted has a place of its own to save', async (t) => {
  const app = openApp(t);
  const { store } = app;
  const { studioDb } = store._requireRepo('research');
  const save = (record, source = 'mcp_app') =>
    store.save({
      zone: 'research',
      collection: 'placements',
      id: record.id,
      record: { topic: 'garden', ...record },
      source,
    });
  put(store, 'research', 'topics', { id: 'shed', name: 'Shed', role: 'container', default_layout: 'spatial' });
  save({ id: 'beds-in-shed', parent_id: 'topics/shed', child_id: 'sections/beds', order_idx: 0 });
  save({ id: 'roses-in-beds', page: 'beds', at: 4, el: { c: 'items', id: 'roses' }, order_idx: 4 });
  const roses = () => store.list('research', 'placements').filter((p) => String(p.el?.id) === 'roses');
  const shed = store.get('research', 'placements', 'beds-in-shed').parent_id;
  store.delete('research', 'sections', 'beds');
  const [moved] = roses();
  assert.equal(moved.parent_id, shed);
  assert.notEqual(moved.id, 'roses-in-beds');
  assert.equal(moved.page, undefined);
  save({ ...moved, order_idx: 9 });
  assert.deepEqual(
    roses().map((p) => [p.parent_id, p.order_idx]),
    [[shed, 9]],
  );
  const again = { id: 'roses', name: 'Roses', topic: 'garden', parent_id: 'topics/shed', order_idx: 2 };
  assert.equal((await app.call('thoughtknot_propose_note', again)).result.isError, undefined);
  assert.equal(roses().length, 1);
  const beds = listBin(studioDb).items.find((n) => n.title === 'Beds');
  putBackNode(studioDb, beds.id);
  assert.deepEqual(
    roses().map((p) => [p.parent_id, p.id]),
    [[beds.id, 'roses-in-beds']],
  );
});

test('an assistant running intake on a deleted file keeps the file and brings nothing back', async (t) => {
  const app = openApp(t);
  const { store } = app;
  const zoneDir = store.zoneDir('research');
  const drop = () => {
    fs.mkdirSync(path.join(zoneDir, 'inbox'), { recursive: true });
    fs.writeFileSync(path.join(zoneDir, 'inbox', 'soil.md'), 'Soil notes');
  };
  const run = async () => (await app.call('thoughtknot_intake_run', { topic: 'garden' })).result.structuredContent;
  drop();
  const [{ id, source_file: file }] = (await run()).items;
  store.delete('research', 'items', id);
  drop();
  const again = await run();
  assert.deepEqual([again.ingested, again.quarantined], [0, 1]);
  assert.equal(store.get('research', 'items', id), null);
  assert.ok(fs.existsSync(path.join(zoneDir, file)), 'the deleted item still has its file, for putting back');
});

test('the older versions of a deleted note wait in the bin with it, so none is restored over it', async (t) => {
  const app = openApp(t);
  for (const [i, note] of ['old', 'newer', 'newest'].entries()) {
    const record = { id: 'hose', name: 'Hose', topic: 'garden', note, rev: i + 1 };
    await app.change('thoughtknot_app_save', { collection: 'items', record });
  }
  const versions = () => app.store.list('research', 'journal').filter((v) => v.recordId === 'hose');
  const { id: versionId } = versions().find((v) => v.before?.note === 'old');
  await app.call('thoughtknot_app_delete', { collection: 'items', id: 'hose' });
  assert.equal(versions().length, 0);
  assert.match((await app.call('thoughtknot_app_restore', { versionId })).result.content[0].text, /not found/);
  putBackNode(app.coordinator.researchDb, 'hose');
  assert.equal(
    (await app.call('thoughtknot_app_restore', { versionId, started_from: rowOf(app, 'hose').rev })).result.isError,
    undefined,
  );
  assert.equal(app.store.get('research', 'items', 'hose').note, 'old');
});

test('capturing the same words again does not bring back what the user deleted', async (t) => {
  const app = openApp(t);
  const capture = () =>
    app.call('thoughtknot_capture_reference', { title: 'Leaflet', bodyText: 'Water weekly', topic: 'garden' });
  await capture();
  const { id } = app.store.list('research', 'sources').find((s) => s.title === 'Leaflet');
  app.store.delete('research', 'sources', id);
  const { result } = await capture();
  assert.equal(result.isError, true);
  assert.doesNotMatch(JSON.stringify(result), /delet|\bbin\b/i);
  assert.equal(app.store.get('research', 'sources', id), null);
  assert.equal(listBin(app.coordinator.researchDb).count, 1);
});

test('a deleted topic stays deleted, and notes can still be saved under its name', async (t) => {
  const app = openApp(t);
  const { store } = app;
  store.delete('research', 'topics', 'garden');
  for (const [tool, args] of [
    ['thoughtknot_propose_note', { id: 'by-ai', name: 'Mulch', note: 'Bark', topic: 'garden' }],
    ['thoughtknot_app_save', { collection: 'items', record: { id: 'by-hand', name: 'Hose', topic: 'garden' } }],
    ['thoughtknot_capture_reference', { title: 'Card', bodyText: 'Sow in April', topic: 'garden' }],
  ]) {
    const { result } = await app.call(tool, args);
    assert.equal(result.isError, undefined, `${tool}: ${JSON.stringify(result.content)}`);
  }
  assert.ok(store.get('research', 'items', 'by-ai') && store.get('research', 'items', 'by-hand'));
  assert.equal(store.get('research', 'topics', 'garden'), null);
});

test('a note taken out of its topic stays out when it is saved again, unless a note to put it in is named', async (t) => {
  const app = openApp(t);
  const { store } = app;
  const propose = (more = {}) =>
    app.change('thoughtknot_propose_note', { id: 'mulch', name: 'Mulch', note: 'Bark', topic: 'garden', ...more });
  const places = () => store.list('research', 'placements').filter((p) => String(p.child_id).endsWith('mulch'));
  await propose();
  assert.equal(places().length, 1);
  store.delete('research', 'placements', places()[0].id);
  for (const { result } of [
    await propose({ note: 'Straw' }),
    await app.change('thoughtknot_app_save', {
      collection: 'items',
      record: { ...store.get('research', 'items', 'mulch'), note: 'Leaves', rev: 9 },
    }),
  ])
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
  assert.equal(store.get('research', 'items', 'mulch').note, 'Leaves');
  assert.equal(places().length, 0);
  assert.equal((await propose({ parent_id: 'topics/garden' })).result.isError, undefined);
  assert.equal(places().length, 1);
});

test('a page can shrink and grow again, and the log names the tool that removed its place', async (t) => {
  const app = openApp(t);
  const publish = (...ids) =>
    app.change('thoughtknot_propose_page', {
      id: 'weekly',
      title: 'Weekly',
      topic: 'garden',
      placements: ids.map((id) => ({ store: 'items', id })),
    });
  for (const ids of [['roses', 'tulips'], ['roses'], ['roses', 'tulips'], ['roses'], ['roses', 'tulips']]) {
    const { result } = await publish(...ids);
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    const shown = app.store.list('research', 'placements').filter((p) => p.page === 'weekly');
    assert.deepEqual(shown.map((p) => p.el.id).toSorted(), ids.toSorted());
  }
  const removed = app.research().revisions.filter((r) => r.table_name === 'placements' && r.op === 'delete');
  assert.deepEqual([...new Set(removed.map((r) => r.actor_kind))], ['ai']);
});

test('drafting a mission again leaves out what the user deleted and saves the rest', async (t) => {
  const app = openApp(t);
  const { store } = app;
  put(store, 'research', 'items', { id: 'lawn', kind: 'finding', name: 'Lawn', ...OFFICIAL });
  put(store, 'research', 'items', { id: 'pond', kind: 'finding', name: 'Pond', ...OFFICIAL });
  const draft = async () => (await app.call('thoughtknot_draft_mission', { topic: 'garden', save: true })).result;
  const first = (await draft()).structuredContent;
  assert.ok(first.goals.length > 1, 'more than one goal is drafted');
  const [gone, kept] = first.goals.map((g) => g.id);
  store.delete('research', 'goals', gone);
  store.delete('research', 'relations', first.relations.find((r) => r.from.includes(kept) || r.to.includes(kept)).id);
  const again = await draft();
  assert.equal(again.isError, undefined, JSON.stringify(again.content));
  assert.equal(store.get('research', 'goals', gone), null);
  assert.ok(store.get('research', 'goals', kept));
});

test('a watcher leaves what the user deleted alone, and still does its job', async (t) => {
  const app = openApp(t);
  const { store } = app;
  const watcher = createWatcherFromTemplate('cyber-acsc', {
    id: 'daily',
    enabled: true,
    topic: 'garden',
    applicability: { use_assets: false, keywords: ['openssl'], min_severity: 'low' },
    analysis: { mode: 'deterministic', raise_risks_at: 'low', raise_signals_at: 'low' },
  });
  saveWatcher(store, { watcher });
  const run = (hour, ...numbers) => {
    const items = numbers.map(
      (n) =>
        `<item><title>OpenSSL CVE-2026-777${n}</title><link>https://www.cyber.gov.au/${n}</link><description>Patch OpenSSL.</description></item>`,
    );
    const feed = Buffer.from(`<rss><channel><title>A</title>${items.join('')}</channel></rss>`);
    const fetchImpl = async () => ({ ok: true, status: 200, arrayBuffer: async () => feed });
    return runWatcher(store, { watcherId: 'daily', fetchImpl, nowIso: `2026-12-29T0${hour}:00:00.000Z` });
  };
  const first = await run(1, 1);
  assert.ok(first.page_id && first.risks_created.length && first.signals_created.length, JSON.stringify(first));
  const source = store.list('research', 'sources').find((s) => /7771/.test(s.title));
  const gone = [
    ['pages', first.page_id],
    ['risks', first.risks_created[0]],
    ['feeds', first.signals_created[0]],
    ['items', first.artefact_id],
    ['sources', source.id],
  ];
  for (const [collection, id] of gone) store.delete('research', collection, id);
  const again = await run(1, 1);
  assert.deepEqual([again.captured_sources, again.duplicates], [0, 1]);
  const next = await run(2, 1, 2);
  assert.equal(next.captured_sources, 1);
  assert.ok(store.get('research', 'items', next.artefact_id), 'the new brief is saved');
  assert.equal(next.page_id, null);
  for (const [collection, id] of gone) assert.equal(store.get('research', collection, id), null, `${collection}/${id}`);
});

test('older versions of a deleted item are hidden from every tool, and come back with the item', async (t) => {
  const app = openApp(t);
  const { store } = app;
  const save = (id, note, rev = 2) =>
    app.change('thoughtknot_app_save', { collection: 'items', record: { id, topic: 'garden', name: id, note, rev } });
  await save('tulips', 'Lift the walnut bulbs');
  await save('tulips', 'Leave them in', 3);
  await save('roses-2', 'A second row');
  const reads = async () =>
    JSON.stringify([
      await app.call('thoughtknot_app_snapshot'),
      await app.call('open_thoughtknot'),
      await app.call('thoughtknot_list', { collection: 'journal' }),
      await app.call('thoughtknot_search', { query: 'walnut' }),
      await app.call('thoughtknot_core_request', { path: '/nodes?kind=journal&limit=1000' }),
      await app.call('thoughtknot_core_request', { path: '/search?q=walnut' }),
      await app.call('thoughtknot_core_request', { path: '/revisions?limit=2000' }),
    ]);
  const versions = () => store.list('research', 'journal').map((v) => v.recordId);
  assert.match(await reads(), /walnut bulbs/);
  assert.deepEqual(versions().toSorted(), ['roses-2', 'tulips', 'tulips']);

  await app.call('thoughtknot_app_delete', { collection: 'items', id: 'tulips' });
  assert.doesNotMatch(await reads(), /walnut bulbs|Leave them in/);
  assert.deepEqual(versions(), ['roses-2']);
  const { researchDb } = app.coordinator;
  const { items } = listBin(researchDb);
  assert.deepEqual([items.length, items[0].title], [1, 'tulips'], 'the versions are not listed as items of their own');

  putBackNode(researchDb, items[0].id);
  assert.deepEqual(versions().toSorted(), ['roses-2', 'tulips', 'tulips']);
  assert.equal(listBin(researchDb).count, 0);
});

test('no tool can empty the bin, or undo as the user', async (t) => {
  const app = openApp(t);
  const repo = app.coordinator.researchRepo;
  const DAY_MS = 86_400_000;
  repo.createNode({
    id: 'closed',
    role: 'container',
    kind: 'view',
    title: 'Closed',
    topic: 'garden',
    persistence: 'ephemeral',
  });
  const core = (method, target, body = {}) => app.call('thoughtknot_core_request', { method, path: target, body });
  await core('POST', '/surfaces/close', { id: 'closed', ttl_days: -1 });
  assert.equal(repo.getNode('closed').bin_state, 'binned');
  const expires = Date.parse(repo.getNode('closed').expires_at);
  assert.ok(expires > Date.now() + 29 * DAY_MS);

  app.store.delete('research', 'items', 'tulips');
  const rows = () => app.research().nodes.map((n) => `${n.id} ${n.deleted_at}`);
  const before = rows();
  const { revisions } = (await core('GET', '/revisions')).result.structuredContent.data;
  const roses = rowOf(app, 'roses');
  const history = app.research().revisions.length;

  for (const [method, target, body] of [
    ['DELETE', `/nodes/${roses.id}?purge=true`],
    ['POST', '/surfaces/prune', { now: new Date(expires + DAY_MS).toISOString() }],
    ['POST', '/surfaces/prune', {}],
    ['POST', '/bin/empty', { as_at: 1e9 }],
    ['POST', '/%62in/empty', { as_at: 1e9 }],
    ['POST', '/revisions/compact', { older_than_iso: '2099-01-01T00:00:00.000Z' }],
    ['POST', '/revisions/revert', { record_id: roses.id, target_rev_id: revisions[0].rev_id, actor_kind: 'human' }],
    ['POST', '/revisions/%72evert', { record_id: roses.id, target_rev_id: revisions[0].rev_id }],
    ['POST', '/surfaces/promote', { id: 'closed', expected_rev: 2 }],
  ]) {
    await core(method, target, body);
    assert.deepEqual(rows(), before, `${method} ${target}`);
    assert.equal(repo.getNode('closed').bin_state, 'binned', `${method} ${target}`);
    assert.equal(app.research().revisions.length, history, `${method} ${target}`);
  }

  // Bringing back an older version of a checked note never brings back the check.
  const pass = windowPass(path.join(app.dir, 'config'));
  await app.call('thoughtknot_app_save', {
    window_pass: pass,
    collection: 'items',
    record: { ...app.store.get('research', 'items', 'roses'), rev: 5, note: 'Changed' },
  });
  const version = app.store.list('research', 'journal').find((v) => v.recordId === 'roses');
  assert.equal(version.before.trust_status, 'official');
  await app.call('thoughtknot_app_restore', { versionId: version.id, window_pass: pass });
  assert.equal(app.store.get('research', 'items', 'roses').note, 'Prune in July');
  assert.equal(rowOf(app, 'roses').trust_status, 'not checked');
});

test('a request to the local page without a signed-in session gets nothing and changes nothing', async (t) => {
  const dir = makeDir(t);
  const { server, store } = createStudioServer({
    vaultRoot: path.join(dir, 'vault'),
    configDir: path.join(dir, 'config'),
    researchKeyHex: KEY,
    dbPollMs: 0,
    autoLockMs: 0,
  });
  const { coordinator } = store;
  store.keyRing.init(PASSPHRASE);
  fillResearch(store);
  fillPrivate(store, coordinator);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const vaults = () => [dumpVault(coordinator.researchDb.db), dumpVault(coordinator.privateDb.db)];
  const before = vaults();

  const zoneRoutes = ['research', 'private'].flatMap((zone) => [
    ['GET', `/api/zones/${zone}/collections/items`],
    ['GET', `/api/zones/${zone}/collections/items/roses`],
    ['PUT', `/api/zones/${zone}/collections/items/roses`, { id: 'roses', name: 'Changed', topic: 'garden', rev: 9 }],
    ['DELETE', `/api/zones/${zone}/collections/items/roses`],
    ['GET', `/api/zones/${zone}/search?q=roses`],
    ['GET', `/api/core/${zone}/nodes`],
    ['GET', `/api/core/${zone}/nodes/plain`],
    ['POST', `/api/core/${zone}/nodes/query`, { query: { limit: 200 } }],
    ['PATCH', `/api/core/${zone}/nodes/plain`, { expected_rev: 1, patch: { trust_status: 'official' } }],
    ['DELETE', `/api/core/${zone}/nodes/plain?purge=true`],
    ['GET', `/api/core/${zone}/revisions`],
    ['POST', `/api/core/${zone}/revisions/compact`, {}],
    ['POST', `/api/core/${zone}/surfaces/prune`, {}],
  ]);
  const routes = [
    ...zoneRoutes,
    ['GET', '/api/status'],
    ['GET', '/api/events'],
    ['GET', '/api/host/confirms'],
    ['GET', '/api/host/settings'],
    ['GET', '/api/host/external-tokens'],
    ['POST', '/api/host/vault/unlock', { passphrase: PASSPHRASE }],
    ['POST', '/api/host/vault/recover', { recoveryKey: 'ab'.repeat(32), newPassphrase: PASSPHRASE }],
    ['POST', '/api/host/vault/lock', {}],
    ['POST', '/api/host/import', {}],
    ['POST', '/api/thoughtknot/rpc', { name: 'thoughtknot_get', arguments: { collection: 'items', id: 'roses' } }],
    ['GET', '/api/sqlcipher/search?q=roses'],
    ['GET', '/api/ai/models'],
    ['POST', '/api/ai/chat', { messages: [] }],
    ['GET', '/api/anything-added-later'],
  ];
  const strangers = [{}, { cookie: 'tk_sid=guess', 'x-thoughtknot-csrf': 'guess' }];
  for (const headers of strangers) {
    for (const [method, route, body] of routes) {
      const res = await fetch(base + route, {
        method,
        headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
      });
      assert.equal(res.status, 403, `${method} ${route}`);
      assert.deepEqual(await res.json(), { code: 'auth', error: 'Session sign-in required.' }, `${method} ${route}`);
    }
  }
  assert.equal(store.keyRing.isUnlocked(), true);
  assert.deepEqual(vaults(), before);
});

test('an assistant learns only that something is hidden where a text shows a note that it can not read', async (t) => {
  const shown = (id, as = 'table') => writeEmbed({ id, as });
  const app = openApp(t, { fill: fillPrivate });
  // A dated copy stays hidden, also of a note that it may read now, because the copy can hold what was private then.
  const copy = writeEmbed({ id: 'tulips', as: 'table', kept: 'kept-1' });
  // The second place of a note has a number. Which view it shows stands nowhere in the words.
  const second = writeEmbed({ id: 'tulips', as: 'card', n: 2 });
  const hidden = writeEmbed({ id: 'only-private', as: 'table', n: 1 });
  const note = [
    'Before',
    shown('tulips', 'card'),
    second,
    hidden,
    shown('only-private'),
    shown('never-there'),
    copy,
    'After',
  ].join('\n\n');
  put(app.store, 'research', 'items', { id: 'report', kind: 'note', name: 'Report', note });
  const isClean = (answer, what) => {
    const text = JSON.stringify(answer);
    assert.doesNotMatch(text, /only-private|never-there|kept-1|as=table|Shown here: table/, what);
    return text;
  };
  const reads = [
    ['thoughtknot_get', { collection: 'items', id: 'report' }],
    ['thoughtknot_list', { collection: 'items' }],
    ['thoughtknot_search', { query: 'Report' }],
    ['thoughtknot_app_snapshot', {}],
    ['thoughtknot_core_request', { method: 'GET', path: '/nodes/report' }],
    ['thoughtknot_core_query', { sql: 'SELECT id, content_json FROM nodes' }],
  ];
  for (const [name, args] of reads) isClean(await app.call(name, args), name);
  assert.match(isClean(await app.call(...reads[4])), /tulips/);
  const got = isClean(await app.call('thoughtknot_get', { collection: 'items', id: 'report' }));
  assert.ok(got.includes(shown('tulips', 'card')) && got.includes(second), 'what it can read stays as it is');
  assert.equal(got.split(HIDDEN).length > 3, true, 'each of the others says only that something is hidden');
  assert.doesNotMatch(got, /Plant in May/, 'and nothing of the note itself is put in');

  // The index puts signs around the words that are found, and can start a line in the middle.
  put(app.store, 'research', 'items', {
    id: 'pay',
    kind: 'note',
    name: 'Pay',
    note: `Aardvark ${'and more '.repeat(9)}\n\n${shown('only-private')}\n\nA zebra`,
  });
  for (const query of ['shown', 'shown tk', 'tk', 'table', 'zebra', 'aardvark', 'private', 'here zebra']) {
    const text = JSON.stringify(await app.call('thoughtknot_search', { query }));
    assert.doesNotMatch(text, /only\W*private|as=|table\W+tk/, query);
  }
  assert.match(JSON.stringify(await app.call('thoughtknot_search', { query: 'zebra' })), /\[zebra\]/);
  // Nor does it find a note by what is hidden in it.
  for (const q of ['only-private', 'never-th', 'kept=', 'kept-1', 'as=table']) {
    const text = JSON.stringify(
      await app.call('thoughtknot_core_request', { path: `/search?q=${encodeURIComponent(q)}` }),
    );
    assert.doesNotMatch(text, /Report|Aardvark/, q);
    assert.match(text, /\\"count\\":0|"count":0/, q);
  }

  // What it was not shown can't be saved over.
  const report = () => app.research().nodes.find((n) => n.id === 'report');
  const before = report();
  const back = await app.call('thoughtknot_propose_note', { id: 'report', name: 'Report', note: `Mine\n\n${HIDDEN}` });
  assert.equal(back.result.isError, true);
  const { rev } = before;
  const mine = { name: 'Report', note: 'Mine' };
  const content = { note: 'Mine', summary: 'Mine' };
  for (const [name, args] of [
    ['thoughtknot_propose_note', { id: 'report', started_from: rev, ...mine }],
    [
      'thoughtknot_core_request',
      {
        method: 'PATCH',
        path: '/nodes/report',
        body: { expected_rev: rev, patch: { content_json: content } },
      },
    ],
  ]) {
    const left = await app.call(name, args);
    assert.match(JSON.stringify(left), /they stay/, name);
  }
  assert.deepEqual(report(), before);

  // A note that is deleted later is hidden from then on, and the user's own window still has every line.
  app.store.delete('research', 'items', 'tulips');
  assert.doesNotMatch(JSON.stringify(await app.call(...reads[0])), /tk:note/);
  const pass = windowPass(path.join(app.dir, 'config'));
  const own = JSON.stringify(await app.call(reads[0][0], { ...reads[0][1], window_pass: pass }));
  for (const line of [shown('tulips', 'card'), shown('only-private'), copy]) assert.ok(own.includes(line));
});

test('an assistant gets a link to a spot, with codes only, and one answer for what is private, hidden or missing', async (t) => {
  const app = openApp(t, { fill: fillPrivate });
  const line = writeEmbed({ id: 'only-private', as: 'table' });
  const note = `Order the timber.\n\n- [ ] Paint the door twice\n\n${line}\n\nPaint the door again.`;
  put(app.store, 'research', 'items', { id: 'timber', kind: 'note', name: 'Shed plan', note });
  const link = async (args) => {
    const { result } = await app.call('thoughtknot_link', args);
    return result.isError ? { error: result.content[0].text } : result.structuredContent;
  };
  const { link: spot } = await link({ note: 'timber', words: 'Paint the door twice' });
  assert.match(spot, /^http:\/\/localhost:\d+\/app\?note=timber&at=spot-[\w-]+$/);
  assert.deepEqual(await link({ note: 'timber', words: 'Paint the door twice' }), { link: spot }, 'the same each time');
  assert.match((await link({ note: 'items/timber', at: 'roses' })).link, /\?note=timber&at=roses$/);
  assert.match((await link({ note: 'timber' })).link, /\?note=timber$/);
  const remark = { method: 'POST', path: '/comments', body: { node_id: 'roses', body: 'Which yard?' } };
  const { comment } = (await app.call('thoughtknot_core_request', remark)).result.structuredContent.data;
  assert.ok((await link({ note: 'roses', at: comment.id })).link.endsWith(`?note=roses&at=${comment.id}`));
  const before = app.research().nodes;
  assert.match((await link({ note: 'timber', at: new URL(spot).searchParams.get('at') })).link, /at=spot-/);
  assert.match((await link({ note: 'timber', words: 'Paint the door' })).error, /more than once/);
  const answers = [];
  for (const args of [
    { note: 'only-private' },
    { note: 'never-there' },
    { note: 'timber', at: 'only-private' },
    { note: 'timber', at: 'never-there' },
    { note: 'timber', words: 'only-private' },
    { note: 'timber', words: '[Shown here: table]' },
    { note: 'timber', words: '[Shown here: chart]' },
    { note: 'timber', words: 'Not in it' },
  ])
    answers.push(await link(args));
  assert.deepEqual([...new Set(answers.map((one) => JSON.stringify(one)))].length, 1, JSON.stringify(answers));
  assert.match(answers[0].error, /no such note or spot/);
  const at = note.indexOf('[Shown here');
  const body = { node_id: 'timber', part: 'note', start: at, end: at + 11, words: '[Shown here' };
  const asked = await app.call('thoughtknot_core_request', { method: 'POST', path: '/spots', body });
  assert.match(JSON.stringify(asked), /no longer in the note/);
  assert.deepEqual(app.research().nodes, before, 'the notes stay as they were');
});

test('the reasons of a note stay with it, and one that names what an assistant can not read is left out', async (t) => {
  const app = openApp(t, { fill: fillPrivate });
  const content = () => JSON.parse(app.research().nodes.find((n) => n.id === 'bulbs').content_json);
  const given = [
    { words: 'Plant in May', why: 'The guide says so', from: '[Tulips](tk:note/tulips)', ruled_out: 'Pots' },
    { why: 'Asked for it' },
  ];
  const args = { id: 'bulbs', name: 'Bulbs', note: 'Plant in May' };
  await app.call('thoughtknot_propose_note', { ...args, reasons: given });
  const [first, whole] = Object.values(content().reasons);
  assert.deepEqual([first, whole], given);

  // One for the same words takes the place of the first, the others stay, and a change of the words alone keeps them.
  const from = () => app.research().nodes.find((n) => n.id === 'bulbs').rev;
  const again = [{ words: 'Plant in May', why: 'It is cooler then' }];
  await app.call('thoughtknot_propose_note', { ...args, started_from: from(), reasons: again });
  await app.call('thoughtknot_propose_note', { ...args, started_from: from(), note: 'Plant in May or June' });
  assert.deepEqual(Object.values(content().reasons), [again[0], whole]);

  // The user writes one that names a note this assistant can't read.
  const record = { ...content(), id: 'bulbs' };
  const secret = { why: 'Because of the aardvark', from: '[Plan](tk:note/only-private)' };
  put(app.store, 'research', 'items', { ...record, rev: from() + 1, reasons: { ...record.reasons, mine: secret } });
  for (const [name, more] of [
    ['thoughtknot_get', { collection: 'items', id: 'bulbs' }],
    ['thoughtknot_list', { collection: 'items' }],
    ['thoughtknot_search', { query: 'aardvark' }],
    ['thoughtknot_app_snapshot', {}],
    ['thoughtknot_core_request', { method: 'GET', path: '/nodes/bulbs' }],
    ['thoughtknot_core_request', { method: 'GET', path: '/revisions' }],
  ]) {
    const text = JSON.stringify(await app.call(name, more)).replace('"query":"aardvark"', '');
    assert.doesNotMatch(text, /because of the|only-private|"mine"/i, `${name} ${more.path ?? ''}`);
  }
  const read = JSON.stringify(await app.call('thoughtknot_get', { collection: 'items', id: 'bulbs' }));
  assert.match(read, /It is cooler then/, 'the others are read as before');
  const hits = async (query) => (await app.call('thoughtknot_search', { query })).result.structuredContent;
  assert.doesNotMatch(JSON.stringify(await hits('aardvark')), /bulbs/i, 'a word of it does not find the note');
  assert.match(JSON.stringify(await hits('cooler')), /bulbs/i, 'a word of another one does');
  const { mine: _mine, ...others } = content().reasons;
  const body = { expected_rev: from(), patch: { content_json: { ...content(), reasons: others } } };
  const left = await app.call('thoughtknot_core_request', { method: 'PATCH', path: '/nodes/bulbs', body });
  assert.match(JSON.stringify(left), /they stay/, 'it can not take that one out either');

  // The user makes one of the assistant's own reasons name that note. The assistant can't write over it, by any way in.
  const [ownId] = Object.keys(content().reasons);
  const mixed = { ...again[0], from: '[Plan](tk:note/only-private)' };
  const next = { ...content(), id: 'bulbs', rev: from() + 1, reasons: { ...content().reasons, [ownId]: mixed } };
  put(app.store, 'research', 'items', next);
  const over = { ...content().reasons, [ownId]: { ...again[0], why: 'Never mind' } };
  const written = await app.call('thoughtknot_core_request', {
    ...{ method: 'PATCH', path: '/nodes/bulbs' },
    body: { expected_rev: from(), patch: { content_json: { ...content(), reasons: over } } },
  });
  assert.match(JSON.stringify(written), /they stay/);
  for (const why of ['It rains more', 'It rains less']) {
    await app.call('thoughtknot_propose_note', { ...args, started_from: from(), reasons: [{ ...again[0], why }] });
    assert.deepEqual(content().reasons[ownId], mixed);
    const now = Object.values(content().reasons).filter((one) => one.words === 'Plant in May');
    assert.deepEqual(now.map((one) => one.why).sort(), ['It is cooler then', why], 'its own goes beside it, once');
  }

  // A long note is cut off in the text of the answer, also in the middle of a reason.
  const long = { why: 'So', affects: `An aardvark ${'digs '.repeat(780)}`, from: '[Plan](tk:note/only-private)' };
  const big = { ...content(), id: 'bulbs', rev: from() + 1, note: 'Dig. '.repeat(1800), reasons: { long } };
  put(app.store, 'research', 'items', big);
  assert.doesNotMatch(
    JSON.stringify(await app.call('thoughtknot_get', { collection: 'items', id: 'bulbs' })),
    /aardvark/,
  );

  // A reason that names the same note does not stand in for the place in the words.
  const place = '[Tulips](tk:note/tulips)';
  const both = { ...content(), rev: from() + 1, note: `See ${place}`, reasons: { a: { why: 'So', from: place } } };
  put(app.store, 'research', 'items', { ...both, id: 'bulbs' });
  const without = await app.call('thoughtknot_core_request', {
    ...{ method: 'PATCH', path: '/nodes/bulbs' },
    body: { expected_rev: from(), patch: { content_json: { ...content(), note: 'See nothing' } } },
  });
  assert.match(JSON.stringify(without), /they stay/);

  // A container takes them too.
  const box = { id: 'beds-3', title: 'Beds', topic: 'garden', kind: 'section', reasons: [{ why: 'You asked for it' }] };
  await app.call('thoughtknot_propose_container', box);
  const held = JSON.parse(app.research().nodes.find((n) => n.id === 'beds-3').content_json);
  assert.deepEqual(Object.values(held.reasons), box.reasons);

  for (const bad of ['no', [{ words: 'Plant' }], [{ why: 4 }], [{ why: 'x'.repeat(4001) }]]) {
    const out = await app.call('thoughtknot_propose_note', { ...args, started_from: from(), reasons: bad });
    assert.equal(out.result.isError, true, JSON.stringify(bad).slice(0, 40));
  }
});
