// What an undo asks before it takes a drawing or an item out of a note that has changed since.
import { diffOf, readRow } from './core-repo-undo-rows.mjs';

const isShowing = (r) => diffOf(r)?.some((d) => d.path === '/deleted_at' && d.after === null);

/** Undoing a group or a move puts items back where they were, so it asks first when one was taken out since. */
export function askAboutTakenOut(db, moves, out) {
  const gone = new Set(moves.filter((r) => r.op === 'delete').map((r) => r.record_id));
  // A change that was done again shows its places once more in place of making them.
  const put = (r) => r.op === 'insert' || (r.op === 'update' && isShowing(r));
  for (const { record_id: placeId } of moves.filter((r) => put(r) && !gone.has(r.record_id))) {
    const place = readRow(db, 'placements', placeId);
    const group = place && readRow(db, 'nodes', place.parent_id);
    if (!place?.deleted_at || group?.deleted_at !== null) continue;
    const item = readRow(db, 'nodes', place.child_id);
    if (item?.deleted_at !== null) continue;
    const id = item.id;
    const part = { path: 'taken_out_since', was: `In "${group.title || 'Untitled'}"`, now: 'Taken out of it' };
    out.clashes.push({ ...part, table: 'nodes', id, node: id, title: item.title });
  }
}
