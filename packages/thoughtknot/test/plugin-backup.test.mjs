// Tests for the vault backup a release install takes first. They use the real backup CLI on real encrypted databases.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { backupVault } from '../../../scripts/plugin-backup.mjs';
import { EnvKeyProvider, PrivateKeyRing } from '../src/key-ring.mjs';
import { openPrivateDb } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function realVault(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-release-backup-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const vaultRoot = path.join(tmp, 'vault');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const c = new StudioSqliteCoordinator({ vaultRoot, keyProvider: new EnvKeyProvider({ keyHex }) });
  c.researchRepo.createNode({ id: 'r1', role: 'element', kind: 'note', title: 'Findable title', topic: 'main' });
  c.close();
  const keyRing = new PrivateKeyRing(path.join(vaultRoot, 'private'), { autoLockMs: 0 });
  keyRing.init('release-backup-passphrase-14');
  const openPrivate = () =>
    openPrivateDb({ dbPath: path.join(vaultRoot, 'private.sqlite'), keyRing, ownerRole: 'server' });
  openPrivate().close();
  const env = {
    ...process.env,
    THOUGHTKNOT_DISABLE_KEYCHAIN: '1',
    THOUGHTKNOT_RESEARCH_KEY: keyHex,
    // A backup that fails goes in the problem log, and that must not be the real one.
    THOUGHTKNOT_CONFIG_DIR: path.join(tmp, 'config'),
  };
  return { tmp, vaultRoot, openPrivate, options: { vaultRoot, backupDir: path.join(tmp, 'copies'), env } };
}

test('backupVault copies both databases, still encrypted, and checks them', (t) => {
  const { options } = realVault(t);
  const { snapshots, missingFiles, unsealedFiles } = backupVault(REPO_ROOT, options);
  assert.deepEqual(
    snapshots.map((dir) => path.basename(dir).split('-')[0]),
    ['research', 'private'],
  );
  assert.deepEqual([missingFiles, unsealedFiles], [0, 0]);
  assert.equal(fs.statSync(options.backupDir).mode & 0o777, 0o700);
  for (const dir of snapshots) {
    const { db_file: dbFile } = JSON.parse(fs.readFileSync(path.join(dir, 'backup-manifest.json'), 'utf8'));
    const bytes = fs.readFileSync(path.join(dir, dbFile));
    assert.equal(bytes.includes('SQLite format 3'), false);
    assert.equal(bytes.includes('Findable title'), false);
  }
});

test('backupVault refuses when the private vault is open, the key is wrong, or there is no database', (t) => {
  const { tmp, vaultRoot, openPrivate, options } = realVault(t);
  const wrongKey = { ...options.env, THOUGHTKNOT_RESEARCH_KEY: 'ab'.repeat(32) };
  assert.throws(() => backupVault(REPO_ROOT, { ...options, env: wrongKey }), /nothing was updated/);

  fs.writeFileSync(path.join(vaultRoot, 'private.sqlite-wal'), 'open');
  assert.throws(() => backupVault(REPO_ROOT, options), /nothing was updated: .*active WAL/);
  fs.rmSync(path.join(vaultRoot, 'private.sqlite-wal'));
  openPrivate().close();

  const keyFile = path.join(vaultRoot, 'private', '.vault-key.json');
  fs.renameSync(keyFile, `${keyFile}.away`);
  assert.throws(() => backupVault(REPO_ROOT, options), /nothing was updated: .*key file of the private notes/);
  fs.renameSync(`${keyFile}.away`, keyFile);

  const empty = path.join(tmp, 'empty');
  fs.mkdirSync(empty);
  assert.throws(() => backupVault(REPO_ROOT, { ...options, vaultRoot: empty }), /there is no database/);
  assert.throws(
    () => backupVault(REPO_ROOT, { ...options, vaultRoot: path.join(tmp, 'unmounted') }),
    /there is no vault/,
  );
});

test('backupVault uses the default vault, not one the Terminal names', (t) => {
  const { tmp, vaultRoot, options } = realVault(t);
  const home = path.join(tmp, 'home');
  t.mock.method(os, 'homedir', () => home);
  const env = { ...options.env, THOUGHTKNOT_VAULT_ROOT: vaultRoot };
  assert.equal(backupVault(REPO_ROOT, { ...options, vaultRoot: '', env }), null, 'no default vault yet');
  fs.mkdirSync(path.join(home, '.thoughtknot'), { recursive: true });
  fs.renameSync(vaultRoot, path.join(home, '.thoughtknot', 'vault'));
  assert.equal(backupVault(REPO_ROOT, { ...options, vaultRoot: '', env }).snapshots.length, 2);
});

test('a failed attempt leaves nothing behind, and only a good one removes the oldest set', (t) => {
  const { vaultRoot, options } = realVault(t);
  const old = Array.from({ length: 10 }, (_, i) => `release-202601${10 + i}T000000000Z`);
  for (const name of [...old, 'my-own-folder']) fs.mkdirSync(path.join(options.backupDir, name), { recursive: true });
  const sets = () => fs.readdirSync(options.backupDir).filter((name) => name !== 'my-own-folder');

  const wal = path.join(vaultRoot, 'private.sqlite-wal');
  fs.writeFileSync(wal, 'open');
  assert.throws(() => backupVault(REPO_ROOT, options), /active WAL/);
  assert.deepEqual(sets().sort(), old);

  fs.rmSync(wal);
  backupVault(REPO_ROOT, options);
  assert.equal(sets().length, 10);
  assert.deepEqual([sets().includes(old[0]), sets().includes(old[1])], [false, true]);
  assert.ok(fs.existsSync(path.join(options.backupDir, 'my-own-folder')));

  // From when the clock was ahead. The new set is the first by name, and it stays.
  for (let i = 10; i < 20; i += 1) fs.mkdirSync(path.join(options.backupDir, `release-209901${i}T000000000Z`));
  const { snapshots } = backupVault(REPO_ROOT, options);
  assert.ok(snapshots.every((dir) => fs.existsSync(dir)));
  assert.equal(sets().length, 10);
});

test('backupVault copes with thousands of files, and reports a private file it had to leave out', (t) => {
  const { vaultRoot, options } = realVault(t);
  const media = path.join(vaultRoot, 'private', 'media');
  fs.mkdirSync(media, { recursive: true });
  fs.writeFileSync(path.join(media, 'plain.txt'), 'not sealed');
  assert.equal(backupVault(REPO_ROOT, options).unsealedFiles, 1);

  // A stand-in for the backup command, whose check lists far more than Node's usual 1 MB limit.
  const fake = path.join(options.backupDir, '..', 'fake');
  const cli = path.join(fake, 'packages', 'thoughtknot', 'src', 'backup-cli.mjs');
  fs.mkdirSync(path.dirname(cli), { recursive: true });
  fs.writeFileSync(
    cli,
    `const verify = process.argv[2] === 'verify';
    const results = { research: { snapshot: 'research-1' }, private: { snapshot: 'private-1' } };
    console.log(JSON.stringify(verify ? { verified: true, manifest: 'x'.repeat(3e6) } : { results }));`,
  );
  assert.equal(backupVault(fake, options).snapshots.length, 2);
});
