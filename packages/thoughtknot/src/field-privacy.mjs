// Keeps the values of deleted fields out of every answer to an AI tool (#3346). They have left the notes by then, and
// only the change log and frozen copies still hold them, until the bin is emptied. Those go out as data, never in words.
import { FORMULAS } from '../web/field-cells.js';
import { APP_KINDS } from '../web/field-values.js';
import { isPlainObject } from './schema.mjs';

/** A format from before fields has no list of them. */
const hasFields = (db) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'fields'").get());

/** The deleted fields, each with the entry of the change log that deleted it. What was written later is not about them. */
export const deletedFields = (db) =>
  hasFields(db)
    ? db
        .prepare(
          `SELECT f.*, COALESCE((SELECT MAX(rev_id) FROM revisions WHERE table_name = 'fields' AND record_id = f.id), 0)
             AS last FROM fields f WHERE deleted_at IS NOT NULL ORDER BY id`,
        )
        .all()
    : [];

/**
 * Each key that stopped being its field's, and the entry of the change log that ended it, which is when the field
 * was deleted. It can have come back under another key since. An entry before that says what the field had, and one after it is about another field.
 */
export function endedKeys(db) {
  if (!hasFields(db)) return [];
  const moved = db.prepare(`SELECT r.record_id AS id, (SELECT MAX(p.rev_id) FROM revisions p
      WHERE p.table_name = 'fields' AND p.record_id = r.record_id AND p.rev_id < r.rev_id) AS until, json_extract(d.value, '$.before') AS key
    FROM revisions r, json_each(r.diff_json) d
    WHERE r.table_name = 'fields' AND r.op = 'update' AND json_extract(d.value, '$.path') = '/storage_key'`);
  const gone = deletedFields(db).map((f) => ({ id: f.id, until: f.last, key: f.storage_key }));
  return [...gone, ...moved.all()];
}

/** What an entry of the change log did to a note, without the fields that it no longer is about. */
export function withoutEnded(db, { table_name: table, rev_id: rev }, diff) {
  if (table !== 'nodes') return diff;
  const keys = endedKeys(db).filter((k) => k.until > rev);
  return keys.length === 0 ? diff : hideKeys(diff, new Set(keys.map((k) => k.key)));
}

const without = (props, keys) => {
  const left = Object.fromEntries(Object.entries(props).filter(([k]) => !keys.has(k)));
  // A formula is kept with its answer, which is the value of the field.
  if (!isPlainObject(left[FORMULAS])) return left;
  const formulas = Object.fromEntries(Object.entries(left[FORMULAS]).filter(([k]) => !keys.has(k)));
  const { [FORMULAS]: _was, ...rest } = left;
  return Object.keys(formulas).length > 0 ? { ...rest, [FORMULAS]: formulas } : rest;
};

/** Runs over a value that can also be the text of one. Text that is not JSON is left alone. */
export function inside(value, fn) {
  if (typeof value !== 'string') return fn(value);
  if (!/^\s*[[{]/.test(value)) return value;
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch {
    return value;
  }
  const next = fn(parsed);
  return JSON.stringify(next) === JSON.stringify(parsed) ? value : JSON.stringify(next);
}

const isProps = (key) => key === 'properties' || key === 'properties_json';

export function hideKeys(value, keys) {
  const walk = (one) => {
    if (Array.isArray(one)) return one.map((each) => inside(each, walk));
    if (!isPlainObject(one)) return one;
    // An entry of the change log says which column it is about, and holds the whole column twice.
    const isDiff = one.path === '/properties_json';
    return Object.fromEntries(
      Object.entries(one).map(([key, each]) => {
        const isOurs = isProps(key) || (isDiff && (key === 'before' || key === 'after'));
        return [key, inside(each, (v) => walk(isOurs && isPlainObject(v) ? without(v, keys) : v))];
      }),
    );
  };
  return inside(value, walk);
}

/** One note as it was kept, without these keys. The app's own records keep theirs. */
export const hideInNote = (note, keys) => inside(note, (n) => (APP_KINDS.includes(n?.kind) ? n : hideKeys(n, keys)));

/** A frozen copy, without these keys on its notes. The app's own records in it keep theirs, as they do outside it. */
export const hideInCopy = (payload, keys, ids = keys) =>
  inside(payload, (copy) => {
    if (!isPlainObject(copy) || !Array.isArray(copy.nodes)) return copy;
    const next = { ...copy, nodes: copy.nodes.map((n) => hideInNote(n, keys)) };
    // The answers of formulas that count for every note are kept beside the notes, by the id of their field.
    if (isPlainObject(copy.answers)) {
      const left = (own) => Object.fromEntries(Object.entries(own).filter(([id]) => !ids.has(id)));
      next.answers = Object.fromEntries(Object.entries(copy.answers).map(([note, own]) => [note, left(own)]));
    }
    return next;
  });

/**
 * An answer to an AI tool, without the values of deleted fields. Only the change log and frozen copies can hold them,
 * and only from before the field was deleted. A note itself is never touched, because a value that is on it was given
 * since, and a tool that was not shown it would remove it with its next save.
 */
export function hideDeletedFields(db, answer) {
  if (!db || !answer?.result) return answer;
  const deleted = new Set(deletedFields(db).map((f) => f.id));
  if (deleted.size === 0) return answer;
  const gone = endedKeys(db).filter((k) => deleted.has(k.id));
  const endedAt = (rev, part) => new Set(gone.filter((k) => k.until > rev).map((k) => k[part]));
  const keysAt = (rev) => endedAt(rev, 'key');
  const walk = (one) => {
    if (Array.isArray(one)) return one.map((each) => inside(each, walk));
    if (!isPlainObject(one)) return one;
    if (Number.isInteger(one.as_at_rev_id)) {
      const [keys, ids] = ['key', 'id'].map((part) => endedAt(one.as_at_rev_id, part));
      const hide = (part) => (part in one ? { [part]: hideInCopy(one[part], keys, ids) } : {});
      return { ...one, ...hide('payload_json'), ...hide('payload') };
    }
    if (Number.isInteger(one.rev_id) && one.table_name === 'nodes') return hideKeys(one, keysAt(one.rev_id));
    return Object.fromEntries(Object.entries(one).map(([key, each]) => [key, inside(each, walk)]));
  };
  return { ...answer, result: walk(answer.result) };
}
