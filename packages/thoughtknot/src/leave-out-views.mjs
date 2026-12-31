// What is left out for an AI without a kind of work, such as Finance (#3584, docs/design/ai-levels.md). It is done in the
// database and not in each tool: on a connection of its own, every table is hidden behind a view with the same name that
// doesn't have those rows. So a tool, a total or a search that knows nothing about this can't read them either.
import { FORMULAS } from '../web/field-cells.js';
import { TYPES_BY_JOB } from './ai-tool-jobs.mjs';
import { newAnswers } from './core-repo-formulas.mjs';
import { guardTables } from './letting-go.mjs';
import { Refusal } from './schema.mjs';

/** Data tables are left out for every assistant until there is a tool for them (#3542). No one is asked about it. */
export const DATA_TABLES = 'data_tables';
const TYPES = Object.freeze({ ...TYPES_BY_JOB, [DATA_TABLES]: ['dataset'] });

const quoted = (list) => list.map((word) => `'${word}'`).join(',');
/** A record can say its type in any of these. */
const typesOf = (n) => [
  `${n}.kind`,
  `json_extract(${n}.properties_json, '$._legacy_collection')`,
  `json_extract(${n}.properties_json, '$._mission_store')`,
];
const isOfType = (n, types) =>
  `(${typesOf(n)
    .map((type) => `LOWER(${type}) IN (${quoted(types)})`)
    .join(' OR ')})`;

/** Records that are about another one, and hold its words or its id. They go with it. */
const ABOUT_ANOTHER = 'comments journal placements relations copies captures highlights reviews provenance feedback outputs'.split(' '); // prettier-ignore

/** Where one of those says what it is about. The history of a note holds the note's words, so it isn't checked this way. */
const SAYS_WHAT_IT_IS_ON = 'itemId item_id recordId node_id from to parent_id child_id target_id targetId'.split(' ');

/** Typing that is not saved, and a reminder that is done, are kept this long. */
const KEPT_DAYS = 30;

/** A total that was kept beside a formula, in an older version, can have been worked out from what is left out. */
const hasTotal = (column) => `instr(${column}, '${FORMULAS}') > 0`;

const OUT = 'SELECT id FROM temp.left_out';
const isIn = (column) => `${column} NOT IN (${OUT})`;
const seen = (column, table, key = 'id') => `${column} IN (SELECT ${key} FROM temp.${table})`;
const oneOf = (table, key) => `(table_name = '${table}' AND ${seen('record_id', table, key)})`;

/** Which rows of each table are there. A table without a line here is empty, until someone has thought about it. */
export const ROWS = Object.freeze({
  // An old import kept versions of records in here.
  vault_meta:
    "key NOT LIKE 'backup_history%' AND key <> 'data_emptying' AND key NOT IN (SELECT key FROM temp.left_out_kept)",
  nodes: isIn('id'),
  edges: `${isIn('from_id')} AND ${isIn('to_id')}`,
  placements: `${isIn('parent_id')} AND ${isIn('child_id')}`,
  node_tags: isIn('node_id'),
  node_goals: isIn('node_id'),
  node_blobs: isIn('node_id'),
  blobs: seen('blob_id', 'node_blobs', 'blob_id'),
  datasets: isIn('dataset_id'),
  data_changes: isIn('dataset_id'),
  // What a person pasted and hasn't used yet. No assistant reads it, whatever it may see. The user's window does.
  data_pastes: '0',
  spans: isIn('node_id'),
  ink_strokes: isIn('ink_node_id'),
  timeline_tracks: `${isIn('container_id')} AND (audio_node_id IS NULL OR ${isIn('audio_node_id')})`,
  timeline_cues: `${isIn('target_node_id')} AND ${seen('track_id', 'timeline_tracks')}`,
  view_overrides: isIn('target_container_id'),
  fields: 'id NOT IN (SELECT id FROM temp.left_out_fields)',
  snapshots: `${isIn('root_node_id')} AND id NOT IN (SELECT id FROM temp.left_out_copies)`,
  baselines: `${isIn('node_id')} AND id NOT IN (SELECT id FROM temp.left_out_copies)`,
  revisions: `(${[
    ...'nodes edges placements timeline_tracks timeline_cues view_overrides fields snapshots baselines'
      .split(' ')
      .map((table) => oneOf(table, 'id')),
    oneOf('spans', 'span_id'),
    // Many strokes at once are logged under their drawing.
    oneOf('ink_strokes', 'stroke_id'),
    `(table_name = 'ink_strokes' AND ${seen('record_id', 'nodes')})`,
    oneOf('datasets', 'dataset_id'),
    `(table_name LIKE 'ds\\_%' ESCAPE '\\' AND ${seen('record_id', 'datasets', 'dataset_id')})`,
    `(table_name = 'steps' AND NOT EXISTS (SELECT 1 FROM main.revisions o
        WHERE o.tx_id = revisions.record_id AND o.record_id IN (${OUT})))`,
    // What the user is asked about two versions of a note, and what they decided about a change or a whole note.
    `(table_name = 'clashes' AND ${seen('record_id', 'nodes')})`,
    `(table_name = 'reviews' AND NOT EXISTS (SELECT 1 FROM temp.left_out l WHERE 'note/' || l.id = revisions.record_id)
      AND NOT EXISTS (SELECT 1 FROM main.revisions o
        WHERE o.tx_id = revisions.record_id AND o.record_id IN (${OUT})))`,
  ].join(' OR ')}) AND NOT ${hasTotal('diff_json')}`,
});

const holdsOne = (column) =>
  `EXISTS (SELECT 1 FROM json_tree(${column}) j WHERE j.type = 'text' AND j.atom IN (SELECT ref FROM temp.left_out_refs))`;

/** Tables that the search index keeps for itself. No tool reads one by its name. */
const isOfTheIndex = (name) => name.startsWith('nodes_fts') || name.startsWith('sqlite_');

/** Adds what belongs to the records that are left out, until nothing new is found. */
function addWhatBelongs(db, types) {
  const add = [
    // Comments, versions and links of the kind that is a record: by the id or the name of the other one, anywhere in it.
    // The history also says its type, which is all there is once the record itself is gone.
    `INSERT OR IGNORE INTO temp.left_out SELECT n.id FROM main.nodes n
     WHERE LOWER(n.kind) IN (${quoted(ABOUT_ANOTHER)}) AND n.id NOT IN (${OUT})
       AND (${hasTotal('n.content_json')} OR ${holdsOne('n.content_json')}
         OR LOWER(json_extract(n.content_json, '$.collection')) IN (${quoted(types)}))`,
    // What is only in a record that is left out, or drawn only on one.
    `INSERT OR IGNORE INTO temp.left_out SELECT p.child_id FROM main.placements p WHERE p.parent_id IN (${OUT})
       AND NOT EXISTS (SELECT 1 FROM main.placements o
         WHERE o.child_id = p.child_id AND o.deleted_at IS NULL AND o.parent_id NOT IN (${OUT}))`,
    `INSERT OR IGNORE INTO temp.left_out SELECT e.from_id FROM main.edges e
     WHERE e.kind IN ('annotates', 'derived_from') AND e.to_id IN (${OUT})
       AND NOT EXISTS (SELECT 1 FROM main.edges o WHERE o.from_id = e.from_id AND o.kind = e.kind
         AND o.deleted_at IS NULL AND o.to_id NOT IN (${OUT}))`,
  ].map((sql) => db.prepare(sql));
  const names = db.prepare(
    `INSERT OR IGNORE INTO temp.left_out_refs
     SELECT value FROM main.nodes n, json_each(json_array(n.id, json_extract(n.properties_json, '$._legacy_id'),
       n.kind || '/' || n.id, n.kind || '/' || json_extract(n.properties_json, '$._legacy_id'),
       json_extract(n.properties_json, '$._legacy_collection') || '/' || json_extract(n.properties_json, '$._legacy_id')))
     WHERE n.id IN (${OUT}) AND value IS NOT NULL`,
  );
  do {
    names.run();
  } while (add.map((statement) => statement.run().changes).some((count) => count > 0));
}

const hasTable = (db, name) => Boolean(db.prepare('SELECT 1 FROM main.sqlite_master WHERE name = ?').get(name));

/** A vault without any is left as it is, so that no assistant waits for what isn't there. */
function hasDataTables(db) {
  // A vault from before, on a connection that can't update it, has no place for pastes.
  const pastes = hasTable(db, 'data_pastes') ? 'EXISTS (SELECT 1 FROM data_pastes)' : '0';
  const sql = `SELECT EXISTS (SELECT 1 FROM datasets) OR ${pastes}
    OR EXISTS (SELECT 1 FROM nodes WHERE LOWER(kind) = 'dataset')`;
  return Boolean(db.prepare(sql).pluck().get());
}
/** Whether this call has to go without the data tables. One that names the kind could make a note of it. */
export const needsWithoutTables = (db, args) => hasDataTables(db) || /dataset/i.test(JSON.stringify(args ?? null));

/** What a draft or a reminder says that it is about: the parts of its name, and the ids in it. Not the words typed. */
function whatItIsOn(key, value) {
  const parts = key.replace(/~[a-z0-9]+$/, '').split('/');
  const names = parts.flatMap((_, from) =>
    parts.slice(from).map((_one, i) => parts.slice(from, from + i + 1).join('/')),
  );
  return [...names, value?.data?.id, value?.data?.node?.id, value?.node_id];
}

/**
 * Typing that is not saved yet, and reminders, wait beside the settings of the vault. One about a record that is left out
 * goes with it. `is_its_own` is 0 for one that only has a total in it, which may be changed.
 */
function listKept(db, types) {
  const rows = db
    .prepare("SELECT key, value FROM main.vault_meta WHERE key LIKE 'draft/%' OR key LIKE 'reminder/%'")
    .all();
  if (rows.length === 0) return;
  const refs = readRefs(db, { isByRow: true });
  const add = db.prepare('INSERT INTO temp.left_out_kept VALUES (?, ?)');
  for (const { key, value } of rows) {
    const isTheirs =
      types.some((type) => key.includes(`/record/${type}/`)) ||
      whatItIsOn(key, JSON.parse(value)).some((one) => refs.has(one));
    if (isTheirs || value.includes(FORMULAS)) add.run(key, Number(isTheirs));
  }
}

const LISTS = Object.freeze({
  left_out: ['id'],
  left_out_refs: ['ref'],
  left_out_copies: ['id'],
  left_out_fields: ['id'],
  left_out_kept: ['key', 'is_its_own'],
});
/** The lists of the last calls, for each open vault. Making them reads every frozen copy, so a call takes them from here. */
const madeFor = new WeakMap();
/** Another one as soon as anything in the vault is saved, by this connection of the app or by any other program. */
const stampOf = ({ db }) =>
  `${db.pragma('data_version', { simple: true })}/${db.prepare('SELECT total_changes()').pluck().get()}`;

/**
 * Makes the lists, or takes those of a call before when nothing was saved since. `before` is from before this connection
 * looked at the vault, and the lists are only taken when it is still the same now, so no save slips in between.
 */
function listLeftOut(db, types, from = null, before = null) {
  for (const [name, [key, ...more]] of Object.entries(LISTS)) {
    const columns = [`${key} TEXT PRIMARY KEY`, ...more.map((one) => `${one} INTEGER`)];
    db.exec(`CREATE TEMP TABLE ${name} (${columns.join(', ')}) WITHOUT ROWID`);
  }
  if (!from) return makeLists(db, types);
  if (!madeFor.has(from)) madeFor.set(from, new Map());
  const made = madeFor.get(from);
  const known = made.get(types.join());
  if (known?.stamp === before && stampOf(from) === before) {
    for (const [name, rows] of Object.entries(known.lists)) {
      const cells = LISTS[name].map((_, i) => `json_extract(value, '$[${i}]')`);
      db.prepare(`INSERT INTO temp.${name} SELECT ${cells.join(', ')} FROM json_each(?)`).run(rows);
    }
    return;
  }
  makeLists(db, types);
  const read = (name) => [name, JSON.stringify(db.prepare(`SELECT * FROM temp.${name}`).raw().all())];
  made.set(types.join(), { stamp: before, lists: Object.fromEntries(Object.keys(LISTS).map(read)) });
}

/** Lists what is left out: the records, the frozen copies that hold one, and the fields that only they have. */
function makeLists(db, types) {
  db.exec(`INSERT INTO temp.left_out SELECT id FROM main.nodes n WHERE ${isOfType('n', types)}`);
  addWhatBelongs(db, types);
  listKept(db, types);
  db.exec(
    `INSERT INTO temp.left_out_copies SELECT id FROM main.snapshots WHERE ${holdsOne('payload_json')} OR ${hasTotal('payload_json')}`,
  );
  if (hasTable(db, 'baselines')) {
    db.exec(`INSERT OR IGNORE INTO temp.left_out_copies SELECT id FROM main.baselines
      WHERE ${holdsOne('node_json')} OR ${holdsOne('items_json')} OR ${hasTotal('node_json')}`);
  }
  if (!hasTable(db, 'fields')) return;
  const has = (rows) => `EXISTS (SELECT 1 FROM main.nodes n, json_each(n.properties_json) p
    WHERE n.id ${rows} (${OUT}) AND p.key = f.storage_key)`;
  db.exec(
    `INSERT INTO temp.left_out_fields SELECT f.id FROM main.fields f WHERE ${has('IN')} AND NOT ${has('NOT IN')}`,
  );
}

const typesFor = (jobs) => {
  const types = jobs.flatMap((job) => TYPES[job] ?? []);
  if (types.length === 0) throw new Refusal('forbidden', 'That kind of work can not be left out.');
  return types;
};

/** For reading. The connection stays at one moment, so nothing that is added now can slip in. */
export function hideBehindViews(db, jobs, { from = null, isWindow = false } = {}) {
  const before = from && stampOf(from);
  // The lists are in memory and not in the database, which this connection can't write to.
  db.exec('BEGIN');
  // The moment starts with the first look.
  db.prepare('SELECT 1 FROM main.vault_meta LIMIT 1').get();
  listLeftOut(db, typesFor(jobs), from, before);
  const tables = db.prepare("SELECT name FROM main.sqlite_master WHERE type = 'table'").pluck().all();
  for (const name of tables) {
    if (isOfTheIndex(name)) continue;
    // Each table of data is named after the note that it belongs to, and is found through `datasets`.
    const isData = name.startsWith('ds_');
    const known = Object.hasOwn(ROWS, name) ? ROWS[name] : '0';
    const rows = isData
      ? `EXISTS (SELECT 1 FROM temp.datasets d WHERE d.table_name = '${name}')`
      : isWindow && name === 'data_pastes'
        ? '1'
        : known;
    db.exec(`CREATE TEMP VIEW "${name}" AS SELECT rowid AS rowid, * FROM main."${name}" WHERE ${rows}`);
  }
  workOutTotals(db);
}

/**
 * A note can hold a total of what is inside it. The answer that is kept there counts what is left out, so those notes get
 * their answers worked out again. The search index still has the old one, so a search doesn't find those that have, or had,
 * something in them that is left out. A total that is only old is no reason to hide a note from a search.
 */
function workOutTotals(db) {
  if (!db.prepare(`SELECT 1 FROM main.nodes WHERE ${hasTotal('properties_json')} LIMIT 1`).get()) return;
  const notes = newAnswers(db, null);
  if (notes.length === 0) return;
  db.exec(`CREATE TEMP TABLE left_out_totals (id TEXT PRIMARY KEY, properties_json TEXT, content_json TEXT) WITHOUT ROWID;
    CREATE TEMP TABLE left_out_around (id TEXT PRIMARY KEY) WITHOUT ROWID;
    INSERT INTO temp.left_out_around WITH RECURSIVE around(id) AS (${OUT}
      UNION SELECT p.parent_id FROM main.placements p JOIN around a ON p.child_id = a.id) SELECT id FROM around;
    DROP VIEW temp.nodes`);
  const add = db.prepare('INSERT INTO temp.left_out_totals VALUES (?, ?, ?)');
  for (const { node, props, content } of notes) {
    add.run(node.id, JSON.stringify(props), content ? JSON.stringify(content) : node.content_json);
  }
  const columns = db.prepare("SELECT name FROM pragma_table_info('nodes', 'main')").pluck().all();
  const own = (name) =>
    ['properties_json', 'content_json'].includes(name) ? `COALESCE(t.${name}, n.${name}) AS ${name}` : `n.${name}`;
  db.exec(`CREATE TEMP VIEW nodes AS SELECT IIF(t.id IN (SELECT id FROM temp.left_out_around), NULL, n.rowid) AS rowid, ${columns.map(own).join(', ')}
    FROM main.nodes n LEFT JOIN temp.left_out_totals t ON t.id = n.id WHERE ${isIn('n.id')}`);
}

export const NOT_THERE = 'There is nothing here that you can change.';

/** For changes, which need the tables themselves. What is left out can't be changed, added, or tied to anything. */
export function guardChanges(db, jobs, from = null) {
  const types = typesFor(jobs);
  listLeftOut(db, types, from, from && stampOf(from));
  const hasTablesOut = jobs.includes(DATA_TABLES);
  const isTable = isOfType('n', TYPES[DATA_TABLES]);
  const table = db.prepare(`SELECT 1 FROM main.nodes n WHERE id = ? AND ${isTable}`);
  guardTables(db, (id) => hasTablesOut && Boolean(table.get(id)));
  db.function('refuse_left_out', () => {
    throw new Refusal('not_found', NOT_THERE);
  });
  const isOut = (...columns) => columns.map((column) => `${column} IN (${OUT})`).join(' OR ');
  const refuse = (name, when, table, test) =>
    db.exec(`CREATE TEMP TRIGGER "left_out_${table}_${name}" BEFORE ${when} ON main."${table}"
      WHEN ${test} BEGIN SELECT refuse_left_out(); END`);
  refuse('add', 'INSERT', 'nodes', isOfType('NEW', types));
  refuse('change', 'UPDATE', 'nodes', `${isOut('OLD.id')} OR ${isOfType('NEW', types)}`);
  refuse('remove', 'DELETE', 'nodes', isOut('OLD.id'));
  // A comment or a link that is a record says in its words what it is on.
  const isOnOne = `LOWER(NEW.kind) IN (${quoted(ABOUT_ANOTHER.filter((kind) => kind !== 'journal'))})
    AND EXISTS (SELECT 1 FROM json_each(NEW.content_json) j WHERE j.key IN (${quoted(SAYS_WHAT_IT_IS_ON)})
      AND j.atom IN (SELECT ref FROM temp.left_out_refs))`;
  refuse('tie', 'INSERT', 'nodes', isOnOne);
  refuse('tie_later', 'UPDATE OF kind, content_json', 'nodes', isOnOne);
  if (hasTable(db, 'fields')) {
    const isOwnField = 'OLD.id IN (SELECT id FROM temp.left_out_fields)';
    refuse('change', 'UPDATE', 'fields', isOwnField);
    refuse('remove', 'DELETE', 'fields', isOwnField);
  }
  // Old ones are cleared away whenever a new one is kept, and that goes on.
  const isKept = 'OLD.key IN (SELECT key FROM temp.left_out_kept WHERE is_its_own = 1)';
  const isOld = `COALESCE(json_extract(OLD.value, '$.at'), json_extract(OLD.value, '$.due')) < (unixepoch() - ${KEPT_DAYS} * 86400) * 1000`;
  refuse('change', 'UPDATE', 'vault_meta', isKept);
  refuse('remove', 'DELETE', 'vault_meta', `${isKept} AND NOT ${isOld}`);
  const owners = {
    edges: ['from_id', 'to_id'],
    placements: ['parent_id', 'child_id'],
    node_tags: ['node_id'],
    node_goals: ['node_id'],
    node_blobs: ['node_id'],
    datasets: ['dataset_id'],
    data_changes: ['dataset_id'],
    spans: ['node_id'],
    ink_strokes: ['ink_node_id'],
    timeline_tracks: ['container_id', 'audio_node_id'],
    timeline_cues: ['target_node_id'],
    view_overrides: ['target_container_id'],
    baselines: ['node_id'],
  };
  for (const [table, columns] of Object.entries(owners)) {
    if (!hasTable(db, table)) continue;
    const [was, is] = ['OLD', 'NEW'].map((row) => {
      const ends = columns.map((column) => `${row}.${column}`);
      if (!hasTablesOut || !['edges', 'placements'].includes(table)) return `(${isOut(...ends)})`;
      const onTable = `EXISTS (SELECT 1 FROM main.nodes n WHERE n.id IN (${ends.join(', ')}) AND ${isTable})`;
      return `((${isOut(...ends)}) AND NOT (is_letting_go() AND ${onTable}))`;
    });
    refuse('add', 'INSERT', table, is);
    refuse('remove', 'DELETE', table, was);
    // Something beside it in a list may move, and then its own place in the list gets another number.
    const what = table === 'placements' ? 'UPDATE OF parent_id, child_id, deleted_at' : 'UPDATE';
    refuse('change', what, table, `${was} OR ${is}`);
  }
}

/**
 * The ids and names by which a record that is left out could be told. Another record can have the same id in its own list,
 * and then it isn't clear which one is meant. What hangs on either is left out, but the other one can be changed. The id of
 * a row is only its own, so with `isByRow` it always counts.
 */
export const readRefs = (db, { isByRow }) =>
  new Set(
    db
      .prepare(
        `SELECT ref FROM temp.left_out_refs WHERE ref NOT IN (SELECT id FROM main.nodes WHERE id NOT IN (${OUT})
           UNION SELECT json_extract(properties_json, '$._legacy_id') FROM main.nodes
             WHERE id NOT IN (${OUT}) AND json_extract(properties_json, '$._legacy_id') IS NOT NULL)
         ${isByRow ? `UNION ${OUT}` : ''}`,
      )
      .pluck()
      .all(),
  );
/** The titles of what is left out. `isTable` is for one that only data tables have. */
export const readTitles = (db) =>
  db
    .prepare(
      `SELECT title, MIN(LOWER(kind) = 'dataset') AS isTable FROM main.nodes
       WHERE id IN (${OUT}) AND title <> '' GROUP BY title`,
    )
    .all();

/** Whether a text is in a record that this connection can see. */
export const isTextOf = (db, text) =>
  Boolean(
    db
      .prepare(
        `SELECT 1 FROM nodes WHERE instr(title, @text) OR instr(content_json, @inJson) OR instr(properties_json, @inJson) LIMIT 1`,
      )
      .get({ text, inJson: JSON.stringify(text).slice(1, -1) }),
  );
