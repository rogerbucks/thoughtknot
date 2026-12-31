// proves: storage_contract
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CoreRepository } from '../src/core-repo.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { takeForRestore } from '../src/safe-restore.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { createVaultBackup } from '../src/vault-backup.mjs';

const CLI = path.join(import.meta.dirname, '..', 'src', 'backup-cli.mjs');

test('a backup is never put over notes that something has open', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-safe-restore-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const [vault, snap] = [path.join(home, 'vault'), path.join(home, 'snap')];
  const keyHex = crypto.randomBytes(32).toString('hex');
  const file = path.join(vault, 'research.sqlite');
  const open = () => openResearchDb({ dbPath: file, keyProvider: new EnvKeyProvider({ keyHex }) });
  const add = (db, title) =>
    new CoreRepository(db).createNode({ id: title, role: 'element', kind: 'note', title, topic: 't1' });
  const hasNew = (db) => Boolean(db.db.prepare("SELECT 1 FROM nodes WHERE id = 'newest'").get());
  const env = { ...process.env, THOUGHTKNOT_RESEARCH_KEY: keyHex, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' };
  const restore = () => {
    const args = [CLI, 'restore', '--from', snap, '--to', vault, '--force', '--json'];
    return JSON.parse(spawnSync(process.execPath, args, { env, encoding: 'utf8' }).stdout);
  };

  const app = open();
  createVaultBackup({ vaultRoot: vault, backupDir: snap, tier: 'tier2_research', studioDb: app });
  add(app, 'newest');
  const refused = restore();
  assert.equal(refused.exitCode, 1);
  assert.match(refused.summary, /still has these notes open/);
  assert.ok(hasNew(app));
  app.close();

  // An older version of the app has the file open, and holds nothing.
  if (spawnSync('lsof', ['-v']).error) t.diagnostic('There is no lsof here, so an older version was not tried.');
  else {
    const older = spawn(process.execPath, [
      '-e',
      `require('fs').openSync(${JSON.stringify(file)}, 'r'); console.log('open'); setInterval(() => {}, 1000);`,
    ]);
    t.after(() => older.kill('SIGKILL'));
    await once(older.stdout, 'data');
    assert.match(restore().summary, /still has these notes open/);
    older.kill('SIGKILL');
    await once(older, 'exit');
  }
  const cantTell = () => ({ stdout: '' });
  assert.throws(() => takeForRestore(vault, { run: cantTell }), /could not be checked/);

  // While a backup is being put back, nobody opens the notes.
  const release = takeForRestore(vault);
  assert.throws(open, { code: 'unavailable' });
  release();

  // Also into a folder where the notes are gone.
  const empty = path.join(home, 'empty');
  const letGo = takeForRestore(empty);
  const early = { dbPath: path.join(empty, 'research.sqlite'), keyProvider: new EnvKeyProvider({ keyHex }) };
  assert.throws(() => openResearchDb(early), { code: 'unavailable' });
  letGo();
  // One that is refused leaves no folder, which a backup would take for an empty vault.
  takeForRestore(path.join(home, 'new', 'deep'))();
  assert.deepEqual([empty, path.join(home, 'new')].map(fs.existsSync), [false, false]);

  const done = restore();
  assert.equal(done.exitCode, 0, done.summary);
  const after = open();
  assert.equal(hasNew(after), false);
  after.close();
});
