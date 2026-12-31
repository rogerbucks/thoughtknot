// Keeps the values of deleted fields out of every answer to an AI tool (#3346). They are still on the notes, so that a
// deletion can be undone, until the bin is emptied. This looks at whole answers on their way out, so no tool can miss it.
import { isPlainObject } from './schema.mjs';
import { sanitizeFtsQuery } from './vault-fts.mjs';

/** A format from before fields has no list of them. */
const hasFields = (db) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'fields'").get());

export const deletedKeys = (db) =>
  hasFields(db)
    ? db.prepare('SELECT storage_key FROM fields WHERE deleted_at IS NOT NULL ORDER BY storage_key').pluck().all()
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

/** An answer to an AI tool, without the values of deleted fields. */
export function hideDeletedFields(db, answer) {
  if (!db || !answer?.result) return answer;
  const keys = new Set(deletedKeys(db));
  return keys.size === 0 ? answer : { ...answer, result: hideKeys(answer.result, keys) };
}

/** The words to look for. While a deleted field waits in the bin, fields are left out of what is searched. */
export function wordsToFind(db, raw) {
  const query = sanitizeFtsQuery(raw);
  return query && deletedKeys(db).length > 0 ? `{title content_json topic} : (${query})` : query;
}
