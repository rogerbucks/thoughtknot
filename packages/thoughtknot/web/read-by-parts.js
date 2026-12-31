// Long lists come from the server in parts (#3473).

// Half a million notes. It is there so that reading always ends.
const MOST_PARTS = 500;
const compare = (a, b) => (a < b ? -1 : Number(a > b));
/** The order that the server gives each list in. */
export const ORDERS = {
  nodes: (a, b) => compare(b.updated_at, a.updated_at) || compare(a.id, b.id),
  placements: (a, b) => a.order_idx - b.order_idx || compare(a.id, b.id),
  edges: (a, b) => compare(a.created_at, b.created_at) || compare(a.id, b.id),
};

/**
 * All of a long list, in parts and in the order of the ids. That order never changes, so a record that is saved while the
 * parts are read can't slip from one that is still to come into one that was read already.
 */
export async function readByParts(readPart, size, mostParts = MOST_PARTS) {
  const rows = [];
  for (let part = 0; part < mostParts; part += 1) {
    const some = (await readPart(`limit=${size}&after=${encodeURIComponent(rows.at(-1)?.id ?? '')}`)) || [];
    rows.push(...some);
    if (some.length < size) return { rows, isCut: false };
  }
  return { rows, isCut: true };
}
