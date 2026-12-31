// Long lists come from the server in parts (#3473).

const MOST_PARTS = 50;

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
