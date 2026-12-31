// proves: storage_contract
// Tests which backups stay (#3590).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runDualTierBackup } from '../src/backup-cli.mjs';
import { chooseToDrop, measureSpace, pruneTierSnapshots, sayBytes } from '../src/backup-plan.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';

const HOUR = 3_600_000;

/** Runs the job every six hours, and deletes after each run as the job does. Newest first, as `listVaultBackups` is. */
function runFor(days, { from = Date.parse('2026-01-01T00:00:00Z'), kept = [] } = {}) {
  for (let hours = 0; hours < days * 24; hours += 6) {
    kept.unshift({ createdAt: new Date(from + hours * HOUR).toISOString() });
    const dropped = chooseToDrop(kept, 30);
    kept = kept.filter((one) => !dropped.includes(one));
  }
  return kept.map((one) => one.createdAt);
}

test('after two years there are all of a week, one a day for a month, and one a month for a year', () => {
  const kept = runFor(730);
  assert.equal(kept[0], '2027-12-31T18:00:00.000Z');
  assert.equal(kept[29], '2027-12-24T12:00:00.000Z', 'a week in full');
  const days = new Set(kept.map((at) => at.slice(0, 10)));
  for (let back = 0; back < 31; back += 1) {
    const day = new Date(Date.parse('2027-12-31T00:00:00Z') - back * 24 * HOUR).toISOString().slice(0, 10);
    assert.ok(days.has(day), day);
  }
  const months = [...new Set(kept.map((at) => at.slice(0, 7)))];
  assert.deepEqual([months.length, months.at(-1)], [12, '2027-01']);
  assert.equal(kept.at(-1), '2027-01-31T18:00:00.000Z', 'the last one of its month');
  assert.ok(kept.length <= 30 + 31 + 12);
});

test('a Mac that was off for long, or had a wrong date, loses no older backup by it', () => {
  const kept = runFor(1, { kept: runFor(60).map((createdAt) => ({ createdAt })), from: Date.parse('2031-01-01') });
  assert.ok(kept.includes('2026-01-31T18:00:00.000Z'));
  assert.ok(kept.filter((at) => at.startsWith('2026-02')).length > 25);
  assert.deepEqual(chooseToDrop([{ createdAt: '2026-01-01' }, { createdAt: null }, {}], 1), [], 'no date, no deleting');
});

test('it deletes only the folders of its own part of the vault', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-plan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const add = (name, tier, at) => {
    fs.mkdirSync(path.join(root, name));
    const manifest = JSON.stringify({ privacy_tier: tier, created_at: at });
    fs.writeFileSync(path.join(root, name, 'backup-manifest.json'), manifest);
  };
  for (const hour of ['01', '02', '03']) {
    add(`research-${hour}`, 'tier2_research', `2026-12-01T${hour}:00:00Z`);
    add(`private-${hour}`, 'tier1_private', `2026-12-01T${hour}:00:00Z`);
  }
  fs.mkdirSync(path.join(root, 'something-else'));
  assert.deepEqual(pruneTierSnapshots(root, 'tier2_research', 1), ['research-02', 'research-01']);
  assert.deepEqual(fs.readdirSync(root).sort(), [
    'private-01',
    'private-02',
    'private-03',
    'research-03',
    'something-else',
  ]);
});

test('the space it asks for is the space a backup takes, and half a backup does not stay', (t) => {
  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-plan-'));
  t.after(() => fs.rmSync(vaultRoot, { recursive: true, force: true }));
  const backupRoot = path.join(vaultRoot, 'backups');
  const keyProvider = new EnvKeyProvider({ keyHex: 'ab'.repeat(32) });
  const researchDb = openResearchDb({ dbPath: path.join(vaultRoot, 'research.sqlite'), keyProvider });
  t.after(() => researchDb.close());
  // Much was written and deleted, so the files of the database are far bigger than what is in them.
  researchDb.db.exec('CREATE TABLE t (x); INSERT INTO t VALUES (zeroblob(9000000)); DROP TABLE t');
  const put = (rel, size) => {
    fs.mkdirSync(path.dirname(path.join(vaultRoot, 'research', rel)), { recursive: true });
    fs.writeFileSync(path.join(vaultRoot, 'research', rel), Buffer.alloc(size));
  };
  put('media/plain.bin', 5_000_000);
  put('inbox/not-copied.bin', 5_000_000);
  fs.mkdirSync(backupRoot);
  const { next } = measureSpace({ vaultRoot, backupRoot, researchDb });
  const { results } = runDualTierBackup({ vaultRoot, keyProvider });
  const dir = path.join(backupRoot, results.research.snapshot);
  const files = fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((one) => one.isFile());
  const took = files.reduce((sum, one) => sum + fs.statSync(path.join(one.parentPath, one.name)).size, 0);
  assert.ok(next * 1.2 > took && next < took * 1.2, `${next} for ${took}`);

  t.mock.method(fs, 'copyFileSync', () => {
    throw Object.assign(new Error('full'), { code: 'ENOSPC' });
  });
  t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('full'), { code: 'ENOSPC' });
  });
  assert.throws(() => runDualTierBackup({ vaultRoot, keyProvider }));
  assert.deepEqual(fs.readdirSync(backupRoot), [results.research.snapshot]);
});

test('a size is easy to read', () => {
  assert.deepEqual([sayBytes(0), sayBytes(1_230_000), sayBytes(2_500_000_000)], ['0 MB', '1.3 MB', '2.5 GB']);
});
