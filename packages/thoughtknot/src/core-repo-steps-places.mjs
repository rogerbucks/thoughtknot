// What was done to the places of items, told from the rows of one step of Undo.
import { diffOf } from './core-repo-undo-rows.mjs';

/** A save that changed nothing still has a new version and time. */
export const STAMPS = new Set(['/rev', '/updated_at', '/updated_by_kind']);

export const lastPlace = (rows) => rows.findLast((r) => r.table_name === 'placements');
/** Whether items were put in another order. The ones that made room for them, or got a place first, come before them. */
export const isOrder = (rows) => {
  const last = lastPlace(rows);
  return last?.op === 'update' && diffOf(last)?.some((d) => d.path === '/order_idx' && d.before !== d.after);
};

/**
 * Whether items were given a size. One that had no place in its note gets one first. On a map an item can make way, so
 * a size can come with another place.
 */
export const isSize = (rows) => {
  const last = lastPlace(rows);
  if (last?.op !== 'update' || rows.some((r) => r.table_name === 'nodes')) return false;
  const paths = diffOf(last).flatMap((d) => (STAMPS.has(d.path) || d.before === d.after ? [] : [d.path]));
  const isIts = (path) => /^\/(?:w|h|col_span|row_span|properties_json)$/.test(path);
  return paths.every((path) => isIts(path) || /^\/[xy]$/.test(path)) && (paths.length === 0 || paths.some(isIts));
};

/** Whether items of a map were moved. A drawing over them can have moved along, and items without a place got one. */
export const isMapMove = (rows) => {
  const last = lastPlace(rows);
  const isTo = (d) => ['/x', '/y'].includes(d.path) && d.before !== d.after;
  return (
    last?.op === 'update' &&
    !rows.some((r) => r.table_name === 'nodes' && r.op === 'insert') &&
    diffOf(last)?.some(isTo)
  );
};

/** The options of a map whose items were spread or brought together. One at its edge stays where it was. */
export const spaced = (rows) =>
  rows.some((r) => r.table_name === 'placements' && r.op === 'update' && diffOf(r).some((d) => d.path === '/x')) &&
  rows.find((r) => r.table_name === 'view_overrides');

/** Showing only the title of an item is kept with its size, and has a name of its own. */
export function sizeWords(rows) {
  const slides = (raw) => JSON.stringify(JSON.parse(raw || '{}').slide ?? null);
  const isMini = (raw) => JSON.parse(raw || '{}').look?.mini === true;
  // Some of the items can have been that way already, so any of the rows can say it.
  const all = rows
    .flatMap((r) => (r.table_name === 'placements' && r.op === 'update' ? diffOf(r) : []))
    .filter((d) => d.path === '/properties_json');
  if (all.some((d) => slides(d.before) !== slides(d.after))) return 'Changed the slides of';
  const props = all.find((d) => isMini(d.before) !== isMini(d.after));
  if (!props) return 'Resized';
  return isMini(props.after) ? 'Minimised' : 'Showed in full';
}

/**
 * Whether an item got its first place on a canvas, from the column that items stand in before that (#3528). It keeps the
 * size it had there, so moving and sizing one look the same, and both have a name that is true for either.
 */
export const isFirstPlace = (row) => {
  if (row?.table_name !== 'placements' || row.op !== 'update') return false;
  const changed = new Map(diffOf(row).flatMap((d) => (d.before === d.after ? [] : [[d.path, d]])));
  return changed.get('/x')?.before === null && changed.has('/w') && changed.has('/properties_json');
};
