// Which dated copies of data tables are still named somewhere (#3542), and clearing those that are not when the Bin is
// emptied. `core-data-copies.mjs` makes and reads them.

/** The copies of a table: the record that a place names, and the number that its values are kept under. */
export const copiesOf = (db, id) =>
  db
    .prepare(
      `SELECT id, json_extract(payload_json, '$.data.copy') AS number, json_extract(payload_json, '$.data.hash') AS hash,
         recorded_at AS at
       FROM snapshots WHERE root_node_id = ? AND json_type(payload_json, '$.data.copy') = 'integer'`,
    )
    .all(id);
/** A place is frozen first and then named in the note, and one that was just taken out can come back with Undo. */
const NEW_MS = 10 * 60 * 1000;
const NAMED = /[?&]kept=([\w.:-]+)/g;
/** The dated copies that a line in some note still names, also in a note that is in the Bin or frozen itself. */
export function namedCopies(db) {
  const named = new Set(db.prepare('SELECT DISTINCT frozen_snapshot_id FROM placements').pluck().all());
  const take = (text) => {
    for (const [, id] of text.matchAll(NAMED)) named.add(id);
  };
  // What the user kept as it was, also when that was taken off a list just now: Undo can bring it back.
  const saved = db.prepare(`SELECT json_extract(deltas_json, '$.kept') FROM view_overrides
    WHERE owner_id = 'app:pointer' AND (deleted_at IS NULL OR deleted_at > ?)`);
  for (const id of saved.pluck().iterate(new Date(Date.now() - NEW_MS).toISOString())) if (id) named.add(id);
  const texts = [
    "SELECT content_json FROM nodes WHERE instr(content_json, 'kept=') > 0",
    "SELECT node_json FROM baselines WHERE waiting_since IS NOT NULL AND instr(node_json, 'kept=') > 0",
    // What was typed and isn't saved yet.
    "SELECT value FROM vault_meta WHERE key LIKE 'draft/%' AND instr(value, 'kept=') > 0",
  ];
  for (const sql of texts) for (const text of db.prepare(sql).pluck().iterate()) take(text);
  const inside = db.prepare("SELECT payload_json FROM snapshots WHERE id = ? AND instr(payload_json, 'kept=') > 0");
  // One that is added here is looked at as well.
  for (const id of named) take(inside.pluck().get(id) ?? '');
  return named;
}

/** Those of these copies that were made, or named in something that changed, less than `least` ago. */
function usedLately(db, copies, least) {
  const before = new Date(Date.now() - least).toISOString();
  const used = new Set(copies.filter((one) => one.at > before).map((one) => one.id));
  const left = copies.filter((one) => !used.has(one.id));
  if (left.length === 0) return used;
  // The log has what a note said before each change.
  const log = db.prepare(
    `SELECT diff_json FROM revisions WHERE recorded_at > ?
       AND (instr(diff_json, 'kept=') > 0 OR instr(diff_json, 'frozen_snapshot_id') > 0)`,
  );
  for (const diff of log.pluck().iterate(before)) for (const { id } of left) if (diff.includes(id)) used.add(id);
  return used;
}

/** The copies that an emptying leaves: what a place shows, and those of the last few minutes. */
export function keptCopies(db, least = NEW_MS) {
  const named = namedCopies(db);
  const all = db.prepare("SELECT DISTINCT dataset_id FROM data_changes WHERE kind = 'checkpoint'").pluck().all();
  const others = all.flatMap((id) => copiesOf(db, id)).filter((one) => !named.has(one.id));
  for (const id of usedLately(db, others, least)) named.add(id);
  return named;
}

/** The copies that nothing shows any more: their records, and the table and number of their values. */
function unusedCopies(db, least) {
  const kept = keptCopies(db, least);
  const tables = db.prepare("SELECT DISTINCT dataset_id FROM data_changes WHERE kind = 'checkpoint'").pluck().all();
  const out = { records: [], values: [] };
  for (const id of tables) {
    const copies = copiesOf(db, id);
    const used = new Set(copies.filter((one) => kept.has(one.id)).map((one) => one.number));
    out.records.push(...copies.filter((one) => !used.has(one.number)).map((one) => one.id));
    const numbers = db
      .prepare("SELECT DISTINCT rev_id FROM data_changes WHERE dataset_id = ? AND kind = 'checkpoint'")
      .pluck();
    for (const number of numbers.all(id)) if (!used.has(number)) out.values.push({ id, number });
  }
  return out;
}

/**
 * Lets go of the copies that no place shows, for when the Bin is emptied: they can hold what the user removed for good.
 * Their records go now. Returns their values, which can be many and are cleared with the rest.
 */
export function dropUnusedCopies(db, least = NEW_MS) {
  const { records, values } = unusedCopies(db, least);
  for (const id of records) db.prepare('DELETE FROM snapshots WHERE id = ?').run(id);
  return values;
}

/** The copies that are being cleared. */
function going(db) {
  const text = db.prepare("SELECT value FROM vault_meta WHERE key = 'data_emptying'").pluck().get();
  try {
    const { copies } = JSON.parse(text ?? '{}');
    return Array.isArray(copies) ? copies : [];
  } catch {
    return [];
  }
}
export const numbersGoing = (db, id) =>
  going(db).flatMap((one) => (one?.id === id && Number.isSafeInteger(one.number) ? [one.number] : []));

/** How many dated copies that no place shows go when the Bin is emptied. Only that removes them, so Undo has them until then. */
export const copiesUnused = (db) => unusedCopies(db, NEW_MS).records.length;

/** How many copies that a place shows go with their table, which is in the Bin. */
export function copiesLost(db) {
  const ids = db.prepare(
    `SELECT DISTINCT dataset_id FROM data_changes JOIN nodes ON id = dataset_id
     WHERE data_changes.kind = 'checkpoint' AND deleted_at IS NOT NULL`,
  );
  const tables = ids.pluck().all();
  if (tables.length === 0) return 0;
  const named = namedCopies(db);
  return tables.flatMap((id) => copiesOf(db, id)).filter((one) => named.has(one.id)).length;
}

/** Clears a part of one of those. Returns whether there is more. */
export function clearCopy(db, { id, number }) {
  if (number >= 0) return false;
  const which = "FROM data_changes WHERE dataset_id = ? AND rev_id = ? AND kind = 'checkpoint' LIMIT";
  db.prepare(`DELETE FROM data_changes WHERE rowid IN (SELECT rowid ${which} 2)`).run(id, number);
  return Boolean(db.prepare(`SELECT 1 ${which} 1`).get(id, number));
}
