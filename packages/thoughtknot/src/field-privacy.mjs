// Keeps the values of deleted fields out of every answer to an AI tool (#3346). They have left the notes by then, and
// only the change log and frozen copies still hold them, until the bin is emptied. Those go out as data, never in words.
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

const without = (props, keys) => Object.fromEntries(Object.entries(props).filter(([k]) => !keys.has(k)));

/** Runs over a value that can also be the text of one. Text that is not JSON is left alone. */
function inside(value, fn) {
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

/** A frozen copy, without these keys on its notes. The app's own records in it keep theirs, as they do outside it. */
export const hideInCopy = (payload, keys) =>
  inside(payload, (copy) =>
    isPlainObject(copy) && Array.isArray(copy.nodes)
      ? { ...copy, nodes: copy.nodes.map((n) => (APP_KINDS.includes(n?.kind) ? n : hideKeys(n, keys))) }
      : copy,
  );

/**
 * An answer to an AI tool, without the values of deleted fields. Only the change log and frozen copies can hold them,
 * and only from before the field was deleted. A note itself is never touched, because a value that is on it was given
 * since, and a tool that was not shown it would remove it with its next save.
 */
export function hideDeletedFields(db, answer) {
  if (!db || !answer?.result) return answer;
  const gone = deletedFields(db);
  if (gone.length === 0) return answer;
  const keysAt = (rev) => new Set(gone.filter((f) => f.last > rev).map((f) => f.storage_key));
  const walk = (one) => {
    if (Array.isArray(one)) return one.map((each) => inside(each, walk));
    if (!isPlainObject(one)) return one;
    if (Number.isInteger(one.as_at_rev_id)) {
      const keys = keysAt(one.as_at_rev_id);
      const hide = (part) => (part in one ? { [part]: hideInCopy(one[part], keys) } : {});
      return { ...one, ...hide('payload_json'), ...hide('payload') };
    }
    if (Number.isInteger(one.rev_id) && one.table_name === 'nodes') return hideKeys(one, keysAt(one.rev_id));
    return Object.fromEntries(Object.entries(one).map(([key, each]) => [key, inside(each, walk)]));
  };
  return { ...answer, result: walk(answer.result) };
}
