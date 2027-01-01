// A chart of a data table with a bar for each group, such as what each supplier costs (#3542, #3840). The server makes the
// groups and adds them up, as for the headings in the table, so they cover all rows and not only those on the screen.

import { renderChartLayout } from './container-render-views.js';
import { askRows, queryOf } from './data-table-model.js';
import { isNumberKind } from './field-values.js';
import { axesFor, axisKey } from './note-pivot.js';
import { mk } from './note-screen-menus.js';
import { totalsFor } from './note-totals.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataBars', {
  barFor: 'A bar for',
  each: 'Each row',
  show: 'Bars show',
  how: 'Work out',
  rows: 'Number of rows',
  reading: 'Adding up...',
  failed: 'The groups could not be added up. {why}',
  first: 'These are {shown} of {count} groups.',
  noValue: 'no value',
  leftOut: {
    one: '{count} row has a {name} that does not fit, and is not added up.',
    other: '{count} rows have a {name} that does not fit, and are not added up.',
  },
});

const ROWS = 'rows';
const MOST_BARS = 100;
/** These have an order of their own. Groups by words stand from the largest to the smallest. */
const HAS_ORDER = ['date', 'choice', 'yesno'];
const isOrdered = ({ kind }) => HAS_ORDER.includes(kind) || isNumberKind(kind);

/** What each bar stands for, or null for a bar for each row. */
export function barsBy({ local }, { by }) {
  return axesFor(local.fields, false).find((one) => axisKey(one) === by) ?? null;
}

/** The list to choose what each bar stands for. */
export function pickBy({ local }, axis, pick) {
  const all = axesFor(local.fields, false).map((one) => ({ id: axisKey(one), name: one.name }));
  const change = (id, { measures }) => ({ measures: { ...measures, by: id || null } });
  pick('by', say('barFor'), axis ? axisKey(axis) : '', [{ id: '', name: say('each') }, ...all], change);
}

/** The groups with their totals, or null while they are on their way. Those from before stay until newer ones are here. */
function groupsOf(view, asked) {
  const { ctx, model } = view;
  const { sort: _none, ...query } = queryOf(ctx, model);
  const all = { ...query, ...asked, limit: 1 };
  const key = JSON.stringify([model.turn, all]);
  const name = `bars-${JSON.stringify(asked)}`;
  const had = model.last.get(name);
  if (had?.asked === key) return had;
  // It is with the rows, so it goes when the vault is left.
  const mine = { groups: had?.groups ?? null, why: null, asked: key, rows: [] };
  model.last.set(name, mine);
  const done = (more) => {
    if (model.last.get(name) !== mine) return;
    Object.assign(mine, more);
    if (!view.isGone()) view.drawNow();
  };
  askRows(ctx, model, all).then(
    ({ groups }) => done({ groups: groups ?? [] }),
    (err) => done({ groups: null, why: err.message }),
  );
  return mine;
}

function pointsOf(groups, axis, total) {
  const points = groups.map(({ key, name, count, totals: [sum] }) => ({
    isRest: key === '',
    label: name,
    value: total ? (sum?.size ?? null) : count,
    text: total ? sum?.text || say('noValue') : region().number(count),
  }));
  // What has no value in the column stands last, as in the table.
  if (!isOrdered(axis.field))
    points.sort((a, b) => a.isRest - b.isRest || (b.value ?? -Infinity) - (a.value ?? -Infinity) || 0);
  return points;
}

/** The bars of the groups, with what they show chosen above. `size` is the number of the chart, if the table has any. */
export function drawGroups(view, screen, { axis, size, how: kept, numbers, pick }) {
  const { doc } = screen;
  const line = (text) => mk(doc, 'p', 'tk-embed-say', text);
  const kinds = size ? totalsFor(size) : {};
  const how = !size || kept === ROWS ? ROWS : Object.hasOwn(kinds, kept) ? kept : 'sum';
  const isRows = how === ROWS;
  if (size) {
    const change =
      (key) =>
      (value, { measures }) => ({ measures: { ...measures, [key]: value } });
    const ways = [[ROWS, say('rows')], ...Object.entries(kinds)].map(([id, name]) => ({ id, name }));
    pick('how', say('how'), how, ways, change('how'));
    if (!isRows) pick('size', say('show'), size.id, numbers, change('size'));
  }
  const totals = isRows ? [] : [{ column: size.id, total: how }];
  const group = { column: axis.field.id, ...(axis.part ? { part: axis.part } : {}), down: false };
  const { groups, why } = groupsOf(view, { group, totals });
  if (why) return [line(say('failed', { why }))];
  if (!groups) return [line(say('reading'))];
  const all = pointsOf(groups, axis, totals[0]);
  const points = all.slice(0, MOST_BARS);
  const maxVal = Math.max(...points.map(({ value }) => Math.abs(value ?? 0))) || 1;
  const left = groups.reduce((sum, one) => sum + (one.totals[0]?.left_out ?? 0), 0);
  return [
    ...(all.length > points.length ? [line(say('first', { shown: points.length, count: all.length }))] : []),
    renderChartLayout(doc, { points, maxVal }, { callbacks: {} }),
    ...(left > 0 ? [line(say('leftOut', { count: left, name: size.name }))] : []),
  ];
}
