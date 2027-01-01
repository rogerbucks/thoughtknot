// The history of everything (#3509): who changed what, when and why, newest first. It reads the change log that Undo
// uses, so what is shown here is what can be put back. Only the user can see it.
import { goingTables } from './core-data-empty.mjs';
import { isDataEntry } from './core-data-work.mjs';
import { DELETED, isPartOfRow } from './core-repo-bin.mjs';
import { partsOfRows } from './core-repo-change-words.mjs';
import { canTakeBack, describeEntry, reachOf, rowsOfEntry, wasUndone } from './core-repo-steps.mjs';
import { isSettings, valuesOf } from './settings-log.mjs';
import { BY_SIGNED_IN, isBySignedIn } from './who-writes.mjs';
import { isByAppWindow } from './core-revisions.mjs';
import { DRAFT_OWNER, PIN_OWNER } from './user-views.mjs';
import { Refusal, isSafeId } from './schema.mjs';

const MOST = 50;
const MOST_LETTERS = 200;
/** What the user picks from, and where the log keeps it. */
const KINDS = Object.freeze({
  words: ['nodes'],
  layout: ['placements', 'view_overrides'],
  drawing: ['ink_strokes', 'spans'],
  field: ['fields'],
  table: ['datasets'],
  movement: ['timeline_tracks', 'timeline_cues'],
  setting: ['settings', 'workflow'],
});
const WHO = Object.freeze({
  me: `(${BY_SIGNED_IN}
    OR (r.actor_kind = 'human' AND r.actor_id <> 'app-window' AND r.actor_id NOT LIKE 'app-window/%'))`,
  // The window beside an assistant. A click there can't be told from something that the assistant did with it.
  window: `(r.actor_id = 'app-window' OR (r.actor_id LIKE 'app-window/%' AND NOT ${BY_SIGNED_IN}))`,
  assistant: "r.actor_kind = 'ai' AND r.actor_id <> 'app-window' AND r.actor_id NOT LIKE 'app-window/%'",
  app: "r.actor_kind IN ('importer', 'system')",
});
/**
 * A dated copy that a place was frozen on is no change by itself. The place that shows it is. The app also keeps a copy of
 * its own of what an assistant changed (`journal`), which nobody wrote.
 */
const SHOWN =
  "r.table_name NOT IN ('steps', 'clashes', 'reviews', 'challenges', 'snapshots') AND r.op <> 'purge' AND r.tx_id NOT LIKE 'link/%'" +
  ` AND NOT ${isPartOfRow('r.tx_id')}` +
  " AND NOT (r.table_name = 'nodes' AND EXISTS" +
  " (SELECT 1 FROM nodes own WHERE own.id = r.record_id AND own.kind = 'journal'))" +
  // What the user only tried on a view, and a pin, which changes nothing in the note. Undo has both.
  ` AND NOT (r.table_name = 'view_overrides' AND r.record_id IN (SELECT id FROM view_overrides WHERE owner_id IN ('${DRAFT_OWNER}', '${PIN_OWNER}')))` +
  // A call to a data table that changed nothing, and what is left of a table that is being removed for good.
  " AND NOT (r.table_name = 'datasets' AND r.op = 'batch' AND COALESCE(json_extract(r.diff_json, '$.still'), 0) = 1)" +
  " AND NOT (r.table_name IN ('datasets', 'nodes') AND r.record_id IN (SELECT value FROM json_each(@going)))" +
  " AND NOT (r.table_name = 'placements' AND r.record_id IN" +
  ' (SELECT id FROM placements WHERE child_id IN (SELECT value FROM json_each(@going))))' +
  " AND NOT (r.table_name = 'edges' AND r.record_id IN" +
  ' (SELECT id FROM edges WHERE from_id IN (SELECT value FROM json_each(@going))' +
  ' OR to_id IN (SELECT value FROM json_each(@going))))' +
  " AND NOT (r.table_name = 'view_overrides' AND r.record_id IN" +
  ' (SELECT id FROM view_overrides WHERE target_container_id IN (SELECT value FROM json_each(@going))))';

/** The rows about one item: its own, the places it is in or holds, and what is drawn or marked on it. */
const ABOUT = (ids) => `((r.table_name IN ('nodes', 'datasets') AND r.record_id IN ${ids})
  OR (r.table_name = 'placements' AND r.record_id IN
    (SELECT id FROM placements WHERE parent_id IN ${ids} UNION SELECT id FROM placements WHERE child_id IN ${ids}))
  OR (r.table_name = 'spans' AND r.record_id IN (SELECT span_id FROM spans WHERE node_id IN ${ids}))
  OR (r.table_name = 'edges' AND r.record_id IN
    (SELECT id FROM edges WHERE from_id IN ${ids} UNION SELECT id FROM edges WHERE to_id IN ${ids}))
  OR (r.table_name = 'view_overrides' AND r.record_id IN
    (SELECT id FROM view_overrides WHERE target_container_id IN ${ids}))
  OR (r.table_name = 'timeline_tracks' AND r.record_id IN (SELECT id FROM timeline_tracks WHERE container_id IN ${ids}))
  OR (r.table_name = 'ink_strokes' AND (r.record_id IN (${DRAWN(ids)})
    OR r.record_id IN (SELECT stroke_id FROM ink_strokes WHERE ink_node_id IN (${DRAWN(ids)})))))`;
const DRAWN = (ids) => `SELECT from_id FROM edges WHERE kind = 'annotates' AND to_id IN ${ids}
  UNION SELECT id FROM nodes WHERE kind = 'ink' AND id IN ${ids}`;

const pick = (from, key, name) => {
  if (key === null) return null;
  if (Object.hasOwn(from, key)) return from[key];
  throw new Refusal('schema', `${name} is not one of the choices.`);
};

function filterOf({ note, words, by, kind, before }) {
  const where = [SHOWN];
  const values = {};
  if (note !== null) {
    if (!isSafeId(note)) throw new Refusal('schema', 'That is not a note.');
    where.push(ABOUT('(SELECT @note)'));
    values.note = note;
  }
  const who = pick(WHO, by, 'by');
  if (who) where.push(who);
  const tables = pick(KINDS, kind, 'kind');
  if (tables) where.push(`r.table_name IN (${tables.map((one) => `'${one}'`).join(', ')})`);
  if (words) {
    where.push(`(${['r.diff_json', 'r.agent_name', 'r.why', 'r.job'].map((col) => `${col} LIKE @like ESCAPE '\\'`).join(' OR ')}
      OR ${ABOUT("(SELECT id FROM nodes WHERE title LIKE @like ESCAPE '\\')")})`);
    values.like = `%${words.slice(0, MOST_LETTERS).replace(/[\\%_]/g, '\\$&')}%`;
  }
  if (before !== null) {
    if (!Number.isInteger(before)) throw new Refusal('schema', 'before must be a number.');
    where.push('r.rev_id < @before');
    values.before = before;
  }
  return { where: where.join(' AND '), values };
}

/** Each entry once, at its newest row that fits. One that goes on after this page is told apart by its newest row. */
function entriesOf(db, filter) {
  const { where, values } = filterOf(filter);
  values.going = JSON.stringify(goingTables(db));
  const rows = db.prepare(`SELECT r.rev_id, r.tx_id FROM revisions r WHERE ${where} ORDER BY r.rev_id DESC`);
  const newest = db.prepare(
    `SELECT MAX(r.rev_id) FROM revisions r WHERE r.tx_id = @tx AND ${where.replace('r.rev_id < @before', '1')}`,
  );
  const { before: _before, ...rest } = values;
  const found = new Set();
  let last = null;
  for (const { rev_id: rev, tx_id: tx } of rows.iterate(values)) {
    if (found.has(tx)) continue;
    if (found.size === MOST) return { entries: [...found], next: last };
    last = rev;
    if (filter.before === null || newest.pluck().get({ ...rest, tx }) === rev) found.add(tx);
  }
  return { entries: [...found], next: null };
}

/** Who made a change, for the screens. */
export const writerOf = (row) => {
  if (isBySignedIn(row.actor_id)) return 'me';
  if (isByAppWindow(row.actor_id)) return 'window';
  if (row.actor_kind === 'human') return 'me';
  return row.actor_kind === 'ai' ? 'assistant' : 'app';
};

function cardOf(db, step) {
  // An entry about several tables says nothing of one that is being removed for good.
  const going = new Set(goingTables(db));
  const isLeft = (row) => !(['datasets', 'nodes'].includes(row.table_name) && going.has(row.record_id));
  const rows = rowsOfEntry(db, step).filter(isLeft);
  const { label, node } = describeEntry(db, rows);
  const row = rows.at(-1);
  const isUndone = wasUndone(db, step);
  const isDeletion = step.startsWith(DELETED);
  // What came in after someone else had changed the same words is not in the note. The review has it.
  const clash = db.prepare("SELECT 1 FROM revisions WHERE table_name = 'clashes' AND record_id = ? AND record_rev = ?");
  const isBeside = rows.some((one) => one.table_name === 'nodes' && clash.get(one.record_id, one.record_rev));
  return {
    ...{ step, label, at: row.recorded_at, by: writerOf(row), who: row.agent_name, why: row.why, job: row.job },
    // A field has a name too, and is no note that can be opened.
    note: node?.role && !node.deleted_at ? { id: node.id, title: node.title } : null,
    undone: isUndone,
    beside: isBeside,
    can: rows.some((one) => one.rev_id > reachOf(db)) && (isDeletion || canTakeBack(rows)),
    // Settings are put back in their own way (settings-save.mjs).
    setting: isSettings(rows[0]) ? { can: valuesOf(rows) !== null } : null,
    // The cells are read when the user opens the change.
    tables: rows.some(isDataEntry),
    ...partsOfRows(db, rows),
  };
}

/** One page of the history. `next` is where the page after it starts. */
export function listHistory(studioDb, { note = null, words = '', by = null, kind = null, before = null }) {
  const { db } = studioDb;
  const read = db.transaction(() => {
    const { entries, next } = entriesOf(db, { note, words: words.trim(), by, kind, before });
    return { changes: entries.map((step) => cardOf(db, step)), next };
  });
  return read.deferred();
}
