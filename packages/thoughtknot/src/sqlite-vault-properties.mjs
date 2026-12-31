// Decides which stored properties survive when a whole record is saved over an older copy of itself.
import { isPlainObject } from './schema.mjs';

/** A live list's own properties, which its record shows. The rest hold where it came from and what it lists. */
export const listProperties = (stored) =>
  Object.fromEntries(Object.entries(stored).filter(([k]) => !k.startsWith('_')));

/**
 * The caller's `properties` replace the ones it was shown. Anything stored beside them that a record never showed, such
 * as a setting from a newer app, is kept, because the caller could not have known it was there to remove.
 */
function mergeStoredProperties(stored, storedContent, checked, role) {
  if (!isPlainObject(checked.properties)) return stored;
  const content = isPlainObject(storedContent.properties) ? storedContent.properties : {};
  const shown = role === 'lens' ? listProperties(stored) : content;
  const unseen = Object.fromEntries(Object.entries(stored).filter(([k]) => !Object.hasOwn(shown, k)));
  // Containers made by an assistant keep a second copy of their tags here. The record's own tags are the ones shown.
  if (Object.hasOwn(unseen, 'tags') && Array.isArray(checked.tags)) unseen.tags = checked.tags;
  // A live list's own record is written separately, so a caller can't send another one.
  const { _lens_meta: _drop, ...given } = checked.properties;
  return { ...unseen, ...given };
}

const read = (raw) => {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
};

export const keptProperties = (row, checked, role) =>
  mergeStoredProperties(read(row.properties_json), read(row.content_json), checked, role);

/** The screens and the tag filter read a note's tags here. The user's own new note brings them in its record (#3518). */
export const newProperties = (checked, role, source) => ({
  ...(source === 'mcp_app' && Array.isArray(checked.tags) ? { tags: checked.tags } : {}),
  ...mergeStoredProperties({}, {}, checked, role),
});

/** The newer screens rename only the row. A record that still gave the old name would bring that back when it is saved. */
export function nameFromRow(record, row) {
  const said = record.name || record.title || record.label || record.id;
  if (!row.title || said === row.title) return record;
  const old = ['name', 'title', 'label'].filter((key) => record[key] && record[key] === said);
  for (const key of old.length > 0 ? old : ['name']) record[key] = row.title;
  return record;
}
