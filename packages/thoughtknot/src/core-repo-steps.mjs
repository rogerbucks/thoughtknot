// The changes that Undo can step through, read from the change log (#3359). There is no second log: each undo is an
// entry of its own, with one row in it that names the change it took back and the entries it wrote.
import { DELETED, PUT_BACK } from './core-repo-bin.mjs';
import { TABLES, diffOf, readRow } from './core-repo-undo-rows.mjs';

/** Undo reaches back through this many rows of the change log. */
const REACH = 20_000;
export const STEPS = 'steps';
const CHECKS = { 'check/': 'Checked', 'uncheck/': 'Took the check off' };

export const readSteps = (row) => JSON.parse(row.diff_json);

/** The note that a deletion or a put back is named after. */
export const noteOf = (entry) => decodeURIComponent(entry.split('/')[1]);

export const rowsOfEntry = (db, entry) =>
  db.prepare(`SELECT * FROM revisions WHERE tx_id = ? AND table_name <> '${STEPS}' ORDER BY rev_id ASC`).all(entry);

/** Whether Undo knows how to take back every row. Some older ways of saving kept only part of what was there. */
export const canTakeBack = (rows) =>
  rows.length > 0 &&
  rows.every(
    (r) =>
      TABLES[r.table_name] &&
      (r.op === 'insert' ||
        (r.op === 'batch' && r.table_name === 'ink_strokes') ||
        (['update', 'delete'].includes(r.op) && diffOf(r)?.every((d) => d.path?.startsWith('/')))),
  );

function changeOf(rows) {
  const fields = new Set(rows.filter((r) => r.op === 'update').flatMap((r) => (diffOf(r) || []).map((d) => d.path)));
  return (...names) => names.some((n) => fields.has(`/${n}`));
}

/** The new value of a field, for a row that has one. */
const became = (row, field) => row && diffOf(row)?.find((d) => d.path === `/${field}`)?.after;

/** What happened, in the user's words, and the row that names what it happened to. */
function wordsFor(rows) {
  const find = (table, op) => rows.find((r) => r.table_name === table && r.op === op);
  const entry = rows[0].tx_id;
  if (entry.startsWith(DELETED)) return ['Deleted', { table_name: 'nodes', record_id: noteOf(entry) }];
  if (entry.startsWith(PUT_BACK)) return ['Put back', { table_name: 'nodes', record_id: noteOf(entry) }];
  const check = Object.keys(CHECKS).find((prefix) => entry.startsWith(prefix));
  if (check) return [CHECKS[check], { table_name: 'nodes', record_id: noteOf(entry) }];
  const has = changeOf(rows);
  const made = find('nodes', 'insert');
  const node = find('nodes', 'update');
  const place = find('placements', 'update');
  const known = [
    [find('ink_strokes', 'batch'), 'Drew on'],
    [made, 'Added'],
    [find('placements', 'insert'), 'Added'],
    [find('placements', 'delete'), 'Took out'],
    [has('title') && node, 'Renamed'],
    [has('lifecycle_status') && node, became(node, 'lifecycle_status') === 'archived' ? 'Archived' : 'Brought back'],
    [has('bin_state', 'persistence') && node, became(node, 'bin_state') === 'binned' ? 'Closed' : 'Kept'],
    [node, 'Changed'],
    [has('x', 'y', 'order_idx', 'col', 'tab_order') && place, 'Moved'],
    [place, 'Resized'],
    [find('edges', 'insert'), 'Linked'],
    [find('edges', 'delete'), 'Removed a link from'],
    [find('spans', 'insert'), 'Highlighted'],
    [find('ink_strokes', 'delete'), 'Rubbed out ink on'],
  ].find(([row]) => row);
  if (known) return [known[1], known[0]];
  const [row] = rows;
  if (row.table_name.startsWith('timeline')) return ['Changed the timeline of', row];
  return [row.table_name === 'view_overrides' ? 'Changed a view of' : 'Changed', row];
}

/** The note that a row belongs to. A drawing is named after what it is drawn on. */
function nodeOf(db, row) {
  if (row.table_name === 'nodes') return drawnOn(db, readRow(db, 'nodes', row.record_id));
  if (row.op === 'batch') return drawnOn(db, readRow(db, 'nodes', row.record_id));
  const kept = readRow(db, row.table_name, row.record_id) || diffOf(row)?.[0]?.before;
  return drawnOn(db, readRow(db, 'nodes', kept?.[TABLES[row.table_name].node]));
}

function drawnOn(db, node) {
  if (node?.kind !== 'ink') return node;
  const edge = db.prepare("SELECT to_id FROM edges WHERE from_id = ? AND kind = 'annotates' LIMIT 1").get(node.id);
  return (edge && readRow(db, 'nodes', edge.to_id)) || node;
}

/** Says what a change was, such as `Moved "Gate"`. */
export function describeEntry(db, rows) {
  const [verb, row] = wordsFor(rows);
  const node = nodeOf(db, row);
  const main = new Set(rows.filter((r) => r.table_name === row.table_name && r.op === row.op).map((r) => r.record_id));
  const others = row.op && row.table_name !== 'ink_strokes' && main.size > 1 ? ` and ${main.size - 1} more` : '';
  const title = (text) => `"${text || 'Untitled'}"`;
  // Both names, so that it still reads right after it was undone and the note has its first name again.
  const name = verb === 'Renamed' && diffOf(row)?.find((d) => d.path === '/title');
  const what = name ? `${title(name.before)} to ${title(name.after)}` : title(node?.title);
  return { label: `${verb} ${what}${others}`, node };
}

const recent = (db, where, ...params) =>
  db
    .prepare(
      `SELECT rev_id, tx_id, table_name, record_id, recorded_at, actor_kind, actor_id,
              CASE WHEN table_name = '${STEPS}' THEN diff_json END AS diff_json FROM revisions
       WHERE rev_id > (SELECT COALESCE(MAX(rev_id), 0) FROM revisions) - ${REACH} AND ${where} ORDER BY rev_id ASC`,
    )
    .all(...params);

/**
 * What one device can undo and redo, oldest first. A step holds the entries that are in force: its own, or the ones
 * that redoing it wrote.
 */
export function stacksOf(db, { actorKind, actorId }) {
  const undo = new Map();
  const redo = new Map();
  const rows = recent(db, 'actor_kind = ? AND actor_id = ?', actorKind, actorId);
  const part = partsOf(rows);
  for (const row of rows) {
    if (row.table_name !== STEPS) {
      if (part.has(row.tx_id)) continue;
      // Last in the list, because that is where its newest row is.
      undo.delete(row.tx_id);
      undo.set(row.tx_id, [row.tx_id]);
      redo.clear();
      continue;
    }
    const { kind, entries } = readSteps(row);
    const target = row.record_id;
    undo.delete(target);
    redo.delete(target);
    if (kind === 'undo') redo.set(target, entries);
    if (kind === 'redo') undo.set(target, entries);
  }
  return { undo: [...undo].map(asStep), redo: [...redo].map(asStep) };
}

/** The entries that an undo or a redo wrote. They belong to that step, so they are not steps of their own. */
const partsOf = (rows) => new Set(rows.filter((r) => r.table_name === STEPS).flatMap((r) => readSteps(r).entries));

const asStep = ([step, entries]) => ({ step, entries });

/** The latest changes by anyone, newest first, and whether each has been undone. */
export function recentEntries(db) {
  const found = new Map();
  const undone = new Set();
  const rows = recent(db, "actor_kind IN ('human', 'ai')");
  const part = partsOf(rows);
  for (const row of rows) {
    if (row.table_name === STEPS) {
      const { kind } = readSteps(row);
      if (kind === 'undo') undone.add(row.record_id);
      if (kind === 'redo') undone.delete(row.record_id);
      continue;
    }
    const { recorded_at: at, actor_kind: by, actor_id: from } = row;
    found.delete(row.tx_id);
    found.set(row.tx_id, { step: row.tx_id, at, by, from });
  }
  const list = [...found.values()].filter((one) => !part.has(one.step));
  return list.reverse().map((one) => ({ ...one, undone: undone.has(one.step) }));
}
