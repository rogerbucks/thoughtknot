// What is left out for every assistant (leave-out.mjs). No one is asked about it, and an assistant isn't told.
import { isCopyMarkedPrivate, isMarkedPrivate } from './marked-private.mjs';
import { isViewJob, viewJobs } from './user-views.mjs';

/** Until there is a tool for them (#3542). */
export const DATA_TABLES = 'data_tables';
/** A table, and the note of one of its rows. */
export const DATA_KINDS = Object.freeze(['dataset', 'row_note']);
const KINDS = DATA_KINDS.map((kind) => `'${kind}'`).join(',');
/** Whether the row of `nodes` is one of those. */
export const IS_DATA = `LOWER(kind) IN (${KINDS})`;
/**
 * A record that is marked private belongs in Private. New ones are refused (marked-private.mjs), and one that is in the
 * research notes from before is only for the user (#3584), who can take the mark off or move it.
 */
export const MARKED = 'marked_private';

/** Whether these are all left out for every assistant. Then a tool that isn't listed answers as it always does. */
export const isOnlyForUser = (jobs) => jobs.every((job) => job === DATA_TABLES || job === MARKED || isViewJob(job));

export const hasTable = (db, name) => Boolean(db.prepare('SELECT 1 FROM main.sqlite_master WHERE name = ?').get(name));

/** A vault without any is left as it is, so that no assistant waits for what isn't there. */
function hasDataTables(db) {
  // A vault from before, on a connection that can't update it, has no place for pastes.
  const pastes = hasTable(db, 'data_pastes') ? 'EXISTS (SELECT 1 FROM data_pastes)' : '0';
  const sql = `SELECT EXISTS (SELECT 1 FROM datasets) OR ${pastes}
    OR EXISTS (SELECT 1 FROM nodes WHERE ${IS_DATA})`;
  return Boolean(db.prepare(sql).pluck().get());
}
/** Whether this call has to go without the data tables. One that names the kind could make a note of it. */
export const needsWithoutTables = (db, args) =>
  hasDataTables(db) || /dataset|row_note/i.test(JSON.stringify(args ?? null));

/** Where a mark can be, in each table that holds records, links, places, or a copy of those. */
const PLACES = Object.freeze({
  nodes: ['content_json', 'properties_json'],
  edges: ['properties_json', 'anchor_json'],
  placements: ['properties_json'],
  snapshots: ['payload_json'],
  baselines: ['node_json', 'items_json'],
});
const TIES = ['edges', 'placements'];
const COPIES = ['snapshots', 'baselines'];

/** Few texts have both words, or an escape that could hide one, so few are read in full. */
const isMarked = (column, isCopy = false) => `((instr(${column}, '\\u') OR (instr(${column}, 'privacy_tier')
  AND (${column} LIKE '%private%' OR ${column} LIKE '%tier1%'))) AND ${isCopy ? 'is_copy_marked' : 'is_marked_private'}(${column}))`;

/** Selects the ids of the rows of a table that are marked, or null for a table that this vault doesn't have. */
function marked(db, table) {
  const has = db.prepare('SELECT name FROM pragma_table_info(?)').pluck().all(table);
  const columns = PLACES[table].filter((column) => has.includes(column));
  if (columns.length === 0) return null;
  return `SELECT id FROM main."${table}" WHERE ${columns.map((column) => isMarked(column, COPIES.includes(table))).join(' OR ')}`;
}

const ready = new WeakSet();
function learnMark(db) {
  if (ready.has(db)) return;
  db.function('is_marked_private', { deterministic: true }, (value) => Number(isMarkedPrivate(value)));
  db.function('is_copy_marked', { deterministic: true }, (value) => Number(isCopyMarkedPrivate(value)));
  ready.add(db);
}

/** Another one as soon as anything in the vault is saved, by this connection of the app or by any other program. */
export const stampOf = ({ db }) =>
  `${db.pragma('data_version', { simple: true })}/${db.prepare('SELECT total_changes()').pluck().get()}`;

const history = new WeakMap();
/**
 * The entries of the history that hold a mark. A note may have lost the part that was private, or its mark, and the entry
 * still has the words. Each entry is read once, until entries were merged or removed: then all of them are read again.
 */
function markedHistory({ db }) {
  learnMark(db);
  const stamp = stampOf({ db });
  let found = history.get(db);
  if (found?.stamp === stamp) return found.ids;
  const { last, all } = db
    .prepare(`SELECT COALESCE(MAX(rev_id), 0) AS last, COUNT(*) AS "all" FROM main.revisions`)
    .get();
  const added = db.prepare('SELECT COUNT(*) FROM main.revisions WHERE rev_id > ?').pluck();
  if (!found || found.all + added.get(found.last) !== all) found = { last: 0, ids: [] };
  const sql = `SELECT rev_id FROM main.revisions WHERE rev_id > ? AND rev_id <= ? AND ${isMarked('diff_json', true)}`;
  const ids = [...found.ids, ...db.prepare(sql).pluck().all(found.last, last)];
  history.set(db, { stamp, last, all, ids });
  return ids;
}

/** `from` is the open vault, whose history was mostly read before. */
export function listMarkedHistory(db, from) {
  const rows = JSON.stringify(markedHistory(from).map(String));
  db.prepare('INSERT INTO temp.left_out_revisions SELECT value FROM json_each(?)').run(rows);
}

const known = new WeakMap();
/** Whether anything in the vault is marked. Looked up again only once something was saved. `from` is the open vault. */
export function hasMarked(from) {
  const stamp = stampOf(from);
  if (known.get(from)?.stamp === stamp) return known.get(from).has;
  learnMark(from.db);
  const isInHistory = hasTable(from.db, 'revisions') && markedHistory(from).length > 0;
  const has =
    isInHistory ||
    Object.keys(PLACES).some((table) => {
      const sql = marked(from.db, table);
      return Boolean(sql && from.db.prepare(`${sql} LIMIT 1`).get());
    });
  known.set(from, { stamp, has });
  return has;
}

/** What is in this vault that no assistant gets, for one call. */
export const onlyForUser = (from, args) => [
  ...(needsWithoutTables(from.db, args) ? [DATA_TABLES] : []),
  ...(hasMarked(from) ? [MARKED] : []),
  ...viewJobs(from, { isWindow: false }),
];
/** What the app's own window beside an assistant goes without. Its pass doesn't prove that the user has it open (#3851). */
export const notForWindow = (from) => viewJobs(from, { isWindow: true });

/** Adds what is marked to the lists of what is left out. */
export function listMarked(db) {
  learnMark(db);
  const add = (list, table) => {
    const sql = marked(db, table);
    if (sql) db.exec(`INSERT OR IGNORE INTO temp.${list} ${sql}`);
  };
  add('left_out', 'nodes');
  for (const table of TIES) add('left_out_ties', table);
  for (const table of COPIES) add('left_out_copies', table);
}
