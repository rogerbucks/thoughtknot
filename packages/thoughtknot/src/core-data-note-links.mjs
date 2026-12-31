// A link from a note to rows of a data table (#3542): a field of the note, such as Supplier. Each row that it links to is one
// row of `edges`, from the note to the table, with the number of the row and the name of the field. So it is not in the note
// itself: what no assistant may know of stays out of what they read and save, and the Bin, Undo and the history work as for
// any other link.
import { linksIn, nameKey } from './core-data-links.mjs';
import { ROW_NOTE } from './core-data-store.mjs';
import { softDeleteEdge, updateEdge } from './core-repo-crud.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { canHaveFields } from '../web/field-values.js';
import { readRef, refTo } from '../web/row-links.js';
import { Refusal } from './schema.mjs';

/** The kind of such a link. */
export const ROW_LINK = 'row_link';
/** A table and the note of a row have columns for this. */
const NOT_NOTES = new Set(['dataset', ROW_NOTE, 'ink']);
const MOST_ON_ONE = 200;
const LONGEST_NAME = 80;
const NAME = "json_extract(e.properties_json, '$.name')";
const IS_ONE = `e.kind = '${ROW_LINK}' AND e.to_sub_kind = 'row'`;
/** Those of notes that are there. A note or a table in the Bin takes its links along. */
const LIVE = `FROM edges e JOIN nodes n ON n.id = e.from_id WHERE ${IS_ONE} AND e.deleted_at IS NULL AND n.deleted_at IS NULL`;

function readName(raw) {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (name && name.length <= LONGEST_NAME && !/\p{Cc}/u.test(name)) return name;
  throw new Refusal('schema', `A field needs a name of 1 to ${LONGEST_NAME} characters.`);
}

const refOf = (edge) => refTo(edge.to_id, Number(edge.to_sub_id));
const isNamed = (edge, name) => nameKey(edge.name ?? '') === nameKey(name);

const edgesOn = (db, table, note) =>
  db.prepare(`SELECT e.*, ${NAME} AS name ${LIVE} AND e.to_id = ? AND e.from_id = ? ORDER BY e.rowid`).all(table, note);

/** The row that is meant: by its link, or by a name that only one row has. */
function rowMeant(work, value) {
  const { names, id, title } = work;
  if (typeof value !== 'string') throw new Refusal('schema', 'Each link is text.');
  const ref = readRef(value);
  if (ref ? ref.table !== id : names.named(id, value).length !== 1) {
    throw new Refusal('not_found', `No row in "${title}" is called "${value.slice(0, 80)}", or more than one is.`);
  }
  const to = ref ? value : refTo(id, names.named(id, value)[0]);
  if (names.about(to).state) throw new Refusal('not_found', 'That row is not there. Read the table again.');
  return to;
}

const needUser = (work) => {
  if (!work.isUser) throw new Refusal('forbidden', 'Only the user can do this.');
};

/**
 * Sets which rows a field of a note links to. `was` is what the caller saw, so what someone else put in or took out since
 * stays as it is.
 */
export function linkNote(run, work, { note: id, name: raw, set, was = [] }) {
  needUser(work);
  const name = readName(raw);
  if (![set, was].every((list) => Array.isArray(list) && list.length <= MOST_ON_ONE)) {
    throw new Refusal('schema', `set and was are lists of ${MOST_ON_ONE} links at most.`);
  }
  const { db } = work;
  const repo = joinedTo(run.repo, db);
  const note = typeof id === 'string' ? repo.getNode(id) : null;
  if (!note) throw new Refusal('not_found', 'That note is not there.');
  if (!canHaveFields(note) || NOT_NOTES.has(note.kind)) {
    throw new Refusal('schema', `"${note.title || 'Untitled'}" is not a note that can have fields.`);
  }
  const here = edgesOn(db, work.id, id).filter((edge) => isNamed(edge, name));
  const had = new Set(here.map(refOf));
  const known = new Set(was);
  const wanted = new Set(set.map((value) => (known.has(value) ? value : rowMeant(work, value))));
  const add = [...wanted].filter((ref) => !known.has(ref) && !had.has(ref));
  const off = here.filter((edge) => known.has(refOf(edge)) && !wanted.has(refOf(edge)));
  if (had.size + add.length - new Set(off.map(refOf)).size > MOST_ON_ONE) {
    throw new Refusal('precondition', `A field can link to ${MOST_ON_ONE} rows.`);
  }
  const ctx = { ...run.ctx, txId: run.ctx.entry };
  for (const edge of off) softDeleteEdge(repo.studioDb, edge.id, ctx);
  for (const ref of add) {
    const to = { to_id: work.id, to_sub_kind: 'row', to_sub_id: String(readRef(ref).row) };
    repo.createEdge({ from_id: id, ...to, kind: ROW_LINK, properties_json: { name: here[0]?.name ?? name } }, ctx);
  }
  // One that is changed for another is one change of the note.
  if (add.length > 0) work.count('note_links');
  else work.count('note_links_off', off.length);
  return { note: id, added: add.length, removed: off.length };
}

/** Gives a field of links another name, on every note that has it. */
export function renameNoteLinks(run, work, { name: raw, to: rawTo }) {
  needUser(work);
  const [name, to] = [readName(raw), readName(rawTo)];
  const { db } = work;
  const all = db.prepare(`SELECT e.*, ${NAME} AS name ${LIVE} AND e.to_id = ? ORDER BY e.rowid`).all(work.id);
  const own = all.filter((edge) => isNamed(edge, name));
  if (own.length === 0) throw new Refusal('not_found', 'That field is no longer there.');
  if (nameKey(name) !== nameKey(to) && all.some((edge) => isNamed(edge, to))) {
    throw new Refusal('conflict', `There is a field called "${to}" already.`);
  }
  const { studioDb } = joinedTo(run.repo, db);
  const ctx = { ...run.ctx, txId: run.ctx.entry };
  const other = own.filter((edge) => edge.name !== to);
  for (const edge of other) {
    updateEdge(
      studioDb,
      edge.id,
      edge.rev,
      { properties_json: { ...JSON.parse(edge.properties_json), name: to } },
      ctx,
    );
  }
  work.count('note_links_named', other.length);
  return { renamed: other.length };
}

/** Puts these links together by the field that they are in. */
function byField(rows, names) {
  const fields = new Map();
  for (const edge of rows) {
    const key = JSON.stringify([edge.to_id, nameKey(edge.name ?? '')]);
    const title = names.table(edge.to_id)?.title ?? '';
    if (!fields.has(key)) fields.set(key, { table: edge.to_id, title, name: edge.name ?? title, links: [] });
    const { links } = fields.get(key);
    if (!links.includes(refOf(edge))) links.push(refOf(edge));
  }
  return [...fields.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** The fields of a note that link to rows, with what those rows are called, and which such fields other notes have. */
export function linksOfNote(names, { note }) {
  if (typeof note !== 'string') throw new Refusal('schema', 'note is the id of a note.');
  const { db } = names;
  const own = db.prepare(`SELECT e.*, ${NAME} AS name ${LIVE} AND e.from_id = ? ORDER BY e.rowid`).all(note);
  const fields = byField(own, names).filter(({ table }) => names.table(table)?.isInBin === false);
  const all = db.prepare(`SELECT e.to_id, MIN(${NAME}) AS name, '1' AS to_sub_id ${LIVE} GROUP BY e.to_id, ${NAME}`);
  const known = byField(all.all(), names).filter(({ table }) => names.table(table)?.isInBin === false);
  return {
    fields,
    known: known.map(({ links: _links, ...one }) => one),
    ...linksIn(names, fields.flatMap(({ links }) => links)), // prettier-ignore
  };
}

/** The links from notes to a table, each with the number of its row. */
export const linksFromNotes = (db, table) =>
  db
    .prepare(
      `SELECT e.id, e.from_id AS note, n.title, CAST(e.to_sub_id AS INTEGER) AS row, ${NAME} AS name ${LIVE}
      AND e.to_id = ? ORDER BY n.title, e.rowid`,
    )
    .all(table);

/** How many links of notes go to a row that `isIn` says is in the Bin. */
export const noteLinksTo = (db, isIn) =>
  db.prepare(`SELECT e.to_id, e.to_sub_id ${LIVE}`).all().filter((edge) => isIn(refOf(edge))).length; // prettier-ignore

/** The links to a table that notes got after an entry, also when they went to the Bin with the table just now. */
export function noteLinksSince(db, table, revId) {
  return db
    .prepare(
      `SELECT e.id, CAST(e.to_sub_id AS INTEGER) AS row, e.deleted_at IS NOT NULL AS went FROM edges e
       WHERE ${IS_ONE} AND e.to_id = @table
         AND (e.deleted_at IS NULL OR e.deleted_at = (SELECT deleted_at FROM nodes WHERE id = @table))
         AND EXISTS (SELECT 1 FROM revisions r WHERE r.table_name = 'edges' AND r.record_id = e.id AND r.op = 'insert'
           AND r.rev_id > @revId AND r.tx_id <> (SELECT tx_id FROM revisions WHERE rev_id = @revId))`,
    )
    .all({ table, revId });
}

const MOST_TOLD = 30;
/** What an entry did to the links from notes to a table: for each note and field, the links it lost and got. */
export function noteLinksOfEntry(db, entry, table) {
  const rows = db
    .prepare(
      `SELECT r.op, r.diff_json, e.to_id, e.to_sub_id, e.from_id, n.title, ${NAME} AS name
       FROM revisions r JOIN edges e ON e.id = r.record_id JOIN nodes n ON n.id = e.from_id
       WHERE r.tx_id = ? AND r.table_name = 'edges' AND ${IS_ONE} AND e.to_id = ? ORDER BY r.rev_id`,
    )
    .all(entry, table);
  const told = new Map();
  for (const { op, diff_json: diff, ...edge } of rows) {
    const renamed = op === 'update' && JSON.parse(diff).find(({ path }) => path === '/properties_json');
    const key = renamed ? 'name' : `${edge.from_id}/${edge.name}`;
    if (!told.has(key)) {
      const [was, now] = renamed ? [renamed.before, renamed.after].map((one) => JSON.parse(one).name) : [[], []];
      told.set(key, { note: edge.from_id, title: edge.title, name: edge.name, was, now, isName: Boolean(renamed) });
    }
    if (op === 'delete') told.get(key).was.push(refOf(edge));
    if (op === 'insert') told.get(key).now.push(refOf(edge));
  }
  const inOne = (list) => (Array.isArray(list) ? list.join('\n') : list);
  return [...told.values()].slice(0, MOST_TOLD).map((one) => ({ ...one, was: inOne(one.was), now: inOne(one.now) }));
}
