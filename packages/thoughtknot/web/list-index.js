// Finds records of a long list by one of their fields, without going through the whole list each time (#3473).

const indexes = new WeakMap();

/**
 * The records of `list` whose `field` is `value`, in the order of the list. A list that has
 * grown is read again, but one with a record replaced in it is not: make a new list for that.
 */
export function findBy(list, field, value) {
  if (!list) return [];
  let known = indexes.get(list);
  if (known?.size !== list.length) {
    known = { size: list.length, by: new Map() };
    indexes.set(list, known);
  }
  if (!known.by.has(field))
    known.by.set(
      field,
      Map.groupBy(list, (row) => row[field]),
    );
  return known.by.get(field).get(value) ?? [];
}
