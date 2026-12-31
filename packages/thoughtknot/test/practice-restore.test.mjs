// proves: storage_contract
// Tests that practising a restore finds a backup that would not come back, and leaves the vault alone (#3537).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runDualTierBackup } from '../src/backup-cli.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { canonicalJson, sha256Canonical } from '../src/core-repo-helpers.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { describeResult, findBackups, findNewest, practiseRestore } from '../src/practice-restore.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { sealResearchFile } from '../src/stored-files.mjs';

function setUp(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-practice-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const vault = path.join(home, 'vault');
  const folder = path.join(vault, 'backups');
  const practiceRoot = path.join(home, 'practice');
  const keyProvider = new EnvKeyProvider({ keyHex: crypto.randomBytes(32).toString('hex') });
  const db = openResearchDb({ dbPath: path.join(vault, 'research.sqlite'), keyProvider });
  t.after(() => db.close());
  const repo = new CoreRepository(db);
  const rel = 'media/photo.sealed.json';
  const put = (key) => {
    fs.mkdirSync(path.join(vault, 'research', 'media'), { recursive: true });
    const sealed = JSON.stringify(sealResearchFile(Buffer.from('a photo'), key, rel));
    fs.writeFileSync(path.join(vault, 'research', rel), sealed);
  };
  put(db.subkeys.blobKey);
  const note = (id, more = {}) =>
    repo.createNode({ id, role: 'element', kind: 'note', title: `Secret ${id}`, topic: 't', ...more });
  note('one', { content_json: { representations: { original: rel } } });
  note('two');
  const backUp = (now = new Date()) => runDualTierBackup({ vaultRoot: vault, keyProvider, now });
  const practise = (more) => practiseRestore({ folders: [folder], practiceRoot, keyProvider, ...more });
  return { home, vault, folder, practiceRoot, db, put, note, backUp, practise };
}

const snapshotOf = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile() && !/-(?:wal|shm)$/.test(one.name))
    .map((one) => path.join(one.parentPath, one.name))
    .sort()
    .map((file) => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]);

test('the newest backup comes back whole, and the vault and its backups stay as they were', (t) => {
  const s = setUp(t);
  s.backUp(new Date('2026-12-01T10:00:00Z'));
  s.note('three');
  s.backUp(new Date('2026-12-02T10:00:00Z'));
  const before = snapshotOf(s.vault);
  const result = s.practise();
  assert.deepEqual(snapshotOf(s.vault), before);
  assert.equal(result.newest.research.createdAt, '2026-12-02T10:00:00.000Z');
  assert.equal(result.counts.notes, result.expected.notes);
  assert.equal(result.counts.files, 1);
  assert.deepEqual(result.wrong, []);
  assert.ok(result.copy.startsWith(s.practiceRoot));
  assert.equal(fs.statSync(s.practiceRoot).mode & 0o777, 0o700);
  const words = describeResult(result);
  assert.match(words, /PASS/);
  assert.doesNotMatch(words, /Secret/);
});

test('a backup that lost notes on the way fails, though its own checksums are right', (t) => {
  const s = setUp(t);
  const { results } = s.backUp();
  const file = path.join(s.folder, results.research.snapshot, 'backup-manifest.json');
  const { manifest_sha256: _old, ...body } = JSON.parse(fs.readFileSync(file, 'utf8'));
  body.counts.notes += 1;
  fs.writeFileSync(file, canonicalJson({ ...body, manifest_sha256: sha256Canonical(body) }));
  const result = s.practise();
  assert.deepEqual(result.wrong, ['notes']);
  assert.match(describeResult(result), /FAIL/);
});

test('a file that the key does not open fails, and so do another key and no backup', (t) => {
  const s = setUp(t);
  assert.throws(() => s.practise(), /There is no backup/);
  s.backUp();
  const other = new EnvKeyProvider({ keyHex: crypto.randomBytes(32).toString('hex') });
  assert.throws(() => s.practise({ keyProvider: other }), /does not open/);
  s.put(crypto.randomBytes(32));
  s.backUp(new Date(Date.now() + 1000));
  assert.throws(
    () => s.practise(),
    (err) => /file in the backup/.test(err.message) && !/photo/.test(err.message),
  );
  assert.deepEqual(fs.readdirSync(s.practiceRoot), [], 'no copy stays after a failure');
});

test('the newest backup is found in the set of an install too, and a private one beside it', (t) => {
  const s = setUp(t);
  s.backUp(new Date('2026-12-01T10:00:00Z'));
  const releases = path.join(s.home, 'release-backups');
  const set = path.join(releases, 'release-20261203T100000000Z');
  const put = (name, tier, at) => {
    fs.mkdirSync(path.join(set, name), { recursive: true });
    const manifest = JSON.stringify({ privacy_tier: tier, created_at: at });
    fs.writeFileSync(path.join(set, name, 'backup-manifest.json'), manifest);
  };
  put('research-x', 'tier2_research', '2026-12-03T10:00:00Z');
  put('private-x', 'tier1_private', '2026-12-03T10:00:00Z');
  const newest = findNewest([s.folder, releases, path.join(s.home, 'not-there')]);
  assert.equal(newest.research.dir, path.join(set, 'research-x'));
  assert.equal(newest.private.dir, path.join(set, 'private-x'));
});

test('a damaged file fails without its name, and one named backup is enough', (t) => {
  const s = setUp(t);
  const { results } = s.backUp();
  const dir = path.join(s.folder, results.research.snapshot);
  const one = s.practise({ folders: [dir] });
  assert.equal(one.newest.research.dir, dir);
  assert.deepEqual(one.issues, []);
  fs.appendFileSync(path.join(dir, 'research', 'media', 'photo.sealed.json'), ' ');
  assert.throws(
    () => s.practise(),
    (err) => /damaged/.test(err.message) && !/photo/.test(err.message),
  );
});

test('a plain PASS never hides a broken newer backup, an old one, or private notes without a backup', (t) => {
  const s = setUp(t);
  s.backUp();
  assert.deepEqual(s.practise({ vault: s.vault }).issues, []);
  const later = Date.now() + 3 * 24 * 3_600_000;
  assert.match(s.practise({ vault: s.vault, now: later }).issues.join(), /two days old/);
  fs.writeFileSync(path.join(s.vault, 'private.sqlite'), 'x');
  const broken = path.join(s.folder, 'research-broken');
  fs.mkdirSync(broken);
  assert.doesNotMatch(s.practise().issues.join(), /damaged/, 'it may still be on its way');
  fs.utimesSync(broken, later / 1000, later / 1000);
  const result = s.practise({ vault: s.vault, now: later + 2 * 3_600_000 });
  assert.match(result.issues.join(), /newer backup of your notes is damaged/);
  assert.match(result.issues.join(), /no backup of them/);
  assert.match(describeResult(result), /ALMOST/);
  assert.doesNotMatch(describeResult(result), /PASS/);
});

test('a backup from an install never hides a job that stopped or a disk that is not there', (t) => {
  const s = setUp(t);
  s.backUp();
  const jobFolder = path.join(s.home, 'other-disk');
  assert.match(s.practise({ vault: s.vault, jobFolder }).issues.join(), /not there, so this tested another copy/);
  fs.mkdirSync(jobFolder);
  assert.match(s.practise({ vault: s.vault, jobFolder }).issues.join(), /no backup in two days/);
  assert.deepEqual(s.practise({ vault: s.vault, jobFolder: s.folder }).issues, []);
});

test('a backup job that is off is said, and never a plain PASS', async (t) => {
  const s = setUp(t);
  s.backUp();
  const find = (job) => findBackups('', { readJobImpl: async () => job });
  const { isJobOff } = await find({ isOn: false });
  assert.match(describeResult(s.practise({ isJobOff })), /ALMOST[^]*backup job is off/);
  const on = await find({ isOn: true, vaultRoot: s.vault, backupRoot: '/Volumes/B' });
  assert.deepEqual([on.isJobOff, on.vault, on.jobFolder], [false, s.vault, '/Volumes/B']);
  assert.ok(on.folders.includes('/Volumes/B'));
  assert.equal((await find(null)).isJobOff, false, 'a computer that can’t say');
});

test('a key that can’t be read is not a fault of the backup', (t) => {
  const s = setUp(t);
  s.backUp();
  const keyProvider = new EnvKeyProvider({ env: {} });
  assert.throws(() => s.practise({ keyProvider }), /The key could not be read/);
});

test('the copy of a run that was stopped goes away, and one that was kept stays', (t) => {
  const s = setUp(t);
  s.backUp();
  for (const name of ['practice-restore-99999999-abc', 'kept-abc']) {
    fs.mkdirSync(path.join(s.practiceRoot, name), { recursive: true });
  }
  const { copy } = s.practise();
  assert.deepEqual(fs.readdirSync(s.practiceRoot).sort(), ['kept-abc', path.basename(copy)].sort());
});

test('it runs only for a person in a terminal', () => {
  const file = path.resolve(import.meta.dirname, '../src/practice-restore.mjs');
  const run = () => execFileSync('setsid', ['-w', process.execPath, file], { stdio: 'pipe', encoding: 'utf8' });
  if (process.platform === 'linux') assert.throws(run, (err) => /Terminal window/.test(err.stderr));
});
