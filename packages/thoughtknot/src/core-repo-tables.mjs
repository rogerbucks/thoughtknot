// A new table in one step (#3541): a note with the Table layout, its fields and its rows. Nothing new is stored. All of it
// is saved, or none, as one step of Undo. An assistant's table goes through the same rules as everything else it makes.
import { isKind, kindOf } from '../web/new-table-data.js';
import { isEmptyValue } from '../web/field-values.js';
import { setFieldValues } from './core-repo-field-values.mjs';
import { createField, fieldCtx, listFields } from './core-repo-fields.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { placeItem } from './core-repo-move.mjs';
import { NOTE_OPTIONS } from './core-repo-note-options.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

export const MOST_COLUMNS = 40;
export const MOST_ROWS = 500;
const MAX_TITLE = 300;
/** Whether an item is checked, which stands last in a table until the user takes it out. */
const CHECKED = 'checked';

function readTitle(raw, what) {
  const title = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!title || title.length > MAX_TITLE) {
    throw new Refusal('schema', `${what} needs a name of 1 to ${MAX_TITLE} characters.`);
  }
  return title;
}

function readColumns(raw) {
  if (!Array.isArray(raw) || raw.length > MOST_COLUMNS) {
    throw new Refusal('schema', `columns must be a list of ${MOST_COLUMNS} at most, without the name.`);
  }
  const columns = raw.map((one) => (typeof one === 'string' ? { name: one } : one));
  if (!columns.every((one) => isPlainObject(one) && typeof one.name === 'string' && one.name.trim())) {
    throw new Refusal('schema', 'Each column needs a name.');
  }
  if (new Set(columns.map(({ name }) => name.trim().toLowerCase())).size !== columns.length) {
    throw new Refusal('schema', 'Each column can be in a table once.');
  }
  return columns;
}

function readRows(raw, columns) {
  if (!Array.isArray(raw) || raw.length > MOST_ROWS || !raw.every(Array.isArray)) {
    throw new Refusal('schema', `rows must be a list of ${MOST_ROWS} at most, and each row a list of values.`);
  }
  const rows = raw.filter((row) => !row.every(isEmptyValue));
  const long = rows.find((row) => row.length > columns.length + 1);
  if (long)
    throw new Refusal('schema', `A row has ${long.length} values, and there are ${columns.length + 1} columns.`);
  return rows;
}

/** The field of a column. One that is there already by that name is used, and never changed. */
function fieldOf(joined, ctx, column, values) {
  const { name, kind, choices, currency } = column;
  const had = listFields(joined.studioDb.db).find((f) => f.name.toLowerCase() === name.trim().toLowerCase());
  if (had && kind && had.kind !== kind) {
    throw new Refusal(
      'conflict',
      `The field "${had.name}" is there already, as ${had.kind}. Use that, or another name.`,
    );
  }
  if (had) return had;
  if (kind && !isKind(kind)) throw new Refusal('schema', `There is no kind of field called "${kind}".`);
  const settings = currency ? { currency } : {};
  return createField(joined.studioDb, { name, kind: kind ?? kindOf(values), choices, settings }, ctx);
}

/**
 * Makes a table. The first value of each row is its name, and the others follow `columns`. With a `parent_id` it goes in
 * that note, and otherwise it belongs to `topic` alone, for showing it in the words of a note.
 */
export function makeTable(repo, { parent_id: parentId = null, topic, title: name, columns = [], rows = [] }, rawCtx) {
  const ctx = fieldCtx(rawCtx);
  const title = readTitle(name, 'A table');
  const cols = readColumns(columns);
  const all = readRows(rows, cols);
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const parent = parentId === null ? null : joined.getNode(String(parentId));
    if (parentId !== null && !parent) throw new Refusal('not_found', `Node not found: ${parentId}`);
    const area = parent?.topic ?? topic ?? 'workspace-main';
    const properties = ctx.actorKind === 'ai' ? { source: 'ai' } : {};
    const own = { topic: area, properties_json: properties };
    const table = joined.createNode(
      { ...own, role: 'container', kind: 'note', title, default_layout: 'table', content_json: {} },
      ctx,
    );
    const fields = cols.map((column, i) =>
      fieldOf(
        joined,
        ctx,
        column,
        all.map((row) => row[i + 1]),
      ),
    );
    const items = all.map((row, i) => {
      const item = { ...own, role: 'element', kind: 'note', title: readTitle(String(row[0] ?? ''), `Row ${i + 1}`) };
      const node = joined.createNode({ ...item, content_json: {} }, ctx);
      joined.createPlacement({ parent_id: table.id, child_id: node.id, order_idx: i }, ctx);
      return node;
    });
    const changes = items.flatMap((node, i) => {
      const set = fields.map(({ id }, x) => [id, all[i][x + 1]]).filter(([, value]) => !isEmptyValue(value));
      return set.length > 0 ? [{ node_id: node.id, expected_rev: node.rev, set: Object.fromEntries(set) }] : [];
    });
    if (changes.length > 0) setFieldValues(joined, { changes }, ctx);
    if (fields.length > 0) {
      // Without this, a column shows only once it has a value. Only the user can keep a view for good.
      const shown = { v: 1, columns: [...fields.map(({ id }) => id), ...(ctx.actorKind === 'ai' ? [CHECKED] : [])] };
      const persistence = ctx.actorKind === 'human' ? 'saved' : 'ephemeral';
      const view = { target_container_id: table.id, owner_id: NOTE_OPTIONS, persistence, deltas_json: shown };
      joined.createViewOverride(view, ctx);
    }
    if (parent) placeItem(joined, { parent_id: parent.id, child_id: table.id }, ctx);
    return { table: joined.getNode(table.id), fields, rows: items.map(({ id }) => id) };
  }).result;
}
