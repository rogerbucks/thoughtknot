#!/usr/bin/env node
// Deterministic ThoughtKnot backup importer (CLI + library).
// Imports all 47 collections + recycle bin + versions into the open-file vault,
// sealing bin & versions with AES-256-GCM when importing into private/.
// Kept binary files in top-level backup.files are counted and reported honestly as skipped
// (binary attachment extraction is handled separately). Unknown collections are reported explicitly.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sealBuffer } from './crypto-vault.mjs';
import { createResearchKeyProvider } from './key-ring.mjs';
import { resolveConfigDir } from './mcp-html.mjs';
import { assertCliSetupReady } from './setup-repair.mjs';
import { ALL_COLLECTIONS, Refusal, checkRecordSave, isPlainObject, isSafeId } from './schema.mjs';
import { StudioSqliteCoordinator, hasLocalResearchSqlite } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { atomicWriteText } from './vault-fts.mjs';
import { VaultStore } from './vault-store.mjs';

const isSqliteVault = (vaultRoot) =>
  fs.existsSync(path.join(path.resolve(vaultRoot), 'research.sqlite')) ||
  fs.existsSync(path.join(path.resolve(vaultRoot), 'private.sqlite'));

const KNOWN_COLLECTIONS = new Set(ALL_COLLECTIONS);
const BACKUP_META_KEYS = new Set([
  'format',
  'version',
  'schemaVersion',
  'app',
  'bin',
  'versions',
  'files',
  'collections',
  'meta',
  'exportedAt',
  'createdAt',
  'updatedAt',
  'note',
  'summary',
]);

function fingerprint(obj) {
  const copy = { ...obj };
  if (isPlainObject(copy.control)) {
    const { updated_at: _u, created_at: _c, ...rest } = copy.control;
    copy.control = rest;
  }
  return crypto.createHash('sha256').update(JSON.stringify(copy)).digest('hex');
}

function collectRecordsFromBackup(backup) {
  if (!isPlainObject(backup)) {
    throw new Refusal('schema', 'Backup file must contain a JSON object.');
  }
  const hasNested = isPlainObject(backup.collections);
  const sourceMap = hasNested ? backup.collections : backup;
  const records = [];
  for (const collection of ALL_COLLECTIONS) {
    // Top-level backup.files holds binary file metadata reported separately as filesSkipped.
    if (collection === 'files' && !hasNested) continue;
    const raw = sourceMap[collection];
    if (!raw) continue;
    if (Array.isArray(raw)) {
      for (const rec of raw) {
        if (isPlainObject(rec)) records.push({ collection, id: rec.id, record: rec });
      }
    } else if (isPlainObject(raw)) {
      for (const [id, rec] of Object.entries(raw)) {
        if (isPlainObject(rec)) records.push({ collection, id: rec.id || id, record: { ...rec, id: rec.id || id } });
      }
    }
  }
  const skippedCollections = [];
  for (const [key, val] of Object.entries(sourceMap)) {
    if (KNOWN_COLLECTIONS.has(key)) continue;
    if (!hasNested && BACKUP_META_KEYS.has(key)) continue;
    if (Array.isArray(val) || isPlainObject(val)) {
      const count = Array.isArray(val) ? val.length : Object.keys(val).length;
      skippedCollections.push({ collection: key, count, reason: 'Unknown collection not in registry.' });
    }
  }
  return { records, skippedCollections };
}

export function planBackupImport(store, backup, { zone = 'research' } = {}) {
  const { records: entries, skippedCollections } = collectRecordsFromBackup(backup);
  const plan = {
    zone,
    totalInFile: entries.length,
    toAdd: [],
    toReplace: [],
    unchanged: [],
    skipped: [],
    skippedCollections,
    binCount: Array.isArray(backup.bin) ? backup.bin.length : 0,
    versionsCount: Array.isArray(backup.versions) ? backup.versions.length : 0,
    filesSkipped: Array.isArray(backup.files) ? backup.files.length : 0,
  };

  for (const { collection, id, record } of entries) {
    if (!isSafeId(id)) {
      plan.skipped.push({ collection, id: String(id), reason: 'Invalid record id.' });
      continue;
    }
    if (record.shared === true) {
      plan.skipped.push({ collection, id, reason: 'Shared records are left out of a personal vault.' });
      continue;
    }
    const existing = store.get(zone, collection, id);
    try {
      const normalised = checkRecordSave({
        collection,
        id,
        record,
        zone,
        source: 'restore',
        stored: existing,
      });
      if (!existing) {
        plan.toAdd.push({ collection, id, record: normalised, sha256: fingerprint(normalised) });
      } else if (fingerprint(existing) === fingerprint(normalised)) {
        plan.unchanged.push({ collection, id });
      } else {
        plan.toReplace.push({ collection, id, record: normalised, sha256: fingerprint(normalised) });
      }
    } catch (err) {
      plan.skipped.push({ collection, id, reason: err.message });
    }
  }
  return plan;
}

function writeHistoryBlob(store, zone, name, rows) {
  if (store.isSqliteBacked) {
    let studioDb;
    if (zone === 'private') {
      store.keyRing.requireKey();
      if (!store.coordinator.privateDb?.isOpen()) store.coordinator.openPrivate(store.keyRing);
      studioDb = store.coordinator.privateDb;
    } else {
      studioDb = store.coordinator.researchDb;
    }
    if (!studioDb?.isOpen()) throw new Refusal('unavailable', `SQLite database for zone "${zone}" is not open.`);
    studioDb.writeImmediate((db) => {
      db.prepare(
        'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).run(`backup_history_${name}`, JSON.stringify(rows));
    });
    return;
  }
  const metaDir = path.join(store.zoneDir(zone), '_history');
  fs.mkdirSync(metaDir, { recursive: true, mode: zone === 'private' ? 0o700 : 0o755 });
  const plain = JSON.stringify(rows, null, 2) + '\n';
  if (zone === 'private') {
    const key = store.keyRing.requireKey();
    const env = sealBuffer(Buffer.from(plain, 'utf8'), key, '_history', name);
    atomicWriteText(path.join(metaDir, `${name}.sealed.json`), JSON.stringify(env, null, 2) + '\n', 0o600);
    return;
  }
  atomicWriteText(path.join(metaDir, `${name}.json`), plain, 0o644);
}

export function applyBackupImport(store, backup, { zone = 'research', dryRun = false } = {}) {
  const plan = planBackupImport(store, backup, { zone });
  if (dryRun) {
    return {
      dryRun: true,
      zone,
      counts: {
        totalInFile: plan.totalInFile,
        add: plan.toAdd.length,
        replace: plan.toReplace.length,
        unchanged: plan.unchanged.length,
        skipped: plan.skipped.length,
        skippedCollections: plan.skippedCollections.length,
        bin: plan.binCount,
        versions: plan.versionsCount,
        filesSkipped: plan.filesSkipped,
      },
      skipped: plan.skipped,
      skippedCollections: plan.skippedCollections,
    };
  }

  for (const item of [...plan.toAdd, ...plan.toReplace]) {
    store.save({
      zone,
      collection: item.collection,
      id: item.id,
      record: item.record,
      source: 'restore',
    });
  }

  let binSaved = 0;
  let versionsSaved = 0;
  if (Array.isArray(backup.bin) && backup.bin.length > 0) {
    writeHistoryBlob(store, zone, 'bin', backup.bin);
    binSaved = backup.bin.length;
  }
  if (Array.isArray(backup.versions) && backup.versions.length > 0) {
    writeHistoryBlob(store, zone, 'versions', backup.versions);
    versionsSaved = backup.versions.length;
  }

  const indexResult = store.rebuildIndex(zone);
  return {
    dryRun: false,
    zone,
    counts: {
      totalInFile: plan.totalInFile,
      added: plan.toAdd.length,
      replaced: plan.toReplace.length,
      unchanged: plan.unchanged.length,
      skipped: plan.skipped.length,
      skippedCollections: plan.skippedCollections.length,
      binSaved,
      versionsSaved,
      filesSkipped: plan.filesSkipped,
      indexed: indexResult.indexed,
    },
    skipped: plan.skipped,
    skippedCollections: plan.skippedCollections,
  };
}

function parseArgs(argv) {
  const opts = { zone: 'research', dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--backup') opts.backup = argv[++i];
    else if (arg === '--vault') opts.vault = argv[++i];
    else if (arg === '--zone') opts.zone = argv[++i];
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--passphrase-env') opts.passphraseEnv = argv[++i];
  }
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.backup || !opts.vault) {
    console.error(
      'Usage: node src/backup-import.mjs --backup <file.json> --vault <dir> [--zone research|private] [--dry-run]',
    );
    process.exit(2);
  }
  try {
    assertCliSetupReady({ vaultRoot: opts.vault, configDir: resolveConfigDir() });
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
  // Without its key this stops here. The older store would write research notes as plain files.
  const useSqlite = opts.zone === 'research' || isSqliteVault(opts.vault);
  const coordinator = useSqlite
    ? new StudioSqliteCoordinator({
        vaultRoot: opts.vault,
        ownerRole: 'server',
        keyProvider:
          hasLocalResearchSqlite(opts.vault) || opts.zone === 'research' ? createResearchKeyProvider() : null,
      })
    : null;
  const store = useSqlite ? new SqliteVaultStore(opts.vault, { coordinator }) : new VaultStore(opts.vault);
  try {
    if (opts.zone === 'private') {
      const pass = opts.passphraseEnv ? process.env[opts.passphraseEnv] : process.env.THOUGHTKNOT_VAULT_PASSPHRASE;
      if (!pass) {
        console.error('Private zone import requires THOUGHTKNOT_VAULT_PASSPHRASE (or --passphrase-env).');
        process.exit(2);
      }
      if (!store.keyRing.isInitialised()) store.keyRing.init(pass);
      else store.keyRing.unlockWithPassphrase(pass);
    }
    const backup = JSON.parse(fs.readFileSync(opts.backup, 'utf8'));
    const result = applyBackupImport(store, backup, { zone: opts.zone, dryRun: opts.dryRun });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (coordinator) coordinator.close();
    else store.close();
  }
}
