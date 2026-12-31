// Keeps the parts of drawings right when their lines change (#3402). A part is a list of lines beside the note that has
// the timeline, and an effect names the part that it is about. See web/ink-parts.js.
import { followLines } from '../web/ink-groups.js';
import { readParts, withPieces } from '../web/ink-parts.js';
import { updateViewOverride } from './core-repo-crud.mjs';

const GROUPS = `SELECT * FROM view_overrides
  WHERE owner_id = 'app:timeline' AND deleted_at IS NULL AND instr(deltas_json, '"groups"') > 0`;
const ROWS = `SELECT * FROM view_overrides
  WHERE owner_id = 'app:timeline' AND deleted_at IS NULL AND instr(deltas_json, '"parts"') > 0`;

const deltasOf = (row) => {
  try {
    return JSON.parse(row.deltas_json) ?? {};
  } catch {
    return {};
  }
};

/** The new pieces of lines that were cut are in the same parts. `made` has them by the id of the line. */
export function growParts(joined, db, made, ctx) {
  if (!Object.values(made).some((ids) => ids.length > 0)) return;
  for (const row of db.prepare(ROWS).all()) {
    const deltas = deltasOf(row);
    const parts = withPieces(deltas.parts, made);
    if (!parts) continue;
    updateViewOverride(joined.studioDb, row.id, row.rev, { deltas_json: JSON.stringify({ ...deltas, parts }) }, ctx);
  }
}

/** Lines went to another drawing. A new one is in the same group, and one that is empty now leaves its place to the other. */
export function moveInGroups(joined, db, move, ctx) {
  for (const row of db.prepare(GROUPS).all()) {
    const deltas = deltasOf(row);
    const groups = followLines(deltas.groups, move);
    if (!groups) continue;
    updateViewOverride(joined.studioDb, row.id, row.rev, { deltas_json: JSON.stringify({ ...deltas, groups }) }, ctx);
  }
}

/** The part that an effect is about, or null when it is about all of its target. */
export const partOfCue = (cue) => JSON.parse(cue.props_json || '{}').ink?.part ?? null;

/**
 * What the effects on parts of a drawing have to do once some of its lines are in another one: `go` have all of their
 * lines there now, and `both` have some in each.
 */
export function sortEffects(db, cues, { from, to }) {
  const lines = new Map(db.prepare(ROWS).all().flatMap((row) => [...readParts(deltasOf(row).parts)])); // prettier-ignore
  const live = db.prepare('SELECT stroke_id FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL');
  const [here, there] = [from, to].map((id) => new Set(live.all(id).map((line) => line.stroke_id)));
  const sorted = { go: [], both: [] };
  for (const cue of cues) {
    const its = lines.get(partOfCue(cue))?.lines ?? [];
    if (!its.some((id) => there.has(id))) continue;
    sorted[its.some((id) => here.has(id)) ? 'both' : 'go'].push(cue);
  }
  return sorted;
}
