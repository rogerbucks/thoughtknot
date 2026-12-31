// Long lists are read in parts (#3473).

/**
 * The part of a list that comes after a record, in the order of the ids. An empty `after` is the first part, and none is
 * the list in its own order.
 */
export const partAfter = (after, order) =>
  typeof after === 'string'
    ? { where: ' AND id > ?', params: [after], order: 'ORDER BY id ASC' }
    : { where: '', params: [], order };

/** Added to a list of `nodes`: only those that are not an item of a note. */
export const IN_NO_NOTE =
  ' AND NOT EXISTS (SELECT 1 FROM placements p WHERE p.child_id = nodes.id AND p.deleted_at IS NULL)';
