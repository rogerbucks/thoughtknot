// A link from a note to rows of a data table (#3542): a field of the note, such as Supplier. Each row that it links to is one
// row of `edges`, from the note to the table, with the number of the row and the id of the field. The field is one more row
// of `edges`, from the table to itself, and holds the name. So another name is one change for all notes, whatever is in the
// Bin then. None of it is in the note itself: what no assistant may know of stays out of what they read and save, and the
// Bin, Undo and the history work as for any other link.
import { RowNames, linksIn, nameKey } from './core-data-links.mjs';
import { ROW_NOTE } from './core-data-store.mjs';
import { softDeleteEdge, updateEdge } from './core-repo-crud.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { canHaveFields } from '../web/field-values.js';
import { LINK_FIELD, ROW_LINK, readRef, refTo } from '../web/row-links.js';
import { BY_THE_TABLE } from './link-kinds.mjs';
import { Refusal } from './schema.mjs';

/** A table and the note of a row have columns for this. */
const NOT_NOTES = new Set(['dataset', ROW_NOTE, 'ink']);
const MOST_ON_ONE = 200;
const LONGEST_NAME = 80;
const FIELD = "json_extract(e.properties_json, '$.field')";
const NAME = "json_extract(f.properties_json, '$.name')";
/** A link that another program wrote may say anything, so it only counts when it goes to a row of a data table. */
const IS_ONE = `e.kind = '${ROW_LINK}' AND e.to_sub_kind = 'row' AND CAST(CAST(e.to_sub_id AS INTEGER) AS TEXT) = e.to_sub_id
  AND CAST(e.to_sub_id AS INTEGER) > 0 AND EXISTS (SELECT 1 FROM datasets d WHERE d.dataset_id = e.to_id)`;
/** The field keeps its name also while its table is in the Bin. */
const WITH_FIELD = `LEFT JOIN edges f ON f.id = ${FIELD} AND f.kind = '${LINK_FIELD}' AND f.to_id = e.to_id`;
/** Those of notes that are there. A note or a table in the Bin takes its links along. */
const LIVE = `FROM edges e JOIN nodes n ON n.id = e.from_id ${WITH_FIELD}
  WHERE ${IS_ONE} AND e.deleted_at IS NULL AND n.deleted_at IS NULL`;

function readName(raw) {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (name && name.length <= LONGEST_NAME && !/\p{Cc}/u.test(name)) return name;
  throw new Refusal('schema', `A field needs a name of 1 to ${LONGEST_NAME} characters.`);
}

const refOf = (edge) => refTo(edge.to_id, Number(edge.to_sub_id));
const isSame = (a, b) => nameKey(a ?? '') === nameKey(b);

const edgesOn = (db, table, note) =>
  db.prepare(`SELECT e.*, f.id AS field ${LIVE} AND e.to_id = ? AND e.from_id = ? ORDER BY e.rowid`).all(table, note);

/** The fields of a table or of all, those with a link first. One that has none is only a name that can be used again. */
const fieldsOf = (db, table = null) =>
  db
    .prepare(
      `SELECT f.*, ${NAME} AS name, EXISTS (SELECT 1 FROM edges e WHERE ${IS_ONE} AND ${FIELD} = f.id AND e.deleted_at IS NULL)
         AS is_used FROM edges f WHERE f.kind = '${LINK_FIELD}' AND f.to_id = COALESCE(?, f.to_id) AND f.from_id = f.to_id
       ORDER BY is_used DESC, f.rowid`,
    )
    .all(table);

/** Whether another field has this name: one of links, to whichever table, or an ordinary field of notes. */
function isTaken(db, name, except = null) {
  const others = fieldsOf(db).filter((one) => one.id !== except && one.is_used);
  const plain = db.prepare('SELECT name FROM fields WHERE deleted_at IS NULL').all();
  return [...others, ...plain].some((one) => isSame(one.name, name));
}

const taken = (name) => `There is a field called "${name}" already.`;
/** For Undo: a name can be given back only while no other field has it. */
export function linkNameTaken(db, row, patch) {
  if (row.kind !== LINK_FIELD || patch.properties_json === undefined) return null;
  const { name } = JSON.parse(patch.properties_json);
  return isTaken(db, name, row.id) ? taken(name) : null;
}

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

/** Names a field, or gives it another name. One that no note shows now gives way, so no two ever have one name. */
function giveName(repo, work, name, own = null, ctx) {
  const { db, id } = work;
  if (isTaken(db, name, own?.id)) throw new Refusal('conflict', taken(name));
  // One of a table in the Bin can't be changed, and keeps its name.
  const all = fieldsOf(db).filter((one) => !one.deleted_at);
  const put = (one, to) => updateEdge(repo.studioDb, one.id, one.rev, { properties_json: { name: to } }, { ...ctx, [BY_THE_TABLE]: true }); // prettier-ignore
  for (const one of all.filter((other) => other.id !== own?.id && isSame(other.name, name))) {
    let n = 2;
    while (all.some((other) => isSame(other.name, `${name} ${n}`)) || isTaken(db, `${name} ${n}`)) n += 1;
    put(one, `${name} ${n}`);
  }
  if (own) return void put(own, name);
  const row = { from_id: id, to_id: id, kind: LINK_FIELD, properties_json: { name }, [BY_THE_TABLE]: true };
  return repo.createEdge(row, ctx).id;
}

/** The field that is meant, by its id or its name. A name that is new makes a field, once there is something to put in it. */
function fieldMeant(repo, work, { field, name: raw, isNeeded }, ctx) {
  const all = fieldsOf(work.db, work.id);
  if (field !== undefined) {
    const found = all.find((one) => one.id === field);
    if (found) return found.id;
    throw new Refusal('not_found', 'That field is no longer there.');
  }
  const name = readName(raw);
  const found = all.find((one) => isSame(one.name, name));
  return found?.id ?? (isNeeded ? giveName(repo, work, name, null, ctx) : null);
}

/**
 * Sets which rows a field of a note links to. `was` is what the caller saw, so what someone else put in or took out since
 * stays as it is.
 */
export function linkNote(run, work, { note: id, field: asked, name, set, was = [] }) {
  needUser(work);
  if (![set, was].every(Array.isArray)) throw new Refusal('schema', 'set and was are lists of links.');
  const known = new Set(was);
  const { db } = work;
  const repo = joinedTo(run.repo, db);
  const note = typeof id === 'string' ? repo.getNode(id) : null;
  if (!note) throw new Refusal('not_found', 'That note is not there.');
  if (!canHaveFields(note) || NOT_NOTES.has(note.kind)) {
    throw new Refusal('schema', `"${note.title || 'Untitled'}" is not a note that can have fields.`);
  }
  const most = new Refusal('precondition', `A field can link to ${MOST_ON_ONE} rows.`);
  if (set.filter((value) => !known.has(value)).length > MOST_ON_ONE) throw most;
  const wanted = new Set(set.map((value) => (known.has(value) ? value : rowMeant(work, value))));
  const ctx = { ...run.ctx, txId: run.ctx.entry };
  const field = fieldMeant(repo, work, { field: asked, name, isNeeded: wanted.size > 0 }, ctx);
  const here = edgesOn(db, work.id, id).filter((edge) => edge.field === field);
  const had = new Set(here.map(refOf));
  const add = [...wanted].filter((ref) => !known.has(ref) && !had.has(ref));
  const off = here.filter((edge) => known.has(refOf(edge)) && !wanted.has(refOf(edge)));
  if (add.length > 0 && had.size + add.length - new Set(off.map(refOf)).size > MOST_ON_ONE) throw most;
  for (const edge of off) softDeleteEdge(repo.studioDb, edge.id, ctx);
  for (const ref of add) {
    const to = { to_id: work.id, to_sub_kind: 'row', to_sub_id: String(readRef(ref).row) };
    repo.createEdge({ from_id: id, ...to, kind: ROW_LINK, properties_json: { field }, [BY_THE_TABLE]: true }, ctx);
  }
  // One that is changed for another is one change of the note.
  if (add.length > 0) work.count('note_links');
  else work.count('note_links_off', off.length);
  return { note: id, field, added: add.length, removed: off.length };
}

/** Gives a field of links another name, on every note that has it. */
export function renameNoteLinks(run, work, { field, to: raw }) {
  needUser(work);
  const to = readName(raw);
  const { db, id } = work;
  const own = fieldsOf(db, id).find((one) => one.id === field);
  if (!own) throw new Refusal('not_found', 'That field is no longer there.');
  if (own.name === to) return { renamed: 0 };
  giveName(joinedTo(run.repo, db), work, to, own, { ...run.ctx, txId: run.ctx.entry });
  work.count('note_links_named');
  return { renamed: 1 };
}

/** Whether Undo can bring this link back: `gone` when its row was removed for good, `there` when the field has it again. */
export function linkBack(db, row) {
  if (row.kind !== ROW_LINK) return null;
  const same =
    db.prepare(`SELECT 1 FROM edges e WHERE ${IS_ONE} AND e.deleted_at IS NULL AND e.from_id = ? AND e.to_id = ?
    AND e.to_sub_id = ? AND ${FIELD} = ?`);
  if (same.get(row.from_id, row.to_id, row.to_sub_id, JSON.parse(row.properties_json).field)) return 'there';
  return new RowNames(db).about(refOf(row)).state === 'gone' ? 'gone' : null;
}

/** Puts these links together by the field that they are in. */
function byField(rows, names) {
  const fields = new Map();
  for (const edge of rows) {
    const { field, to_id: table } = edge;
    const key = `${table}/${field}`;
    const title = names.table(table)?.title ?? '';
    if (!fields.has(key)) fields.set(key, { field, table, title, name: edge.name ?? title, links: [] });
    const { links } = fields.get(key);
    if (!links.includes(refOf(edge))) links.push(refOf(edge));
  }
  return [...fields.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** The fields of a note that link to rows, with what those rows are called, and which such fields other notes have. */
export function linksOfNote(names, { note }) {
  if (typeof note !== 'string') throw new Refusal('schema', 'note is the id of a note.');
  const { db } = names;
  const own = db
    .prepare(`SELECT e.*, f.id AS field, ${NAME} AS name ${LIVE} AND e.from_id = ? ORDER BY e.rowid`)
    .all(note);
  const fields = byField(own, names).filter(({ table }) => names.table(table)?.isInBin === false);
  const all = db.prepare(`SELECT DISTINCT e.to_id, f.id AS field, ${NAME} AS name, '1' AS to_sub_id ${LIVE}`);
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
  db.prepare(`SELECT DISTINCT e.from_id, e.to_id, e.to_sub_id, f.id ${LIVE}`).all().filter((edge) => isIn(refOf(edge))).length; // prettier-ignore

/** The links to a table that were not there right after an entry and are now, also when they went to the Bin with the table just now. */
export function noteLinksSince(db, table, revId) {
  return db
    .prepare(
      `SELECT e.id, CAST(e.to_sub_id AS INTEGER) AS row, e.deleted_at IS NOT NULL AS went FROM edges e
       WHERE ${IS_ONE} AND e.to_id = @table
         AND (e.deleted_at IS NULL OR e.deleted_at = (SELECT deleted_at FROM nodes WHERE id = @table))
         AND NOT COALESCE((SELECT r.op <> 'delete' FROM revisions r WHERE r.table_name = 'edges' AND r.record_id = e.id
           AND (r.rev_id <= @revId OR r.tx_id = (SELECT tx_id FROM revisions WHERE rev_id = @revId))
           AND (r.op IN ('insert', 'delete') OR instr(r.diff_json, '"/deleted_at"') > 0) ORDER BY r.rev_id DESC LIMIT 1), 0)`,
    )
    .all({ table, revId });
}

const MOST_TOLD = 30;
const inOne = (list) => (Array.isArray(list) ? list.join('\n') : list);

/** What an entry did to the links from notes to a table: for each note and field, the links it lost and got. */
export function noteLinksOfEntry(db, entry, table) {
  const changes = `FROM revisions r JOIN edges e ON e.id = r.record_id`;
  const links = db.prepare(
    `SELECT r.op, e.to_id, e.to_sub_id, e.from_id, n.title, f.id AS field, ${NAME} AS name
     ${changes} JOIN nodes n ON n.id = e.from_id ${WITH_FIELD}
     WHERE r.tx_id = ? AND r.table_name = 'edges' AND ${IS_ONE} AND e.to_id = ? ORDER BY r.rev_id`,
  );
  const told = new Map();
  for (const { op, ...edge } of links.all(entry, table)) {
    const key = `${edge.from_id}/${edge.field}`;
    const { from_id: note, title, name } = edge;
    if (!told.has(key)) told.set(key, { note, title, name, was: [], now: [], isName: false });
    // Undo brings one back by taking its mark off.
    told.get(key)[op === 'delete' ? 'was' : 'now'].push(refOf(edge));
  }
  const names = db.prepare(
    `SELECT r.diff_json ${changes} WHERE r.tx_id = ? AND r.table_name = 'edges' AND r.op = 'update'
       AND e.kind = '${LINK_FIELD}' AND e.to_id = ? ORDER BY r.rev_id`,
  );
  const renamed = names
    .pluck()
    .all(entry, table)
    .map((diff) => JSON.parse(diff).find(({ path }) => path === '/properties_json'))
    .filter(Boolean)
    .map(({ before, after }) => [before, after].map((one) => JSON.parse(one).name))
    .map(([was, now]) => ({ note: null, title: '', name: now, was, now, isName: true }));
  const all = [...renamed, ...told.values()].slice(0, MOST_TOLD);
  return all.map((one) => ({ ...one, was: inOne(one.was), now: inOne(one.now) }));
}

/** The tables whose links from notes an entry changed. An Undo of only such links writes nothing in the table itself. */
export const tablesOfEntry = (db, entry) =>
  db
    .prepare(
      `SELECT DISTINCT e.to_id FROM revisions r JOIN edges e ON e.id = r.record_id
       WHERE r.tx_id = ? AND r.table_name = 'edges' AND e.kind IN ('${ROW_LINK}', '${LINK_FIELD}')
         AND EXISTS (SELECT 1 FROM datasets d WHERE d.dataset_id = e.to_id)`,
    )
    .pluck()
    .all(entry);

/** What a list of all links says of one: the field, and what the row is called. */
export function linkInWords(db, names, { to_id: table, to_sub_id: number, properties_json: props }) {
  const ref = refTo(table, number);
  const { field } = JSON.parse(props || '{}');
  const name = db.prepare(`SELECT ${NAME} FROM edges f WHERE f.id = ? AND f.kind = '${LINK_FIELD}'`).pluck().get(field);
  return { field: name ?? '', row: (readRef(ref) && names.about(ref).name) ?? number };
}

/** Forgets the names of fields that no link is left of, once what is in the Bin was removed for good. */
export function dropUnusedFields(db) {
  const unused = db
    .prepare(
      `SELECT f.id FROM edges f WHERE f.kind = '${LINK_FIELD}' AND f.from_id = f.to_id AND NOT EXISTS
         (SELECT 1 FROM edges e WHERE e.kind = '${ROW_LINK}' AND e.to_id = f.to_id AND ${FIELD} = f.id)`,
    )
    .pluck()
    .all();
  for (const id of unused) {
    db.prepare("DELETE FROM revisions WHERE table_name = 'edges' AND record_id = ?").run(id);
    db.prepare('DELETE FROM edges WHERE id = ?').run(id);
  }
}
