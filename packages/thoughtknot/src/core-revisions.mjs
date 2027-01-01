// Unified revisions logging, edit coalescing, pinned-safe compaction, and Tier 1 true purge (#3115 Slice 2).

import { dropFromOptions } from './core-options-purge.mjs';
import crypto from 'node:crypto';
import { applyFieldDiffs, assertHex64, assertUtcZ, canonicalJson, nowUtcZ } from './core-repo-helpers.mjs';
import { assertPlacesKept } from './embed-privacy.mjs';
import { changesResearch } from './research-guard.mjs';
import { Refusal } from './schema.mjs';
import { isDecision } from './seen-citations.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { APP_WINDOW, WRITER, writerOf } from './who-writes.mjs';

const VALID_OPS = new Set(['insert', 'update', 'delete', 'batch', 'purge']);
const VALID_ENTRY_KINDS = new Set(['diff', 'snapshot']);
const VALID_PINNED = new Set(['official', 'frozen']);

/** Undo reaches this far back in the change log, so tidying leaves that whole. */
export const UNDO_REACH = 20_000;

/** The user's own window in Antigravity. It may do no more than an assistant, so its kind is 'ai', and this tells them apart. */
export { APP_WINDOW };
export const isByAppWindow = (actorId) => String(actorId).split('/')[0] === APP_WINDOW;

const PURGEABLE_TABLES = Object.freeze({
  nodes: 'id',
  edges: 'id',
  placements: 'id',
  spans: 'span_id',
  ink_strokes: 'stroke_id',
  timeline_tracks: 'id',
  timeline_cues: 'id',
  view_overrides: 'id',
  snapshots: 'id',
});

export function mergeDiffLists(prevDiffs, nextDiffs) {
  const byPath = new Map();
  for (const d of prevDiffs) byPath.set(d.path, { ...d });
  for (const d of nextDiffs) {
    const existing = byPath.get(d.path);
    if (!existing) {
      byPath.set(d.path, { ...d });
    } else if (canonicalJson(existing.before) === canonicalJson(d.after) && existing.op !== 'add') {
      byPath.delete(d.path);
    } else {
      byPath.set(d.path, {
        op: existing.op === 'add' ? 'add' : d.op,
        path: d.path,
        before: existing.before,
        after: d.after,
      });
    }
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Logs a unified revision row inside an open transaction, optionally coalescing rapid unpinned edits. `fromRev` is the
 * version that the writer said the change starts from. It stays empty when the writer did not say one.
 */
export function logRevision(
  db,
  {
    txId = crypto.randomUUID(),
    entryKind = 'diff',
    baseRevId = null,
    recordRev,
    tableName,
    recordId,
    op,
    diff,
    pinnedReason = null,
    recordedAt = nowUtcZ(),
    source = 'host',
    actorKind = 'human',
    actorId = 'human',
    trustStatus = null,
    confirmDigest = null,
    verifiedAt = null,
    coalesceWindowMs = 0,
    fromRev = null,
  },
) {
  assertActorAllowed(actorKind);
  if (!VALID_ENTRY_KINDS.has(entryKind)) throw new Refusal('schema', `Invalid revision entry_kind: ${entryKind}`);
  if (!VALID_OPS.has(op)) throw new Refusal('schema', `Invalid revision op: ${op}`);
  if (pinnedReason !== null && !VALID_PINNED.has(pinnedReason)) {
    throw new Refusal('schema', `Invalid pinned_reason: ${String(pinnedReason)}`);
  }
  if (confirmDigest !== null) assertHex64(confirmDigest, 'confirm_digest');
  assertUtcZ(recordedAt, 'recorded_at');
  if (verifiedAt !== null) assertUtcZ(verifiedAt, 'verified_at');
  if (tableName === 'nodes' && op === 'update' && actorKind === 'ai' && !isByAppWindow(actorId) && Array.isArray(diff))
    assertPlacesKept(diff);

  const writer = writerOf(actorKind, actorId);
  if (coalesceWindowMs > 0 && op === 'update' && entryKind === 'diff' && !pinnedReason && Array.isArray(diff)) {
    const latest = db
      .prepare('SELECT * FROM revisions WHERE table_name = ? AND record_id = ? ORDER BY rev_id DESC LIMIT 1')
      .get(tableName, recordId);
    if (
      latest &&
      latest.op === 'update' &&
      latest.entry_kind === 'diff' &&
      latest.pinned_reason === null &&
      WRITER.every((key) => latest[key] === writer[key]) &&
      latest.source === source &&
      Date.parse(recordedAt) - Date.parse(latest.recorded_at) <= coalesceWindowMs
    ) {
      const prevDiffs = JSON.parse(latest.diff_json);
      if (Array.isArray(prevDiffs)) {
        const merged = mergeDiffLists(prevDiffs, diff);
        db.prepare('UPDATE revisions SET record_rev = ?, diff_json = ?, recorded_at = ? WHERE rev_id = ?').run(
          recordRev,
          canonicalJson(merged),
          recordedAt,
          latest.rev_id,
        );
        return latest.rev_id;
      }
    }
  }

  const diffJson = typeof diff === 'string' ? diff : canonicalJson(diff);
  const info = db
    .prepare(
      `INSERT INTO revisions (
        tx_id, entry_kind, base_rev_id, record_rev, table_name, record_id, op, diff_json,
        pinned_reason, recorded_at, source, actor_kind, actor_id, trust_status, confirm_digest, verified_at,
        agent_name, why, job, from_rev
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      txId,
      entryKind,
      baseRevId,
      recordRev,
      tableName,
      recordId,
      op,
      diffJson,
      pinnedReason,
      recordedAt,
      source,
      actorKind,
      writer.actor_id,
      trustStatus,
      confirmDigest,
      verifiedAt,
      writer.agent_name,
      writer.why,
      writer.job,
      fromRev,
    );
  return Number(info.lastInsertRowid);
}

/** Lists revisions filtered by tableName/recordId/txId in ascending rev_id order. */
export function listRevisions(
  studioDb,
  { tableName = null, recordId = null, txId = null, limit = 200, only = null } = {},
) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 2000);
  const clauses = only ? [only] : [];
  const params = [];
  if (tableName) {
    clauses.push('table_name = ?');
    params.push(tableName);
  }
  if (recordId) {
    clauses.push('record_id = ?');
    params.push(recordId);
  }
  if (txId) {
    clauses.push('tx_id = ?');
    params.push(txId);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return studioDb.db.prepare(`SELECT * FROM revisions ${where} ORDER BY rev_id ASC LIMIT ?`).all(...params, cap);
}

/** Replays a sequence of diff revisions forward or backward from a base record snapshot. */
export function replayRevisions(baseRecord, revisions, { reverse = false } = {}) {
  let state = { ...(baseRecord || {}) };
  const ordered = reverse ? [...revisions].reverse() : revisions;
  for (const rev of ordered) {
    const parsed = typeof rev.diff_json === 'string' ? JSON.parse(rev.diff_json) : rev.diff_json;
    if (Array.isArray(parsed)) {
      state = applyFieldDiffs(state, parsed, { reverse });
    }
  }
  return state;
}

/**
 * Compacts old unpinned micro-edit diffs older than olderThanIso while permanently preserving
 * every revision with pinned_reason IN ('official', 'frozen') and every purge tombstone. Changes by different people or
 * tools are never folded into one, and neither is anything that Undo can still reach.
 */
export function compactRevisions(studioDb, { olderThanIso, keepNewest = UNDO_REACH } = {}) {
  assertUtcZ(olderThanIso, 'olderThanIso');
  return studioDb.writeImmediate((db) => {
    const rows = db
      .prepare(
        `SELECT * FROM revisions
         WHERE recorded_at < ? AND rev_id <= (SELECT MAX(rev_id) FROM revisions) - ?
         ORDER BY table_name ASC, record_id ASC, rev_id ASC`,
      )
      .all(olderThanIso, keepNewest);

    let compactedGroups = 0;
    let deletedRows = 0;
    let preservedPinned = 0;

    // Group contiguous runs of unpinned diff updates per (table_name, record_id) so pinned rows act as hard barriers.
    const runs = [];
    let current = [];
    const flush = () => {
      if (current.length >= 2) runs.push(current);
      current = [];
    };

    // What a note held before a field was deleted is told apart from what it was given since, so the two never merge.
    const fieldsGone = db.prepare("SELECT rev_id FROM revisions WHERE table_name = 'fields' AND op = 'delete'").pluck();
    const cuts = fieldsGone.all();
    const isCut = (from, to) => cuts.some((at) => at > from && at < to);

    for (const row of rows) {
      // These stay whole: checks taken off, notes put back, what a group was, settings, and decisions in Review (#3770).
      const isKept = (diff) => diff.includes('"/kind"') || isDecision(diff) || changesResearch(diff);
      const isSaid =
        (row.table_name === 'nodes' && isKept(row.diff_json)) || /^(?:settings|workflow)$/.test(row.table_name);
      if (row.pinned_reason !== null || isSaid || /^(?:uncheck|putback)\//.test(row.tx_id)) {
        preservedPinned += 1;
        flush();
        continue;
      }
      if (row.entry_kind !== 'diff' || row.op !== 'update') {
        flush();
        continue;
      }
      const same = (name) => current[0][name] === row[name];
      const sameGroup = current.length > 0 && ['table_name', 'record_id', 'source', ...WRITER].every(same);
      if (!sameGroup || isCut(current.at(-1).rev_id, row.rev_id)) flush();
      current.push(row);
    }
    flush();

    const updateStmt = db.prepare('UPDATE revisions SET diff_json = ?, base_rev_id = ?, from_rev = ? WHERE rev_id = ?');
    const deleteStmt = db.prepare('DELETE FROM revisions WHERE rev_id = ?');

    for (const run of runs) {
      let merged = [];
      for (const r of run) {
        const parsed = JSON.parse(r.diff_json);
        if (Array.isArray(parsed)) merged = mergeDiffLists(merged, parsed);
      }
      const keep = run.at(-1);
      updateStmt.run(canonicalJson(merged), run[0].base_rev_id, run[0].from_rev, keep.rev_id);
      for (let i = 0; i < run.length - 1; i += 1) {
        deleteStmt.run(run[i].rev_id);
        deletedRows += 1;
      }
      compactedGroups += 1;
    }

    return { compactedGroups, deletedRows, preservedPinned };
  }).result;
}

const IN_IDS = 'IN (SELECT value FROM json_each(@ids))';

/** Clears the timelines of other notes of a sound that is going for good. The timeline and its effects stay. */
function dropSound(db, ids, log) {
  const tracks = db.prepare(
    `SELECT * FROM timeline_tracks WHERE audio_node_id ${IN_IDS} AND NOT container_id ${IN_IDS}`,
  );
  for (const track of tracks.all({ ids })) {
    db.prepare('UPDATE timeline_tracks SET audio_node_id = NULL, rev = rev + 1 WHERE id = ?').run(track.id);
    // A timeline in the bin comes back by its last entry, so nothing is written after that one.
    if (track.deleted_at !== null) continue;
    const row = { recordRev: track.rev + 1, tableName: 'timeline_tracks', recordId: track.id };
    logRevision(db, { ...log, ...row, op: 'update', diff: [] });
  }
}

/** Removes notes for good in an open transaction, with what goes with them, also in the change log. The caller deals with
 * frozen copies and tables of data, and writes an entry for each note. */
export function purgeNodes(db, nodeIds, log) {
  const ids = JSON.stringify(nodeIds);
  const run = (sql) => db.prepare(sql).run({ ids }).changes;
  const purgeRows = (table, where) => {
    const which = `FROM ${table} WHERE ${where}`;
    const rows = `SELECT ${PURGEABLE_TABLES[table]} ${which}`;
    run(`DELETE FROM revisions WHERE table_name = '${table}' AND record_id IN (${rows})`);
    run(`DELETE ${which}`);
  };
  dropSound(db, ids, log);
  dropFromOptions(db, nodeIds);
  const theirTracks = `SELECT id FROM timeline_tracks WHERE container_id ${IN_IDS}`;
  // An effect that was deleted before has no row, and its entry in the log still says all of it.
  run(
    `DELETE FROM revisions WHERE table_name = 'timeline_cues' AND record_id NOT IN (SELECT id FROM timeline_cues)
       AND record_id IN (SELECT record_id FROM revisions WHERE table_name = 'timeline_cues' AND op = 'delete'
         AND (json_extract(diff_json, '$[0].before.target_node_id') ${IN_IDS}
              OR json_extract(diff_json, '$[0].before.track_id') IN (${theirTracks})))`,
  );
  purgeRows('timeline_cues', `target_node_id ${IN_IDS} OR track_id IN (${theirTracks})`);
  purgeRows('timeline_tracks', `container_id ${IN_IDS}`);
  purgeRows('ink_strokes', `ink_node_id ${IN_IDS}`);
  // The words that a drawing was on are kept under the note, and go with the drawing.
  const paths = ['ink.drawing', 'comment.comment', 'plan.plan'];
  const isOf = paths.map((at) => ` OR json_extract(locator_json, '$.${at}') ${IN_IDS}`).join('');
  purgeRows('spans', `node_id ${IN_IDS}${isOf}`);
  run(`DELETE FROM node_blobs WHERE node_id ${IN_IDS}`);
  run(`DELETE FROM node_goals WHERE node_id ${IN_IDS}`);
  purgeRows('placements', `parent_id ${IN_IDS} OR child_id ${IN_IDS}`);
  purgeRows('edges', `from_id ${IN_IDS} OR to_id ${IN_IDS}`);
  // New strokes are logged under the drawing they are in, and what speaks against a note under that note.
  run(`DELETE FROM revisions WHERE table_name IN ('ink_strokes', 'challenges') AND record_id ${IN_IDS}`);
  purgeRows('view_overrides', `target_container_id ${IN_IDS}`);
  purgeRows('snapshots', `root_node_id ${IN_IDS}`);
  const before = run(`DELETE FROM revisions WHERE table_name IN ('nodes', 'clashes') AND record_id ${IN_IDS}`);
  run(`DELETE FROM nodes WHERE id ${IN_IDS}`);
  return { deletedPriorRevs: before };
}

/** Removes one record for good inside an open transaction, and leaves an entry that says only that it went. */
function purgeInside(db, { tableName, recordId, ...log }) {
  const pkCol = PURGEABLE_TABLES[tableName];
  const existing = db.prepare(`SELECT * FROM ${tableName} WHERE ${pkCol} = ?`).get(recordId);
  if (!existing) throw new Refusal('not_found', `Record not found for purge: ${tableName}/${recordId}`);

  let purgedSoftDeletedStrokes = 0;
  let deletedPriorRevs;
  if (tableName === 'nodes') {
    const snap = db.prepare('SELECT id FROM snapshots WHERE root_node_id = ? LIMIT 1').get(recordId);
    if (snap) throw new Refusal('conflict', `Cannot purge node ${recordId}: pinned by snapshot ${snap.id}.`);
    const ds = db.prepare('SELECT dataset_id FROM datasets WHERE dataset_id = ? LIMIT 1').get(recordId);
    if (ds) throw new Refusal('conflict', `Cannot purge node ${recordId}: owns dataset ${ds.dataset_id}.`);
    purgedSoftDeletedStrokes = db
      .prepare('SELECT count(*) AS n FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NOT NULL')
      .get(recordId).n;
    ({ deletedPriorRevs } = purgeNodes(db, [recordId], log));
  } else {
    if (tableName === 'ink_strokes' && existing.deleted_at !== null) purgedSoftDeletedStrokes = 1;
    deletedPriorRevs = db
      .prepare('DELETE FROM revisions WHERE table_name = ? AND record_id = ?')
      .run(tableName, recordId).changes;
    db.prepare(`DELETE FROM ${tableName} WHERE ${pkCol} = ?`).run(recordId);
  }
  const recordRev = (existing.rev || 1) + 1;
  const tombstoneRevId = logRevision(db, {
    ...log,
    recordRev,
    tableName,
    recordId,
    op: 'purge',
    diff: { purged: true },
  });
  return { purged: true, tableName, recordId, deletedPriorRevs, purgedSoftDeletedStrokes, tombstoneRevId };
}

/**
 * True human purge for Tier 1 and explicit deletes.
 * Deletes prior revisions, removes the record, FTS5 entry, and soft-deleted ink strokes, and writes a content-free tombstone.
 * For Tier 1, enforces secure_delete and runs wal_checkpoint(TRUNCATE).
 */
export function purgeRecord(
  studioDb,
  { tableName, recordId, actorKind = 'human', actorId = 'human', source = 'host', now = nowUtcZ() } = {},
) {
  assertActorAllowed(actorKind, { privileged: true });
  if (!Object.hasOwn(PURGEABLE_TABLES, String(tableName)) || tableName === 'snapshots') {
    throw new Refusal('schema', `Table does not support purge: ${String(tableName)}`);
  }
  assertUtcZ(now, 'now');
  const log = { txId: crypto.randomUUID(), recordedAt: now, source, actorKind, actorId };
  const outcome = studioDb.writeImmediate((db) => purgeInside(db, { tableName, recordId, ...log })).result;
  if (studioDb.privacyTier === 'tier1_private') {
    studioDb.db.pragma('secure_delete = ON');
    studioDb.db.pragma('wal_checkpoint(TRUNCATE)');
  }
  return outcome;
}
