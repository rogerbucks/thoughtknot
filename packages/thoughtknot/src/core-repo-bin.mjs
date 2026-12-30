// Deleting and putting back (#3359). One deletion is one entry in the change log. It names every row it hid and
// every place it added when the contents moved up, so putting back can follow it. Nothing here removes a row.
import crypto from 'node:crypto';
import { detectPlacementCycle } from './core-constraints.mjs';
import { computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { propertiesToMove } from './sqlite-vault-links.mjs';

const DELETED = 'delete/';
const PUT_BACK = 'putback/';
const newEntry = (prefix, id) => `${prefix}${encodeURIComponent(id)}/${crypto.randomUUID()}`;

/** The rows that go with a note. `ends` are the notes a row needs: it shows only while all of them are live. */
const NODES = { table: 'nodes', pk: 'id', ends: [], stamped: true, versioned: true };
const PARTS = [
  { table: 'edges', pk: 'id', ends: ['from_id', 'to_id'], versioned: true },
  { table: 'placements', pk: 'id', ends: ['parent_id', 'child_id'], versioned: true },
  { table: 'spans', pk: 'span_id', ends: ['node_id'] },
  { table: 'ink_strokes', pk: 'stroke_id', ends: ['ink_node_id'], versioned: true },
  { table: 'timeline_tracks', pk: 'id', ends: ['container_id'], versioned: true },
  { table: 'view_overrides', pk: 'id', ends: ['target_container_id'], versioned: true, stamped: true },
];
const PLACES = PARTS[1];

const isEntryOf = (revision, id) => Boolean(revision?.tx_id.startsWith(`${DELETED}${encodeURIComponent(id)}/`));

const nodeRow = (db, id) => db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) || null;
const isLive = (db, id) => nodeRow(db, id)?.deleted_at === null;

const rowsOf = (db, part, id, live) =>
  db
    .prepare(
      `SELECT * FROM ${part.table} WHERE (${part.ends.map((end) => `${end} = ?`).join(' OR ')})
       AND deleted_at IS ${live ? '' : 'NOT '}NULL ORDER BY rowid ASC`,
    )
    .all(...part.ends.map(() => id));

const lastRevision = (db, table, id) =>
  db
    .prepare('SELECT * FROM revisions WHERE table_name = ? AND record_id = ? ORDER BY rev_id DESC LIMIT 1')
    .get(table, id) || null;

const inEntry = (db, entry, table, op) =>
  db
    .prepare('SELECT * FROM revisions WHERE tx_id = ? AND table_name = ? AND op = ? ORDER BY rev_id ASC')
    .all(entry, table, op);

function log(db, ctx, part, row, { entry, op, diff }) {
  logRevision(db, {
    txId: entry,
    recordRev: row.rev ?? 1,
    tableName: part.table,
    recordId: row[part.pk],
    op,
    diff,
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
  });
}

/** Writes the given fields and logs what each one was before. */
function change(db, ctx, part, row, patch, { entry, op }) {
  const cols = Object.keys(patch);
  const next = { ...row, ...patch, ...(part.versioned ? { rev: row.rev + 1 } : {}) };
  db.prepare(
    `UPDATE ${part.table} SET ${cols.map((c) => `${c} = ?`).join(', ')}${part.versioned ? ', rev = rev + 1' : ''}
     WHERE ${part.pk} = ?`,
  ).run(...cols.map((c) => patch[c]), row[part.pk]);
  log(db, ctx, part, next, { entry, op, diff: computeFieldDiffs(row, next, cols) });
}

function hide(db, ctx, part, row, entry) {
  const patch = { deleted_at: ctx.now };
  if (part.stamped) patch.updated_at = ctx.now;
  if (part === NODES) patch.updated_by_kind = ctx.actorKind;
  change(db, ctx, part, row, patch, { entry, op: 'delete' });
}

/** Brings a hidden row back as it was. An older deletion did not log what the dates were, so those stay. */
function show(db, ctx, part, row, entry) {
  const patch = { deleted_at: null };
  const was = JSON.parse(lastRevision(db, part.table, row[part.pk])?.diff_json || '[]');
  for (const d of Array.isArray(was) ? was : []) {
    if (part.stamped && ['/updated_at', '/updated_by_kind'].includes(d.path)) patch[d.path.slice(1)] = d.before;
  }
  // A temporary screen that ran out of time would be swept away again, so it comes back open.
  if (part === NODES && row.persistence === 'ephemeral') {
    Object.assign(patch, { bin_state: 'open', closed_at: null, expires_at: null });
  }
  change(db, ctx, part, row, patch, { entry, op: 'update' });
}

/** Marks a hidden row as dealt with, so that no later put back returns it. */
const settle = (db, ctx, part, row, entry) => log(db, ctx, part, row, { entry, op: 'delete', diff: [] });

/** Drawings made on this note alone. One that is also on, or in, another note stays. */
function drawingsOnlyOn(db, id) {
  return db
    .prepare(
      `SELECT DISTINCT n.* FROM edges e JOIN nodes n ON n.id = e.from_id
       WHERE e.to_id = ? AND e.kind = 'annotates' AND e.deleted_at IS NULL AND n.kind = 'ink' AND n.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM edges o WHERE o.from_id = n.id AND o.kind = 'annotates'
                         AND o.to_id <> e.to_id AND o.deleted_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM placements p WHERE p.child_id = n.id AND p.parent_id <> e.to_id
                         AND p.deleted_at IS NULL)`,
    )
    .all(id);
}

/** Puts what was inside a note where the note was, in every note that held it. An item already there is not doubled. */
function moveContentsUp(db, ctx, { holders, inside, entry }) {
  const nextPlace = db.prepare(
    'SELECT MIN(order_idx) AS at FROM placements WHERE parent_id = ? AND order_idx > ? AND deleted_at IS NULL',
  );
  const has = db.prepare('SELECT 1 FROM placements WHERE parent_id = ? AND child_id = ? AND deleted_at IS NULL');
  const insert = db.prepare(
    `INSERT INTO placements (id, parent_id, child_id, col, order_idx, col_span, row_span, frozen_snapshot_id,
                             properties_json, created_by_kind)
     VALUES (@id, @parent_id, @child_id, @col, @order_idx, @col_span, @row_span, @frozen_snapshot_id,
             @properties_json, @created_by_kind)`,
  );
  const moved = [];
  for (const holder of holders) {
    const after = nextPlace.get(holder.parent_id, holder.order_idx).at ?? holder.order_idx + 1;
    inside.forEach((place, i) => {
      if (has.get(holder.parent_id, place.child_id)) return;
      const row = {
        id: `place-${crypto.randomUUID()}`,
        parent_id: holder.parent_id,
        child_id: place.child_id,
        col: holder.col,
        order_idx: holder.order_idx + ((after - holder.order_idx) * i) / inside.length,
        col_span: place.col_span,
        row_span: place.row_span,
        frozen_snapshot_id: place.frozen_snapshot_id,
        properties_json: propertiesToMove(place.properties_json),
        // Whoever put it inside still owns its place, so a tool that tidies its own places leaves the user's alone.
        created_by_kind: place.created_by_kind,
      };
      insert.run(row);
      const { deleted_at: _live, ...saved } = db.prepare('SELECT * FROM placements WHERE id = ?').get(row.id);
      log(db, ctx, PLACES, saved, { entry, op: 'insert', diff: saved });
      moved.push({ parent_id: row.parent_id, child_id: row.child_id });
    });
  }
  return moved;
}

/** Hides a live note with everything that goes with it, inside an open transaction. */
export function hideNode(db, node, ctx) {
  const entry = newEntry(DELETED, node.id);
  const drawings = drawingsOnlyOn(db, node.id);
  const drawn = new Set(drawings.map((d) => d.id));
  const places = rowsOf(db, PLACES, node.id, true);
  const holders = places.filter((p) => p.child_id === node.id);
  const inside = places
    .filter((p) => p.parent_id === node.id && !drawn.has(p.child_id))
    .sort((a, b) => a.order_idx - b.order_idx);
  const cascaded = Object.fromEntries(PARTS.map((part) => [part.table, 0]));
  for (const gone of [node, ...drawings]) {
    for (const part of PARTS) {
      const rows = rowsOf(db, part, gone.id, true);
      for (const row of rows) hide(db, ctx, part, row, entry);
      cascaded[part.table] += rows.length;
    }
    hide(db, ctx, NODES, gone, entry);
  }
  const moved = moveContentsUp(db, ctx, { holders, inside, entry });
  return { id: node.id, deleted_at: ctx.now, entry, cascaded, moved, inside: inside.map((p) => p.child_id) };
}

/** Deletes a note. What was inside it moves up into every note that held it. */
export function deleteNode(studioDb, id, ctx, expectedRev = null) {
  return studioDb.writeImmediate((db) => {
    const node = nodeRow(db, id);
    if (!node || node.deleted_at !== null) throw new Refusal('not_found', `Node not found: ${id}`);
    if (expectedRev !== null && node.rev !== expectedRev) {
      throw new Refusal('conflict', `Revision mismatch on nodes/${id} (expected rev ${expectedRev}).`);
    }
    return hideNode(db, node, ctx);
  }).result;
}

/**
 * Whether the user has moved an item since the deletion: taken out of where it went, or put somewhere from nowhere.
 * A place that a later deletion hid is followed to where that one moved the item.
 */
function movedByHand(db, childId, deletion) {
  const place = db.prepare('SELECT * FROM placements WHERE id = ?');
  const wentTo = inEntry(db, deletion.tx_id, 'placements', 'insert')
    .map((r) => place.get(r.record_id))
    .filter((p) => p?.child_id === childId);
  if (wentTo.length > 0) {
    return wentTo.some(({ id, deleted_at }) => {
      if (deleted_at === null) return false;
      const last = lastRevision(db, 'placements', id);
      if (last?.op !== 'delete') return true;
      if (last.tx_id.startsWith(PUT_BACK) || isEntryOf(last, childId)) return false;
      return last.tx_id.startsWith(DELETED) ? movedByHand(db, childId, last) : last.actor_kind === 'human';
    });
  }
  const now = db.prepare('SELECT id FROM placements WHERE child_id = ? AND deleted_at IS NULL').all(childId);
  const added = db.prepare(
    `SELECT actor_kind FROM revisions WHERE table_name = 'placements' AND record_id = ? AND op = 'insert' AND rev_id > ?
     AND tx_id NOT LIKE '${DELETED}%'`,
  );
  const since = now.map((p) => added.get(p.id, deletion.rev_id));
  return since.every(Boolean) && since.some((one) => one.actor_kind === 'human');
}

/** A place, and where later deletions took the item from there. */
function placeAndAfter(db, place) {
  const last = place.deleted_at === null ? null : lastRevision(db, 'placements', place.id);
  if (last?.op !== 'delete' || !last.tx_id.startsWith(DELETED) || isEntryOf(last, place.child_id)) return [place];
  const next = inEntry(db, last.tx_id, 'placements', 'insert')
    .map((r) => db.prepare('SELECT * FROM placements WHERE id = ?').get(r.record_id))
    .filter((p) => p?.child_id === place.child_id);
  return [place, ...next.flatMap((p) => placeAndAfter(db, p))];
}

/** Takes the contents out of where they went, ready to go back inside. Returns those that stay where the user put them. */
function takeContentsBack(db, ctx, id, deletion, entry) {
  const place = db.prepare('SELECT * FROM placements WHERE id = ?');
  const went = inEntry(db, deletion.tx_id, 'placements', 'insert').map((r) => r.record_id);
  const inside = inEntry(db, deletion.tx_id, 'placements', 'delete')
    .map((r) => place.get(r.record_id))
    .filter((p) => p?.parent_id === id && p.deleted_at !== null);
  const items = [...new Set(inside.map((p) => p.child_id))];
  const stay = items.filter((childId) => movedByHand(db, childId, deletion));
  for (const old of inside) if (stay.includes(old.child_id)) settle(db, ctx, PLACES, old, entry);
  for (const first of went.map((one) => place.get(one))) {
    if (!first || stay.includes(first.child_id)) continue;
    for (const p of placeAndAfter(db, first)) (p.deleted_at === null ? hide : settle)(db, ctx, PLACES, p, entry);
  }
  return stay;
}

/** Drawings on this note that were hidden along with another note. They come back with whichever returns first. */
function drawingsHiddenElsewhere(db, id) {
  return db
    .prepare(
      `SELECT DISTINCT n.* FROM edges e JOIN nodes n ON n.id = e.from_id
       WHERE e.to_id = ? AND e.kind = 'annotates' AND e.deleted_at IS NOT NULL
         AND n.kind = 'ink' AND n.deleted_at IS NOT NULL`,
    )
    .all(id)
    .filter((n) => {
      const last = lastRevision(db, 'nodes', n.id);
      return last?.tx_id.startsWith(DELETED) && !isEntryOf(last, n.id);
    });
}

/** Brings back each row that a deletion hid, once every note it needs is live. */
function showRowsOf(db, ctx, id, entry, out) {
  const same = db.prepare('SELECT 1 FROM placements WHERE parent_id = ? AND child_id = ? AND deleted_at IS NULL');
  for (const part of PARTS) {
    for (const row of rowsOf(db, part, id, false)) {
      const last = lastRevision(db, part.table, row[part.pk]);
      if (last?.op !== 'delete' || !last.tx_id.startsWith(DELETED)) continue;
      if (!part.ends.every((end) => isLive(db, row[end]))) {
        out.waiting += 1;
        continue;
      }
      if (part === PLACES) {
        const pair = `${row.parent_id}/${row.child_id}`;
        const double = same.get(row.parent_id, row.child_id) && !out.pairs.has(pair);
        if (double || detectPlacementCycle(db, row.parent_id, row.child_id)) {
          settle(db, ctx, part, row, entry);
          if (!double) out.stayed.push(row.child_id);
          continue;
        }
        out.pairs.add(pair);
      }
      show(db, ctx, part, row, entry);
      out.restored[part.table] += 1;
    }
  }
}

/** Puts a deleted note back, with its places, links, highlights, drawings and contents. Only the user can. */
export function putBackNode(studioDb, id, rawCtx = {}) {
  assertActorAllowed(rawCtx.actorKind || 'human', { privileged: true });
  const ctx = {
    actorKind: 'human',
    actorId: rawCtx.actorId || 'human',
    source: rawCtx.source || 'host',
    now: nowUtcZ(),
  };
  return studioDb.writeImmediate((db) => {
    const node = nodeRow(db, id);
    if (!node) throw new Refusal('not_found', 'That item is no longer in the bin.');
    if (node.deleted_at === null) throw new Refusal('conflict', 'That item is already back.');
    const entry = newEntry(PUT_BACK, id);
    const deletion = lastRevision(db, 'nodes', id);
    // A deletion from before #3359 named only the note, so only the note can come back.
    const complete = Boolean(deletion?.tx_id.startsWith(DELETED));
    const own = isEntryOf(deletion, id);
    const out = {
      id,
      entry,
      complete,
      restored: Object.fromEntries(PARTS.map((part) => [part.table, 0])),
      waiting: 0,
      stayed: [],
      pairs: new Set(),
    };
    const ids = own ? inEntry(db, deletion.tx_id, 'nodes', 'delete').map((r) => r.record_id) : [id];
    const back = [...ids.map((one) => nodeRow(db, one)), ...drawingsHiddenElsewhere(db, id)].filter(
      (n, i, all) => n && n.deleted_at !== null && all.findIndex((x) => x?.id === n.id) === i,
    );
    for (const one of back) show(db, ctx, NODES, one, entry);
    if (own) out.stayed.push(...takeContentsBack(db, ctx, id, deletion, entry));
    for (const one of back) showRowsOf(db, ctx, one.id, entry, out);
    const { pairs: _pairs, ...result } = out;
    return result;
  }).result;
}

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
      .map((p) => nodeRow(db, p.parent_id))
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

/** Leaves out of the change log what would tell an assistant about the bin (#3337 section 8). */
const live = (table, pk, ref) =>
  `(table_name <> '${table}' OR EXISTS (SELECT 1 FROM ${table} t${ref ? ` JOIN nodes n ON n.id = t.${ref}` : ''}
    WHERE t.${pk} = record_id AND ${ref ? 'n' : 't'}.deleted_at IS NULL))`;
export const WITHOUT_BIN = [
  "op NOT IN ('delete', 'purge')",
  `tx_id NOT LIKE '${DELETED}%'`,
  `tx_id NOT LIKE '${PUT_BACK}%'`,
  ...[NODES, ...PARTS].map((part) => live(part.table, part.pk)),
  live('timeline_cues', 'id', 'target_node_id'),
  live('snapshots', 'id', 'root_node_id'),
].join(' AND ');
