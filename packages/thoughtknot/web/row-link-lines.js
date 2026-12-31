// The links from notes to rows of data tables (#3542) as lines between a note and a table, for a map and for "Where it is
// used". Each row that a note links to is a link of its own in the vault, and here a field of a note is one line.

/** The kind of a link from a note to a row. */
export const ROW_LINK = 'row_link';

const made = new WeakMap();

function linesOf(edges) {
  const lines = new Map();
  for (const edge of edges) {
    if (edge.kind !== ROW_LINK || edge.deleted_at || edge.to_sub_kind !== 'row') continue;
    const props = typeof edge.properties_json === 'string' ? JSON.parse(edge.properties_json) : edge.properties_json;
    const name = String(props?.name ?? '');
    const id = `field:${edge.from_id}:${edge.to_id}:${name.toLowerCase()}`;
    const { from_id, to_id } = edge;
    const had = lines.get(id) ?? { id, from_id, to_id, kind: name, column: name, isField: true, rows: new Set() };
    had.rows.add(edge.to_sub_id);
    lines.set(id, had);
  }
  // The user made it, so it is never a dashed line.
  const sure = { direction_mode: 'directed', trust_status: 'official' };
  return [...lines.values()].map(({ rows, ...line }) => ({ ...line, ...sure, count: rows.size }));
}

/** The lines that the data tables give: columns that point to another table, and fields of notes that link to one. */
export function fromTables({ edges = [], tableLinks }) {
  if (!made.has(edges)) made.set(edges, linesOf(edges));
  return [...(tableLinks?.links ?? []), ...made.get(edges)];
}
