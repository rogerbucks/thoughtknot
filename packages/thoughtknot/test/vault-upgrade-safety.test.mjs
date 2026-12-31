// proves: storage_contract
// Requirements: #3348
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PrivateKeyRing } from '../src/crypto-vault.mjs';
import { EnvKeyProvider, deriveSubkeys } from '../src/key-ring.mjs';
import { applyMigrations, openEncryptedSqlite, openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { createVaultBackup, restoreVaultBackup } from '../src/vault-backup.mjs';
import {
  addFieldRows,
  SHEET_NOW,
  addBaselines,
  addDataTables,
  addWhoAndWhy,
  contentTables,
  dumpVault,
  dumpVaultFile,
  withFutureUpgrades,
  writeFirstFormatVault,
} from './full-vault-fixture.mjs';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const PLAIN_HEADER = Buffer.from('SQLite format 3\0', 'ascii');

/** Both vaults, in the first format, each with a row in every table. */
function setUp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-upgrade-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const master = crypto.randomBytes(32);
  const keyProvider = new EnvKeyProvider({ keyHex: master.toString('hex') });
  fs.mkdirSync(path.join(dir, 'private'), { mode: 0o700 });
  const keyRing = new PrivateKeyRing(path.join(dir, 'private'), { autoLockMs: 0 });
  keyRing.init('made-up-passphrase-for-tests');
  const research = {
    tier: 'tier2_research',
    isPrivate: false,
    dbPath: path.join(dir, 'research.sqlite'),
    keyHex: deriveSubkeys(master, 'tier2_research').dbKeyHex,
    open: () => openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider }),
  };
  const priv = {
    tier: 'tier1_private',
    isPrivate: true,
    dbPath: path.join(dir, 'private.sqlite'),
    keyHex: deriveSubkeys(keyRing.requireKey(), 'tier1_private').dbKeyHex,
    open: () => openPrivateDb({ dbPath: path.join(dir, 'private.sqlite'), keyRing }),
  };
  for (const v of [research, priv]) {
    writeFirstFormatVault(v).close();
    v.before = dumpVaultFile(v.dbPath, v.keyHex, v);
  }
  return { dir, keyProvider, keyRing, research, priv };
}

const byKey = (rows, table) =>
  new Map(rows.map((r) => [r[Object.keys(rows[0])[0]] + (table === 'node_blobs' ? r.blob_id : ''), r]));

/** Fails on any lost row, extra row or changed value. New tables and new columns are allowed; `expected` lists the rest. */
function assertSameContent(before, after, expected = {}) {
  for (const [table, rows] of Object.entries(before)) {
    if (table === 'vault_meta') continue;
    assert.ok(after[table], `${table} is gone`);
    assert.equal(after[table].length, rows.length, `${table} has a different number of rows`);
    const found = byKey(after[table], table);
    for (const [key, row] of byKey(rows, table)) {
      const now = found.get(key);
      assert.ok(now, `${table}/${key} is gone`);
      const kept = Object.fromEntries(Object.keys(row).map((c) => [c, now[c]]));
      assert.deepEqual(kept, { ...row, ...expected[`${table}/${key}`] }, `${table}/${key} changed`);
    }
  }
}

const metaOf = (dump, key) => dump.vault_meta.find((r) => r.key === key)?.value;

test('the made-up vault has a row in every table and a value in every column of the newest format', (t) => {
  const { research } = setUp(t);
  const handle = research.open();
  t.after(() => handle.close());
  // `node_tags` came after the first format, so an old vault has none to carry over.
  handle.db.prepare("INSERT INTO node_tags (node_id, tag, created_at) VALUES ('plain', 'roses', '2026-12-01')").run();
  addFieldRows(handle.db);
  addWhoAndWhy(handle.db);
  addBaselines(handle.db);
  addDataTables(handle.db);
  const dump = dumpVault(handle.db);
  for (const table of contentTables(handle.db)) {
    assert.ok(dump[table].length > 0, `Add a row for the table ${table} to full-vault-fixture.mjs`);
    for (const col of Object.keys(dump[table][0])) {
      const filled = dump[table].some((r) => r[col] !== null && r[col] !== '');
      assert.ok(filled, `Add a value for ${table}.${col} to full-vault-fixture.mjs`);
    }
  }
});

test('updating from the first format keeps every value of every row, in both vaults', (t) => {
  const { research, priv } = setUp(t);
  for (const v of [research, priv]) {
    const handle = v.open();
    const after = dumpVault(handle.db);
    handle.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");
    assert.deepEqual(handle.db.pragma('foreign_key_check'), []);
    handle.close();
    assertSameContent(v.before, after, SHEET_NOW);
    for (const key of ['vault_id', 'privacy_tier', 'change_seq']) {
      assert.equal(metaOf(after, key), metaOf(v.before, key));
    }
  }
});

test('an update first makes an encrypted copy, and putting it back gives the vault as it was', (t) => {
  const { research, priv } = setUp(t);
  for (const v of [research, priv]) {
    const upgraded = v.open();
    const afterUpdate = dumpVault(upgraded.db);
    upgraded.db.prepare('DELETE FROM revisions').run();
    upgraded.close();

    const copy = `${v.dbPath}.pre-mig-v1.bak`;
    assert.equal(fs.readFileSync(copy).subarray(0, 16).equals(PLAIN_HEADER), false);
    assert.equal(fs.readFileSync(copy).includes('Words in plain'), false);
    if (v.isPrivate) assert.equal(fs.statSync(copy).mode & 0o777, 0o600);
    assert.throws(() => openEncryptedSqlite(copy, 'cd'.repeat(32), v), { code: 'auth' });

    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${v.dbPath}${suffix}`, { force: true });
    fs.copyFileSync(copy, v.dbPath);
    assert.deepEqual(dumpVaultFile(v.dbPath, v.keyHex, v), v.before);
    const again = v.open();
    assert.deepEqual(dumpVault(again.db), afterUpdate);
    again.close();
  }
});

test('a backup restores to an empty folder with every value of every row, in both vaults', (t) => {
  const { dir, research, priv, keyProvider, keyRing } = setUp(t);
  for (const v of [research, priv]) {
    const studioDb = v.open();
    // The made-up blob has no file behind it, and a backup rightly refuses that. Files have their own backup tests.
    studioDb.db.exec('DELETE FROM node_blobs');
    const before = dumpVault(studioDb.db);
    const backupDir = path.join(dir, 'backups', v.tier);
    createVaultBackup({ vaultRoot: dir, backupDir, tier: v.tier, studioDb });
    studioDb.close();
    const target = path.join(dir, 'restored', v.tier);
    restoreVaultBackup(backupDir, target, { keyProvider, keyRing });
    assert.deepEqual(dumpVaultFile(path.join(target, path.basename(v.dbPath)), v.keyHex, v), before);
  }
});

/** Runs the update in a program of its own and cuts it off, as a power cut would, just before step `stopAt`. */
function updateAndStop({ dbPath, keyHex, isPrivate, tier }, stopAt) {
  const script = `
    import fs from 'node:fs';
    import { applyMigrations, openEncryptedSqlite } from ${JSON.stringify(path.join(SRC, 'sqlite-engine.mjs'))};
    const { TK_DB, TK_KEY, TK_PRIVATE, TK_TIER, TK_STOP } = process.env;
    const db = openEncryptedSqlite(TK_DB, TK_KEY, { isPrivate: TK_PRIVATE === '1' });
    let step = 0;
    const cut = () => { if (step++ === Number(TK_STOP)) process.kill(process.pid, 'SIGKILL'); };
    const rename = fs.renameSync;
    fs.renameSync = (...args) => { cut(); return rename(...args); };
    const exec = db.exec.bind(db);
    db.exec = (sql) => { cut(); return exec(sql); };
    applyMigrations(db, { privacyTier: TK_TIER });
    db.close();
    process.stdout.write('finished');
  `;
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: {
      ...process.env,
      TK_DB: dbPath,
      TK_KEY: keyHex,
      TK_PRIVATE: isPrivate ? '1' : '0',
      TK_TIER: tier,
      TK_STOP: stopAt,
    },
    encoding: 'utf8',
  });
  if (out.stdout === 'finished') return 'finished';
  assert.equal(out.signal, 'SIGKILL', out.stderr);
  return 'stopped';
}

test('an update cut off at any step leaves the vault exactly as it was, and the next opening finishes it', (t) => {
  const { research, priv } = setUp(t);
  for (const v of [research, priv]) {
    let stops = 0;
    while (updateAndStop(v, stops) === 'stopped') {
      assert.deepEqual(dumpVaultFile(v.dbPath, v.keyHex, v), v.before, `stopped at step ${stops}`);
      stops += 1;
      assert.ok(stops < 100, 'the update never finishes');
    }
    assert.ok(stops >= 8, `only ${stops} steps were tried`);
    const handle = v.open();
    assertSameContent(v.before, dumpVault(handle.db), SHEET_NOW);
    handle.close();
  }
});

test('a stop between the two vaults leaves each one whole, and the private one waits', (t) => {
  const { dir, research, priv } = setUp(t);
  const untouched = fs.readFileSync(priv.dbPath);
  const handle = research.open();
  const researchAfter = dumpVault(handle.db);
  handle.close();
  assert.deepEqual(fs.readFileSync(priv.dbPath), untouched, 'updating research never touches the private vault');

  // The private vault's own update then fails on its last step.
  const db = openEncryptedSqlite(priv.dbPath, priv.keyHex, priv);
  const migrations = withFutureUpgrades(dir, ['CREATE TABLE half_done (id TEXT); SELECT * FROM not_there;']);
  assert.throws(() => applyMigrations(db, { privacyTier: priv.tier, migrations }), /not_there/);
  db.close();
  assert.deepEqual(dumpVaultFile(priv.dbPath, priv.keyHex, priv), priv.before);
  assert.deepEqual(dumpVaultFile(research.dbPath, research.keyHex), researchAfter);

  const opened = priv.open();
  assertSameContent(priv.before, dumpVault(opened.db), SHEET_NOW);
  opened.close();
});

test('two programs that update the same vault at once both open it, and the copy is still the old vault', (t) => {
  for (const moment of ['before the copy is taken', 'before the update starts']) {
    const { dir, research } = setUp(t);
    // Running this one twice would fail.
    const migrations = withFutureUpgrades(dir, ['CREATE TABLE made_once (id TEXT);']);
    const first = openEncryptedSqlite(research.dbPath, research.keyHex);
    const second = openEncryptedSqlite(research.dbPath, research.keyHex);
    let raced = false;
    const race = () => {
      if (raced) return;
      raced = true;
      applyMigrations(first, { privacyTier: research.tier, migrations });
    };
    const { prepare, exec } = second;
    if (moment === 'before the copy is taken') {
      second.prepare = (sql) => {
        if (sql.startsWith('VACUUM')) race();
        return prepare.call(second, sql);
      };
    }
    second.exec = (sql) => {
      race();
      return exec.call(second, sql);
    };
    const meta = applyMigrations(second, { privacyTier: research.tier, migrations });
    assert.equal(raced, true);
    assert.equal(meta.schema_version, String(metaOf(dumpVault(first), 'schema_version')));
    assertSameContent(research.before, dumpVault(second));
    first.close();
    second.close();
    const copy = dumpVaultFile(`${research.dbPath}.pre-mig-v1.bak`, research.keyHex);
    assert.deepEqual(copy, research.before, moment);
  }
});

test('an app that loses the race to a newer one, whose format it cannot open, stays out', (t) => {
  const { dir, research } = setUp(t);
  const newer = openEncryptedSqlite(research.dbPath, research.keyHex);
  const older = openEncryptedSqlite(research.dbPath, research.keyHex);
  const { exec } = older;
  let raced = false;
  older.exec = (sql) => {
    if (!raced) {
      raced = true;
      const migrations = withFutureUpgrades(dir, ['CREATE TABLE made_once (id TEXT);']);
      applyMigrations(newer, { privacyTier: research.tier, migrations });
    }
    return exec.call(older, sql);
  };
  assert.throws(() => applyMigrations(older, { privacyTier: research.tier }), { code: 'schema_too_new' });
  newer.close();
  older.close();
});
