// The line style of a chart (#3840): one point for each month, along a date of the items. It shows an amount or how many
// items there are, for each month or added up so far. The bars under the picture say the same in words.

import { scaleOf } from './amounts.js';
import { renderChartLayout } from './container-render-views.js';
import { isCurrencyFromItem, isEmptyValue } from './field-values.js';
import { renderLineLayout } from './layout-line.js';
import { mixedCurrencyBanner, scopeToPrimaryCurrency } from './money-groups.js';
import { groupsOf } from './note-groups.js';
import { keyFor } from './note-rules.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { inWords, rawOf } from './note-fields-data.js';
import { totalOf } from './note-totals.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-line', {
  over: 'Over',
  how: 'Each point is',
  month: 'One month',
  soFar: 'All so far, added up',
  items: 'How many items',
  needDate: 'A line needs items with a date, such as a due date.',
  none: {
    one: '{count} item has no {name}, and is not in the line.',
    other: '{count} items have no {name}, and are not in the line.',
  },
  cut: 'These are the last {count} months.',
  short: 'There is no line, because not all items are loaded.',
  picture: '{name} by {date}, from {first} to {last}',
});

/** Kept in place of a field when the line counts the items. */
const ITEMS = 'items';
const MOST_MONTHS = 60;

const datesIn = (fields) => fields.filter(({ kind }) => kind === 'date');

/** Without a choice: the first date that the items have, and how many there are where none has an amount. */
function lineOf(measures, fields, amount) {
  const dates = datesIn(fields);
  const field = measures.size === ITEMS ? null : amount;
  const canAdd = field?.kind !== 'percent';
  return {
    dates,
    ...{ field, canAdd },
    date: dates.find(({ id }) => id === measures.by) ?? dates[0] ?? null,
    isSoFar: canAdd && measures.how === 'sofar',
  };
}

/** All months from the first to the last, also those without an item, because a gap would look like a short time. */
function monthsOf(date, nodes) {
  const groups = groupsOf({ field: date, part: null }, nodes);
  const found = new Map(groups.map((group) => [group.key, group]));
  const names = region().months();
  const at = (key) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1;
  const [first, last] = [at(groups[0].key), at(groups.at(-1).key)];
  const from = Math.max(first, last - MOST_MONTHS + 1);
  const months = Array.from({ length: last - from + 1 }, (_, i) => {
    const [year, month] = [Math.floor((from + i) / 12), (from + i) % 12];
    const key = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}`;
    return { key, name: `${names[month]} ${year}`, nodes: found.get(key)?.nodes ?? [] };
  });
  const before = groups.filter(({ key }) => at(key) < from).flatMap((group) => group.nodes);
  return { months, before, isCut: from > first };
}

function pointsOf({ field, canAdd, isSoFar }, { months, before }) {
  const so = isSoFar ? [...before] : [];
  const points = months.map(({ name, nodes }) => {
    if (isSoFar) so.push(...nodes);
    const own = isSoFar ? [...so] : nodes;
    if (!field) return { name, size: own.length, text: region().number(own.length) };
    const { text, size } = totalOf(field, canAdd ? 'sum' : 'average', own);
    if (size !== undefined) return { name, size, text };
    // Nothing adds up to zero, but it has no average.
    return canAdd ? { name, size: 0, text: inWords(field, '0') } : null;
  });
  return points.filter(Boolean);
}

/** Draws these items along time. `amount` is the field of the chart, or null where no item has a number. */
export function lineFor(doc, { nodes, field: amount, fields, measures, isCut }) {
  const wrap = mk(doc, 'div', 'tk-chart');
  const note = (text) => wrap.append(mk(doc, 'p', 'tk-chart-none', text));
  if (isCut) return (note(say('short')), wrap);
  const line = lineOf(measures, fields, amount);
  const { date, field } = line;
  const dated = date ? nodes.filter((node) => keyFor(node, date).rank === 0) : [];
  if (dated.length === 0) return (note(say('needDate')), wrap);
  const scoped = field
    ? scopeToPrimaryCurrency(field, dated, { hasValue: (n, f) => !isEmptyValue(rawOf(n, f)) })
    : { nodes: dated, active: '', warning: '' };
  const activeField =
    field && isCurrencyFromItem(field) && scoped.active
      ? { ...field, settings: { ...field.settings, currency: scoped.active } }
      : field;
  if (scoped.warning) wrap.append(mixedCurrencyBanner(doc, scoped.warning));
  const name = field?.name ?? say('items');
  wrap.append(mk(doc, 'p', 'tk-chart-name', name));
  if (scoped.nodes.length > 0) {
    const along = monthsOf(date, scoped.nodes);
    const points = pointsOf({ ...line, field: activeField }, along);
    if (points.length > 0) {
      const scale = scaleOf(points.map(({ size }) => size));
      // There is no half an item.
      const isMark = (mark) => activeField || Number.isInteger(mark);
      const marks = scale.marks.filter(isMark).map((mark) => ({
        at: scale.at(mark),
        text: activeField ? inWords(activeField, String(mark)) : region().number(mark),
      }));
      const label = say('picture', { name, date: date.name, first: points[0].name, last: points.at(-1).name });
      const places = points.map((point, i) => ({
        ...point,
        x: points.length > 1 ? (i / (points.length - 1)) * 100 : 50,
        y: scale.at(point.size),
      }));
      const maxVal = Math.max(...points.map(({ size }) => Math.abs(size))) || 1;
      const bars = points.map((point) => ({ label: point.name, value: point.size, text: point.text }));
      wrap.append(
        renderLineLayout(doc, { label, marks, points: places }),
        renderChartLayout(doc, { points: bars, maxVal }, { callbacks: {} }),
      );
    }
    if (along.isCut) note(say('cut', { count: MOST_MONTHS }));
  }
  const left = nodes.length - dated.length;
  if (left > 0) note(say('none', { count: left, name: date.name }));
  return wrap;
}

/** Which date a line goes along, and what each point is, under the layouts in the picker. */
export function lineRows(doc, body, { measures, fields, amount, set }) {
  const { dates, date, canAdd, isSoFar, field } = lineOf(measures, fields, amount);
  const row = (key, label, checked, change) =>
    menuRow(doc, { key: `line-${key}`, label, checked, run: () => void set(change) });
  if (dates.length === 0) return void body.append(mk(doc, 'p', 'tk-nm-note', say('needDate')));
  body.append(menuHeading(doc, say('over')));
  for (const one of dates) body.append(row(`over-${one.id}`, one.name, one === date, { by: one.id }));
  if (canAdd)
    body.append(
      menuHeading(doc, say('how')),
      row('month', say('month'), !isSoFar, { how: null }),
      row('sofar', say('soFar'), isSoFar, { how: 'sofar' }),
    );
  // The amounts are listed by the caller, and this one is the first of them.
  return Object.assign(row('items', say('items'), !field, { size: ITEMS }), { isChosen: !field });
}
