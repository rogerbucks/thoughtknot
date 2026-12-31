// Notes that come in whole from another workspace of the same user (#3553, step 8). They were checked when they were written
// there, so each row goes in as it is, and only as a new one: nothing that is here already is ever changed. Each is in the
// history, and is read back.
import { computeConfirmDigest } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';
import { whoWrites } from './who-writes.mjs';

/** In this order each row finds the rows that it names. */
const TABLES = Object.freeze({
  nodes: 'id',
  snapshots: 'id',
  placements: 'id',
  edges: 'id',
  node_tags: null,
  node_goals: null,
  spans: 'span_id',
  ink_strokes: 'stroke_id',
  timeline_tracks: 'id',
  timeline_cues: 'id',
  view_overrides: 'id',
});

/** What must be so before anything is written. The tables themselves refuse an id that is taken. */
function assertMayComeIn(db, rows, { actorKind, tier }) {
  if (whoWrites().kind !== 'copy' || actorKind !== 'human') {
    throw new Refusal('forbidden', 'Only the user can copy notes to another workspace.');
  }
  for (const [table, list] of Object.entries(rows)) {
    if (!Object.hasOwn(TABLES, table))
      throw new Refusal('schema', 'This kind of record does not go to another workspace.');
    const known = new Set(db.pragma(`table_info(${table})`).map(({ name }) => name));
    for (const row of list) {
      const isKnown = Object.keys(row).every((col) => known.has(col));
      if (!isKnown || (known.has('privacy_tier') && row.privacy_tier !== tier)) {
        throw new Refusal('schema', 'These notes do not fit in that workspace. Nothing was copied.');
      }
    }
  }
}

function insertRow(db, table, row, log) {
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((col) => `@${col}`).join(', ')})`).run(row);
  const pk = TABLES[table];
  if (!pk) return;
  const isTicked = row.trust_status === 'official';
  logRevision(db, {
    ...log,
    tableName: table,
    recordId: row[pk],
    recordRev: row.rev ?? 1,
    entryKind: 'snapshot',
    op: 'insert',
    diff: row,
    pinnedReason: isTicked ? 'official' : table === 'snapshots' ? 'frozen' : null,
    trustStatus: row.trust_status ?? null,
    confirmDigest: isTicked ? computeConfirmDigest(row) : null,
    verifiedAt: row.verified_at ?? null,
  });
}

/** Reads every row back. A difference stops all of it. */
function compare(raw, rows) {
  for (const [table, pk] of Object.entries(TABLES)) {
    for (const row of rows[table]) {
      const keys = pk ? [pk] : Object.keys(row).filter((key) => key !== 'created_at');
      const sql = `SELECT * FROM ${table} WHERE ${keys.map((key) => `${key} = ?`).join(' AND ')}`;
      const back = raw.prepare(sql).get(...keys.map((key) => row[key]));
      const isSame = back && Object.entries(row).every(([key, value]) => (back[key] ?? null) === (value ?? null));
      if (!isSame) throw new Refusal('internal', 'The copy is not the same as the original, so it was not kept.');
    }
  }
}

/** Writes `rows`, by table, inside the step of the caller. `log` says who and when, and `tier` which notes these are. */
export function bringIn(db, rows, { tier, ...log }) {
  assertMayComeIn(db, rows, { ...log, tier });
  for (const table of Object.keys(TABLES)) for (const row of rows[table]) insertRow(db, table, row, log);
  compare(db, rows);
}
