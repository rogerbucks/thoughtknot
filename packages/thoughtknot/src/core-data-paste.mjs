// Where a large paste waits until all of it is in (#3542). Nothing of it is in the table before that. It is kept in the
// vault with its table, so it survives a restart and goes when the table does.
import { checkRows } from './core-data-rows.mjs';
import { LIMITS, dataTable } from './core-data-store.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const ID = /^[\w.:-]{8,100}$/;
const MAX_PARTS = 1000;

function checkId(id) {
  if (typeof id !== 'string' || !ID.test(id))
    throw new Refusal('schema', 'A paste needs an id of 8 to 100 characters.');
  return id;
}

const whose = 'dataset_id = ? AND paste_id = ? AND actor_kind = ? AND actor_id = ?';

/** Keeps one part of a paste. The same part twice counts once. Says which parts are in. */
export function holdPaste(studioDb, { table, paste, part, rows }, ctx) {
  checkId(paste);
  if (!Number.isInteger(part) || part < 1 || part > MAX_PARTS) {
    throw new Refusal('schema', `part must be a number from 1 to ${MAX_PARTS}.`);
  }
  checkRows(rows, LIMITS.shown_columns);
  const json = JSON.stringify(rows);
  if (rows.length === 0 || rows.length > LIMITS.call_rows || Buffer.byteLength(json) > LIMITS.call_bytes) {
    throw new Refusal('precondition', `One part can hold ${LIMITS.call_rows} rows and 2 MB.`);
  }
  return studioDb.writeImmediate((db) => {
    const data = dataTable(db, table, { rebuildOld: true });
    const node = data && db.prepare('SELECT deleted_at FROM nodes WHERE id = ?').get(table);
    if (node?.deleted_at !== null) throw new Refusal('not_found', `Table not found: ${String(table)}`);
    const there = db.prepare('SELECT * FROM data_pastes WHERE dataset_id = ? AND paste_id = ? AND part = ?');
    const had = there.get(table, paste, part);
    if (had && (had.rows_json !== json || had.actor_kind !== ctx.actorKind || had.actor_id !== ctx.actorId)) {
      throw new Refusal('conflict', 'This part of the paste was used for something else.');
    }
    if (!had) {
      const held = db.prepare(
        'SELECT COALESCE(SUM(octet_length(rows_json)), 0) AS n FROM data_pastes WHERE dataset_id = ?',
      );
      if (held.get(table).n + Buffer.byteLength(json) > 2 * LIMITS.bytes)
        throw new Refusal('precondition', 'This paste is too large.');
      db.prepare(
        `INSERT INTO data_pastes (dataset_id, paste_id, part, actor_kind, actor_id, kept_at, rows_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(table, paste, part, ctx.actorKind, ctx.actorId, ctx.now, json);
    }
    const parts = db.prepare(`SELECT part FROM data_pastes WHERE ${whose} ORDER BY part`).pluck();
    return { paste, parts: parts.all(table, paste, ctx.actorKind, ctx.actorId) };
  }).result;
}

/** The rows of a paste, once all its parts are in. */
export function takePaste(db, ctx, table, paste) {
  if (!isPlainObject(paste) || !Number.isInteger(paste.parts) || paste.parts < 1 || paste.parts > MAX_PARTS) {
    throw new Refusal('schema', 'paste must say its id and how many parts it has.');
  }
  const read = db.prepare(`SELECT part, rows_json FROM data_pastes WHERE ${whose} ORDER BY part`);
  const held = read.all(table, checkId(paste.id), ctx.actorKind, ctx.actorId);
  if (held.length !== paste.parts || held.some((one, i) => one.part !== i + 1)) {
    throw new Refusal('precondition', `The paste is not all in yet: ${held.length} of ${paste.parts} parts.`);
  }
  return held.flatMap((one) => JSON.parse(one.rows_json));
}

export const dropPaste = (db, ctx, table, id) =>
  db.prepare(`DELETE FROM data_pastes WHERE ${whose}`).run(table, checkId(id), ctx.actorKind, ctx.actorId).changes;
