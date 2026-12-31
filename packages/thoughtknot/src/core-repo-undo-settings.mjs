// Undo of the settings of a note (#3464). One row holds them all, and the first setting makes it, so two windows can
// have written in the same row.
import { canonicalJson } from './core-repo-helpers.mjs';
import { mergeObject, parse } from './core-repo-undo-merge.mjs';
import { isPlainObject } from './schema.mjs';

/**
 * The settings whose parts are each set by themselves: the zoom for each size of screen, the numbers that a layout goes
 * by, and how links are shown. Any other is one choice, taken whole.
 */
const IN_PARTS = new Set(['zoom', 'measures', 'linked']);
const OWNERS = new Set(['app:options', 'app:timeline']);

/** Whether a row holds the settings of a note or of its timeline. There is one of each. */
export const hasSettings = (row) => OWNERS.has(row.owner_id);

/**
 * The settings of a note without the ones it began with. Those that have changed since are added to `out`. Null when
 * no other setting is left.
 */
export function withoutFirst(first, now, out) {
  const [then, current] = [first, now].map((raw) => parse(raw ?? ''));
  if (!then || !current) return null;
  // Each part can come from another window.
  const parts = [...IN_PARTS].filter((key) => isPlainObject(then[key]) && isPlainObject(current[key]));
  // The number of the way of storing stays.
  const before = { ...Object.fromEntries(parts.map((key) => [key, {}])), v: current.v };
  const next = mergeObject({ before, after: { ...then, v: current.v }, now: current }, ['deltas_json'], out);
  for (const key of parts) if (Object.keys(next[key]).length === 0) delete next[key];
  // One that says nothing was made with the row, and goes with it.
  for (const key of Object.keys(then)) if (then[key] === null && next[key] === null) delete next[key];
  return Object.keys(next).some((key) => key !== 'v') || out.length > 0 ? canonicalJson(next) : null;
}

/**
 * Another row with the settings of the same note, with those of this one added. Null if there is none. Where both have
 * a setting, the row that was written last wins.
 */
export function withOther(db, row) {
  const other = db
    .prepare(
      `SELECT * FROM view_overrides WHERE target_container_id = ? AND owner_id = ? AND id <> ? AND deleted_at IS NULL
        ORDER BY updated_at DESC LIMIT 1`,
    )
    .get(row.target_container_id, row.owner_id, row.id);
  if (!other) return null;
  const [mine, theirs] = [row, other].map((one) => parse(one.deltas_json));
  if (!mine || !theirs) return { other, deltas_json: other.deltas_json };
  const [older, newer] = String(row.updated_at) > String(other.updated_at) ? [theirs, mine] : [mine, theirs];
  const next = { ...older, ...newer };
  for (const key of IN_PARTS)
    if (isPlainObject(older[key]) && isPlainObject(newer[key])) next[key] = { ...older[key], ...newer[key] };
  return { other, deltas_json: canonicalJson(next) };
}
