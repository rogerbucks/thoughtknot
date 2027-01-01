// proves: storage_contract, security_contract
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { foldersWithBackups } from '../src/backup-folders.mjs';
import { pruneTierSnapshots } from '../src/backup-plan.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { addFinanceTopics, readFinanceTopics } from '../src/finance-topics.mjs';
import { EnvKeyProvider, PrivateKeyRing, deriveSubkeys } from '../src/key-ring.mjs';
import { backUpSpaces, checkPrivateCopy, spaceBackupDir, wasOpened } from '../src/space-backup.mjs';
import { CODE_KEY, LIST_SEEN_KEY, spacePaths, spaceRoot } from '../src/space-files.mjs';
import { appPlaces, readSpaceKey } from '../src/space-keys.mjs';
import { withLevelsOf, withNewConnection, withSpaceGiven } from '../src/space-access.mjs';
import { archiveSpace, checkSpace, reopenSpace, updateSpace } from '../src/space-care.mjs';
import { changeSpaceState, findSpace, listPath, requireSpaceList, settleSpaceStates } from '../src/space-list.mjs';
import { holdSpace } from '../src/space-locks.mjs';
import { rebuildSpaceList } from '../src/space-rebuild.mjs';
import { listSpaceBackups, restoreSpace, bestOf } from '../src/space-restore.mjs';
import { listSetAside } from '../src/space-swap.mjs';
import { lastGoodPath } from '../src/space-traces.mjs';
import { adoptFirstSpace, changeAccess, createSpace, openSpace, writeCode } from '../src/spaces.mjs';
import { getLatestSchemaVersion, openEncryptedSqlite, openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { applyMigrations, listMigrations } from '../src/sqlite-migrations.mjs';
import { readWorkflow, setWorkflow } from '../src/workflow.mjs';

const CLI = path.join(import.meta.dirname, '..', 'src', 'backup-cli.mjs');

const addNote = (to, title) =>
  new CoreRepository(to).createNode({ role: 'element', kind: 'note', title, topic: 'workspace-main' });
const birds = (db) =>
  db.db
    .prepare('SELECT title FROM nodes ORDER BY title')
    .all()
    .map((row) => row.title)
    .filter((title) => /^(pelican|heron|ibis|crane|owl|wren)$/.test(title));

/** The first workspace with "pelican", and A with "heron" and the private note "owl", both backed up on day 1. */
function backedUp(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-space-restore-'));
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
  const firstKeys = new EnvKeyProvider({ keyHex });
  const openFirst = () => openResearchDb({ dbPath: path.join(vaultRoot, 'research.sqlite'), keyProvider: firstKeys });
  const db = openFirst();
  adoptFirstSpace({ ...app, vaultRoot, db });
  addNote(db, 'pelican');
  db.close();
  const a = createSpace({ ...app, name: 'Personal A', kind: 'personal' }).code;
  const b = createSpace({ ...app, name: 'Client B', kind: 'client' }).code;
  const write = (code, title) => {
    const space = openSpace({ ...app, code });
    addNote(space.db, title);
    space.close();
  };
  const read = (code) => {
    const space = openSpace({ ...app, code, readonly: true });
    const found = birds(space.db);
    space.close();
    return found;
  };
  const rootA = spaceRoot(app.spacesRoot, a);
  const withPrivate = (fn) => {
    const keyRing = new PrivateKeyRing(path.join(rootA, 'private'), { autoLockMs: 0 });
    if (keyRing.isInitialised()) keyRing.unlockWithPassphrase('space-restore-passphrase-15');
    else keyRing.init('space-restore-passphrase-15');
    const hidden = openPrivateDb({ dbPath: spacePaths(rootA).private, keyRing, ownerRole: 'server' });
    try {
      return fn(hidden, keyRing);
    } finally {
      hidden.close();
      keyRing.lock();
    }
  };
  write(a, 'heron');
  write(b, 'ibis');
  withPrivate((hidden) => {
    writeCode(hidden, a);
    addNote(hidden, 'owl');
  });
  const backupRoot = path.join(vaultRoot, 'backups');
  const backUp = (day) => {
    const now = new Date(Date.UTC(2027, 0, day));
    return backUpSpaces(app, { firstRoot: vaultRoot, backupRoot, now });
  };
  backUp(1);
  const entryOf = (code) => findSpace(requireSpaceList(app), code);
  return { home, app, env, vaultRoot, openFirst, a, b, rootA, write, read, withPrivate, backupRoot, backUp, entryOf };
}

test('a workspace goes back to a copy, and its old folder is set aside whole', async (t) => {
  const { home, app, a, b, rootA, write, read, withPrivate, backUp, entryOf } = backedUp(t);
  write(a, 'crane');
  withPrivate((hidden) => addNote(hidden, 'wren'));
  const [{ id, isOpened }] = listSpaceBackups(app, a).research;
  assert.equal(isOpened, true);
  const done = await restoreSpace(app, a, { research: id });
  assert.deepEqual(read(a), ['heron']);
  assert.deepEqual(withPrivate(birds), ['owl', 'wren'], 'the half that was not picked stays as it is now');
  assert.deepEqual([entryOf(a).state, entryOf(a).restores], ['ready', 1]);
  assert.deepEqual(read(b), ['ibis']);

  assert.deepEqual(listSetAside(app.spacesRoot, a), [done.setAside]);
  const old = openResearchDb({
    dbPath: path.join(done.setAside, 'research.sqlite'),
    masterKey: masterKeyOf(app, a),
    readonly: true,
  });
  assert.deepEqual(birds(old), ['crane', 'heron']);
  old.close();
  assert.ok(fs.existsSync(path.join(done.setAside, 'private.sqlite')));
  assert.ok(foldersWithBackups(rootA, { home, configDir: app.configDir }).some((dir) => dir.includes('.set-aside')));

  // The next backup is a new one, although the numbers inside went back.
  assert.equal(backUp(2).find((one) => one.code === a).state, 'copied');
  await restoreSpace(app, a, { private: listSpaceBackups(app, a).private.at(-1).id });
  assert.deepEqual([withPrivate(birds), read(a)], [['owl'], ['heron']]);
});

/** The key as the app opens it, from the folder that is in use. */
function masterKeyOf(app, code) {
  const appKey = app.keyStore.find();
  return readSpaceKey(spaceRoot(app.spacesRoot, code), code, appKey);
}

test('one whose folder is gone comes back, with its private notes', async (t) => {
  const { app, a, rootA, read, withPrivate, entryOf } = backedUp(t);
  fs.rmSync(rootA, { recursive: true });
  changeSpaceState(app, a, { from: 'ready', to: 'repair' });
  const done = await restoreSpace(app, a, { research: listSpaceBackups(app, a).research[0].id });
  assert.deepEqual([done.setAside, Object.keys(done.from).sort()], [null, ['private', 'research']]);
  assert.deepEqual([read(a), withPrivate(birds), entryOf(a).state], [['heron'], ['owl'], 'ready']);

  // The whole disk with the workspaces is gone.
  fs.rmSync(app.spacesRoot, { recursive: true });
  changeSpaceState(app, a, { from: 'ready', to: 'repair' });
  await restoreSpace(app, a, { research: listSpaceBackups(app, a).research[0].id });
  assert.deepEqual([read(a), entryOf(a).state], [['heron'], 'ready']);
});

test('a restore that can not go on changes nothing', async (t) => {
  const { app, a, b, write, read, backupRoot, entryOf } = backedUp(t);
  write(a, 'crane');
  const [{ id }] = listSpaceBackups(app, a).research;
  const other = listSpaceBackups(app, b).research[0].id;
  const from = path.join(spaceBackupDir(backupRoot, b), other);
  const put = path.join(spaceBackupDir(backupRoot, a), 'research-of-another');
  fs.cpSync(from, put, { recursive: true });
  await assert.rejects(restoreSpace(app, a, { research: 'research-of-another' }), /another workspace/);
  await assert.rejects(restoreSpace(app, a, { research: `../${b}/${other}` }), /not there any more/);
  await assert.rejects(restoreSpace(app, b, { private: id }), /no private notes/);
  await assert.rejects(restoreSpace(app, a, {}), /Pick a backup/);

  const release = holdSpace(app.configDir, a);
  await assert.rejects(restoreSpace(app, a, { research: id, waitMs: 100 }), /still using/);
  release();
  // The disk refuses half way.
  const { cpSync } = fs;
  t.mock.method(fs, 'cpSync', () => {
    throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
  });
  await assert.rejects(restoreSpace(app, a, { research: id }), /no space left/);
  fs.cpSync = cpSync;
  t.mock.method(fs, 'renameSync', renameButNot(app.spacesRoot, a));
  await assert.rejects(restoreSpace(app, a, { research: id }), /disk is gone/);
  t.mock.restoreAll();
  assert.equal(entryOf(a).state, 'ready');
  assert.deepEqual(read(a), ['crane', 'heron']);
  assert.deepEqual(listSetAside(app.spacesRoot, a), []);
  assert.equal(
    fs.readdirSync(app.spacesRoot).some((name) => name.startsWith('.restoring')),
    false,
  );
});

/** Fails when the new folder takes its place, after the old one was set aside. */
function renameButNot(spacesRoot, code) {
  const { renameSync } = fs;
  return (from, to) => {
    if (from === path.join(spacesRoot, `.restoring-${code}`)) throw new Error('The disk is gone.');
    return renameSync(from, to);
  };
}

test('the list that is made again does not take a set aside folder for a workspace', async (t) => {
  const { app, vaultRoot, openFirst, a, b } = backedUp(t);
  await restoreSpace(app, a, { research: listSpaceBackups(app, a).research[0].id });
  fs.rmSync(listPath(app.configDir));
  const db = openFirst();
  const { list, odd } = rebuildSpaceList({ ...app, vaultRoot, db });
  db.close();
  assert.deepEqual(odd, []);
  assert.deepEqual(new Set(list.spaces.slice(1).map((one) => one.code)), new Set([a, b]));
});

test('a copy of private notes is complete, and counts as opened after the next unlock', (t) => {
  const { app, a, withPrivate, backupRoot, backUp } = backedUp(t);
  const dir = spaceBackupDir(backupRoot, a);
  const copies = () => listSpaceBackups(app, a).private;
  assert.deepEqual([copies()[0].isOpened, copies()[0].isDamaged], [false, false]);
  const check = () => withPrivate((_db, keyRing) => checkPrivateCopy({ configDir: app.configDir, code: a, keyRing }));
  assert.equal(check(), path.join(dir, copies()[0].id));
  assert.equal(copies()[0].isOpened, true);
  assert.equal(check(), null, 'once is enough');
  const [opened] = copies();

  // Later ones that nobody opened don't push it out.
  for (const day of [2, 3, 4]) {
    withPrivate((hidden) => addNote(hidden, `day ${day}`));
    backUp(day);
  }
  // The newest is taken for a half that is gone, also when an older one was opened and it was not.
  assert.equal(bestOf(dir, 'private'), copies()[0].id);
  assert.equal(copies()[0].isOpened, false);
  pruneTierSnapshots(dir, 'tier1_private', 1, wasOpened);
  assert.ok(copies().some((one) => one.id === opened.id));

  // One that turns out to be damaged is made again, also without a change.
  const newest = path.join(dir, copies()[0].id);
  fs.appendFileSync(path.join(newest, 'private.sqlite'), 'x');
  assert.throws(check, /does not match/);
  assert.equal(copies()[0].isDamaged, true);
  assert.equal(backUp(5).find((one) => one.code === a).snapshots.length, 1);
});

test('the command line never puts a backup over another workspace', (t) => {
  const { home, app, env, vaultRoot, openFirst, a, b, backupRoot, read } = backedUp(t);
  const cli = (...args) => {
    const done = spawnSync(process.execPath, [CLI, ...args, '--json'], { env, encoding: 'utf8' });
    return JSON.parse(done.stdout);
  };
  const own = cli('--once', '--vault', vaultRoot);
  const ofFirst = path.join(backupRoot, own.results.research.snapshot);
  const ofA = path.join(spaceBackupDir(backupRoot, a), listSpaceBackups(app, a).research[0].id);
  const restore = (from, to) => cli('restore', '--from', from, '--to', to, '--force');
  const refused = (done, why) => {
    assert.equal(done.exitCode, 1);
    assert.match(done.summary, why);
  };
  refused(restore(ofA, vaultRoot), /another workspace/);
  refused(restore(ofFirst, spaceRoot(app.spacesRoot, b)), /folder of a workspace/);
  refused(restore(ofA, spaceRoot(app.spacesRoot, a)), /folder of a workspace/);
  const release = holdSpace(app.configDir, requireSpaceList(app).spaces[0].code);
  refused(restore(ofFirst, vaultRoot), /still has these notes open/);
  release();
  assert.deepEqual(read(b), ['ibis']);

  let db = openFirst();
  addNote(db, 'crane');
  db.close();
  const back = restore(ofFirst, vaultRoot);
  assert.equal(back.exitCode, 0, back.summary);
  db = openFirst();
  assert.deepEqual(birds(db), ['pelican']);
  db.close();

  // Into a folder of its own, both halves come back with what they need to open.
  const fresh = path.join(home, 'fresh');
  const hidden = path.join(spaceBackupDir(backupRoot, a), listSpaceBackups(app, a).private[0].id);
  assert.equal(restore(hidden, fresh).exitCode, 0);
  assert.equal(restore(ofA, fresh).exitCode, 0);
  assert.ok(
    ['space-key.json', 'research.sqlite', 'private.sqlite'].every((name) => fs.existsSync(path.join(fresh, name))),
  );
  refused(restore(path.join(spaceBackupDir(backupRoot, b), listSpaceBackups(app, b).research[0].id), fresh), /another/);
  refused(restore(ofFirst, fresh), /another workspace/);
});

test('an export does not say which workspace it is from, and an import keeps the one that is there', (t) => {
  const { home, app, a, b, read } = backedUp(t);
  const bundleDir = path.join(home, 'bundle');
  const from = openSpace({ ...app, code: a });
  exportCanonicalBundle(from.db, bundleDir);
  from.close();
  const meta = fs.readFileSync(path.join(bundleDir, 'tables', 'vault_meta.jsonl'), 'utf8');
  assert.equal(meta.includes(CODE_KEY) || meta.includes(LIST_SEEN_KEY), false);
  const to = openSpace({ ...app, code: b });
  importCanonicalBundle(bundleDir, to.db);
  assert.equal(to.db.meta()[CODE_KEY], b);
  to.close();
  assert.deepEqual(read(b), ['heron']);
});

test('a restore that a crash stopped is mended, and the newest private notes are not lost', async (t) => {
  const { app, a, rootA, read, write, withPrivate, entryOf } = backedUp(t);
  withPrivate((hidden) => addNote(hidden, 'wren'));
  write(a, 'crane');
  const [{ id }] = listSpaceBackups(app, a).research;
  // As after a stop between the two folders.
  const stopHalfWay = () => {
    const aside = path.join(app.spacesRoot, '.set-aside');
    fs.mkdirSync(path.join(app.spacesRoot, `.restoring-${a}`));
    fs.mkdirSync(aside, { recursive: true });
    changeSpaceState(app, a, { from: entryOf(a).state, to: 'restoring' });
    fs.writeFileSync(path.join(app.spacesRoot, `.swapping-${a}.json`), JSON.stringify({ aside: `${a}-9999` }));
    fs.renameSync(rootA, path.join(aside, `${a}-9999`));
  };
  stopHalfWay();
  assert.deepEqual(settleSpaceStates(app), [a]);
  assert.equal(entryOf(a).state, 'ready');
  assert.deepEqual(
    [read(a), withPrivate(birds)],
    [
      ['crane', 'heron'],
      ['owl', 'wren'],
    ],
  );

  fs.rmSync(path.join(app.spacesRoot, `.restoring-${a}`), { recursive: true });
  stopHalfWay();
  changeSpaceState(app, a, { from: 'restoring', to: 'repair' });
  await restoreSpace(app, a, { research: id });
  assert.deepEqual([read(a), withPrivate(birds)], [['heron'], ['owl', 'wren']]);
});

test('what an earlier restore set aside is never taken for the notes of today', async (t) => {
  const { app, a, rootA, entryOf } = backedUp(t);
  await restoreSpace(app, a, { research: listSpaceBackups(app, a).research[0].id });
  assert.equal(listSetAside(app.spacesRoot, a).length, 1);
  // The folder is lost, and then a restore stops before it is done.
  fs.rmSync(rootA, { recursive: true });
  fs.mkdirSync(path.join(app.spacesRoot, `.restoring-${a}`));
  changeSpaceState(app, a, { from: 'ready', to: 'restoring' });
  assert.deepEqual(settleSpaceStates(app), [a]);
  assert.equal(entryOf(a).state, 'repair');
  assert.equal(fs.existsSync(rootA), false);
});

test('a list that is made again opens one that was up for repair only when all of it is whole', (t) => {
  const { app, vaultRoot, openFirst, a, b, rootA, entryOf } = backedUp(t);
  for (const code of [a, b]) {
    const { about } = spacePaths(spaceRoot(app.spacesRoot, code));
    fs.writeFileSync(about, JSON.stringify({ ...JSON.parse(fs.readFileSync(about, 'utf8')), state: 'repair' }));
  }
  // The last page, which nothing reads when the notes are opened.
  const { research } = spacePaths(rootA);
  const fd = fs.openSync(research, 'r+');
  fs.writeSync(fd, Buffer.alloc(64, 7), 0, 64, fs.statSync(research).size - 2048);
  fs.closeSync(fd);
  openResearchDb({ dbPath: research, masterKey: masterKeyOf(app, a), readonly: true }).close();
  fs.rmSync(listPath(app.configDir));
  const db = openFirst();
  rebuildSpaceList({ ...app, vaultRoot, db });
  db.close();
  assert.deepEqual([entryOf(a).state, entryOf(b).state], ['repair', 'ready']);
});

test('one that is up for repair and is whole is ready after a check, and a damaged one is not', async (t) => {
  const { app, a, rootA, read, entryOf } = backedUp(t);
  changeSpaceState(app, a, { from: 'ready', to: 'repair' });
  await checkSpace(app, a);
  assert.deepEqual([entryOf(a).state, read(a)], ['ready', ['heron']]);
  changeSpaceState(app, a, { from: 'ready', to: 'repair' });
  fs.writeFileSync(spacePaths(rootA).research, 'nothing');
  await assert.rejects(checkSpace(app, a), { code: 'needs_repair' });
  assert.equal(entryOf(a).state, 'repair');
});

test('a restore is never less strict than before, also of one that is archived or can not be read', async (t) => {
  const { app, a, rootA, entryOf } = backedUp(t);
  const [{ id: research }] = listSpaceBackups(app, a).research;
  const flow = (fn) => {
    const space = openSpace({ ...app, code: a, isArchivedToo: true, anyFormat: true });
    try {
      return fn(space.db);
    } finally {
      space.close();
    }
  };
  assert.equal(flow(readWorkflow), 'straight');
  assert.equal((await restoreSpace(app, a, { research })).isNowChecked, undefined);
  assert.equal(flow(readWorkflow), 'straight', 'nothing else is made strict');

  flow((db) => setWorkflow(db, 'check'));
  changeSpaceState(app, a, { from: 'ready', to: 'archived' });
  assert.equal((await restoreSpace(app, a, { research })).isNowChecked, false);
  assert.deepEqual([entryOf(a).state, flow(readWorkflow)], ['archived', 'check']);

  // The damage that the restore is for never stops it.
  changeSpaceState(app, a, { from: 'archived', to: 'ready' });
  fs.writeFileSync(spacePaths(rootA).research, 'nothing');
  assert.equal((await restoreSpace(app, a, { research })).isNowChecked, true);
  assert.deepEqual([entryOf(a).state, flow(readWorkflow)], ['ready', 'check']);
});

test('a list that is made again names every workspace that some file still knows', async (t) => {
  const { app, vaultRoot, openFirst, a, b, rootA, entryOf } = backedUp(t);
  const { number: before, spaces } = requireSpaceList(app);
  fs.copyFileSync(listPath(app.configDir), lastGoodPath(app.configDir));
  fs.rmSync(rootA, { recursive: true });
  fs.rmSync(listPath(app.configDir));
  const db = openFirst();
  // The first notes came from a backup from before there were workspaces, so only the traces say that there were.
  db.writeImmediate((raw) => raw.prepare('DELETE FROM vault_meta WHERE key IN (?, ?)').run(CODE_KEY, LIST_SEEN_KEY));
  assert.throws(() => adoptFirstSpace({ ...app, vaultRoot, db }), { part: 'list' });
  const { list } = rebuildSpaceList({ ...app, vaultRoot, db });
  db.close();
  assert.ok(list.number > before);
  // Its backups name the code it had, so it has to keep that.
  const firstOf = (all) => all.find((one) => one.first).code;
  assert.equal(firstOf(list.spaces), firstOf(spaces));
  assert.deepEqual([entryOf(a).state, entryOf(b).state], ['repair', 'ready']);
  await restoreSpace(app, a, { research: listSpaceBackups(app, a).research[0].id });
  assert.equal(entryOf(a).state, 'ready');

  const real = `${app.spacesRoot}-real`;
  fs.renameSync(app.spacesRoot, real);
  fs.symlinkSync(real, app.spacesRoot);
  assert.throws(() => createSpace({ ...app, name: 'C', kind: 'client' }), { part: 'place' });
});

test('archiving takes every assistant away, and needs a backup first', (t) => {
  const { app, a, rootA, backupRoot, entryOf, write } = backedUp(t);
  const { list, connection } = withNewConnection(requireSpaceList(app), {
    kind: 'plugin',
    name: 'Antigravity',
    level: 'trusted',
  });
  changeAccess(app, () => withSpaceGiven(list, connection.id, a));
  const older = fs.readFileSync(listPath(app.configDir));
  write(a, 'crane');
  const { key } = spacePaths(rootA);
  fs.renameSync(key, `${key}.away`);
  assert.throws(() => archiveSpace(app, a, { backupRoot }));
  assert.equal(entryOf(a).state, 'ready');
  fs.renameSync(`${key}.away`, key);
  // The job can keep more than usual. Archiving takes none of them.
  const dir = spaceBackupDir(backupRoot, a);
  const [one] = fs.readdirSync(dir).filter((name) => name.startsWith('research-'));
  for (let i = 10; i < 45; i += 1)
    fs.cpSync(path.join(dir, one), path.join(dir, `${one.slice(0, -2)}${i}`), { recursive: true });
  const kept = fs.readdirSync(dir).length;
  archiveSpace(app, a, { backupRoot });
  assert.equal(fs.readdirSync(dir).length, kept + 1);
  reopenSpace(app, a);
  assert.equal(
    requireSpaceList(app).connections.some((one) => one.spaces.includes(a)),
    false,
  );
  // It knows that there was a newer list.
  fs.writeFileSync(listPath(app.configDir), older);
  assert.throws(() => openSpace({ ...app, code: a }), { part: 'list' });
});

test('only an update opens an older format, and it needs the workspace alone', async (t) => {
  const { app, a, rootA, entryOf } = backedUp(t);
  const { research: dbPath } = spacePaths(rootA);
  for (const end of ['', '-wal', '-shm']) fs.rmSync(dbPath + end, { force: true });
  const older = openEncryptedSqlite(dbPath, deriveSubkeys(masterKeyOf(app, a), 'tier2_research').dbKeyHex);
  applyMigrations(older, { privacyTier: 'tier2_research', migrations: listMigrations().slice(0, -1) });
  older.prepare('INSERT INTO vault_meta (key, value) VALUES (?, ?)').run(CODE_KEY, a);
  older.close();

  assert.throws(() => openSpace({ ...app, code: a, mayNote: true }), { code: 'precondition' });
  // It hears of a newer list as it is, or an older copy of the list could give back what is taken away here.
  changeAccess(app, (list) => withLevelsOf(list, a, ['secure']));
  const look = openSpace({ ...app, code: a, readonly: true, anyFormat: true });
  assert.equal(Number(look.db.meta()[LIST_SEEN_KEY]), requireSpaceList(app).number);
  assert.ok(Number(look.db.meta().schema_version) < getLatestSchemaVersion());
  look.close();
  const release = holdSpace(app.configDir, a);
  await assert.rejects(updateSpace(app, a, { waitMs: 100 }), /still using/);
  assert.equal(entryOf(a).state, 'ready');
  release();
  await updateSpace(app, a);
  openSpace({ ...app, code: a }).close();
  assert.deepEqual([entryOf(a).state, entryOf(a).format], ['ready', getLatestSchemaVersion()]);
});

test('a topic marked as Finance keeps its mark when an older copy is put back (#3584)', async (t) => {
  const { app, env, a, vaultRoot, openFirst, backupRoot } = backedUp(t);
  const mark = (db) => db.writeImmediate((raw) => addFinanceTopics(raw, ['money']));
  const first = openFirst();
  mark(first);
  first.close();
  const there = openSpace({ ...app, code: a });
  mark(there.db);
  there.close();

  const [newest] = listSpaceBackups(app, a).research;
  await restoreSpace(app, a, { research: newest.id, waitMs: 0 });
  const back = openSpace({ ...app, code: a, readonly: true });
  assert.deepEqual(readFinanceTopics(back.db), ['money']);
  back.close();

  const cli = (...args) =>
    JSON.parse(spawnSync(process.execPath, [CLI, ...args, '--json'], { env, encoding: 'utf8' }).stdout);
  const taken = openFirst();
  taken.writeImmediate((raw) => raw.prepare('DELETE FROM vault_meta WHERE key = ?').run('finance_topics'));
  taken.close();
  const own = cli('--once', '--vault', vaultRoot);
  const now = openFirst();
  mark(now);
  now.close();
  const copy = path.join(backupRoot, own.results.research.snapshot);
  const put = cli('restore', '--from', copy, '--to', vaultRoot, '--force');
  assert.equal(put.exitCode, 0, put.summary);
  const again = openFirst();
  assert.deepEqual(readFinanceTopics(again), ['money']);
  again.close();
});
