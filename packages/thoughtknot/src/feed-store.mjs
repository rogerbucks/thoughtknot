// Outside data that changes: one row per source and record id, updated in place, with a history of what changed.
// CVEs and known exploited vulnerabilities (KEV) are the first two sources. Works on any open SQLite handle.
import crypto from 'node:crypto';
import { canonicalJson } from './core-repo-helpers.mjs';
import { Refusal, isSafeId } from './schema.mjs';

const TEXT_FIELDS = Object.freeze(['title', 'vendor', 'product', 'summary', 'url']);
/** Fields whose change is worth a history entry. A new `updated` stamp on its own is not. */
const TRACKED_FIELDS = Object.freeze([...TEXT_FIELDS, 'score', 'published', 'details']);
const MAX_SEARCH_ROWS = 200;

const FEED_SCHEMA = `
CREATE TABLE IF NOT EXISTS feed_records (
  rid INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  record_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  vendor TEXT NOT NULL DEFAULT '',
  product TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  score REAL,
  published TEXT NOT NULL DEFAULT '',
  updated TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}',
  sha TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  removed_at TEXT,
  UNIQUE (source, record_id)
);
CREATE INDEX IF NOT EXISTS idx_feed_records_live ON feed_records (source, published DESC, record_id DESC)
  WHERE removed_at IS NULL;
CREATE TABLE IF NOT EXISTS feed_changes (
  change_id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  record_id TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('edited', 'removed', 'returned')),
  before_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_feed_changes_record ON feed_changes (source, record_id, change_id DESC);
CREATE TABLE IF NOT EXISTS feed_sources (
  source TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'idle',
  progress TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  cursor TEXT NOT NULL DEFAULT '',
  last_ok_at TEXT NOT NULL DEFAULT '',
  last_try_at TEXT NOT NULL DEFAULT '',
  lease_until TEXT NOT NULL DEFAULT ''
);
CREATE VIRTUAL TABLE IF NOT EXISTS feed_records_fts USING fts5(
  record_id, title, vendor, product, summary, content='feed_records', content_rowid='rid'
);
CREATE TRIGGER IF NOT EXISTS feed_records_ai AFTER INSERT ON feed_records BEGIN
  INSERT INTO feed_records_fts (rowid, record_id, title, vendor, product, summary)
  VALUES (new.rid, new.record_id, new.title, new.vendor, new.product, new.summary);
END;
CREATE TRIGGER IF NOT EXISTS feed_records_ad AFTER DELETE ON feed_records BEGIN
  INSERT INTO feed_records_fts (feed_records_fts, rowid, record_id, title, vendor, product, summary)
  VALUES ('delete', old.rid, old.record_id, old.title, old.vendor, old.product, old.summary);
END;
CREATE TRIGGER IF NOT EXISTS feed_records_au
AFTER UPDATE OF record_id, title, vendor, product, summary ON feed_records BEGIN
  INSERT INTO feed_records_fts (feed_records_fts, rowid, record_id, title, vendor, product, summary)
  VALUES ('delete', old.rid, old.record_id, old.title, old.vendor, old.product, old.summary);
  INSERT INTO feed_records_fts (rowid, record_id, title, vendor, product, summary)
  VALUES (new.rid, new.record_id, new.title, new.vendor, new.product, new.summary);
END;
`;

export function ensureFeedSchema(db) {
  db.exec(FEED_SCHEMA);
}

function assertSource(source) {
  if (!isSafeId(source)) throw new Refusal('schema', `Invalid feed source: "${String(source)}".`);
}

function normaliseRecord(input) {
  const recordId = String(input?.record_id || '').trim();
  if (!isSafeId(recordId)) throw new Refusal('schema', `Invalid feed record id: "${recordId.slice(0, 80)}".`);
  const out = { record_id: recordId };
  for (const f of [...TEXT_FIELDS, 'published', 'updated']) out[f] = String(input[f] ?? '').trim();
  const score = input.score === null || input.score === undefined || input.score === '' ? null : Number(input.score);
  out.score = Number.isFinite(score) ? score : null;
  out.details = canonicalJson(input.details || {});
  const tracked = Object.fromEntries(TRACKED_FIELDS.map((f) => [f, out[f]]));
  out.sha = crypto.createHash('sha256').update(canonicalJson(tracked)).digest('hex').slice(0, 32);
  return out;
}

function prepareWrites(db) {
  const change = db.prepare(
    'INSERT INTO feed_changes (source, record_id, changed_at, kind, before_json) VALUES (?, ?, ?, ?, ?)',
  );
  return {
    find: db.prepare('SELECT * FROM feed_records WHERE source = ? AND record_id = ?'),
    insert: db.prepare(
      `INSERT INTO feed_records (source, record_id, title, vendor, product, summary, url, score, published, updated,
         details, sha, first_seen_at, changed_at)
       VALUES (@source, @record_id, @title, @vendor, @product, @summary, @url, @score, @published, @updated,
         @details, @sha, @now, @now)`,
    ),
    update: db.prepare(
      `UPDATE feed_records SET title=@title, vendor=@vendor, product=@product, summary=@summary, url=@url,
         score=@score, published=@published, updated=@updated, details=@details, sha=@sha, changed_at=@now,
         removed_at=NULL
       WHERE source=@source AND record_id=@record_id`,
    ),
    stamp: db.prepare('UPDATE feed_records SET updated = ? WHERE rid = ?'),
    remove: db.prepare('UPDATE feed_records SET removed_at = ?, changed_at = ? WHERE rid = ?'),
    log: (source, id, now, kind, before = {}) => change.run(source, id, now, kind, canonicalJson(before)),
  };
}

function writeRecord(sql, source, rec, now) {
  const prev = sql.find.get(source, rec.record_id);
  if (!prev) {
    sql.insert.run({ ...rec, source, now });
    return 'added';
  }
  if (prev.sha === rec.sha && !prev.removed_at) {
    if (prev.updated !== rec.updated) sql.stamp.run(rec.updated, prev.rid);
    return 'unchanged';
  }
  if (prev.sha !== rec.sha) {
    const before = {};
    for (const f of TRACKED_FIELDS) if (prev[f] !== rec[f]) before[f] = prev[f];
    sql.log(source, rec.record_id, now, 'edited', before);
  }
  if (prev.removed_at) sql.log(source, rec.record_id, now, 'returned');
  sql.update.run({ ...rec, source, now });
  return 'edited';
}

/**
 * Adds or updates records from one source. With `complete`, the records are the source's whole list, so any stored
 * record that is not in it is marked removed. `removedIds` names records the source has withdrawn. Nothing is deleted.
 */
export function upsertFeedRecords(
  db,
  { source, records, removedIds = [], complete = false, nowIso = new Date().toISOString() },
) {
  assertSource(source);
  const counts = { added: 0, edited: 0, unchanged: 0, removed: 0 };
  const sql = prepareWrites(db);
  const seen = new Set();
  const markRemoved = (row) => {
    sql.remove.run(nowIso, nowIso, row.rid);
    sql.log(source, row.record_id, nowIso, 'removed');
    counts.removed += 1;
  };
  db.transaction(() => {
    for (const raw of records) {
      const rec = normaliseRecord(raw);
      seen.add(rec.record_id);
      counts[writeRecord(sql, source, rec, nowIso)] += 1;
    }
    for (const id of removedIds) {
      const row = sql.find.get(source, id);
      if (row && !row.removed_at) markRemoved(row);
    }
    if (!complete) return;
    if (seen.size === 0) throw new Refusal('schema', `The "${source}" list arrived empty, so nothing was changed.`);
    const live = db.prepare('SELECT rid, record_id FROM feed_records WHERE source = ? AND removed_at IS NULL');
    for (const row of live.all(source)) {
      if (!seen.has(row.record_id)) markRemoved(row);
    }
  }).immediate();
  return counts;
}

/** Every word must match, and the last one may be the start of a word. Quotes keep FTS5 operators inert. */
function toFtsQuery(query) {
  const words = String(query || '').match(/[\p{L}\p{N}]+/gu) || [];
  return words
    .slice(0, 12)
    .map((w, i, all) => (i === all.length - 1 ? `"${w}"*` : `"${w}"`))
    .join(' ');
}

const LISTED_IN = `EXISTS (SELECT 1 FROM feed_records k
  WHERE k.source = ? AND k.record_id = r.record_id AND k.removed_at IS NULL)`;

/** Searches one source, newest first, without records the source has withdrawn. `flagSource` marks records that another source also lists, such as KEV. */
export function searchFeedRecords(
  db,
  { source, query = '', flagSource = null, flaggedOnly = false, minScore = null, since = '', limit = 50, offset = 0 },
) {
  assertSource(source);
  if (flagSource) assertSource(flagSource);
  const fts = toFtsQuery(query);
  if (String(query || '').trim() && !fts) return { records: [], hasMore: false };
  const where = ['r.source = ?', 'r.removed_at IS NULL'];
  const params = [source];
  if (fts) {
    where.push('r.rid IN (SELECT rowid FROM feed_records_fts WHERE feed_records_fts MATCH ?)');
    params.push(fts);
  }
  if (flaggedOnly && flagSource) {
    where.push(LISTED_IN);
    params.push(flagSource);
  }
  if (Number.isFinite(minScore)) {
    where.push('r.score >= ?');
    params.push(minScore);
  }
  if (since) {
    where.push('r.published >= ?');
    params.push(String(since));
  }
  const cap = Math.min(Math.max(1, Math.trunc(Number(limit)) || 50), MAX_SEARCH_ROWS);
  const skip = Math.max(0, Math.trunc(Number(offset)) || 0);
  const rows = db
    .prepare(
      `SELECT r.*, ${flagSource ? LISTED_IN : '0'} AS flagged FROM feed_records r
       WHERE ${where.join(' AND ')} ORDER BY r.published DESC, r.record_id DESC LIMIT ? OFFSET ?`,
    )
    .all(...(flagSource ? [flagSource] : []), ...params, cap + 1, skip);
  return { records: rows.slice(0, cap).map(toPublicRecord), hasMore: rows.length > cap };
}

function toPublicRecord({ rid: _rid, sha: _sha, details, flagged, ...rest }) {
  return { ...rest, details: JSON.parse(details), ...(flagged === undefined ? {} : { flagged: Boolean(flagged) }) };
}

/** One record with its history, newest change first. `before` holds the old value of each field that changed. */
export function getFeedRecord(db, { source, recordId }) {
  assertSource(source);
  const row = db.prepare('SELECT * FROM feed_records WHERE source = ? AND record_id = ?').get(source, recordId);
  if (!row) return null;
  const history = db
    .prepare(
      `SELECT changed_at, kind, before_json FROM feed_changes
       WHERE source = ? AND record_id = ? ORDER BY change_id DESC`,
    )
    .all(source, recordId)
    .map(({ before_json: before, ...c }) => ({ ...c, before: JSON.parse(before) }));
  return { ...toPublicRecord(row), history };
}

const STATE_FIELDS = Object.freeze(['enabled', 'status', 'progress', 'error', 'cursor', 'last_ok_at', 'last_try_at']);

/** What is known about one source: whether it is turned on, how its last refresh went, and how many records it has. */
export function getFeedState(db, source) {
  assertSource(source);
  const row = db.prepare('SELECT * FROM feed_sources WHERE source = ?').get(source);
  const blank = { enabled: 0, status: 'idle', progress: '', error: '', cursor: '', last_ok_at: '', last_try_at: '' };
  return { ...blank, lease_until: '', ...row, source, enabled: Boolean(row?.enabled) };
}

export const listEnabledSources = (db) => db.prepare('SELECT source FROM feed_sources WHERE enabled = 1').pluck().all();

export function countFeedRecords(db, source) {
  assertSource(source);
  return db.prepare('SELECT count(*) AS n FROM feed_records WHERE source = ? AND removed_at IS NULL').get(source).n;
}

export function setFeedState(db, source, patch) {
  assertSource(source);
  const fields = STATE_FIELDS.filter((f) => patch[f] !== undefined);
  const values = fields.map((f) => (f === 'enabled' ? Number(Boolean(patch[f])) : String(patch[f])));
  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO feed_sources (source) VALUES (?)').run(source);
    if (fields.length === 0) return;
    db.prepare(`UPDATE feed_sources SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE source = ?`).run(
      ...values,
      source,
    );
  }).immediate();
}

/** Lets one program refresh a source at a time. The hold runs out by itself if that program stops. */
export function holdFeed(db, source, { minutes = 15, nowMs = Date.now(), renew = false } = {}) {
  assertSource(source);
  const now = new Date(nowMs).toISOString();
  const until = new Date(nowMs + minutes * 60_000).toISOString();
  return db
    .transaction(() => {
      db.prepare('INSERT OR IGNORE INTO feed_sources (source) VALUES (?)').run(source);
      const sql = `UPDATE feed_sources SET lease_until = ? WHERE source = ?${renew ? '' : ' AND lease_until <= ?'}`;
      return db.prepare(sql).run(until, source, ...(renew ? [] : [now])).changes === 1;
    })
    .immediate();
}

export function releaseFeed(db, source) {
  db.prepare("UPDATE feed_sources SET lease_until = '' WHERE source = ?").run(source);
}
