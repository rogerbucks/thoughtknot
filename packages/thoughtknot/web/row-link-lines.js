// The links from notes to rows of data tables (#3542) as lines between a note and a table, for a map and for "Where it is
// used". Each row that a note links to is a link of its own in the vault, and here a field of a note is one line.

import { LINK_FIELD, ROW_LINK } from './row-links.js';

const made = new WeakMap();

const propsOf = ({ properties_json: props }) => (typeof props === 'string' ? JSON.parse(props) : props) ?? {};

function linesOf(edges) {
  const lines = new Map();
  const names = new Map(edges.filter(({ kind }) => kind === LINK_FIELD).map((edge) => [edge.id, propsOf(edge).name]));
  for (const edge of edges) {
    if (edge.kind !== ROW_LINK || edge.deleted_at || edge.to_sub_kind !== 'row') continue;
    const { field } = propsOf(edge);
    const name = names.get(field) ?? '';
    const id = `field:${edge.from_id}:${edge.to_id}:${field}`;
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
