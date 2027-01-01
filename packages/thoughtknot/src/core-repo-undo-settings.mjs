// Undo of the settings of a note (#3464). One row holds them all, and the first setting makes it, so two windows can
// have written in the same row.
import { canonicalJson } from './core-repo-helpers.mjs';
import { mergeObject, parse } from './core-repo-undo-merge.mjs';
import { isPlainObject } from './schema.mjs';
import { DRAFT_OWNER, FIRST_OWNER, PIN_OWNER, onlyOneOf } from './user-views.mjs';

/**
 * The settings that are one choice, taken whole. The parts of any other are each set by themselves, such as the width of
 * one column or the zoom for one size of screen, and can come from different windows.
 */
const WHOLE = new Set(['group', 'filter', 'matrix']);
const partsOf = (one, other) =>
  Object.keys(one).filter((key) => !WHOLE.has(key) && isPlainObject(one[key]) && isPlainObject(other[key]));
const OWNERS = new Set(['app:options', 'app:timeline', DRAFT_OWNER, FIRST_OWNER, PIN_OWNER]);

/** Whether a row holds the settings of a note, of its timeline, what was tried on one view, or a pin. There is one of each. */
export const hasSettings = (row) => OWNERS.has(row.owner_id);
/** Whether its first setting made the row, and others came later. A pin is one thing, and goes whole. */
export const hasFirst = (row) => hasSettings(row) && row.owner_id !== PIN_OWNER;

/**
 * The settings of a note without the ones it began with. Those that have changed since are added to `out`. Null when
 * no other setting is left.
 */
export function withoutFirst(first, now, out) {
  const [then, current] = [first, now].map((raw) => parse(raw ?? ''));
  if (!then || !current) return null;
  const parts = partsOf(then, current);
  // The number of the way of storing stays, and so does the view that a draft is of.
  const fixed = { v: current.v, ...(current.of === undefined ? {} : { of: current.of }) };
  const before = { ...Object.fromEntries(parts.map((key) => [key, {}])), ...fixed };
  const next = mergeObject({ before, after: { ...then, ...fixed }, now: current }, ['deltas_json'], out);
  for (const key of parts) if (Object.keys(next[key]).length === 0) delete next[key];
  // One that says nothing was made with the row, and goes with it.
  for (const key of Object.keys(then)) if (then[key] === null && next[key] === null) delete next[key];
  return Object.keys(next).some((key) => !['v', 'of'].includes(key)) || out.length > 0 ? canonicalJson(next) : null;
}

/** Where in the history of changes the settings of a row were last written. To remove the row is no such change. */
const lastWritten = (db, { id }) =>
  db
    .prepare(
      `SELECT MAX(rev_id) AS at FROM revisions WHERE table_name = 'view_overrides' AND record_id = ?
        AND (op = 'insert' OR instr(diff_json, '"/deltas_json') > 0)`,
    )
    .get(id).at;

/** Whether the settings of `row` were written after those of `other`. */
function isNewer(db, row, other) {
  const [mine, theirs] = [row, other].map((one) => lastWritten(db, one));
  return mine && theirs ? mine > theirs : String(row.updated_at) > String(other.updated_at);
}

/**
 * Another row with the settings of the same note, with those of this one added. Null if there is none. Where both have
 * a setting, the row that was written last wins.
 */
export function withOther(db, row) {
  const hasView = [DRAFT_OWNER, PIN_OWNER].includes(row.owner_id);
  const other = hasView
    ? onlyOneOf(db, row.target_container_id, row.owner_id, parse(row.deltas_json))
    : db
        .prepare(
          `SELECT * FROM view_overrides WHERE target_container_id = ? AND owner_id = ? AND id <> ? AND deleted_at IS NULL
        ORDER BY updated_at DESC LIMIT 1`,
        )
        .get(row.target_container_id, row.owner_id, row.id);
  if (!other) return null;
  const [mine, theirs] = [row, other].map((one) => parse(one.deltas_json));
  if (!mine || !theirs) return { other, deltas_json: other.deltas_json };
  const [older, newer] = isNewer(db, row, other) ? [theirs, mine] : [mine, theirs];
  const next = { ...older, ...newer };
  for (const key of partsOf(older, newer)) next[key] = { ...older[key], ...newer[key] };
  return { other, deltas_json: canonicalJson(next) };
}
