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

const OLDEST_READER_KEY = 'oldest_reader_version';
const OLDEST_READER_DIRECTIVE_RE = /^--\s*oldest_reader:(.*)$/im;

/**
 * The oldest format whose app can still open a vault after this migration. A migration that only adds says so with
 * `-- oldest_reader: N`. One that says nothing needs an app that knows it, which is the safe answer.
 */
function declaredOldestReader({ version, file }, sql) {
  const m = OLDEST_READER_DIRECTIVE_RE.exec(sql);
  if (!m) return version;
  const raw = m[1].trim();
  if (!/^[1-9]\d*$/.test(raw) || Number(raw) > version) {
    throw new Refusal('schema', `${file}: "oldest_reader" must be a format from 1 to ${version}.`);
  }
  return Number(raw);
}

/** Reads the mark. A missing or impossible one means only an app that knows `schemaVersion` may open the vault. */
function readOldestReader(raw, schemaVersion) {
  return /^[1-9]\d*$/.test(raw ?? '') && Number(raw) <= schemaVersion ? Number(raw) : schemaVersion;
}

function recordMigrationMeta(tdb, { privacyTier, vaultId, schemaVersion, oldestReader, checksums, initBaseMeta }) {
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
  if (schemaVersion !== null) {
    upsert.run('schema_version', String(schemaVersion));
    if (oldestReader < schemaVersion) upsert.run(OLDEST_READER_KEY, String(oldestReader));
    else tdb.prepare('DELETE FROM vault_meta WHERE key = ?').run(OLDEST_READER_KEY);
  }
  for (const [k, v] of checksums) insertOnce.run(k, v);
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
    if (readFormat(db).found !== currentVersion) {
      // Another process upgraded the vault first, and has already made this copy. Never replace it with a later one.
      fs.unlinkSync(tmp);
      return null;
    }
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

function readFormat(db) {
  const hasMeta = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'vault_meta'").get();
  if (!hasMeta) return { found: 0, oldestReader: 0 };
  const read = db.prepare('SELECT value FROM vault_meta WHERE key = ?');
  const found = Number(read.get('schema_version')?.value || 0);
  return { found, oldestReader: readOldestReader(read.get(OLDEST_READER_KEY)?.value, found) };
}

function refuseTooNew(found, latest) {
  throw new Refusal(
    'schema_too_new',
    `A newer ThoughtKnot has upgraded this vault (format ${found}; this copy knows ${latest}). Update ThoughtKnot, then open it again. Nothing was changed.`,
  );
}

/** Refuses a vault that newer code upgraded, unless every upgrade since only added things this copy can ignore. */
export function assertKnownSchemaVersion(db, latest = getLatestSchemaVersion()) {
  const { found, oldestReader } = readFormat(db);
  if (found > latest && oldestReader > latest) refuseTooNew(found, latest);
}

/** For work that must see every table, such as a bundle: refuses any newer format, even one that is safe to open. */
export function assertWholeSchemaKnown(db) {
  const { found } = readFormat(db);
  const latest = getLatestSchemaVersion();
  if (found > latest) refuseTooNew(found, latest);
}

/**
 * Runs every pending migration in one transaction, so a stop at any point leaves the vault at its old format.
 * Returns false, having done nothing, when another process upgraded the vault while this one waited its turn.
 */
function runPendingMigrations(db, { pending, currentVersion, metaMap, missingChecksums, privacyTier, vaultId }) {
  const entries = pending.map((mig) => ({ mig, sql: fs.readFileSync(mig.fullPath, 'utf8') }));
  const existingMark = currentVersion > 0 ? readOldestReader(metaMap.get(OLDEST_READER_KEY), currentVersion) : 0;
  const oldestReader = Math.max(existingMark, ...entries.map(({ mig, sql }) => declaredOldestReader(mig, sql)));
  const run = (tdb) => {
    if (readFormat(tdb).found !== currentVersion) return false;
    for (const { sql } of entries) tdb.exec(sql);
    recordMigrationMeta(tdb, {
      privacyTier,
      vaultId,
      schemaVersion: pending[pending.length - 1].version,
      oldestReader,
      checksums: [
        ...missingChecksums,
        ...entries.map(({ mig, sql }) => [`migration_checksum_${mig.version}`, sha256Sql(sql)]),
      ],
      initBaseMeta: true,
    });
    return true;
  };
  if (entries.some(({ sql }) => FK_OFF_DIRECTIVE_RE.test(sql))) return rebuildTableWithForeignKeysOff(db, run);
  return runInTransaction(db, run);
}

function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    if (db.inTransaction) db.exec('ROLLBACK');
    throw err;
  }
}

/** Applies pending SQL migrations, verifies SHA-256 checksums, snapshots existing DBs, and validates vault_meta. */
export function applyMigrations(db, { privacyTier, vaultId = null, migrations = listMigrations() } = {}) {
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
  const currentVersion = hasMeta ? Number(metaMap.get('schema_version') || 0) : 0;
  const missingChecksums = checkAppliedChecksums(migrations, currentVersion, metaMap, hasMeta);
  const pending = migrations.filter((m) => m.version > currentVersion);

  if (pending.length > 0 && hasMeta && currentVersion > 0) {
    snapshotBeforeMigration(db, { currentVersion, privacyTier });
  }
  if (pending.length > 0) {
    const upgrade = { pending, currentVersion, metaMap, missingChecksums, privacyTier, vaultId };
    if (!runPendingMigrations(db, upgrade)) {
      // The other process may be a newer app, whose format this one must not open.
      assertKnownSchemaVersion(db, migrations.at(-1).version);
      return applyMigrations(db, { privacyTier, vaultId, migrations });
    }
  } else if (missingChecksums.length > 0 && !db.readonly) {
    runInTransaction(db, () =>
      recordMigrationMeta(db, {
        privacyTier,
        vaultId,
        schemaVersion: null,
        checksums: missingChecksums,
        initBaseMeta: false,
      }),
    );
  }
  const rows = db.prepare('SELECT key, value FROM vault_meta').all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
