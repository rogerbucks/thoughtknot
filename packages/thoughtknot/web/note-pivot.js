// The totals of a note by two of its fields (#3488): which fields, and what is in each number. All of it is worked out from
// the items that show, each time. Only the choice of fields is kept, in the options of the note, and never a total.

import { canHaveFields, isCurrencyFromItem, isEmptyValue, isNumberKind } from './field-values.js';
import { renderPivotLayout, totalName } from './layout-pivot.js';
import { currenciesIn, mixedCurrencyBanner, mixedCurrencyNote } from './money-groups.js';
import { fieldsFor, isShort, rawOf } from './note-fields-data.js';
import { TAGS, groupsOf, partsFor } from './note-groups.js';
import { countedIn, optionsOf, setOptions } from './note-options.js';
import { CHECKED } from './note-rules.js';
import { totalOf, totalsFor } from './note-totals.js';
import { placesShown } from './note-views.js';
import { wordsFor } from './words.js';
import { region } from './region.js';

const say = wordsFor('note-pivot', {
  down: 'Down',
  across: 'Across',
  of: 'Of',
  how: 'Work out',
  nothing: 'Nothing',
  items: 'Items',
  count: 'How many',
  part: '{name}: {part}',
  labelOne: '{how} of {of} by {down}',
  label: '{how} of {of} by {down} and {across}',
  itemsOne: 'Items by {down}',
  itemsBy: 'Items by {down} and {across}',
  both: '{row}, {column}',
  all: 'all of them',
  twice: 'An item with more than one tag is in more than one number, and counts once in a total.',
  leftOut: {
    one: '{count} item has a {name} that does not fit, and is not in the totals.',
    other: '{count} items have a {name} that does not fit, and are not in the totals.',
  },
  short: 'There are no totals, because not all items are loaded.',
  cut: 'These are the first {shown} of {all} {name}. The totals cover them all.',
  empty: 'Nothing is in this note yet.',
});

const NONE = 'none';
const ITEMS = 'items';
/** More than this is no longer an overview, and is slow to draw. */
const MOST = { down: 100, across: 30 };
const TOTAL = '*';

export const axisKey = ({ field, part }) => (part ? `${field.id}|${part}` : field.id);

/** What the items can be put in groups by, each date also by month alone. Rows of a data table have no tags or ticks. */
export function axesFor(fields, hasOwn) {
  const parts = (field) => (field.kind === 'date' ? partsFor(field) : [[null, null]]);
  return (hasOwn ? [TAGS, ...fields, CHECKED] : fields).flatMap(
    (field) =>
    parts(field).map(([part, name]) => ({ field, part, name: name ? say('part', { name: field.name, part: name }) : field.name })), // prettier-ignore
  );
}

/** Without a choice: by the fields with set choices, or tags and what is checked, and money added up if there is any. */
export function pivotOf(ctx, id, nodes) {
  const kept = optionsOf(ctx, id).pivot;
  const fields = fieldsFor(ctx, nodes.filter(canHaveFields));
  const axes = axesFor(fields, !ctx.rowsOf);
  const find = (key) => axes.find((axis) => axisKey(axis) === key);
  const choices = axes.filter(({ field }) => field.kind === 'choice');
  const isFew = ({ field }) => ['choice', 'yesno', 'date'].includes(field.kind);
  const down = find(kept.down) ?? choices[0] ?? (ctx.rowsOf && axes.find(isFew)) ?? axes[0];
  const usual = choices.find((axis) => axis !== down) ?? (ctx.rowsOf ? down : axes.at(-1));
  const across = kept.across === NONE ? null : (find(kept.across) ?? (usual === down ? null : usual));
  const amounts = fields.filter(({ kind }) => isNumberKind(kind));
  const usualOf = amounts.find(({ kind }) => kind === 'money') ?? amounts[0] ?? null;
  const of = kept.of === ITEMS ? null : (fields.find((f) => f.id === kept.of) ?? usualOf);
  const hows = of ? totalsFor(of) : { count: say('count') };
  const usualHow = of?.kind === 'percent' ? 'average' : Object.keys(hows)[0];
  const how = Object.hasOwn(hows, kept.how) ? kept.how : usualHow;
  return { axes, fields, down, across, of, how, hows };
}

/** One number: its text, how many items are in it, and its size where that can be compared. */
function numberOf({ of, how }, nodes) {
  if (!of) return { text: region().number(nodes.length), size: nodes.length };
  const { text, size = null } = totalOf(of, how, nodes);
  return { text, size };
}

/** The numbers in rows, with the totals last. The items of each are found by the groups that it is in. */
export function pivotRows(pivot, nodes) {
  const { down, across } = pivot;
  const all = { key: TOTAL, name: totalName(), nodes };
  const rows = groupsOf(down, nodes);
  const columns = across ? groupsOf(across, nodes) : [];
  const shown = { rows: [...rows.slice(0, MOST.down), all], columns: [...columns.slice(0, MOST.across), all] };
  const inColumn = shown.columns.map((column) => new Set(column.nodes));
  const lines = shown.rows.map((row) => ({
    name: row.name,
    cells: shown.columns.map((column, i) => {
      const own = [...new Set(row.nodes)].filter((node) => inColumn[i].has(node));
      if (own.length === 0) return null;
      const names = [row, column].filter((one) => one !== all).map((one) => one.name);
      const name = names.length === 2 ? say('both', { row: names[0], column: names[1] }) : (names[0] ?? say('all'));
      return { key: JSON.stringify([row.key, column.key]), name, nodes: own, ...numberOf(pivot, own) };
    }),
  }));
  // The totals are always the largest, so they have no part in the shades.
  const inside = across
    ? lines.slice(0, -1).flatMap(({ cells }) => cells.slice(0, -1))
    : lines.slice(0, -1).map(({ cells }) => cells[0]);
  const isMixed = Boolean(
    pivot.of &&
    isCurrencyFromItem(pivot.of) &&
    currenciesIn(pivot.of, nodes, undefined, (n, f) => !isEmptyValue(rawOf(n, f))).length > 1,
  );
  const most = isMixed ? 0 : Math.max(0, ...inside.map((cell) => Math.abs(cell?.size ?? 0)));
  for (const cell of inside) if (cell) cell.shade = most > 0 ? Math.abs(cell.size ?? 0) / most : 0;
  return { lines, columns: shown.columns.map(({ name }) => name), counts: [rows.length, columns.length] };
}

function pickersFor({ axes, fields, down, across, of, how, hows }) {
  const list = axes.map((axis) => [axisKey(axis), axis.name]);
  const by = { down: axisKey(down), across: across ? axisKey(across) : NONE };
  return [
    { key: 'down', label: say('down'), value: by.down, options: list },
    { key: 'across', label: say('across'), value: by.across, options: [[NONE, say('nothing')], ...list] },
    of && { key: 'how', label: say('how'), value: how, options: Object.entries(hows) },
    { key: 'of', label: say('of'), value: of?.id ?? ITEMS, options: [[ITEMS, say('items')], ...fields.map((f) => [f.id, f.name])] }, // prettier-ignore
  ].filter(Boolean);
}

function labelFor({ down, across, of, how, hows }) {
  const names = { down: down.name, across: across?.name, of: of?.name, how: hows[how] };
  if (!of) return say(across ? 'itemsBy' : 'itemsOne', names);
  return say(across ? 'label' : 'labelOne', names);
}

function notesFor({ down, across, of, how }, nodes, [rows, columns]) {
  const isTagged = [down, across].some((axis) => axis?.field === TAGS);
  const inTwo = isTagged && groupsOf({ field: TAGS, part: null }, nodes).reduce((n, g) => n + g.nodes.length, 0);
  const leftOut = of ? totalOf(of, how, nodes).leftOut : 0;
  return [
    rows > MOST.down && say('cut', { shown: MOST.down, all: rows, name: down.name }),
    columns > MOST.across && say('cut', { shown: MOST.across, all: columns, name: across.name }),
    leftOut > 0 && say('leftOut', { count: leftOut, name: of.name }),
    inTwo > nodes.length && say('twice'),
  ].filter(Boolean);
}

const hasNone = (local, id) => placesShown(local, id).length === 0;

export function renderPivot(ctx, note, { items: places }, nodesById) {
  const { doc, local } = ctx;
  const placeOf = new Map(places.map((p) => [p.child_id, p]));
  const shown = [...placeOf.keys()].map((id) => nodesById.get(id)).filter(Boolean);
  const nodes = countedIn(ctx, note.id, shown);
  const pivot = pivotOf(ctx, note.id, nodes);
  const isDrawing = () => ctx.inkController?.getState().drawMode;
  const key = `${ctx.coreBase()}/${note.id}`;
  const callbacks = {
    onPick: (id) => void (isDrawing() || ctx.selectItem(id)),
    onOpen: (id) => void (isDrawing() || ctx.openNote(id)),
    onNumber: (at) => {
      if (at === null || local.pivotAt.get(key) === at) local.pivotAt.delete(key);
      else local.pivotAt.set(key, at);
      ctx.renderStage();
      if (local.pivotAt.has(key))
        ctx.ui.treeHost.querySelector?.('.tk-pv-open')?.scrollIntoView?.({ block: 'nearest' });
    },
  };
  // Only the open note has the choices above it. One inside another shows its numbers.
  if (note.id === local.activeContainerId) {
    const set = (change) =>
      void setOptions(ctx.rowsOf ?? ctx, note.id, ({ pivot: kept }) => ({ pivot: { ...kept, ...change } }));
    // Another field has other numbers behind it.
    callbacks.onSet = (name, value) => (local.pivotAt.delete(key), set({ [name]: value }));
    if (pivot.across)
      callbacks.onSwap = () => {
        local.pivotAt.delete(key);
        set({ down: axisKey(pivot.across), across: axisKey(pivot.down) });
      };
  }
  const data = { label: labelFor(pivot), corner: pivot.down.name, pickers: pickersFor(pivot), hasTotals: true };
  // A total of only a part would look right and be wrong.
  if (nodes.length === 0 || isShort(ctx, note.id)) {
    // The screen itself says so where the open note has nothing to show, and why.
    const isEmpty = nodes.length === 0;
    const isTold = isEmpty && (note.id === local.activeContainerId || !hasNone(local, note.id));
    const notes = isTold ? [] : [say(isEmpty ? 'empty' : 'short')];
    return renderPivotLayout(doc, { ...data, columns: [], rows: [], notes }, { callbacks });
  }
  const { lines, columns, counts } = pivotRows(pivot, nodes);
  const cells = lines.flatMap((line) => line.cells).filter(Boolean);
  // One that is looked for is shown with all the others.
  const sought = local.lookFor.get(note.id);
  local.lookFor.delete(note.id);
  if (sought) local.pivotAt.set(key, cells.at(-1).key);
  const at = cells.find((cell) => cell.key === local.pivotAt.get(key));
  const open = at && {
    ...{ key: at.key, name: at.name },
    items: at.nodes.map((node) => ({ node, placement: placeOf.get(node.id) })),
  };
  const rows = lines.map((line) => ({
    name: line.name,
    cells: line.cells.map((cell) => cell && { ...cell, count: cell.nodes.length }),
  }));
  const notes = notesFor(pivot, nodes, counts);
  const out = renderPivotLayout(doc, { ...data, columns, rows, notes, open }, { callbacks });
  const warning = pivot.of && mixedCurrencyNote(pivot.of, nodes, { hasValue: (n, f) => !isEmptyValue(rawOf(n, f)) });
  if (warning) out.insertBefore(mixedCurrencyBanner(doc, warning), out.firstChild);
  return out;
}
