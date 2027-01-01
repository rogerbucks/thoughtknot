// The number that Undo and Redo give a record when they save it again (#3938). Several changes of one record share it: each
// save goes on top of the last one of this page. A change that came from somewhere else in between is never saved over.

export function createOwnSaves() {
  /** For each record: the number that this page gave it last, and from which one on all changes were its own. */
  const known = new Map();
  const keyOf = (zone, collection, id) => JSON.stringify([zone, collection, id]);
  return {
    /** After each save. */
    saw(zone, collection, { id, rev }) {
      if (typeof rev !== 'number') return;
      const key = keyOf(zone, collection, id);
      const last = known.get(key);
      const isNext = last && (rev === last.rev || rev === last.rev + 1);
      known.set(key, { rev, since: isNext ? last.since : rev - 1 });
    },
    /** The number for a step that left the record at `rev`, or null when someone else changed the record after that. */
    next(zone, collection, { id, rev = 0 }) {
      const last = known.get(keyOf(zone, collection, id)) ?? { rev, since: rev };
      return rev < last.since ? null : Math.max(last.rev, rev) + 1;
    },
  };
}
