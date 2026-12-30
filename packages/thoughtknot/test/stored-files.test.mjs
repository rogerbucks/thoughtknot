// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { sha256Canonical } from '../src/core-repo-helpers.mjs';
import { readProposals, runIntake } from '../src/intake.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { captureReference } from '../src/references.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { runStoredFilesCli } from '../src/stored-files-cli.mjs';
import { listStoredFiles, readStoredFile, sealPlainResearchFiles } from '../src/stored-files.mjs';
import { createVaultBackup, restoreVaultBackup, verifyVaultBackup } from '../src/vault-backup.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const KEY_HEX = crypto.randomBytes(32).toString('hex');
const PASS = 'correct horse battery staple';
const keyProvider = new EnvKeyProvider({ keyHex: KEY_HEX });
const CANARY = 'kookaburra-7741';
const EMAIL = Buffer.from(
  [
    'From: Billing <billing@energy.example.com>',
    'To: Reader <reader@example.com>',
    'Subject: Statement',
    'Date: Tue, 20 Oct 2026 09:15:00 +1000',
    'Message-ID: <stmt-1@energy.example.com>',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="B"',
    '',
    '--B',
    'Content-Type: text/plain; charset=utf-8',
    '',
    `Statement text ${CANARY}`,
    '--B',
    'Content-Type: text/csv; name="statement.csv"',
    'Content-Disposition: attachment; filename="statement.csv"',
    '',
    `date,amount\n2026-10-20,${CANARY}`,
    '--B--',
    '',
  ].join('\r\n'),
);

function openVault(t, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stored-'))) {
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, keyProvider });
  const store = new SqliteVaultStore(dir, { coordinator, autoLockMs: 0 });
  t.after(() => {
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, store, coordinator };
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-stored-out-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function filesHolding(dir, text) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && fs.readFileSync(path.join(e.parentPath, e.name)).includes(text))
    .map((e) => e.name);
}

const captureEmail = (store, zone = 'research') =>
  captureReference(store, { zone, topic: 'bills', filename: 'statement.eml', rawBase64: EMAIL.toString('base64') })
    .record;

const backUp = (vault, backupDir, tier = 'tier2_research') =>
  createVaultBackup({
    vaultRoot: vault.dir,
    backupDir,
    tier,
    studioDb: tier === 'tier2_research' ? vault.coordinator.researchDb : vault.coordinator.privateDb,
  }).manifest;

/** Rewrites one capture the way earlier versions stored it: plain files under readable names. */
function makePlain(store) {
  const root = store.zoneDir('research');
  const rec = store.list('research', 'sources')[0];
  const representations = { original: 'media/abc-statement.eml', text: 'extracted/abc.txt' };
  for (const [k, rel] of Object.entries(representations)) {
    fs.writeFileSync(path.join(root, rel), readStoredFile(store, 'research', rec.representations[k]));
    fs.rmSync(path.join(root, rec.representations[k]));
  }
  store.save({
    zone: 'research',
    collection: 'sources',
    id: rec.id,
    record: { ...rec, rev: rec.rev + 1, representations },
  });
  return { root, representations };
}

test('a captured email is encrypted on disk and opens again byte for byte', async (t) => {
  const { dir, store } = openVault(t);
  const rec = captureEmail(store);
  assert.deepEqual(filesHolding(dir, CANARY), []);
  assert.deepEqual(readStoredFile(store, 'research', rec.representations.original), EMAIL);
  assert.ok(readStoredFile(store, 'research', rec.representations.text).includes(CANARY));
  const mode = fs.statSync(path.join(dir, 'research', rec.representations.original)).mode & 0o777;
  assert.equal(mode, 0o600);

  // Folder intake, including the OCR proposal of an image.
  const inbox = path.join(dir, 'research', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  fs.writeFileSync(path.join(inbox, 'note.md'), `# Note\n${CANARY} from the inbox`);
  fs.writeFileSync(path.join(inbox, 'sketch.png'), png);
  const summary = await runIntake(store, { ocrMode: 'mock' });
  assert.equal(summary.ingested, 2);
  assert.deepEqual(filesHolding(dir, CANARY), []);
  const image = summary.items.find((i) => i.kind === 'image');
  assert.equal(readProposals(store, 'research', image.id).record_id, image.id);
  assert.ok(listStoredFiles(path.join(dir, 'research')).every((f) => f.endsWith('.sealed.json')));
});

test('a sealed file does not open under another path or with another key', (t) => {
  const { dir, store } = openVault(t);
  const rec = captureEmail(store);
  const src = path.join(dir, 'research', rec.representations.original);
  fs.copyFileSync(src, path.join(dir, 'research', 'media', 'moved.sealed.json'));
  assert.throws(() => readStoredFile(store, 'research', 'media/moved.sealed.json'), /moved from/);
  assert.throws(() => readStoredFile(store, 'research', '../private/.vault-key.json'), /Not a stored file/);
  const other = new StudioSqliteCoordinator({
    vaultRoot: tempDir(t),
    keyProvider: new EnvKeyProvider({ keyHex: crypto.randomBytes(32).toString('hex') }),
  });
  t.after(() => other.close());
  const wrongKey = { isSqliteBacked: true, coordinator: other, zoneDir: store.zoneDir.bind(store) };
  assert.throws(() => readStoredFile(wrongKey, 'research', rec.representations.original), /Could not decrypt/);
});

test('capture, back up, restore to an empty folder and open the original', (t) => {
  const vault = openVault(t);
  const rec = captureEmail(vault.store);
  const snap = path.join(tempDir(t), 'snap');
  assert.deepEqual(backUp(vault, snap).missing_stored_files, []);
  assert.deepEqual(verifyVaultBackup(snap, { keyProvider }).deep.missingStoredFiles, []);

  const target = tempDir(t);
  const out = restoreVaultBackup(snap, target, { keyProvider });
  assert.equal(out.restoredStoredFileCount, 2);
  const restored = openVault(t, target);
  const back = restored.store.get('research', 'sources', rec.id);
  assert.deepEqual(readStoredFile(restored.store, 'research', back.representations.original), EMAIL);

  // A file changed or dropped from the backup is caught.
  const inSnap = path.join(snap, 'research', rec.representations.original);
  const good = fs.readFileSync(inSnap);
  fs.appendFileSync(inSnap, ' ');
  assert.throws(() => verifyVaultBackup(snap), /SHA-256 mismatch/);
  fs.rmSync(inSnap);
  assert.throws(() => verifyVaultBackup(snap), /Missing backup stored file/);
  fs.writeFileSync(inSnap, good);
  assert.equal(verifyVaultBackup(snap).verified, true);
});

test('verify refuses a backup that left out a file a record needs, and still reads older backups', (t) => {
  const vault = openVault(t);
  captureEmail(vault.store);
  const snap = path.join(tempDir(t), 'snap');
  const { manifest_sha256: _old, ...body } = backUp(vault, snap);
  const rewrite = (next) =>
    fs.writeFileSync(
      path.join(snap, 'backup-manifest.json'),
      JSON.stringify({ ...next, manifest_sha256: sha256Canonical(next) }),
    );
  rewrite({ ...body, stored_files: {} });
  assert.throws(() => verifyVaultBackup(snap, { keyProvider }), /missing 2 file\(s\) that records depend on/);

  // Backups made before files were included restore as before, and say which files they lack.
  const { stored_files: _files, missing_stored_files: _missing, ...older } = body;
  rewrite({ ...older, format_version: 1 });
  assert.equal(verifyVaultBackup(snap).storedFilesIncluded, false);
  assert.equal(restoreVaultBackup(snap, tempDir(t), { keyProvider }).missingStoredFiles.length, 2);
});

test('private originals are in the backup, locked or open', (t) => {
  const vault = openVault(t);
  vault.store.keyRing.init(PASS);
  const rec = captureEmail(vault.store, 'private');
  const open = path.join(tempDir(t), 'open');
  backUp(vault, open, 'tier1_private');
  vault.store.keyRing.lock();
  fs.writeFileSync(path.join(vault.dir, 'private', 'media', 'stray.txt'), 'not sealed');
  const locked = path.join(tempDir(t), 'locked');
  const manifest = createVaultBackup({ vaultRoot: vault.dir, backupDir: locked, tier: 'tier1_private' }).manifest;
  assert.equal(manifest.unsealed_files_skipped, 1);
  for (const snap of [open, locked]) {
    const target = tempDir(t);
    restoreVaultBackup(snap, target);
    const restored = openVault(t, target);
    restored.store.keyRing.unlockWithPassphrase(PASS);
    assert.deepEqual(readStoredFile(restored.store, 'private', rec.representations.original), EMAIL);
    assert.equal(verifyVaultBackup(snap, { keyRing: restored.store.keyRing }).deep.missingStoredFiles.length, 0);
  }
});

test('an original already lost from the vault is reported, and the rest still backs up and restores', (t) => {
  const vault = openVault(t);
  const rec = captureEmail(vault.store);
  fs.rmSync(path.join(vault.dir, 'research', rec.representations.original));
  const snap = path.join(tempDir(t), 'snap');
  assert.deepEqual(backUp(vault, snap).missing_stored_files, [rec.representations.original]);
  assert.deepEqual(verifyVaultBackup(snap, { keyProvider }).deep.missingStoredFiles, [rec.representations.original]);
  const out = restoreVaultBackup(snap, tempDir(t), { keyProvider });
  assert.deepEqual(out.missingStoredFiles, [rec.representations.original]);
});

test('plain files from earlier versions still open, are sealed inside a backup, and convert only when asked', (t) => {
  const vault = openVault(t);
  captureEmail(vault.store);
  const { root, representations } = makePlain(vault.store);
  assert.deepEqual(readStoredFile(vault.store, 'research', representations.original), EMAIL);

  const snap = path.join(tempDir(t), 'snap');
  assert.deepEqual(backUp(vault, snap).missing_stored_files, []);
  assert.deepEqual(filesHolding(snap, CANARY), []);
  const target = tempDir(t);
  restoreVaultBackup(snap, target, { keyProvider });
  assert.deepEqual(readStoredFile(openVault(t, target).store, 'research', representations.original), EMAIL);

  assert.equal(sealPlainResearchFiles(vault.store).count, 2);
  assert.ok(fs.existsSync(path.join(root, representations.original)), 'a dry run changes nothing');
  assert.equal(sealPlainResearchFiles(vault.store, { apply: true }).count, 2);
  assert.deepEqual(filesHolding(vault.dir, CANARY), []);
  assert.deepEqual(readStoredFile(vault.store, 'research', representations.original), EMAIL);
  assert.equal(sealPlainResearchFiles(vault.store).count, 0);
});

test('the command opens an original as a normal file and never overwrites one', (t) => {
  const vault = openVault(t);
  const rec = captureEmail(vault.store);
  const homeDir = tempDir(t);
  const to = path.join(homeDir, 'statement.eml');
  const opts = { env: { THOUGHTKNOT_RESEARCH_KEY: KEY_HEX }, homeDir };
  const args = ['open', '--vault', vault.dir, '--source', rec.id, '--to', to];
  runStoredFilesCli(args, opts);
  assert.deepEqual(fs.readFileSync(to), EMAIL);
  assert.throws(() => runStoredFilesCli(args, opts), /EEXIST/);
  assert.match(runStoredFilesCli(['seal', '--vault', vault.dir], opts), /already sealed/);
});
