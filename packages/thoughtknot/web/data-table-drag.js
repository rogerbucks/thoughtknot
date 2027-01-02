// Dragging a row of a data table to another lane of a board, or to another day of a calendar or a schedule (#3542). The
// gesture is that of the note screen (`note-screen-drag.js`); what letting go does is here. The panel of the row does the same.

import { change, draftOf, nameColumn, readCell } from './data-table-save.js';
import { dayGrabbed, dayUnder, dropOnDay } from './note-dates.js';
import { groupsIn, optionsOf, setOptions } from './note-options.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataDrag', {
  toLane: 'Drag to another lane',
  toDay: 'Drag to another day',
  set: 'Set {name} to {value}',
  clear: 'Clear {name}',
  didSet: 'Set {name} to {value} on "{row}".',
  didClear: 'Cleared {name} on "{row}".',
  waits: '{name} has a value that is not saved yet. Press the row to see why.',
  notOne: '"{value}" is not in the list of this column',
  clash: '{name} says "{now}" since, changed somewhere else. Nothing was moved.',
  empty: 'nothing',
  gone: 'That row was removed meanwhile, so nothing was moved.',
});

const views = new WeakMap();
const DATED = ['calendar', 'schedule'];

/** Lets the rows that this view draws be dragged. */
export const letRowsMove = (view) => void views.set(view.body, view);

const rowsNow = (view) => view.model.last.get(view.as)?.rows ?? [];
const fieldOf = ({ model }, id) => model.fields.find((field) => field.id === id);

/** Sets columns of one row as one step of Undo. `pairs` are `[column, value]`, and null clears it. */
async function setRow(view, id, pairs, message) {
  const { ctx, model } = view;
  const row = rowsNow(view).find((one) => one.row === id);
  if (!row) return void ctx.setStatus(say('gone'));
  const columns = pairs.map(([field]) => fieldOf(view, field.id));
  const waiting = columns.find((field) => draftOf(model, id, field));
  // What was typed and waits would be lost under this.
  if (waiting) return void ctx.setStatus(say('waits', waiting));
  const was = columns.map((field) => row[field.id] ?? null);
  const set = pairs.map(([, value]) => value);
  const said = ([{ clashes = [], removed = [], missing = [] }]) => {
    if (removed.length + missing.length > 0) return say('gone');
    const clash = clashes.find(({ result }) => result === 'ask');
    if (!clash) return message;
    const field = columns.find(({ id: col }) => col === clash.column) ?? columns[0];
    return say('clash', { name: field.name, now: readCell(field, clash.now ?? null).text || say('empty') });
  };
  const request = {
    op: 'change_rows',
    table: model.id,
    columns: columns.map(nameColumn),
    rows: [{ row: id, set, was }],
  };
  await change(ctx, model, [request], said);
}

/** The lane under the pointer, and what letting go in it does. */
function inLane(view, what, under) {
  const lane = under.closest('.tk-lane');
  const { lane: key } = lane?.dataset ?? {};
  const group = lane && key !== what.lane && groupsIn(view.screen, view.node.id)?.find((one) => one.key === key);
  if (!group) return null;
  const field = fieldOf(view, view.screen.local.noteOptions[0].deltas_json.lanes);
  const [{ title: row }] = what.nodes;
  const { name } = field;
  const spot = { lit: lane };
  const go = (value, message) => () => setRow(view, what.row, [[field, value]], message);
  if (key === '') return { spot, at: { say: say('clear', { name }), run: go(null, say('didClear', { name, row })) } };
  const value = group.name;
  if (group.value === undefined) return { spot, at: { say: say('notOne', { value }), run: null } };
  const run = go(group.value, say('didSet', { name, value, row }));
  return { spot, at: { say: say('set', { name, value }), run } };
}

/** A table that chose its date by itself keeps it once it is used, or clearing one could make it go by another column. */
async function keepDates({ ctx, node, screen }) {
  const { start } = screen.local.datesIn.get(node.id);
  const isOne = screen.local.fields.filter(({ kind }) => kind === 'date').length < 2;
  if (isOne || optionsOf(ctx, node.id).dates.start === start.id) return;
  await setOptions(ctx, node.id, ({ dates }) => ({ dates: { ...dates, start: start.id } }), { isFound: true });
}

/** The day under the pointer, and what letting go on it does. */
function onDay(view, what, under, x) {
  const spot = dayUnder(what, under, x);
  if (!spot) return null;
  const save = async (setFor, message) => {
    await keepDates(view);
    await setRow(view, what.row, setFor(what.nodes[0]), message);
  };
  return { spot, at: dropOnDay(view.screen, { from: view.node.id, nodes: what.nodes, save }, spot) };
}

/** The row that is pressed in a view of a data table, as what can be dragged, or null where that can't be. */
export function rowGrabbed(target, x) {
  const el = target.closest('.tk-dtv-item');
  const view = el && views.get(el.closest('.tk-dtv-body'));
  if (!view?.screen || view.isFixed || view.model.kept) return null;
  const isDated = DATED.includes(view.as);
  if (!isDated && view.as !== 'board') return null;
  const id = el.dataset.item;
  const node = view.screen.local.nodes.find((one) => one.id === id);
  const row = rowsNow(view).find((one) => `row-${one.row}` === id);
  if (!node || !row) return null;
  const from = el.closest('[data-node-id]')?.dataset.nodeId;
  const what = { from, nodes: [node], places: [], row: row.row, hint: say(isDated ? 'toDay' : 'toLane') };
  if (isDated) what.day = dayGrabbed(from, el, x);
  else what.lane = el.closest('.tk-lane')?.dataset.lane;
  what.aim = (under, at) => {
    if (!under || !view.body.contains(under)) return null;
    return isDated ? onDay(view, what, under, at.x) : inLane(view, what, under);
  };
  return { el, what };
}
