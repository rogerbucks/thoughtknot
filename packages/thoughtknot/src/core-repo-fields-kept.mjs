// Where the values of a deleted field are until the bin is emptied (#3346). They leave the notes, so no search, list or
// AI answer can show them and no later save can lose them, and wait on the field's own row. Putting the field back puts
// them back. The user took them away, so this is not a change to what was checked, and a note keeps its check.
import { hideKeys } from './field-privacy.mjs';
import { CannotUndo } from './core-repo-undo-merge.mjs';
import { applyOfficialDemotion } from './checked-records.mjs';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { isPlainObject } from './schema.mjs';

/** Records of the app's own. What they hold is not a field of the user. */
const APP_KINDS = ['ink', 'altitude_band', 'grouping', 'watchers', 'proposals'];
const only = (kinds) => `n.role <> 'lens' AND n.kind NOT IN (${kinds.map((k) => `'${k}'`).join(', ')})
  AND json_type(n.properties_json) = 'object'`;
/** The notes whose keys are fields. */
export const HAS_FIELDS = only([...APP_KINDS, 'journal']);
/** The app's notes about earlier versions hold whole records, so a deleted field has to leave those too. */
const HOLDS_VALUES = only(APP_KINDS);

/** Every place in a record that holds this key as a property, as the way to it. */
function placesIn(value, key, at = []) {
  if (Array.isArray(value)) return value.flatMap((one, i) => placesIn(one, key, [...at, i]));
  if (!isPlainObject(value)) return [];
  const here = at.at(-1) === 'properties' && Object.hasOwn(value, key) ? [at] : [];
  return [...here, ...Object.entries(value).flatMap(([name, one]) => placesIn(one, key, [...at, name]))];
}
const follow = (value, at) => at.reduce((one, step) => one?.[step], value);

/** Writes a note without an entry in the log. A new version stops a screen with the old copy from writing over it. */
function save(db, node, { props, content, trust = null }) {
  if (content && Number.isInteger(content.rev)) content.rev += 1;
  const next = {
    properties_json: canonicalJson(props),
    content_json: content ? canonicalJson(content) : node.content_json,
    ...trust,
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
    const isOn = Object.hasOwn(props, key) && node.kind !== 'journal';
    if (!isOn && places.length === 0) continue;
    const one = { id: node.id, copies: places.map((at) => ({ at, value: follow(content, at)[key] })) };
    if (isOn) one.value = props[key];
    if (isOn) delete props[key];
    for (const at of places) delete follow(content, at)[key];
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
  for (const { id, value, copies } of JSON.parse(kept)) {
    const node = read.get(id);
    if (!node) continue;
    const props = JSON.parse(node.properties_json);
    if (Object.hasOwn(props, key)) continue;
    if (value !== undefined) props[key] = value;
    const content = JSON.parse(node.content_json);
    const back = copies.filter(({ at }) => isPlainObject(follow(content, at)));
    for (const { at, value: copy } of back) follow(content, at)[key] ??= copy;
    // The user checked it without this value on it.
    const updates = { properties_json: canonicalJson(props), content_json: canonicalJson(content) };
    const isNews = node.trust_status === 'official' && node.verified_at > field.deleted_at;
    if (isNews) applyOfficialDemotion(node, updates);
    const { trust_status, verified_at } = updates;
    save(db, node, {
      props: JSON.parse(updates.properties_json),
      content: isNews || back.length > 0 ? JSON.parse(updates.content_json) : null,
      trust: isNews ? { trust_status, verified_at } : null,
    });
  }
  db.prepare("UPDATE fields SET kept_json = '[]' WHERE id = ?").run(field.id);
}

/** Called for every row that Undo hides or shows. */
export function moveWithField(db, table, row, patch) {
  if (table !== 'fields' || patch.deleted_at === undefined) return;
  if (patch.deleted_at) takeValuesAway(db, row);
  else putValuesBack(db, row);
}

/** Undoing that a field was made would take away what was filled in since, and only deleting it may do that. */
export function needUnused(db, table, row) {
  if (table !== 'fields') return;
  const used = db.prepare(
    `SELECT COUNT(*) AS n FROM nodes n WHERE ${HAS_FIELDS} AND EXISTS
       (SELECT 1 FROM json_each(n.properties_json) j WHERE j.key = ?)`,
  );
  if (used.get(row.storage_key).n > 0) throw new CannotUndo(`"${row.name}" has values on notes now.`);
}

/** Removes the fields that were in the bin at `asAt` for good, with their values and what the change log says of them. */
export function removeDeletedFields(db, asAt, log) {
  const gone = db
    .prepare(
      `SELECT f.*, (SELECT MAX(rev_id) FROM revisions WHERE table_name = 'fields' AND record_id = f.id) AS last
       FROM fields f WHERE deleted_at IS NOT NULL`,
    )
    .all()
    .filter((row) => (row.last ?? 0) <= asAt);
  for (const row of gone) {
    const keys = new Set([row.storage_key]);
    // Later entries are about values that were given under this key after the field was deleted.
    const entries = db.prepare("SELECT rev_id, diff_json FROM revisions WHERE table_name = 'nodes' AND rev_id < ?");
    const write = db.prepare('UPDATE revisions SET diff_json = ? WHERE rev_id = ?');
    for (const { rev_id: id, diff_json: diff } of entries.all(row.last ?? 0)) {
      const next = hideKeys(diff, keys);
      if (next !== diff) write.run(next, id);
    }
    for (const { id, payload_json: payload } of db.prepare('SELECT id, payload_json FROM snapshots').all()) {
      const next = hideKeys(payload, keys);
      if (next === payload) continue;
      const hash = sha256Canonical(JSON.parse(next));
      db.prepare('UPDATE snapshots SET payload_json = ?, basis_hash = ? WHERE id = ?').run(next, hash, id);
    }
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
