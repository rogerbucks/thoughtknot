// Shared SQLite helper for Node 24+ stores (node:sqlite).
// Applies approved PRAGMA profiles, versioned migrations, write transactions, close-time optimisation, query-plan
// checks, and a prepared-statement adapter for the legacy SqlEngine interface (archived at archive/pre-studio-streamline).
//
// Security: Tier 1 (private/) stores must always open ':memory:' with profile 'memory' so plaintext never touches disk.

import { DatabaseSync } from 'node:sqlite';

/** Standard PRAGMA sets by store role. */
export const SQLITE_PROFILES = Object.freeze({
  durable: Object.freeze([
    'PRAGMA journal_mode = WAL;',
    'PRAGMA busy_timeout = 5000;',
    'PRAGMA synchronous = NORMAL;',
    'PRAGMA foreign_keys = ON;',
    'PRAGMA temp_store = MEMORY;',
    'PRAGMA cache_size = -32000;',
    'PRAGMA analysis_limit = 400;',
    'PRAGMA optimize = 0x10002;',
  ]),
  cache: Object.freeze([
    'PRAGMA journal_mode = WAL;',
    'PRAGMA busy_timeout = 5000;',
    'PRAGMA synchronous = NORMAL;',
    'PRAGMA foreign_keys = ON;',
    'PRAGMA temp_store = MEMORY;',
    'PRAGMA cache_size = -32000;',
    'PRAGMA analysis_limit = 400;',
    'PRAGMA optimize = 0x10002;',
  ]),
  'ephemeral-build': Object.freeze([
    'PRAGMA journal_mode = OFF;',
    'PRAGMA synchronous = OFF;',
    'PRAGMA foreign_keys = ON;',
    'PRAGMA temp_store = MEMORY;',
    'PRAGMA cache_size = -32000;',
  ]),
  memory: Object.freeze(['PRAGMA foreign_keys = ON;', 'PRAGMA temp_store = MEMORY;', 'PRAGMA analysis_limit = 400;']),
  readonly: Object.freeze([
    'PRAGMA busy_timeout = 5000;',
    'PRAGMA temp_store = MEMORY;',
    'PRAGMA cache_size = -16000;',
    'PRAGMA query_only = ON;',
  ]),
});

/** Opens a SQLite database with one of the approved PRAGMA profiles. */
export function openSqlite(dbPath, { profile, readOnly = false } = {}) {
  const chosen = profile ?? (readOnly ? 'readonly' : dbPath === ':memory:' ? 'memory' : 'cache');
  const pragmas = SQLITE_PROFILES[chosen];
  if (!pragmas) throw new Error(`Unknown SQLite profile: ${String(chosen)}`);
  const db = readOnly ? new DatabaseSync(dbPath, { open: true, readOnly: true }) : new DatabaseSync(dbPath);
  try {
    for (const stmt of pragmas) db.exec(stmt);
    return db;
  } catch (err) {
    try {
      db.close();
    } catch {
      // Best-effort close on failed startup.
    }
    throw err;
  }
}

/** Runs `fn` inside one SQLite transaction (BEGIN IMMEDIATE by default to avoid write-upgrade busy errors). */
export function runInTransaction(db, fn, { mode = 'IMMEDIATE' } = {}) {
  const kind = mode === 'DEFERRED' || mode === 'EXCLUSIVE' ? mode : 'IMMEDIATE';
  db.exec(`BEGIN ${kind};`);
  try {
    const out = fn();
    db.exec('COMMIT;');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if the transaction is already closed.
    }
    throw err;
  }
}

/** Reads the schema version held in PRAGMA user_version. */
export function sqliteSchemaVersion(db) {
  const row = db.prepare('PRAGMA user_version;').get();
  return Number(row?.user_version ?? 0);
}

/**
 * Applies ordered schema migrations (`[{ version: 1, up(db) { ... } }]`) atomically using PRAGMA user_version.
 * Runs bounded PRAGMA optimize once any migration has been applied.
 */
export function migrateSqlite(db, migrations) {
  const ordered = [...migrations].sort((a, b) => a.version - b.version);
  const from = sqliteSchemaVersion(db);
  let current = from;
  const applied = [];
  for (const step of ordered) {
    if (!Number.isInteger(step.version) || step.version <= 0) {
      throw new Error(`SQLite migration version must be a positive whole number, got ${String(step.version)}`);
    }
    if (step.version <= current) continue;
    runInTransaction(db, () => {
      step.up(db);
      db.exec(`PRAGMA user_version = ${step.version};`);
    });
    current = step.version;
    applied.push(step.version);
  }
  if (applied.length > 0) optimizeSqlite(db);
  return { from, to: current, applied };
}

/** Runs bounded query-planner maintenance without stalling on large databases. */
export function optimizeSqlite(db, { analysisLimit = 400 } = {}) {
  const limit = Number.isInteger(analysisLimit) && analysisLimit > 0 ? analysisLimit : 400;
  db.exec(`PRAGMA analysis_limit = ${limit};`);
  db.exec('PRAGMA optimize;');
}

/** Optimises a writable handle and closes it cleanly. */
export function closeSqlite(db, { optimize = true, truncateWal = false } = {}) {
  if (!db) return;
  try {
    if (optimize) optimizeSqlite(db);
    if (truncateWal) db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Read-only or already-closed handles skip maintenance cleanly.
  }
  db.close();
}

/** Returns the human-readable detail lines of EXPLAIN QUERY PLAN for one SQL statement. */
export function explainQueryPlan(db, sql, params = []) {
  const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params);
  return rows.map((r) => String(r.detail ?? ''));
}

/**
 * Checks a list of queries against EXPLAIN QUERY PLAN rules.
 * Flags unallowed full-table SCANs (ignoring FTS5 virtual-table index lookups), unallowed TEMP B-TREE sorts,
 * and missing expected index names.
 */
export function checkQueryPlans(db, cases) {
  const problems = [];
  for (const item of cases) {
    const plan = explainQueryPlan(db, item.sql, item.params ?? []);
    const joined = plan.join(' | ');
    const fullScan = plan.some((line) => /\bSCAN\b/.test(line) && !/\bVIRTUAL TABLE INDEX\b/.test(line));
    if (!item.allowScan && fullScan) {
      problems.push(`${item.name}: unexpected table scan (${joined})`);
    }
    if (!item.allowTempBTree && /\bUSE TEMP B-TREE\b/.test(joined)) {
      problems.push(`${item.name}: unexpected temp B-tree sort (${joined})`);
    }
    if (item.requireIndex && !joined.includes(item.requireIndex)) {
      problems.push(`${item.name}: expected index "${item.requireIndex}" (${joined})`);
    }
  }
  return problems;
}

/**
 * Adapts a node:sqlite DatabaseSync handle to the legacy SqlEngine contract (archived at archive/pre-studio-streamline),
 * with prepared-statement caching and immediate transactions so multi-row writes stay fast.
 */
export function nodeSqliteEngine(db, { maxCachedStatements = 64 } = {}) {
  const statements = new Map();
  const stmtFor = (sql) => {
    let stmt = statements.get(sql);
    if (stmt) return stmt;
    if (statements.size >= maxCachedStatements) statements.clear();
    stmt = db.prepare(sql);
    statements.set(sql, stmt);
    return stmt;
  };
  return {
    db,
    run(sql, params = []) {
      const trimmed = sql.trimStart();
      if (/^(BEGIN|COMMIT|ROLLBACK|CREATE|DROP|ALTER|PRAGMA)\b/i.test(trimmed) && params.length === 0) {
        if (/^PRAGMA\b/i.test(trimmed) && !trimmed.includes('=')) {
          return db.prepare(sql).all();
        }
        db.exec(sql);
        return [];
      }
      const stmt = stmtFor(sql);
      if (/^(SELECT|WITH|EXPLAIN)\b/i.test(trimmed)) return stmt.all(...params);
      stmt.run(...params);
      return [];
    },
    transaction(fn) {
      return runInTransaction(db, fn);
    },
    close(opts) {
      statements.clear();
      closeSqlite(db, opts);
    },
  };
}
