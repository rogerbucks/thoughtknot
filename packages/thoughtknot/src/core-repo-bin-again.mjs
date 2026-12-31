// Doing a deletion again, after its Put back was undone (#3359). What was inside goes to the same places as before, with
// what the user changed there in the meantime. A change that was made while the note was back counts as well.
import { PUT_BACK } from './core-repo-bin.mjs';
import { twoVersions } from './core-repo-change-values.mjs';

/** A note that goes with its row goes as it did before, whether that is a new change or an old one that is done again. */
export const lastPutBack = (db, id) =>
  db
    .prepare('SELECT tx_id FROM revisions WHERE tx_id >= ? AND tx_id < ? ORDER BY rev_id DESC LIMIT 1')
    .pluck()
    .get(`${PUT_BACK}${encodeURIComponent(id)}/`, `${PUT_BACK}${encodeURIComponent(id)}0`);

/** The deletion that hid the note of a table's row, when `deletion` hid the table with all of its rows. */
export const rowDeletion = (db, id, deletion) =>
  db
    .prepare(
      `SELECT tx_id FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND op = 'delete'
         AND rev_id < (SELECT MAX(rev_id) FROM revisions WHERE tx_id = ?) ORDER BY rev_id DESC LIMIT 1`,
    )
    .pluck()
    .get(id, deletion) ?? null;

/**
 * What was inside a note when `deletion` hid it, and is elsewhere now that the note is back. A Put back in between left it
 * out, because the user had moved it, so Undo has to say that it stays where it is.
 */
export const leftOutside = (db, id, deletion) =>
  db
    .prepare(
      `SELECT DISTINCT p.child_id FROM revisions r
       JOIN placements p ON p.id = r.record_id
       JOIN nodes n ON n.id = p.child_id AND n.deleted_at IS NULL
       WHERE r.tx_id = ? AND r.table_name = 'placements' AND r.op = 'delete' AND p.parent_id = ?
         AND NOT EXISTS (SELECT 1 FROM placements o
                         WHERE o.parent_id = p.parent_id AND o.child_id = p.child_id AND o.deleted_at IS NULL)`,
    )
    .pluck()
    .all(deletion, id);

/** Finds the places that a Put back hid, and says what each one is now. `entry` is that Put back. */
export function placesAgain(db, entry) {
  // One that it hid goes before one that was hidden already, which is only noted there.
  const hid = db.prepare(
    `SELECT p.* FROM revisions r JOIN placements p ON p.id = r.record_id
     WHERE r.tx_id = ? AND r.table_name = 'placements' AND r.op = 'delete'
       AND p.parent_id = ? AND p.child_id = ? AND p.deleted_at IS NOT NULL
     ORDER BY r.diff_json = '[]', r.rev_id DESC LIMIT 1`,
  );
  const later = db.prepare(
    `SELECT * FROM revisions WHERE table_name = 'placements' AND record_id = ? AND rev_id > ? ORDER BY rev_id DESC`,
  );
  const before = db.prepare(
    `SELECT * FROM revisions WHERE table_name = 'placements' AND record_id = ? AND rev_id <= ? ORDER BY rev_id`,
  );
  const { end } = db.prepare('SELECT MAX(rev_id) AS end FROM revisions WHERE tx_id = ?').get(entry);

  /** A place just after the Put back, or null when it was made since. */
  function readAsItWas(place) {
    const since = later.all(place.id, end);
    if (!since.some(({ op }) => op === 'insert'))
      return since.reduce((was, change) => ({ ...was, ...twoVersions(change)?.[0] }), place);
    // It was shown again since, by another deletion that was done again. So it is built up from when it was made.
    const first = before.all(place.id, end);
    const made = first.findLastIndex(({ op }) => op === 'insert');
    if (made < 0) return null;
    return first.slice(made).reduce((was, change) => ({ ...was, ...twoVersions(change)?.[1] }), {});
  }
  const read = new Map();
  /** Each place is asked for once for every item, so its history is read only the first time. */
  const asItWas = (place) => {
    if (!read.has(place.id)) read.set(place.id, readAsItWas(place));
    return read.get(place.id);
  };
  /** Whether these fields of a place are as they were just after the Put back. Moved and moved back is the same. */
  const isSame = (place, fields) => {
    const was = asItWas(place);
    return Boolean(was) && fields.every((field) => (was[field] ?? null) === (place[field] ?? null));
  };

  return {
    earlier: (holder, place) => hid.get(entry, holder.parent_id, place.child_id) ?? null,
    /** The row to write: what it had, except where the note or the item in it was changed since. */
    merged(old, row, { holder, place, inside }) {
      const kept = {};
      const keep = (isKept, ...fields) => isKept && fields.forEach((field) => (kept[field] = old[field]));
      for (const field of ['w', 'h', 'col_span', 'row_span', 'frozen_snapshot_id', 'properties_json'])
        keep(isSame(place, [field]), field);
      keep(isSame(holder, ['x', 'y']) && isSame(place, ['x', 'y']), 'x', 'y');
      keep(isSame(holder, ['col']), 'col');
      // An item that was put in since doesn't change the order of the others.
      keep(
        isSame(holder, ['order_idx']) && inside.every((one) => !asItWas(one) || isSame(one, ['order_idx'])),
        'order_idx',
      );
      return { ...row, id: old.id, ...kept };
    },
  };
}
