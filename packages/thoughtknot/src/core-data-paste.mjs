// Where a large paste waits until all of it is in (#3542). Nothing of it is in a table before that. It is kept in the
// vault, so it survives a restart, and it can be found again and dropped. A paste for a new table has no table yet, so that
// making the table and filling it is one step of Undo.
import { checkRows, readChanges } from './core-data-rows.mjs';
import { LIMITS } from './core-data-store.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const ID = /^[\w.:-]{8,100}$/;
const MAX_PARTS = 1000;
const MOST_HELD = 2 * LIMITS.bytes;
/** The row that is left of a paste that is all in. */
const DONE = 0;

function checkId(id) {
  if (typeof id !== 'string' || !ID.test(id))
    throw new Refusal('schema', 'A paste needs an id of 8 to 100 characters.');
  return id;
}

const whose = 'actor_kind = ? AND actor_id = ?';
const isPaste = `${whose} AND paste_id = ?`;
const keysOf = (ctx, id) => [ctx.actorKind, ctx.actorId, checkId(id)];

function readPart({ part, rows, parts = null, about = null }) {
  if (!Number.isInteger(part) || part < 1 || part > MAX_PARTS) {
    throw new Refusal('schema', `part must be a number from 1 to ${MAX_PARTS}.`);
  }
  if (parts !== null && (!Number.isInteger(parts) || parts < part || parts > MAX_PARTS)) {
    throw new Refusal('schema', 'parts must be how many parts there will be.');
  }
  if (about !== null && (typeof about !== 'string' || about.length > 200 || !about.isWellFormed())) {
    throw new Refusal('schema', 'about must be text of 200 characters at most.');
  }
  // Either new rows as lists of values, or changes to rows as `change_rows` takes them.
  if (Array.isArray(rows) && rows.length > 0 && rows.every(isPlainObject)) readChanges(rows);
  else checkRows(rows, LIMITS.columns, ` of part ${part}`);
  const json = JSON.stringify(rows);
  if (rows.length === 0 || rows.length > LIMITS.call_rows || Buffer.byteLength(json) > LIMITS.call_bytes) {
    throw new Refusal('precondition', `One part can hold ${LIMITS.call_rows} rows and 2 MB.`);
  }
  return json;
}

/** Keeps one part of a paste. The same part twice counts once. Says which parts are in, and whether it is used already. */
export function holdPaste(studioDb, input, ctx) {
  if (!isPlainObject(input)) throw new Refusal('schema', 'A paste needs an id, a part and rows.');
  const json = readPart(input);
  const { paste, part, rows, parts: all = null, about = null } = input;
  const keys = keysOf(ctx, paste);
  return studioDb.writeImmediate((db) => {
    const there = db.prepare(`SELECT rows_json FROM data_pastes WHERE ${isPaste} AND part = ?`).pluck();
    if (there.get(...keys, DONE) !== undefined) return { paste, parts: [], done: true };
    const had = there.get(...keys, part);
    if (had !== undefined && had !== json) {
      throw new Refusal('conflict', 'This part of the paste was used for something else.');
    }
    if (had === undefined) {
      const held = db.prepare('SELECT COALESCE(SUM(octet_length(rows_json)), 0) FROM data_pastes').pluck().get();
      if (held + Buffer.byteLength(json) > MOST_HELD) {
        throw new Refusal('precondition', 'There is no room for this paste. Drop one that did not finish first.');
      }
      db.prepare(
        `INSERT INTO data_pastes (actor_kind, actor_id, paste_id, part, kept_at, row_count, parts, about, rows_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(...keys, part, ctx.now, rows.length, all, about, json);
    }
    const parts = db.prepare(`SELECT part FROM data_pastes WHERE ${isPaste} ORDER BY part`).pluck();
    return { paste, parts: parts.all(...keys), done: false };
  }).result;
}

/** The user sees and drops those of all their devices, because a device can be lost. An assistant has only its own. */
const ofCaller = (ctx) => (ctx.actorKind === 'human' ? ['actor_kind = ?', ['human']] : [whose, [ctx.actorKind, ctx.actorId]]); // prettier-ignore

/** The pastes that are not used yet, so that the caller can go on with one or drop it. `held` is the parts that are in. */
export function listPastes({ db }, ctx) {
  const [where, who] = ofCaller(ctx);
  const all = db
    .prepare(
      `SELECT paste_id AS paste, actor_id AS device, json_group_array(part) AS held, MAX(parts) AS parts,
              SUM(row_count) AS rows, MAX(about) AS about, MAX(kept_at) AS at
       FROM data_pastes WHERE ${where} AND part > ${DONE} GROUP BY actor_id, paste_id ORDER BY at DESC`,
    )
    .all(...who);
  return all.map(({ held, ...one }) => ({ ...one, held: JSON.parse(held).sort((a, b) => a - b) }));
}

/** Drops a paste. `device` is where it came from, when that is another one. */
export function dropPaste(studioDb, input, ctx) {
  const { paste, device = null } = isPlainObject(input) ? input : {};
  if (device !== null && (typeof device !== 'string' || (device !== ctx.actorId && ctx.actorKind !== 'human'))) {
    throw new Refusal('forbidden', 'Only the user drops the paste of another device.');
  }
  const keys = keysOf({ ...ctx, actorId: device ?? ctx.actorId }, paste);
  const drop = (db) => db.prepare(`DELETE FROM data_pastes WHERE ${isPaste} AND part > ${DONE}`).run(...keys).changes;
  return { paste, dropped: studioDb.writeImmediate(drop).result };
}

/**
 * Emptying the Bin clears pastes that nobody has touched for a day. They are in no table, so nothing else would. It takes
 * one part at a time, and says whether it found one.
 */
export function oldPastes(db, now) {
  const before = new Date(new Date(now).getTime() - 24 * 60 * 60 * 1000).toISOString();
  const drop = db.prepare(
    `DELETE FROM data_pastes WHERE rowid =
       (SELECT rowid FROM data_pastes WHERE part > ${DONE} AND (actor_kind, actor_id, paste_id) IN
         (SELECT actor_kind, actor_id, paste_id FROM data_pastes GROUP BY 1, 2, 3 HAVING MAX(kept_at) < ?) LIMIT 1)`,
  );
  return drop.run(before).changes > 0;
}

/** The rows of a paste, once all its parts are in. */
export function takePaste(db, ctx, paste) {
  if (!isPlainObject(paste) || !Number.isInteger(paste.parts) || paste.parts < 1 || paste.parts > MAX_PARTS) {
    throw new Refusal('schema', 'paste must say its id and how many parts it has.');
  }
  const keys = keysOf(ctx, paste.id);
  const held = db.prepare(`SELECT part, row_count FROM data_pastes WHERE ${isPaste} ORDER BY part`).all(...keys);
  if (held[0]?.part === DONE) throw new Refusal('conflict', 'This paste was used already.');
  if (held.length !== paste.parts || held.some((one, i) => one.part !== i + 1)) {
    throw new Refusal('precondition', `The paste is not all in yet: ${held.length} of ${paste.parts} parts.`);
  }
  const rows = held.reduce((sum, one) => sum + one.row_count, 0);
  if (rows > LIMITS.rows) throw new Refusal('precondition', `A table can have ${LIMITS.rows} rows. This has ${rows}.`);
  const read = db.prepare(`SELECT rows_json FROM data_pastes WHERE ${isPaste} AND part = ?`).pluck();
  return held.flatMap(({ part }) => JSON.parse(read.get(...keys, part)));
}

/** Clears a paste that was used. What is left says so, and goes with the table. */
export function usedPaste(db, ctx, id, table) {
  const keys = keysOf(ctx, id);
  db.prepare(`DELETE FROM data_pastes WHERE ${isPaste}`).run(...keys);
  db.prepare(
    `INSERT INTO data_pastes (actor_kind, actor_id, paste_id, part, dataset_id, kept_at, row_count, rows_json)
     VALUES (?, ?, ?, ${DONE}, ?, ?, 0, '[]')`,
  ).run(...keys, table, ctx.now);
}
