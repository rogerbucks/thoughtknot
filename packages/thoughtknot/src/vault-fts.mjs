// Atomic file writes and SQLite FTS5 indexing/search helpers for VaultStore.
import { withoutPlaces } from './embed-privacy.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_COLLECTIONS } from './schema.mjs';
import {
  closeSqlite,
  migrateSqlite,
  openSqlite,
  optimizeSqlite,
  runInTransaction,
  sqliteSchemaVersion,
} from './sqlite-kit.mjs';

export const FTS_SCHEMA_VERSION = 1;

export const FTS_MIGRATIONS = Object.freeze([
  Object.freeze({
    version: 1,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS docs (
          rowid INTEGER PRIMARY KEY,
          collection TEXT NOT NULL,
          record_id TEXT NOT NULL,
          title TEXT NOT NULL,
          topic TEXT NOT NULL,
          status TEXT NOT NULL,
          goal_ids TEXT NOT NULL,
          body TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS docs_by_record ON docs (collection, record_id);
        CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
          title, body, topic, goal_ids,
          content='docs', content_rowid='rowid'
        );
        CREATE TRIGGER IF NOT EXISTS docs_ai AFTER INSERT ON docs BEGIN
          INSERT INTO docs_fts(rowid, title, body, topic, goal_ids)
          VALUES (new.rowid, new.title, new.body, new.topic, new.goal_ids);
        END;
        CREATE TRIGGER IF NOT EXISTS docs_ad AFTER DELETE ON docs BEGIN
          INSERT INTO docs_fts(docs_fts, rowid, title, body, topic, goal_ids)
          VALUES ('delete', old.rowid, old.title, old.body, old.topic, old.goal_ids);
        END;
        CREATE TRIGGER IF NOT EXISTS docs_au AFTER UPDATE ON docs BEGIN
          INSERT INTO docs_fts(docs_fts, rowid, title, body, topic, goal_ids)
          VALUES ('delete', old.rowid, old.title, old.body, old.topic, old.goal_ids);
          INSERT INTO docs_fts(rowid, title, body, topic, goal_ids)
          VALUES (new.rowid, new.title, new.body, new.topic, new.goal_ids);
        END;
      `);
    },
  }),
]);

const UPSERT_DOC_SQL = `
  INSERT INTO docs (collection, record_id, title, topic, status, goal_ids, body)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (collection, record_id) DO UPDATE SET
    title = excluded.title,
    topic = excluded.topic,
    status = excluded.status,
    goal_ids = excluded.goal_ids,
    body = excluded.body
`;

export function atomicWriteText(filePath, text, mode) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: mode === 0o600 ? 0o700 : 0o755 });
  const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, filePath);
}

export function sanitizeFtsQuery(raw) {
  const tokens = String(raw || '').match(/[\p{L}\p{N}_-]+/gu);
  if (!tokens || tokens.length === 0) return '';
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' ');
}

export function searchableTextFor(record) {
  const chunks = [];
  for (const key of [
    'name',
    'title',
    'label',
    'text',
    'note',
    'why',
    'definition',
    'summary',
    'body',
    'detail',
    'ocrText',
  ]) {
    if (typeof record[key] === 'string' && record[key].trim()) chunks.push(record[key].trim());
  }
  if (Array.isArray(record.spans)) {
    for (const s of record.spans) {
      if (typeof s.label === 'string') chunks.push(s.label);
      if (typeof s.ocr_text === 'string') chunks.push(s.ocr_text);
    }
  }
  if (record.properties && typeof record.properties === 'object') {
    chunks.push(JSON.stringify(record.properties));
  }
  return chunks.join('\n');
}

function docRowValues(collection, rec) {
  const title = String(rec.name || rec.title || rec.label || rec.id || '');
  const topic = String(rec.topic || '');
  const status = String(rec.trust_status || rec.status || rec.classification?.status || '');
  const goalList = Array.isArray(rec.classification?.goal_ids) ? rec.classification.goal_ids.map(String) : [];
  const paddedGoals = goalList.length > 0 ? ` ${goalList.join(' ')} ` : '';
  return [collection, String(rec.id), title, topic, status, paddedGoals, withoutPlaces(searchableTextFor(rec))];
}

export function createFtsSchema(db) {
  return migrateSqlite(db, FTS_MIGRATIONS);
}

export function upsertFtsDoc(db, collection, rec) {
  const vals = docRowValues(collection, rec);
  return runInTransaction(db, () => {
    db.prepare(UPSERT_DOC_SQL).run(...vals);
  });
}

export function deleteFtsDoc(db, collection, recordId) {
  return runInTransaction(db, () => {
    db.prepare('DELETE FROM docs WHERE collection = ? AND record_id = ?').run(collection, String(recordId));
  });
}

export function populateFtsIndex(db, listFn, zone) {
  const ins = db.prepare(UPSERT_DOC_SQL);
  let indexed = 0;
  runInTransaction(db, () => {
    for (const collection of ALL_COLLECTIONS) {
      for (const rec of listFn(zone, collection)) {
        ins.run(...docRowValues(collection, rec));
        indexed += 1;
      }
    }
    db.exec("INSERT INTO docs_fts(docs_fts) VALUES('optimize');");
  });
  optimizeSqlite(db);
  return indexed;
}

export function runFtsQuery(
  db,
  fts,
  { collection = null, goalId = null, limit = 25, allowedCollections = null, allowedTopics = null } = {},
) {
  const clauses = ['docs_fts MATCH ?'];
  const params = [fts];
  if (Array.isArray(allowedCollections)) {
    if (allowedCollections.length === 0) return [];
    clauses.push(`d.collection IN (${allowedCollections.map(() => '?').join(',')})`);
    params.push(...allowedCollections);
  }
  if (Array.isArray(allowedTopics)) {
    if (allowedTopics.length === 0) return [];
    clauses.push(`d.topic IN (${allowedTopics.map(() => '?').join(',')})`);
    params.push(...allowedTopics);
  }
  if (collection) {
    clauses.push('d.collection = ?');
    params.push(collection);
  }
  if (goalId) {
    clauses.push('INSTR(d.goal_ids, ?) > 0');
    params.push(` ${String(goalId)} `);
  }
  params.push(Math.max(1, Math.min(Number(limit) || 25, 100)));
  const sql = `
    SELECT d.collection, d.record_id, d.title, d.topic, d.status,
           snippet(docs_fts, 1, '[', ']', '...', 14) AS snippet,
           bm25(docs_fts) AS rank
    FROM docs_fts
    JOIN docs d ON d.rowid = docs_fts.rowid
    WHERE ${clauses.join(' AND ')}
    ORDER BY rank
    LIMIT ?
  `;
  return db.prepare(sql).all(...params);
}

/** Applies one incremental upsert or delete to an in-memory private FTS5 handle; returns false on failure. */
export function syncPrivateIndex({ db, kind, collection, id, record }) {
  if (!db) return false;
  try {
    if (kind === 'upsert') upsertFtsDoc(db, collection, record);
    else deleteFtsDoc(db, collection, id);
    return true;
  } catch {
    return false;
  }
}

/** Rebuilds the in-memory private FTS5 index; plaintext never touches disk. */
export function rebuildPrivateIndex(listFn) {
  const db = openSqlite(':memory:', { profile: 'memory' });
  createFtsSchema(db);
  const indexed = populateFtsIndex(db, listFn, 'private');
  return { db, indexed };
}

/** Applies one incremental upsert or delete to the research FTS5 index; returns false if a full rebuild is needed. */
export function syncResearchIndex({ dbPath, openDb, kind, collection, id, record }) {
  if (!fs.existsSync(dbPath)) return false;
  let tempDb = null;
  try {
    const db = openDb ?? (tempDb = openSqlite(dbPath, { profile: 'cache' }));
    if (sqliteSchemaVersion(db) !== FTS_SCHEMA_VERSION) return false;
    if (kind === 'upsert') upsertFtsDoc(db, collection, record);
    else deleteFtsDoc(db, collection, id);
    return true;
  } catch {
    return false;
  } finally {
    if (tempDb) closeSqlite(tempDb, { optimize: true });
  }
}

/** Builds a fresh research FTS5 SQLite index into a temp file and swaps it atomically into `dbPath`. */
export function rebuildResearchIndex({ researchRoot, dbPath, listFn, keepIndexOpen }) {
  fs.mkdirSync(path.join(researchRoot, '.cache'), { recursive: true, mode: 0o755 });
  const tmpPath = `${dbPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const db = openSqlite(tmpPath, { profile: 'ephemeral-build' });
  try {
    createFtsSchema(db);
    const indexed = populateFtsIndex(db, listFn, 'research');
    closeSqlite(db, { optimize: true });
    for (const sidecar of [`${dbPath}-wal`, `${dbPath}-shm`]) {
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    }
    fs.renameSync(tmpPath, dbPath);
    const openDb = keepIndexOpen ? openSqlite(dbPath, { profile: 'cache' }) : null;
    return { indexed, openDb };
  } catch (err) {
    try {
      closeSqlite(db, { optimize: false });
    } catch {
      // Ignore close errors.
    }
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    throw err;
  }
}

/** Runs an FTS5 search against `openDb` or a short-lived read-only handle on `dbPath`. */
export function searchResearchIndex({ dbPath, openDb, fts, opts }) {
  if (openDb) return runFtsQuery(openDb, fts, opts);
  const db = openSqlite(dbPath, { profile: 'readonly', readOnly: true });
  try {
    return runFtsQuery(db, fts, opts);
  } finally {
    closeSqlite(db, { optimize: false });
  }
}
