// The fields that a note stopped showing when it got another layout or a set of columns (#3457). Their values are still
// there, but the user would not see them any more, so the change names them.
import { isOnNote, openBook } from '../web/field-answers.js';
import { cellOf } from '../web/field-cells.js';
import { canHaveFields, formulaOf, isEmptyValue } from '../web/field-values.js';
import { UNIFIED_BLOCK_KINDS } from '../web/block-kinds.js';
import { parse } from './core-repo-change-values.mjs';
import { listFields } from './core-repo-fields.mjs';
import { bookOf } from './core-repo-formulas.mjs';

const MOST_NAMES = 12;
const as = (how, modes) => modes.split(' ').map((mode) => [mode, how]);
/**
 * What each layout shows of the fields of its items: `chosen` columns, all of them on the `cards`, only the `names` of
 * the items, or `some`, such as the amount of a bar. `test/change-columns.test.mjs` checks that every layout is here.
 */
export const SHOWS = new Map([
  ...as('chosen', 'table compare'),
  ...as('cards', 'flow columns grid main gallery tabs document flashcards board steps bydate spatial boxes'),
  ...as('names', 'fold checklist cycle matrix pyramid fishbone overlap mind network hierarchy overview'),
  ...as('some', 'calendar schedule hill dashboard pivot chart scatter blocks'),
]);
export const howShown = (mode) => SHOWS.get(mode ?? 'flow') ?? null;

/** The columns that were chosen for a note, or null while it shows every field that its items have. */
export function columnsIn(options) {
  const { columns } = parse(options?.deltas_json || '{}') ?? {};
  return Array.isArray(columns) ? columns : null;
}

/** On a card, a note that holds others shows what is in it, and not its fields. */
const isCard = ({ role, kind }) => role === 'element' && UNIFIED_BLOCK_KINDS.has(kind || 'note');

/** Whether an item has this field, as a table sees it. */
function has(node, field) {
  if (formulaOf(field)) return isOnNote(node, field);
  const { value, waiting } = cellOf(parse(node.properties_json || '{}') ?? {}, field);
  return Boolean(waiting) || !isEmptyValue(value);
}

/**
 * What to add to the look of a change after which fields don't show any more. `was` and `now` are a layout each, with
 * the columns that were chosen. A layout that this version doesn't know says nothing.
 */
export function goneFields(db, nodes, was, now) {
  const [before, after] = [was, now].map((one) => howShown(one.mode));
  if (!['chosen', 'cards'].includes(before) || !after) return {};
  const isIn = (how, { columns }, node, field) =>
    how === 'chosen' ? !columns || columns.includes(field.id) : how === 'cards' && isCard(node);
  const fields = listFields(db);
  openBook(bookOf(db, fields));
  const own = nodes.filter(canHaveFields);
  const names = fields
    .filter((field) =>
      own.some((node) => isIn(before, was, node, field) && !isIn(after, now, node, field) && has(node, field)),
    )
    .map((field) => field.name);
  if (names.length === 0) return {};
  const more = Math.max(0, names.length - MOST_NAMES);
  return { gone: names.slice(0, MOST_NAMES), more, ...(after === 'some' ? { isSome: true } : {}) };
}
