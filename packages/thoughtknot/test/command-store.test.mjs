// proves: storage_contract
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const KEY = 'ab'.repeat(32);
const SENTENCE = 'The marked heron sleeps by the pond.';

function openFolder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-command-store-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = path.join(root, 'vault');
  const inbox = path.join(vault, 'research', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  const run = (script, args, more = {}) => {
    const { THOUGHTKNOT_RESEARCH_KEY: _key, ...env } = process.env;
    const settings = { THOUGHTKNOT_DISABLE_KEYCHAIN: '1', THOUGHTKNOT_CONFIG_DIR: path.join(root, 'config') };
    return spawnSync(process.execPath, [path.join(SRC, script), '--vault', vault, ...args], {
      encoding: 'utf8',
      env: { ...env, ...settings, ...more },
    });
  };
  const files = () =>
    fs
      .readdirSync(vault, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name));
  const filesWithIt = () => files().filter((file) => fs.readFileSync(file).includes(SENTENCE));
  const makeDatabase = () => new StudioSqliteCoordinator({ vaultRoot: vault, ownerRole: 'cli', keyHex: KEY }).close();
  return { root, vault, inbox, run, files, filesWithIt, makeDatabase };
}

const WITH_KEY = { THOUGHTKNOT_RESEARCH_KEY: KEY };

test('an import from the Terminal leaves its words only in the encrypted database', (t) => {
  const { vault, inbox, run, filesWithIt, makeDatabase } = openFolder(t);
  makeDatabase();
  fs.writeFileSync(path.join(inbox, 'heron.md'), `# Heron\n${SENTENCE}\n`);
  const out = run('intake.mjs', ['--once', '--json'], WITH_KEY);
  assert.equal(out.status, 0, out.stderr);
  assert.equal(JSON.parse(out.stdout).ingested, 1);
  assert.deepEqual(filesWithIt(), []);

  const coordinator = new StudioSqliteCoordinator({ vaultRoot: vault, ownerRole: 'cli', keyHex: KEY });
  try {
    const [item] = new SqliteVaultStore(vault, { coordinator }).list('research', 'items');
    assert.match(JSON.stringify(item), /marked heron/);
  } finally {
    coordinator.close();
  }
  const found = run('intake.mjs', ['--query', 'heron', '--json'], WITH_KEY);
  assert.equal(JSON.parse(found.stdout).count, 1, found.stderr);
});

test('without the database or its key, a command stops, and saves and makes nothing', (t) => {
  const { root, vault, inbox, run, files, makeDatabase } = openFolder(t);
  fs.writeFileSync(path.join(inbox, 'heron.md'), `# Heron\n${SENTENCE}\n`);
  // A note of an older vault. With a new database beside it, the app would no longer show it.
  fs.mkdirSync(path.join(vault, 'research', 'items'));
  fs.writeFileSync(path.join(vault, 'research', 'items', 'old.json'), '{"id":"old","name":"Old"}');
  const backup = path.join(root, 'old-backup.json');
  fs.writeFileSync(backup, JSON.stringify({ items: [{ id: 'n1', name: SENTENCE }] }));
  const commands = [
    ['intake.mjs', '--once'],
    ['fastmail-intake.mjs', '--config-dir', path.join(root, 'config')],
    ['watcher-daemon.mjs', '--once', '--config-dir', path.join(root, 'config')],
    ['backup-import.mjs', '--backup', backup, '--zone', 'research'],
  ];
  const stops = (env, why) => {
    const before = files().sort();
    for (const [script, ...args] of commands) {
      const out = run(script, args, env);
      assert.notEqual(out.status, 0, `${script} ${out.stdout}`);
      assert.match(out.stderr + out.stdout, why, script);
      assert.deepEqual(files().sort(), before, script);
    }
  };
  stops(WITH_KEY, /has no encrypted database/);
  stops({}, /has no encrypted database/);
  makeDatabase();
  stops({}, /key/i);
});

test('a vault without a database says how to make one, and then the command works', (t) => {
  const { vault, inbox, run, files, filesWithIt } = openFolder(t);
  fs.writeFileSync(path.join(inbox, 'heron.md'), `# Heron\n${SENTENCE}\n`);
  const [, script, folder] = /node ".*\/([\w-]+\.mjs)" --vault "(.+)"\./.exec(run('intake.mjs', ['--once']).stderr);
  assert.equal(folder, vault);
  const made = run(script, [], WITH_KEY);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.equal(run('intake.mjs', ['--once'], WITH_KEY).status, 0);
  assert.deepEqual(filesWithIt(), []);
  assert.ok(files().includes(path.join(vault, 'research.sqlite')));
});

test('private notes are not put beside a database, where the app would not find them', (t) => {
  for (const name of ['private.sqlite', 'research.sqlite']) {
    const { vault, run } = openFolder(t);
    fs.writeFileSync(path.join(vault, name), 'x');
    const out = run('intake.mjs', ['--once', '--zone', 'private', '--init-private'], {
      THOUGHTKNOT_VAULT_PASSPHRASE: 'some-passphrase-14',
    });
    assert.equal(out.status, 2);
    assert.match(out.stderr, /can’t search or add to the private notes of this vault/);
    assert.equal(fs.existsSync(path.join(vault, 'private', '.vault-key.json')), false);
  }
});
