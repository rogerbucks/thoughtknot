// What is in the bin, and what is in no note (#3359). Only the user can see either.
import { RowNames } from './core-data-links.mjs';
import { linksToBin } from './core-data-links-read.mjs';
import { goneUpTo, isEmptying, isGoing, liveTables } from './core-data-empty.mjs';
import { isEmptied, isShown, namingColumn } from './core-data-store.mjs';
import { heldByRows } from './core-data-notes.mjs';
import { isByAppWindow } from './core-revisions.mjs';
import { DELETED, inEntry, isEntryOf, isPartOfRow, lastRevision, wentWithRow } from './core-repo-bin.mjs';

/** The user's own window in Antigravity is logged as an 'ai', but what it deleted was deleted by the user. */
const byWhom = (last) => (last && isByAppWindow(last.actor_id) ? 'human' : (last?.actor_kind ?? null));

/** Items whose note was removed for good. The entry names the item, so it is still listed as in no note. */
const LOST_PLACES = `SELECT json_extract(diff_json, '$.child_id') FROM revisions
  WHERE table_name = 'placements' AND op = 'purge' AND json_extract(diff_json, '$.child_id') IS NOT NULL`;

/** The rows and columns that are in the Bin, one entry for all rows that one change removed. The last removed comes first. */
function partsInBin(db) {
  const parts = [];
  const names = new RowNames(db);
  const entry = db.prepare('SELECT recorded_at, actor_kind, actor_id FROM revisions WHERE rev_id = ?');
  const title = db.prepare('SELECT title FROM nodes WHERE id = ?').pluck();
  // One that the user deleted by itself is in the Bin by itself.
  const withNote = `(SELECT ${isPartOfRow('tx_id')} FROM revisions WHERE table_name = 'nodes' AND record_id = note_id
    ORDER BY rev_id DESC LIMIT 1)`;
  for (const { id, table, columns } of liveTables(db)) {
    const of = { table: id, title: title.get(id) };
    const add = (removedBy, part) => {
      const { recorded_at: at = null, ...by } = entry.get(removedBy) ?? {};
      parts.push({ ...of, ...part, removed_by: removedBy, removed_at: at, ...by });
    };
    const first = namingColumn(columns);
    const nameOf = first && db.prepare(`SELECT ${first.col} FROM ${table} WHERE row_id = ?`).pluck();
    const name = (row) => (first ? names.words(first, nameOf.get(row)) : null);
    const rows = db.prepare(
      `SELECT hidden_by AS mark, COUNT(*) AS count, SUM(${withNote}) AS notes, MIN(row_id) AS first FROM ${table}
       WHERE hidden_by > ? GROUP BY hidden_by`,
    );
    for (const { mark, ...found } of rows.all(goneUpTo(db, id)))
      add(mark, { kind: 'rows', ...found, name: name(found.first) });
    for (const c of columns) {
      if (!isShown(c) && !isEmptied(c)) add(c.hidden_by, { kind: 'column', column: c.col, name: c.header });
    }
  }
  return parts.sort((a, b) => b.removed_by - a.removed_by);
}

/** Every item in the bin with the deletion that put it there, newest first. A drawing that went with its note is not one. */
export function itemsInBin(db, { isAll = false } = {}) {
  const held = heldByRows(db);
  return db
    .prepare(
      'SELECT id, title, kind, role, topic, deleted_at FROM nodes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, id',
    )
    .all()
    .map((node) => ({ node, last: lastRevision(db, 'nodes', node.id) }))
    .filter(({ node, last }) => {
      // The Bin lists the row or the table that it went with.
      if (held.has(node.id) && wentWithRow(last, node.id)) return false;
      if (last?.source === 'vault_sync' || (!isAll && isGoing(db, node.id))) return false;
      return !last?.tx_id.startsWith(DELETED) || isEntryOf(last, node.id);
    });
}

/** What is in the bin. `as_at` marks how far the list goes, so emptying it never takes what was deleted since. */
export function listBin(studioDb, { limit = 200 } = {}) {
  const { db } = studioDb;
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  // Read before the list. An item that another program deletes in between then counts as deleted since.
  const as_at = db.prepare('SELECT COALESCE(MAX(rev_id), 0) AS at FROM revisions').get().at;
  const rows = itemsInBin(db);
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
    return { ...node, complete, was_in, held, deleted_by: byWhom(last) };
  });
  // The rows and columns that were removed from data tables. They go with the rest, and come back by `/data`.
  return { count: rows.length, items, parts: partsInBin(db), links: linksToBin(db), emptying: isEmptying(db), as_at };
}

/** Live items that were once inside a note and now are in none. A note made at the top level is not one of them. */
export function listNotInAnyNote(studioDb, { limit = 200 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  const rows = studioDb.db
    .prepare(
      `SELECT id, title, kind, role, topic, updated_at FROM nodes n
       WHERE n.deleted_at IS NULL AND n.kind NOT IN ('ink', 'grouping', 'altitude_band')
         AND (n.id IN (SELECT p.child_id FROM placements p JOIN nodes h ON h.id = p.parent_id
                       WHERE p.deleted_at IS NOT NULL AND h.kind <> 'grouping')
              OR n.id IN (${LOST_PLACES}))
         AND NOT EXISTS (SELECT 1 FROM placements p JOIN nodes h ON h.id = p.parent_id
                         WHERE p.child_id = n.id AND p.deleted_at IS NULL AND h.kind <> 'grouping')
       ORDER BY n.updated_at DESC, n.id`,
    )
    .all();
  return { count: rows.length, items: rows.slice(0, cap) };
}
