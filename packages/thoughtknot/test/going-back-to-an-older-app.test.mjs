// proves: storage_contract
// Requirements: #3348
// This copy of the app plays the older app. A made-up newer one upgrades the vault first.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { computeConfirmDigest, sha256Canonical } from '../src/core-repo-helpers.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { listViewOverrides } from '../src/core-repo-crud.mjs';
import { exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { EnvKeyProvider, deriveSubkeys } from '../src/key-ring.mjs';
import { applyMigrations, getLatestSchemaVersion, openEncryptedSqlite, openResearchDb } from '../src/sqlite-engine.mjs';
import { listMigrations } from '../src/sqlite-migrations.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { buildSaveMyViewPayload, buildUpdateDefaultPatch, resolveEffectiveView } from '../web/view-overrides.js';
import { DAY, dumpVault, fillVault, withFutureUpgrades } from './full-vault-fixture.mjs';

const KNOWN = getLatestSchemaVersion();
const TIER = 'tier2_research';
const TOO_NEW = { code: 'schema_too_new', message: /Update ThoughtKnot/ };
const ADDS_ONLY = `-- oldest_reader: ${KNOWN}
CREATE TABLE later_list (id TEXT PRIMARY KEY, name TEXT);
INSERT INTO later_list VALUES ('f-1', 'Cost');
ALTER TABLE nodes ADD COLUMN later_setting TEXT;
UPDATE nodes SET later_setting = 'from the newer app';`;
const CHANGES_THINGS = 'ALTER TABLE nodes RENAME COLUMN title TO heading;';

function setUp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-older-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const master = crypto.randomBytes(32);
  const keyProvider = new EnvKeyProvider({ keyHex: master.toString('hex') });
  const keyHex = deriveSubkeys(master, TIER).dbKeyHex;
  const dbPath = path.join(dir, 'research.sqlite');
  const open = (opts = {}) => openResearchDb({ dbPath, keyProvider, ...opts });
  const handle = open();
  fillVault(handle.db, TIER);
  handle.close();
  const raw = (fn) => {
    const db = openEncryptedSqlite(dbPath, keyHex);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };
  const upgradeWith = (...sql) =>
    raw((db) => applyMigrations(db, { privacyTier: TIER, migrations: withFutureUpgrades(dir, sql) }));
  return { dir, keyProvider, open, raw, upgradeWith };
}

test('database updates are numbered 1, 2, 3 with none missing and none used twice', () => {
  // two pull requests can each add a file with the next number, and git sees no conflict (#3384)
  const versions = listMigrations().map((m) => m.version);
  assert.deepEqual(
    versions,
    versions.map((_, i) => i + 1),
  );
});

test('an update that only adds leaves the vault open to this app, which works in it and never lowers its number', (t) => {
  const { open, raw, upgradeWith } = setUp(t);
  const meta = upgradeWith(ADDS_ONLY);
  assert.equal(meta.schema_version, String(KNOWN + 1));
  assert.equal(meta.oldest_reader_version, String(KNOWN));
  const before = raw(dumpVault);

  const looked = open({ readonly: true });
  assert.equal(looked.db.prepare("SELECT title FROM nodes WHERE id = 'plain'").get().title.startsWith('Title'), true);
  looked.close();
  open().close();
  assert.deepEqual(raw(dumpVault), before, 'opening changes nothing');

  const handle = open();
  const repo = new CoreRepository(handle);
  const ctx = { actorKind: 'human', now: '2026-12-03T00:00:00.000Z' };
  const made = repo.createNode({ id: 'made-here', role: 'element', kind: 'note', topic: 'garden', title: 'New' }, ctx);
  repo.updateNode('plain', 1, { title: 'Changed here' }, ctx);
  const checked = { ...ctx, confirmDigest: computeConfirmDigest(made) };
  assert.equal(repo.updateNode('made-here', 1, { trust_status: 'official' }, checked).trust_status, 'official');
  repo.softDeleteNode('sound', ctx);
  handle.close();

  const after = raw(dumpVault);
  assert.deepEqual(after.later_list, before.later_list);
  const metaNow = Object.fromEntries(after.vault_meta.map((r) => [r.key, r.value]));
  assert.equal(metaNow.schema_version, String(KNOWN + 1));
  assert.equal(metaNow.oldest_reader_version, String(KNOWN));
  for (const id of ['plain', 'everything', 'sound']) {
    assert.equal(after.nodes.find((n) => n.id === id).later_setting, 'from the newer app', id);
  }
  assert.equal(after.nodes.find((n) => n.id === 'plain').title, 'Changed here');
});

test('an update that changes something, or says nothing, keeps this app out and leaves the vault alone', (t) => {
  for (const later of [[CHANGES_THINGS], [ADDS_ONLY, CHANGES_THINGS], [CHANGES_THINGS, ADDS_ONLY]]) {
    const { open, raw, upgradeWith } = setUp(t);
    upgradeWith(...later);
    const before = raw(dumpVault);
    assert.throws(() => open(), TOO_NEW);
    assert.throws(() => open({ readonly: true }), TOO_NEW);
    assert.deepEqual(raw(dumpVault), before);
  }
});

test('the mark is the same whether a vault was updated one step at a time or all at once', (t) => {
  for (const [sql, mark] of [
    [[ADDS_ONLY, `-- oldest_reader: ${KNOWN}\nCREATE TABLE more (id TEXT);`], String(KNOWN)],
    [[ADDS_ONLY, 'CREATE TABLE more (id TEXT);'], undefined],
    [
      [ADDS_ONLY, 'CREATE TABLE more (id TEXT);', `-- oldest_reader: ${KNOWN}\nCREATE TABLE last (id TEXT);`],
      `${KNOWN + 2}`,
    ],
  ]) {
    const atOnce = setUp(t).upgradeWith(...sql).oldest_reader_version;
    const stepwise = setUp(t);
    let last;
    for (let i = 1; i <= sql.length; i += 1) last = stepwise.upgradeWith(...sql.slice(0, i)).oldest_reader_version;
    assert.equal(atOnce, mark);
    assert.equal(last, mark);
  }
});

test('a missing, damaged or impossible mark never lets this app in', (t) => {
  for (const bad of [null, '', '0', '-1', '1.5', 'six', `${KNOWN + 1}`, `${KNOWN + 5}`, ' 1']) {
    const { open, raw, upgradeWith } = setUp(t);
    upgradeWith(ADDS_ONLY);
    raw((db) =>
      bad === null
        ? db.prepare("DELETE FROM vault_meta WHERE key = 'oldest_reader_version'").run()
        : db.prepare("UPDATE vault_meta SET value = ? WHERE key = 'oldest_reader_version'").run(bad),
    );
    assert.throws(() => open(), TOO_NEW, `mark ${JSON.stringify(bad)}`);
  }
});

test('an update with an impossible oldest version is refused, and nothing changes', (t) => {
  for (const n of ['0', 'six', '', String(KNOWN + 2)]) {
    const { raw, upgradeWith } = setUp(t);
    const before = raw(dumpVault);
    assert.throws(() => upgradeWith(`-- oldest_reader: ${n}\nCREATE TABLE x (id TEXT);`), { code: 'schema' });
    assert.deepEqual(raw(dumpVault), before);
  }
});

test('a bundle is refused when this app could not see all of the vault, or all of the bundle', (t) => {
  const { dir, open, upgradeWith } = setUp(t);
  const old = open();
  const bundle = path.join(dir, 'bundle');
  const manifest = exportCanonicalBundle(old, bundle);
  old.close();
  upgradeWith(ADDS_ONLY);
  const handle = open();
  t.after(() => handle.close());
  const before = dumpVault(handle.db);
  assert.throws(() => exportCanonicalBundle(handle, path.join(dir, 'partial')), TOO_NEW);
  assert.equal(fs.existsSync(path.join(dir, 'partial')), false);
  assert.throws(() => importCanonicalBundle(bundle, handle), TOO_NEW);
  assert.deepEqual(dumpVault(handle.db), before);

  const same = setUp(t).open();
  t.after(() => same.close());
  const { bundle_sha256: _old, ...body } = { ...manifest, schema_version: KNOWN + 1 };
  fs.writeFileSync(
    path.join(bundle, 'manifest.json'),
    JSON.stringify({ ...body, bundle_sha256: sha256Canonical(body) }),
  );
  assert.throws(() => importCanonicalBundle(bundle, same), TOO_NEW);
});

test('bringing in an older bundle keeps the format of the vault it goes into', (t) => {
  const { dir, open, raw } = setUp(t);
  const handle = open();
  const bundle = path.join(dir, 'older');
  exportCanonicalBundle(handle, bundle);
  handle.close();
  const file = path.join(bundle, 'tables', 'vault_meta.jsonl');
  const older = fs.readFileSync(file, 'utf8').replace(`"value":"${KNOWN}"`, `"value":"${KNOWN - 1}"`);
  assert.ok(older.includes(`"value":"${KNOWN - 1}"`));
  fs.writeFileSync(file, older);
  const { bundle_sha256: _old, ...body } = JSON.parse(fs.readFileSync(path.join(bundle, 'manifest.json'), 'utf8'));
  body.schema_version = KNOWN - 1;
  body.table_hashes.vault_meta = crypto.createHash('sha256').update(older).digest('hex');
  fs.writeFileSync(
    path.join(bundle, 'manifest.json'),
    JSON.stringify({ ...body, bundle_sha256: sha256Canonical(body) }),
  );

  const formatOf = (vault) =>
    vault.vault_meta
      .map((r) => (typeof r === 'string' ? r : JSON.stringify(r)))
      .filter((r) => /schema|migration/.test(r));
  const before = formatOf(raw(dumpVault));
  const target = open();
  importCanonicalBundle(bundle, target);
  target.close();
  assert.deepEqual(formatOf(raw(dumpVault)), before);
});

test('layout settings from a newer app are not offered as a saved view, and stay in the vault', (t) => {
  const { open } = setUp(t);
  const handle = open();
  t.after(() => handle.close());
  const repo = new CoreRepository(handle);
  const human = { actorKind: 'human', now: DAY };
  const view = (id, owner_id, extra) =>
    repo.createViewOverride({ id, target_container_id: 'everything', owner_id, persistence: 'saved', ...extra }, human);
  for (let i = 0; i < 5; i += 1)
    view(`later-${i}`, `app:layout-${i}`, { layout_mode: 'mindmap', deltas_json: { v: i } });
  view('named', 'reader', { name: 'Mine', layout_mode: 'grid' });

  const ids = (opts) =>
    listViewOverrides(handle, opts)
      .map((v) => v.id)
      .sort();
  assert.deepEqual(ids(), ['named', 'view-1']);
  assert.deepEqual(ids({ targetContainerId: 'everything', limit: 2 }), ['named', 'view-1']);
  assert.deepEqual(ids({ ownerId: 'app:layout-3' }), ['later-3']);
  // The note itself opens in its own layout, whatever rows exist.
  assert.equal(resolveEffectiveView(repo.getNode('everything')).layout_mode, 'grid');
});

test('saving a view or a default layout keeps settings and layout names this app does not know', () => {
  const later = { id: 'v', name: 'Mine', layout_mode: 'mindmap', deltas_json: '{"centre":"plain","deep":{"a":[1]}}' };
  assert.deepEqual(buildSaveMyViewPayload('c', later).deltas_json, { centre: 'plain', deep: { a: [1] } });
  assert.equal(buildSaveMyViewPayload('c', later).layout_mode, 'mindmap');
  assert.equal(buildUpdateDefaultPatch({ default_layout: 'mindmap' }, null).default_layout, 'mindmap');
});

test('saving a record keeps what this app does not know about, wherever it is stored', (t) => {
  const { dir, keyProvider } = setUp(t);
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, keyProvider });
  const store = new SqliteVaultStore(dir, { coordinator, autoLockMs: 0 });
  t.after(() => coordinator.close());
  const db = coordinator.researchDb.db;
  const save = (collection, record) =>
    store.save({ zone: 'research', collection, id: record.id, record, source: 'page' });
  const stored = (table, id) => {
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
    return { ...row, props: JSON.parse(row.properties_json) };
  };

  save('items', { id: 'n1', name: 'Bench', topic: 'garden', properties: { Cost: 420, Colour: 'green' } });
  save('items', { id: 'n2', name: 'Path', topic: 'garden' });
  save('sections', { id: 's1', title: 'Garden', topic: 'garden', role: 'container', default_layout: 'flow' });
  save('placements', { id: 'p1', parent_id: 's1', child_id: 'n1', order_idx: 1, topic: 'garden' });
  save('relations', { id: 'r1', from: 'n1', to: 'n2', label: 'next to', topic: 'garden' });
  // A newer app then adds settings of its own, beside the ones this app shows.
  for (const [table, id] of [
    ['nodes', 'n1'],
    ['nodes', 'n2'],
    ['nodes', 's1'],
    ['placements', 'p1'],
    ['edges', 'r1'],
  ]) {
    const set = "json_set(properties_json, '$._formulas', json('{\"Cost\":\"=2*210\"}'), '$.later', 'kept')";
    assert.equal(db.prepare(`UPDATE ${table} SET properties_json = ${set} WHERE id = ?`).run(id).changes, 1);
  }
  db.prepare("UPDATE nodes SET default_layout = 'mindmap', content_json = json_set(content_json, '$.later', 7)").run();

  for (const [collection, id, table] of [
    ['items', 'n1', 'nodes'],
    ['items', 'n2', 'nodes'],
    ['sections', 's1', 'nodes'],
    ['placements', 'p1', 'placements'],
    ['relations', 'r1', 'edges'],
  ]) {
    const shown = store.get('research', collection, id);
    save(collection, { ...shown, rev: (shown.rev || 0) + 1 });
    const row = stored(table, id);
    assert.deepEqual(row.props._formulas, { Cost: '=2*210' }, `${collection} lost a key it does not know`);
    assert.equal(row.props.later, 'kept', collection);
    if (table !== 'nodes') continue;
    assert.equal(row.default_layout, 'mindmap', collection);
    assert.equal(JSON.parse(row.content_json).later, 7, collection);
  }

  // Taking away a property this app does show still works.
  const shown = store.get('research', 'items', 'n1');
  save('items', { ...shown, rev: shown.rev + 1, properties: { Cost: 5 } });
  const { props } = stored('nodes', 'n1');
  assert.equal('Colour' in props, false);
  assert.equal(props.Cost, 5);
  assert.equal(props.later, 'kept');
});
