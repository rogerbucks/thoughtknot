// SQL migration runner with SHA-256 drift detection, pre-migration encrypted snapshots,
// and safe table-rebuild helper for SQLite3MC vaults.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refusal } from './schema.mjs';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

const sha256Sql = (sql) => crypto.createHash('sha256').update(sql, 'utf8').digest('hex');
const FK_OFF_DIRECTIVE_RE = /^--\s*pragma:\s*foreign_keys\s*=\s*off\s*$/im;

function requiresForeignKeysOff(sql) {
  return FK_OFF_DIRECTIVE_RE.test(sql);
}

function recordMigrationMeta(tdb, { privacyTier, vaultId, schemaVersion, checksums, initBaseMeta }) {
  const upsert = tdb.prepare(
    'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  const insertOnce = tdb.prepare('INSERT OR IGNORE INTO vault_meta (key, value) VALUES (?, ?)');
  if (initBaseMeta) {
    insertOnce.run('vault_id', vaultId || crypto.randomUUID());
    insertOnce.run('privacy_tier', privacyTier);
    insertOnce.run('blob_format_ver', '1');
    insertOnce.run('change_seq', '0');
  }
  if (schemaVersion !== null) upsert.run('schema_version', String(schemaVersion));
  for (const [k, v] of checksums) insertOnce.run(k, v);
}

function buildMigrationBatches(pending) {
  const batches = [];
  for (const mig of pending) {
    const sql = fs.readFileSync(mig.fullPath, 'utf8');
    const fkOff = requiresForeignKeysOff(sql);
    const entry = { mig, sql, fkOff };
    if (fkOff || batches.length === 0 || batches[batches.length - 1].fkOff) {
      batches.push({ fkOff, entries: [entry] });
    } else {
      batches[batches.length - 1].entries.push(entry);
    }
  }
  return batches;
}

export function listMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .map((file) => {
      const m = /^(\d+)_.*\.sql$/.exec(file);
      return m ? { version: Number(m[1]), file, fullPath: path.join(MIGRATIONS_DIR, file) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.version - b.version);
}

/** Returns the highest numeric migration version available in src/migrations/. */
export function getLatestSchemaVersion() {
  const migs = listMigrations();
  return migs.length > 0 ? migs[migs.length - 1].version : 0;
}

/** Runs a table-rebuild callback with foreign_keys OFF outside an existing transaction, verifying FK integrity before COMMIT. */
export function rebuildTableWithForeignKeysOff(db, fn) {
  if (db.inTransaction) {
    throw new Refusal('precondition', 'rebuildTableWithForeignKeysOff must run outside an open transaction.');
  }
  const wasFkOn = Boolean(db.pragma('foreign_keys', { simple: true }));
  if (wasFkOn) db.pragma('foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(db);
      const violations = db.pragma('foreign_key_check');
      if (violations.length > 0) {
        throw new Refusal('corrupt', `Table rebuild left ${violations.length} foreign key violation(s).`);
      }
      db.exec('COMMIT');
      return result;
    } catch (err) {
      if (db.inTransaction) db.exec('ROLLBACK');
      throw err;
    }
  } finally {
    if (wasFkOn) db.pragma('foreign_keys = ON');
  }
}

const PRE_MIG_BACKUP_KEEP = 3;

function prunePreMigrationSnapshots(dbFile, keep = PRE_MIG_BACKUP_KEEP) {
  const maxKeep = Math.max(1, Math.floor(Number(keep) || PRE_MIG_BACKUP_KEEP));
  const dir = path.dirname(dbFile);
  const prefix = `${path.basename(dbFile)}.pre-mig-v`;
  const entries = fs
    .readdirSync(dir)
    .map((name) => {
      if (!name.startsWith(prefix) || !name.endsWith('.bak')) return null;
      const verStr = name.slice(prefix.length, -4);
      if (!/^\d+$/.test(verStr)) return null;
      return { name, version: Number(verStr), fullPath: path.join(dir, name) };
    })
    .filter(Boolean)
    .sort((a, b) => b.version - a.version);
  for (const stale of entries.slice(maxKeep)) {
    try {
      fs.unlinkSync(stale.fullPath);
    } catch {
      /* Best-effort snapshot pruning. */
    }
  }
}

function snapshotBeforeMigration(db, { currentVersion, privacyTier }) {
  const dbFile = db.name;
  if (!dbFile || dbFile === ':memory:' || !fs.existsSync(dbFile) || fs.statSync(dbFile).size === 0) return null;
  const snapPath = `${dbFile}.pre-mig-v${currentVersion}.bak`;
  const tmp = `${snapPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    db.prepare('VACUUM INTO ?').run(tmp);
    fs.chmodSync(tmp, privacyTier === 'tier1_private' ? 0o600 : 0o644);
    fs.renameSync(tmp, snapPath);
    prunePreMigrationSnapshots(dbFile);
    return snapPath;
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      /* Best-effort temp cleanup. */
    }
    throw err;
  }
}

function checkAppliedChecksums(allMigs, currentVersion, metaMap, hasMeta) {
  const missing = [];
  for (const mig of allMigs.filter((m) => m.version <= currentVersion)) {
    const key = `migration_checksum_${mig.version}`;
    const expected = metaMap.get(key);
    const actual = sha256Sql(fs.readFileSync(mig.fullPath, 'utf8'));
    if (expected && expected !== actual) {
      throw new Refusal(
        'corrupt',
        `Migration checksum mismatch for ${mig.file} (expected ${expected}, got ${actual}).`,
      );
    }
    if (!expected && hasMeta) missing.push([key, actual]);
  }
  return missing;
}

/** Refuses a database that newer code has already upgraded, so older code never reads or writes it wrongly. */
export function assertKnownSchemaVersion(db) {
  const hasMeta = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'vault_meta'").get();
  const row = hasMeta && db.prepare("SELECT value FROM vault_meta WHERE key = 'schema_version'").get();
  const found = Number(row?.value || 0);
  const latest = getLatestSchemaVersion();
  if (found > latest) {
    throw new Refusal(
      'schema_too_new',
      `A newer ThoughtKnot has upgraded this vault (format ${found}; this copy knows ${latest}). Update ThoughtKnot, then open it again. Nothing was changed.`,
    );
  }
}

/** Applies pending SQL migrations, verifies SHA-256 checksums, snapshots existing DBs, and validates vault_meta. */
export function applyMigrations(db, { privacyTier, vaultId = null } = {}) {
  if (privacyTier !== 'tier1_private' && privacyTier !== 'tier2_research') {
    throw new Refusal('schema', `Invalid privacy_tier: ${String(privacyTier)}`);
  }
  const hasMeta = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'vault_meta'").get());
  const metaMap = hasMeta
    ? new Map(
        db
          .prepare('SELECT key, value FROM vault_meta')
          .all()
          .map((r) => [r.key, r.value]),
      )
    : new Map();
  if (hasMeta) {
    const existingTier = metaMap.get('privacy_tier');
    if (existingTier && existingTier !== privacyTier) {
      throw new Refusal('privacy', `Database privacy_tier "${existingTier}" does not match expected "${privacyTier}".`);
    }
  }
  let currentVersion = hasMeta ? Number(metaMap.get('schema_version') || 0) : 0;
  const allMigs = listMigrations();
  const missingChecksums = checkAppliedChecksums(allMigs, currentVersion, metaMap, hasMeta);
  const pending = allMigs.filter((m) => m.version > currentVersion);

  if (pending.length > 0 && hasMeta && currentVersion > 0) {
    snapshotBeforeMigration(db, { currentVersion, privacyTier });
  }
  if (pending.length > 0) {
    const batches = buildMigrationBatches(pending);
    let wroteBaseMeta = false;
    let wroteMissing = false;
    for (const batch of batches) {
      const runBatch = (tdb) => {
        const applied = [];
        for (const { mig, sql } of batch.entries) {
          tdb.exec(sql);
          applied.push([`migration_checksum_${mig.version}`, sha256Sql(sql)]);
          currentVersion = mig.version;
        }
        const checksums = !wroteMissing ? [...missingChecksums, ...applied] : applied;
        recordMigrationMeta(tdb, {
          privacyTier,
          vaultId,
          schemaVersion: currentVersion,
          checksums,
          initBaseMeta: !wroteBaseMeta,
        });
        wroteBaseMeta = true;
        wroteMissing = true;
      };
      if (batch.fkOff) {
        rebuildTableWithForeignKeysOff(db, runBatch);
      } else {
        db.exec('BEGIN IMMEDIATE');
        try {
          runBatch(db);
          db.exec('COMMIT');
        } catch (err) {
          if (db.inTransaction) db.exec('ROLLBACK');
          throw err;
        }
      }
    }
  } else if (missingChecksums.length > 0 && !db.readonly) {
    db.exec('BEGIN IMMEDIATE');
    try {
      recordMigrationMeta(db, {
        privacyTier,
        vaultId,
        schemaVersion: null,
        checksums: missingChecksums,
        initBaseMeta: false,
      });
      db.exec('COMMIT');
    } catch (err) {
      if (db.inTransaction) db.exec('ROLLBACK');
      throw err;
    }
  }
  const rows = db.prepare('SELECT key, value FROM vault_meta').all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
