// What is in the bin, and what is in no note (#3359). Only the user can see either.
import { DELETED, inEntry, isEntryOf, lastRevision } from './core-repo-bin.mjs';

/** What is in the bin, newest first. A drawing that went with its note is not listed apart from it. */
export function listBin(studioDb, { limit = 200 } = {}) {
  const { db } = studioDb;
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  const rows = db
    .prepare(
      'SELECT id, title, kind, role, topic, deleted_at FROM nodes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, id',
    )
    .all()
    .map((node) => ({ node, last: lastRevision(db, 'nodes', node.id) }))
    .filter(({ node, last }) => {
      if (last?.source === 'vault_sync') return false;
      return !last?.tx_id.startsWith(DELETED) || isEntryOf(last, node.id);
    });
  const items = rows.slice(0, cap).map(({ node, last }) => {
    const complete = Boolean(last?.tx_id.startsWith(DELETED));
    const places = complete
      ? inEntry(db, last.tx_id, 'placements', 'delete')
          .map((r) => db.prepare('SELECT parent_id, child_id FROM placements WHERE id = ?').get(r.record_id))
          .filter(Boolean)
      : [];
    const was_in = places
      .filter((p) => p.child_id === node.id)
      .map((p) => db.prepare('SELECT * FROM nodes WHERE id = ?').get(p.parent_id))
      .filter(Boolean)
      .map((n) => ({ id: n.id, title: n.title, deleted: n.deleted_at !== null }));
    const held = places.filter((p) => p.parent_id === node.id).length;
    return { ...node, complete, was_in, held, deleted_by: last?.actor_kind ?? null };
  });
  return { count: rows.length, items };
}

/** Live items that were once inside a note and now are in none. A note made at the top level is not one of them. */
export function listNotInAnyNote(studioDb, { limit = 200 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  const rows = studioDb.db
    .prepare(
      `SELECT id, title, kind, role, topic, updated_at FROM nodes n
       WHERE n.deleted_at IS NULL AND n.kind NOT IN ('ink', 'grouping', 'altitude_band')
         AND n.id IN (SELECT p.child_id FROM placements p JOIN nodes h ON h.id = p.parent_id
                      WHERE p.deleted_at IS NOT NULL AND h.kind <> 'grouping')
         AND NOT EXISTS (SELECT 1 FROM placements p JOIN nodes h ON h.id = p.parent_id
                         WHERE p.child_id = n.id AND p.deleted_at IS NULL AND h.kind <> 'grouping')
       ORDER BY n.updated_at DESC, n.id`,
    )
    .all();
  return { count: rows.length, items: rows.slice(0, cap) };
}
