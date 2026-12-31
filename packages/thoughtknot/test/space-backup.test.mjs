// proves: storage_contract, security_contract
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { backupVault } from '../../../scripts/plugin-backup.mjs';
import { ResearchBlobStore } from '../src/blob-store.mjs';
import { sha256Canonical } from '../src/core-repo-helpers.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { EnvKeyProvider, PrivateKeyRing } from '../src/key-ring.mjs';
import { backUpSpaces, keyInside, readBackupNotes, spaceBackupDir } from '../src/space-backup.mjs';
import { spacePaths, spaceRoot } from '../src/space-files.mjs';
import { appPlaces, readSpaceKey } from '../src/space-keys.mjs';
import { changeSpaceState, listPath } from '../src/space-list.mjs';
import { adoptFirstSpace, createSpace, openSpace, writeCode } from '../src/spaces.mjs';
import { openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { verifyVaultBackup } from '../src/vault-backup.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const CLI = path.join(import.meta.dirname, '..', 'src', 'backup-cli.mjs');

/** The first workspace and two others, each with one note. B holds private notes too. */
function threeSpaces(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-space-backup-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const vaultRoot = path.join(home, 'vault');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const env = {
    ...process.env,
    THOUGHTKNOT_CONFIG_DIR: path.join(home, 'config'),
    THOUGHTKNOT_DISABLE_KEYCHAIN: '1',
    THOUGHTKNOT_RESEARCH_KEY: keyHex,
  };
  const app = appPlaces({ homeDir: home, env });
  const db = openResearchDb({
    dbPath: path.join(vaultRoot, 'research.sqlite'),
    keyProvider: new EnvKeyProvider({ keyHex }),
  });
  adoptFirstSpace({ ...app, vaultRoot, db });
  const addNote = (to, title) =>
    new CoreRepository(to).createNode({ role: 'element', kind: 'note', title, topic: 'workspace-main' });
  addNote(db, 'pelican');
  db.close();
  const a = createSpace({ ...app, name: 'Client A', kind: 'client' }).code;
  const b = createSpace({ ...app, name: 'Personal B', kind: 'personal' }).code;
  const write = (code, title) => {
    const space = openSpace({ ...app, code });
    addNote(space.db, title);
    space.close();
  };
  write(a, 'heron');
  write(b, 'ibis');
  const rootOf = (code) => spaceRoot(app.spacesRoot, code);
  const keyRing = new PrivateKeyRing(path.join(rootOf(b), 'private'), { autoLockMs: 0 });
  keyRing.init('space-backup-passphrase-14');
  const openPrivate = () => openPrivateDb({ dbPath: spacePaths(rootOf(b)).private, keyRing, ownerRole: 'server' });
  const hidden = openPrivate();
  writeCode(hidden, b);
  hidden.close();
  const backupRoot = path.join(vaultRoot, 'backups');
  const run = (day = 1, more = {}) =>
    backUpSpaces(app, { firstRoot: vaultRoot, backupRoot, now: new Date(Date.UTC(2027, 0, day)), ...more });
  const copiesOf = (code) => fs.readdirSync(spaceBackupDir(backupRoot, code)).sort();
  return { app, vaultRoot, env, a, b, write, rootOf, keyRing, openPrivate, backupRoot, run, copiesOf };
}

const byCode = (results) => Object.fromEntries(results.map(({ code, ...rest }) => [code, rest]));

test('each workspace has its own backups, which open with the key that is inside them', (t) => {
  const { app, a, b, rootOf, keyRing, backupRoot, run, copiesOf } = threeSpaces(t);
  const done = byCode(run());
  assert.deepEqual([done[a].state, done[b].state], ['copied', 'copied']);
  assert.equal(copiesOf(a).length, 1);
  assert.deepEqual(
    copiesOf(b).map((name) => name.split('-')[0]),
    ['private', 'research'],
  );
  // The folder that it came from is gone.
  fs.rmSync(rootOf(a), { recursive: true });
  const [copy] = done[a].snapshots;
  assert.equal(path.dirname(copy), spaceBackupDir(backupRoot, a));
  const keyProvider = keyInside(copy, app);
  assert.ok(verifyVaultBackup(copy, { keyProvider }).deep.integrityOk);
  const db = openResearchDb({ dbPath: path.join(copy, 'research.sqlite'), keyProvider, readonly: true });
  assert.deepEqual(
    db.db
      .prepare('SELECT title FROM nodes')
      .all()
      .map((row) => row.title)
      .filter((title) => /heron|ibis|pelican/.test(title)),
    ['heron'],
  );
  db.close();
  const hidden = done[b].snapshots.find((dir) => path.basename(dir).startsWith('private-'));
  assert.ok(verifyVaultBackup(hidden, { keyRing }).deep.integrityOk);
  const notes = readBackupNotes(app.configDir)[a];
  assert.deepEqual([notes.ok, notes.goodAt, notes.folder], [true, '2027-01-01T00:00:00.000Z', path.dirname(copy)]);
});

test('without a change the last copy is checked, and a new one is made when it is damaged', (t) => {
  const { app, a, b, write, openPrivate, backupRoot, run, copiesOf } = threeSpaces(t);
  run(1);
  let done = byCode(run(2));
  assert.deepEqual([done[a].state, done[b].state], ['unchanged', 'unchanged']);
  assert.equal(readBackupNotes(app.configDir)[a].goodAt, '2027-01-02T00:00:00.000Z');
  write(a, 'crane');
  const hidden = openPrivate();
  new CoreRepository(hidden).createNode({ role: 'element', kind: 'note', title: 'owl', topic: 'workspace-main' });
  hidden.close();
  run(3);
  assert.deepEqual([copiesOf(a).length, copiesOf(b).length], [2, 3]);
  fs.appendFileSync(path.join(spaceBackupDir(backupRoot, a), copiesOf(a).at(-1), 'research.sqlite'), 'x');
  assert.equal(byCode(run(4))[a].state, 'copied');
});

test('one that fails is named, and does not stop or cost the others', (t) => {
  const { app, vaultRoot, a, b, write, rootOf, openPrivate, backupRoot, run, copiesOf } = threeSpaces(t);
  run(1);
  write(b, 'crane');
  const { key } = spacePaths(rootOf(a));
  const kept = fs.readFileSync(key);
  fs.writeFileSync(key, '{}');
  let done = byCode(run(2));
  assert.equal(done[a].ok, false);
  assert.equal(done[b].state, 'copied');
  assert.equal(copiesOf(a).length, 1);
  const notes = readBackupNotes(app.configDir)[a];
  assert.deepEqual([notes.ok, notes.goodAt], [false, '2027-01-01T00:00:00.000Z']);
  fs.writeFileSync(key, kept);

  const hidden = openPrivate();
  hidden.writeImmediate(() => {});
  done = byCode(run(3));
  assert.match(done[b].reason, /unlocked/);
  hidden.close();
  // The research half is there, and can be found.
  assert.deepEqual([done[b].ok, readBackupNotes(app.configDir)[b].folder], [false, spaceBackupDir(backupRoot, b)]);
  // An archived one is looked at like the others, so "safe" is never only a guess.
  write(a, 'wren');
  changeSpaceState(app, a, { from: 'ready', to: 'archived' });
  assert.deepEqual([byCode(run(4))[a].state, byCode(run(5))[a].state], ['copied', 'unchanged']);
  assert.throws(() => run(6, { firstRoot: path.join(vaultRoot, 'other') }), { part: 'place' });
});

test('a backup that holds the notes of another workspace is refused', (t) => {
  const { app, a, b, run } = threeSpaces(t);
  const [copy] = byCode(run())[a].snapshots;
  // The key fits, and only the code in the list of files is another one.
  const appKey = app.keyStore.find();
  const keyProvider = { getMasterKey: () => readSpaceKey(copy, a, appKey) };
  assert.ok(verifyVaultBackup(copy, { keyProvider }).deep.integrityOk);
  const file = path.join(copy, 'backup-manifest.json');
  const { manifest_sha256: _old, ...manifest } = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.space.code = b;
  fs.writeFileSync(file, JSON.stringify({ ...manifest, manifest_sha256: sha256Canonical(manifest) }));
  assert.throws(() => verifyVaultBackup(copy, { keyProvider }), /holds the notes of another workspace/);
});

test('one that was not updated yet is backed up as it is', (t) => {
  const { app, a, run } = threeSpaces(t);
  const old = openSpace({ ...app, code: a });
  old.db.writeImmediate((raw) => raw.exec("UPDATE vault_meta SET value = '1' WHERE key = 'schema_version'"));
  old.close();
  assert.throws(() => openSpace({ ...app, code: a, readonly: true }), { code: 'precondition' });
  assert.equal(byCode(run())[a].state, 'copied');
});

test('a file that is missing is named, and a link to the first folder is the same folder', (t) => {
  const { app, vaultRoot, env, a, run } = threeSpaces(t);
  const space = openSpace({ ...app, code: a });
  space.db.writeImmediate((raw) =>
    raw.prepare('UPDATE nodes SET representations = ? WHERE title = ?').run('{"text":"media/gone.txt"}', 'heron'),
  );
  space.close();
  const link = path.join(vaultRoot, '..', 'link');
  fs.symlinkSync(vaultRoot, link);
  assert.equal(byCode(run(1, { firstRoot: link }))[a].missingFiles, 1);
  assert.equal(byCode(run(2))[a].missingFiles, 1, 'also when nothing changed');
  const made = spawnSync(process.execPath, [CLI, '--once', '--vault', link, '--json'], { env, encoding: 'utf8' });
  const { status, summary } = JSON.parse(made.stdout);
  assert.equal(status, 'WARN');
  assert.match(summary, new RegExp(`Left out: ${a} \\(1 missing file`));
});

test('an attachment that is gone leaves a gap and not an end to the backups, and one that is back is copied', (t) => {
  const { app, a, rootOf, run } = threeSpaces(t);
  const blobs = new ResearchBlobStore(path.join(rootOf(a), 'blobs'));
  const stored = blobs.put(Buffer.from('eggs'), { mime: 'text/plain', ext: 'txt' });
  const { sha256, blobId } = stored;
  const space = openSpace({ ...app, code: a });
  const { id } = space.db.db.prepare('SELECT id FROM nodes LIMIT 1').get();
  const repo = new CoreRepository(space.db);
  repo.registerBlob(stored);
  repo.attachBlobToNode(id, blobId);
  space.close();
  const file = path.join(rootOf(a), 'blobs', 'research', sha256.slice(0, 2), `${sha256}.txt`);
  fs.renameSync(file, `${rootOf(a)}/away`);
  const first = byCode(run(1))[a];
  assert.deepEqual([first.ok, first.state, first.missingFiles], [true, 'copied', 1]);
  assert.equal(byCode(run(2))[a].state, 'unchanged');
  fs.renameSync(`${rootOf(a)}/away`, file);
  const back = byCode(run(3))[a];
  assert.deepEqual([back.ok, back.state, back.missingFiles], [true, 'copied', 0]);
});

test('the job and the install back up all of them, and the install names one that fails', (t) => {
  const { app, vaultRoot, env, a, b, rootOf } = threeSpaces(t);
  const cli = (...args) => {
    const done = spawnSync(process.execPath, [CLI, ...args, '--json'], { env, encoding: 'utf8' });
    return { status: done.status, ...JSON.parse(done.stdout) };
  };
  const made = cli('--once', '--vault', vaultRoot);
  assert.equal(made.exitCode, 0, made.summary);
  assert.match(made.summary, /2 of 2 other workspace/);
  const copy = made.spaces.find((one) => one.code === a).snapshots[0];
  assert.equal(cli('verify', '--from', copy).deep.integrityOk, true);

  const options = { vaultRoot, backupDir: path.join(vaultRoot, '..', 'sets'), env };
  const noted = readBackupNotes(app.configDir);
  const { snapshots } = backupVault(REPO_ROOT, options);
  assert.deepEqual(readBackupNotes(app.configDir), noted, 'a set of an install can be deleted again');
  assert.deepEqual(
    [a, b].map((code) => snapshots.filter((dir) => dir.includes(code)).length),
    [1, 2],
  );
  fs.rmSync(spacePaths(rootOf(a)).key);
  assert.equal(cli('--once', '--vault', vaultRoot).exitCode, 1);
  assert.throws(() => backupVault(REPO_ROOT, options), new RegExp(`--without-workspace ${a}`));
  const without = backupVault(REPO_ROOT, { ...options, withoutSpaces: [a] });
  assert.equal(
    without.snapshots.some((dir) => dir.includes(a)),
    false,
  );
  fs.writeFileSync(listPath(app.configDir), '{}');
  assert.throws(() => backupVault(REPO_ROOT, options), /list of workspaces has a problem/);
});

test('private notes that are unlocked while they are copied are not kept as a copy', (t) => {
  const { b, openPrivate, run, copiesOf } = threeSpaces(t);
  const hiddenCopies = () => copiesOf(b).filter((name) => name.startsWith('private-'));
  run(1);
  const before = hiddenCopies();
  assert.equal(before.length, 1);
  const first = openPrivate();
  new CoreRepository(first).createNode({ role: 'element', kind: 'note', title: 'wren', topic: 'workspace-main' });
  first.close();
  const { copyFileSync } = fs;
  t.mock.method(fs, 'copyFileSync', (from, ...rest) => {
    copyFileSync(from, ...rest);
    if (path.basename(from) !== 'private.sqlite') return;
    const hidden = openPrivate();
    new CoreRepository(hidden).createNode({ role: 'element', kind: 'note', title: 'owl', topic: 'workspace-main' });
    hidden.close();
  });
  const done = byCode(run(2, { keep: 1 }))[b];
  assert.equal(done.ok, false);
  assert.match(done.reason, /while they were copied/);
  assert.deepEqual(hiddenCopies(), before, 'and it costs no older one');
});

test('private notes that were not closed cleanly are a problem at once, and the job looks at the right settings', (t) => {
  const { app, env, vaultRoot } = threeSpaces(t);
  const plist = spawnSync(process.execPath, [CLI, '--launchd-plist', '--config-dir', app.configDir], {
    env,
    encoding: 'utf8',
  }).stdout;
  assert.ok(plist.includes(`<string>--config-dir</string>\n    <string>${app.configDir}</string>`));

  fs.writeFileSync(path.join(vaultRoot, 'private.sqlite'), 'notes');
  fs.writeFileSync(path.join(vaultRoot, 'private.sqlite-journal'), 'half a save');
  const args = [CLI, '--once', '--vault', vaultRoot, '--config-dir', app.configDir, '--json'];
  assert.equal(spawnSync(process.execPath, args, { env, encoding: 'utf8' }).status, 1);
  const dir = path.join(app.configDir, 'problems');
  const problems = fs.readdirSync(dir).map((name) => fs.readFileSync(path.join(dir, name), 'utf8'));
  assert.match(problems.join(), /private notes, which were not closed cleanly/);
});

test('private notes that are open now are no problem for a week, and also without any copy one after that', (t) => {
  const { app, env, vaultRoot, b, rootOf } = threeSpaces(t);
  fs.mkdirSync(path.join(vaultRoot, 'private'), { recursive: true });
  const roots = [vaultRoot, rootOf(b)];
  const keys = roots.map((root) => path.join(root, 'private', '.vault-key.json'));
  fs.copyFileSync(keys[1], keys[0]);
  for (const root of roots) {
    fs.appendFileSync(path.join(root, 'private.sqlite'), '');
    fs.writeFileSync(path.join(root, 'private.sqlite-wal'), 'open now');
  }
  const problems = () => {
    const args = [CLI, '--once', '--vault', vaultRoot, '--config-dir', app.configDir, '--json'];
    assert.equal(spawnSync(process.execPath, args, { env, encoding: 'utf8' }).status, 1);
    const dir = path.join(app.configDir, 'problems');
    const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    return names.map((name) => fs.readFileSync(path.join(dir, name), 'utf8')).join();
  };
  assert.equal(problems(), '');
  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  for (const key of keys) fs.utimesSync(key, old, old);
  const found = problems();
  assert.match(found, /private notes, which was not possible for a week/);
  assert.match(found, /backing up a workspace/);
});

test('research notes that are gone, or a problem with a workspace, are for the problem log', (t) => {
  const { app, env, vaultRoot, a, rootOf } = threeSpaces(t);
  const job = () => {
    const args = [CLI, '--once', '--vault', vaultRoot, '--config-dir', app.configDir, '--json'];
    return spawnSync(process.execPath, args, { env, encoding: 'utf8' }).status;
  };
  const problems = () => {
    const dir = path.join(app.configDir, 'problems');
    return fs.existsSync(dir) ? fs.readdirSync(dir).map((name) => fs.readFileSync(path.join(dir, name), 'utf8')) : [];
  };
  assert.equal(job(), 0);
  assert.equal(problems().length, 0);
  fs.rmSync(spacePaths(rootOf(a)).key);
  fs.rmSync(path.join(vaultRoot, 'research.sqlite'));
  assert.equal(job(), 1);
  assert.match(problems().join(), /backing up the research notes, which are missing/);
  assert.match(problems().join(), /backing up a workspace/);
  assert.doesNotMatch(problems().join(), new RegExp(a));
});

test('private notes that were backed up and are gone are for the problem log, though their key is there', (t) => {
  const { app, env, vaultRoot, b, rootOf } = threeSpaces(t);
  const job = () => {
    const args = [CLI, '--once', '--vault', vaultRoot, '--config-dir', app.configDir, '--json'];
    spawnSync(process.execPath, args, { env, encoding: 'utf8' });
    const dir = path.join(app.configDir, 'problems');
    return fs.existsSync(dir) ? fs.readdirSync(dir).map((name) => fs.readFileSync(path.join(dir, name), 'utf8')) : [];
  };
  fs.mkdirSync(path.join(vaultRoot, 'private'), { recursive: true });
  for (const name of ['private.sqlite', path.join('private', '.vault-key.json')]) {
    fs.copyFileSync(path.join(rootOf(b), name), path.join(vaultRoot, name));
  }
  assert.equal(job().length, 0);
  fs.rmSync(path.join(vaultRoot, 'private.sqlite'));
  assert.match(job().join(), /backing up the private notes, which are missing/);
});
