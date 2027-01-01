// Where the values of a deleted field are until the bin is emptied (#3346). They leave the notes, so no search, list or
// AI answer can show them and no later save can lose them, and wait on the field's own row. Putting the field back puts
// them back. The user took them away, so this is not a change to what was checked, and a note keeps its check.
import { FORMULAS } from '../web/field-cells.js';
import { APP_KINDS } from '../web/field-values.js';
import { deletedFields, endedKeys, hideInCopy, hideInNote, hideKeys } from './field-privacy.mjs';
import { dropRules } from './core-repo-view-rules.mjs';
import { CannotUndo } from './core-repo-undo-ink.mjs';
import { applyOfficialDemotion } from './checked-records.mjs';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { isPlainObject } from './schema.mjs';

const list = (kinds) => kinds.map((k) => `'${k}'`).join(', ');
const only = (kinds) => `n.role <> 'lens' AND n.kind NOT IN (${list(kinds)})
  AND json_type(n.properties_json) = 'object'`;
/** The notes whose keys are fields. */
export const HAS_FIELDS = only([...APP_KINDS, 'journal']);
/** The app's notes about earlier versions hold whole records, so a deleted field has to leave those too. */
export const HOLDS_VALUES = only(APP_KINDS);

const formulaIn = (props, key) =>
  isPlainObject(props[FORMULAS]) && Object.hasOwn(props[FORMULAS], key) ? props[FORMULAS][key] : undefined;
const holds = (props, key) => Object.hasOwn(props, key) || formulaIn(props, key) !== undefined;

/** Takes a key off, with the formula that is kept for it, and returns both. */
function takeKey(props, key) {
  const [value, formula] = [props[key], formulaIn(props, key)];
  delete props[key];
  if (formula !== undefined) {
    delete props[FORMULAS][key];
    if (Object.keys(props[FORMULAS]).length === 0) delete props[FORMULAS];
  }
  return { ...(value === undefined ? {} : { value }), ...(formula === undefined ? {} : { formula }) };
}

function putKey(props, key, { value, formula }) {
  if (value !== undefined) props[key] ??= value;
  if (formula !== undefined) props[FORMULAS] = { ...props[FORMULAS], [key]: formula };
}

/** What props hold under a key, with its formula. */
export const cellUnder = (props, key) => takeKey(structuredClone(props), key);

/**
 * Notes in the Bin have no entry in the log for a merge, because their last entry is what brings them back. So the field
 * that went keeps what they had. A value that was given since stays.
 */
export function keepMerge(db, id, notes) {
  const kept = JSON.parse(db.prepare('SELECT kept_json FROM fields WHERE id = ?').pluck().get(id));
  for (const [node, back] of notes) {
    let one = kept.find((each) => each.id === node);
    if (!one) kept.push((one = { id: node, copies: [] }));
    one.back = { ...back, rev: db.prepare('SELECT rev FROM nodes WHERE id = ?').pluck().get(node) };
  }
  db.prepare('UPDATE fields SET kept_json = ? WHERE id = ?').run(canonicalJson(kept), id);
}

/** Takes one note back to before a merge. */
function takeApart(props, { key, had, got, texts }) {
  if (got && canonicalJson(cellUnder(props, key)) === canonicalJson(got)) {
    takeKey(props, key);
    putKey(props, key, had);
  }
  // One that was changed since stays as it is.
  for (const [name, { was, now }] of Object.entries(texts)) {
    const one = props[FORMULAS]?.[name];
    if (one?.text === now) one.text = was;
  }
}

/** Every place in a record that holds this key as a property, as the way to it. */
function placesIn(value, key, at = []) {
  if (Array.isArray(value)) return value.flatMap((one, i) => placesIn(one, key, [...at, i]));
  if (!isPlainObject(value)) return [];
  const here = at.at(-1) === 'properties' && holds(value, key) ? [at] : [];
  return [...here, ...Object.entries(value).flatMap(([name, one]) => placesIn(one, key, [...at, name]))];
}
const follow = (value, at) => at.reduce((one, step) => one?.[step], value);

/** Writes a note without an entry in the log. A new version stops a screen with the old copy from writing over it. */
export function save(db, node, { props, content, trust = null }) {
  if (content && Number.isInteger(content.rev)) content.rev += 1;
  const next = {
    properties_json: canonicalJson(props),
    content_json: content ? canonicalJson(content) : node.content_json,
    ...trust,
    updated_by_kind: 'human',
  };
  const cols = Object.keys(next);
  db.prepare(`UPDATE nodes SET ${cols.map((c) => `${c} = @${c}`).join(', ')}, rev = rev + 1 WHERE id = @id`).run({
    ...next,
    id: node.id,
  });
}

/** Moves the values of a field from every note, also one in the bin, to the field's row. */
export function takeValuesAway(db, field) {
  const key = field.storage_key;
  // A key with a quote in it is written with another sign before that, so then every note is looked at.
  const looks = /["\\]/.test(key) ? '' : 'AND (instr(n.properties_json, @key) > 0 OR instr(n.content_json, @key) > 0)';
  const nodes = db.prepare(`SELECT n.* FROM nodes n WHERE ${HOLDS_VALUES} ${looks}`).all(looks ? { key } : {});
  const kept = [];
  for (const node of nodes) {
    const props = JSON.parse(node.properties_json);
    const content = JSON.parse(node.content_json);
    const places = placesIn(content, key);
    const isOn = holds(props, key) && node.kind !== 'journal';
    if (!isOn && places.length === 0) continue;
    const one = { id: node.id, copies: places.map((at) => ({ at, ...takeKey(follow(content, at), key) })) };
    if (isOn) Object.assign(one, takeKey(props, key));
    save(db, node, { props, content: places.length > 0 ? content : null });
    kept.push(one);
  }
  db.prepare('UPDATE fields SET kept_json = ? WHERE id = ?').run(canonicalJson(kept), field.id);
}

/** Puts them back. `field` is its row from before that. A note that was given another value under this key since keeps that one. */
export function putValuesBack(db, field) {
  const key = field.storage_key;
  const read = db.prepare('SELECT * FROM nodes WHERE id = ?');
  const kept = db.prepare('SELECT kept_json FROM fields WHERE id = ?').pluck().get(field.id);
  for (const { id, copies, back: merge = null, ...own } of JSON.parse(kept)) {
    const node = read.get(id);
    if (!node) continue;
    const props = JSON.parse(node.properties_json);
    if (holds(props, key)) continue;
    putKey(props, key, own);
    if (merge) takeApart(props, merge);
    const content = JSON.parse(node.content_json);
    const back = copies.filter(({ at }) => isPlainObject(follow(content, at)));
    for (const { at, ...copy } of back) putKey(follow(content, at), key, copy);
    if (merge && isPlainObject(content.properties)) takeApart(content.properties, merge);
    // With nothing changed since, it is again what was checked.
    const check = merge?.check && merge.rev === node.rev ? merge.check : null;
    if (check) Object.assign(content, check.content);
    // The user checked it without this value on it.
    const updates = { properties_json: canonicalJson(props), content_json: canonicalJson(content) };
    const isNews = node.trust_status === 'official' && node.verified_at > field.deleted_at;
    if (isNews) applyOfficialDemotion(node, updates);
    const { trust_status, verified_at } = updates;
    save(db, node, {
      props: JSON.parse(updates.properties_json),
      content: isNews || back.length > 0 || merge ? JSON.parse(updates.content_json) : null,
      trust: isNews ? { trust_status, verified_at } : (check?.trust ?? null),
    });
  }
  db.prepare("UPDATE fields SET kept_json = '[]' WHERE id = ?").run(field.id);
}

/** Called for every row that Undo hides or shows. */
export function moveWithField(db, table, row, patch) {
  if (table !== 'fields' || patch.deleted_at === undefined) return;
  if (patch.deleted_at) takeValuesAway(db, row);
  else putValuesBack(db, { ...row, storage_key: patch.storage_key ?? row.storage_key });
}

const liveWith = (db, column, value, id) => {
  const found = db
    .prepare(`SELECT * FROM fields WHERE ${column} = ? COLLATE NOCASE AND deleted_at IS NULL AND id <> ?`)
    .all(value, id);
  return found.length > 0 ? found : null;
};

/** The field that this one was merged into can have the same name in other letters, as it had before. */
const areTwins = (row, other) => row.name !== other.name && JSON.parse(row.settings_json).merged_into === other.id;

/**
 * What brings a deleted field back. Another field can have its name by now, and then it gets a number. When there are
 * newer values under its key, its own come back under another.
 */
export function comeBack(db, row) {
  let { name } = row;
  const isUsed = () => {
    const other = liveWith(db, 'name', name, row.id);
    return other && !(name === row.name && other.every((one) => areTwins(row, one)));
  };
  for (let n = 2; isUsed(); n += 1) name = `${row.name.slice(0, 74)} (${n})`;
  const isTaken =
    db.prepare('SELECT 1 FROM fields WHERE storage_key = ? AND deleted_at IS NULL').get(row.storage_key) ||
    // Its own values are off the notes, so one that is there was given since.
    db
      .prepare(
        `SELECT 1 FROM nodes n, json_each(n.properties_json) j
         WHERE ${HAS_FIELDS} AND j.key = ? AND j.type <> 'null' LIMIT 1`,
      )
      .get(row.storage_key);
  const { merged_into: merged, ...settings } = JSON.parse(row.settings_json);
  return {
    deleted_at: null,
    ...(merged ? { settings_json: canonicalJson(settings) } : {}),
    ...(name === row.name ? {} : { name }),
    ...(isTaken ? { storage_key: `${row.id}-${row.rev}` } : {}),
  };
}

/** An earlier name can belong to another field by now. */
export function needFreeName(db, table, row, patch) {
  if (table !== 'fields' || patch.name === undefined || !liveWith(db, 'name', patch.name, row.id)) return;
  throw new CannotUndo(`Another field is called "${patch.name}" now. Rename that one first.`);
}

/**
 * Undoing that a field was made would take away what was filled in since, and only deleting it may do that. `binned` are
 * the notes that go with it, such as the rows of a new table.
 */
export function needUnused(db, table, row, binned = new Set()) {
  if (table !== 'fields') return;
  const used = db.prepare(
    `SELECT n.id FROM nodes n WHERE ${HAS_FIELDS} AND EXISTS
       (SELECT 1 FROM json_each(n.properties_json) j WHERE j.key = ?)`,
  );
  if (
    used
      .pluck()
      .all(row.storage_key)
      .some((id) => !binned.has(id))
  )
    throw new CannotUndo(`"${row.name}" has values on notes now.`);
}

/** Removes the fields that were in the bin at `asAt` for good, with their values and what the change log says of them. */
export function removeDeletedFields(db, asAt, log) {
  const gone = deletedFields(db).filter((row) => row.last <= asAt);
  const ended = endedKeys(db);
  const was = (row) => ended.filter((k) => k.id === row.id).map((k) => ({ ...row, last: k.until, storage_key: k.key }));
  for (const row of gone.flatMap(was)) {
    const keys = new Set([row.storage_key]);
    // Later entries are about values that were given under this key after the field was deleted.
    const entries = db.prepare(
      `SELECT rev_id, diff_json FROM revisions r WHERE table_name = 'nodes' AND rev_id < ? AND NOT EXISTS
         (SELECT 1 FROM nodes n WHERE n.id = r.record_id AND n.kind IN (${list(APP_KINDS)}))`,
    );
    const write = db.prepare('UPDATE revisions SET diff_json = ? WHERE rev_id = ?');
    for (const { rev_id: id, diff_json: diff } of entries.all(row.last)) {
      const next = hideKeys(diff, keys);
      if (next !== diff) write.run(next, id);
    }
    // The other version of a value that two assistants gave names the field in where it is.
    db.prepare(
      `DELETE FROM revisions WHERE table_name = 'clashes' AND rev_id < @last AND EXISTS
         (SELECT 1 FROM json_tree(diff_json, '$.paths') t WHERE t.atom = @key)`,
    ).run({ last: row.last, key: row.storage_key });
    const copies = db.prepare('SELECT id, payload_json FROM snapshots WHERE COALESCE(as_at_rev_id, 0) < ?');
    for (const { id, payload_json: payload } of copies.all(row.last)) {
      const next = hideInCopy(payload, keys, new Set([row.id]));
      if (next === payload) continue;
      const hash = sha256Canonical(JSON.parse(next));
      db.prepare('UPDATE snapshots SET payload_json = ?, basis_hash = ? WHERE id = ?').run(next, hash, id);
    }
    const kept = db.prepare('SELECT id, node_json FROM baselines WHERE as_at_rev_id < ?');
    for (const { id, node_json: note } of kept.all(row.last)) {
      const next = hideInNote(note, keys);
      if (next !== note) db.prepare('UPDATE baselines SET node_json = ? WHERE id = ?').run(next, id);
    }
  }
  // What the user filters by can be a value of the field.
  if (gone.length > 0) dropRules(db, null, gone.map((row) => row.id)); // prettier-ignore
  for (const row of gone) {
    db.prepare("DELETE FROM revisions WHERE table_name = 'fields' AND record_id = ?").run(row.id);
    db.prepare('DELETE FROM fields WHERE id = ?').run(row.id);
    const diff = { purged: true };
    logRevision(db, { ...log, recordRev: row.rev + 1, tableName: 'fields', recordId: row.id, op: 'purge', diff });
  }
  // What another deleted field had on a note that is gone now goes with the note.
  const isThere = db.prepare('SELECT 1 FROM nodes WHERE id = ?');
  for (const { id, kept_json: raw } of db.prepare("SELECT id, kept_json FROM fields WHERE kept_json <> '[]'").all()) {
    const kept = JSON.parse(raw).filter((one) => isThere.get(one.id));
    db.prepare('UPDATE fields SET kept_json = ? WHERE id = ?').run(canonicalJson(kept), id);
  }
  return gone.length;
}
