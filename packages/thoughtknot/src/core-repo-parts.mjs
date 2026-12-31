// Long lists are read in parts (#3473).

/**
 * The part of a list that comes after a record, in the order of the ids. An empty `after` is the first part, and none is
 * the list in its own order.
 */
export const partAfter = (after, order) =>
  typeof after === 'string'
    ? { where: ' AND id > ?', params: [after], order: 'ORDER BY id ASC' }
    : { where: '', params: [], order };
