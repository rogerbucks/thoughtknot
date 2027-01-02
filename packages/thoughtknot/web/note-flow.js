// The flow style of a chart (#3840): bands from one group to another, as wide as the amounts that go there. The groups are
// those of two fields of the items. Every total is worked out each time, and the bars under the picture say the same in words.

import { MOST_ENDS, flowPlaces } from './amounts.js';
import { untitled } from './common-words.js';
import { renderChartLayout } from './container-render-views.js';
import { isCurrencyFromItem, isEmptyValue, isNumberKind } from './field-values.js';
import { renderFlowLayout } from './layout-flow.js';
import { mixedCurrencyBanner, scopeToPrimaryCurrency } from './money-groups.js';
import { rawOf } from './note-fields-data.js';
import { groupsOf } from './note-groups.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { totalOf } from './note-totals.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-flow', {
  source: 'Flows from',
  target: 'Flows to',
  whole: 'All of it',
  needGroup: 'A flow needs a field with groups, such as a status or a type. Add one to the items.',
  needAmount: 'A flow needs amounts that add up, such as a cost. Percentages do not.',
  others: { one: '{count} smaller group', other: '{count} smaller groups' },
  from: '{source} to {target}',
  share: '{text}, {share}',
  left: {
    one: '{count} item has no amount above zero, and is not in the flow.',
    other: '{count} items have no amount above zero, and are not in the flow.',
  },
  short: 'There is no flow, because not all items are loaded.',
  picture: '{name} from {source} to {target}',
});

const WHOLE = 'none';
const GROUPED = ['choice', 'yesno', 'text'];

/** What the two sides are. Without a choice: all of it, to the first field with set choices. */
function sidesOf(measures, fields) {
  const all = fields.filter(({ kind }) => GROUPED.includes(kind));
  const find = (key) => all.find((field) => field.id === measures[key]) ?? null;
  const source = find('source');
  const others = all.filter((field) => field !== source);
  const chosen = find('target');
  const target =
    (chosen === source ? null : chosen) ?? others.find(({ kind }) => kind === 'choice') ?? others[0] ?? null;
  return { all, source, target };
}

/** The groups of one side, the largest first. Those after the most that fit are one group. */
function endsOf(groups, sizeOf) {
  const sorted = groups.map((group) => ({ ...group, size: sizeOf(group.nodes) })).sort((a, b) => b.size - a.size);
  if (sorted.length <= MOST_ENDS) return sorted;
  const rest = sorted.slice(MOST_ENDS - 1);
  const nodes = rest.flatMap((group) => group.nodes);
  return [
    ...sorted.slice(0, MOST_ENDS - 1),
    { name: say('others', { count: rest.length }), nodes, size: sizeOf(nodes) },
  ];
}

const saysOnly = (doc, text) => {
  const wrap = mk(doc, 'div', 'tk-chart');
  wrap.append(mk(doc, 'p', 'tk-chart-none', text));
  return wrap;
};

/** Draws the flow of these items by the amounts in `field`. `isCut` is for a note whose items are not all here. */
export function flowFor(doc, { title, nodes, field, fields, measures, isCut }) {
  if (isCut) return saysOnly(doc, say('short'));
  if (!isNumberKind(field.kind) || field.kind === 'percent') return saysOnly(doc, say('needAmount'));
  const { source, target } = sidesOf(measures, fields);
  if (!target) return saysOnly(doc, say('needGroup'));
  const scoped = scopeToPrimaryCurrency(field, nodes, { hasValue: (n, f) => !isEmptyValue(rawOf(n, f)) });
  const activeField =
    isCurrencyFromItem(field) && scoped.active
      ? { ...field, settings: { ...field.settings, currency: scoped.active } }
      : field;
  const sum = (of) => totalOf(activeField, 'sum', of);
  const sizeOf = (of) => sum(of).size ?? 0;
  // A band can't be less than nothing wide, so these are counted under it.
  const shown = scoped.nodes.filter((node) => sizeOf([node]) > 0);
  const left = scoped.nodes.length - shown.length;
  const wrap = mk(doc, 'div', 'tk-chart');
  if (scoped.warning) wrap.append(mixedCurrencyBanner(doc, scoped.warning));
  wrap.append(mk(doc, 'p', 'tk-chart-name', field.name));
  if (shown.length > 0) {
    const whole = { name: title || untitled(), nodes: shown };
    const starts = endsOf(source ? groupsOf({ field: source, part: null }, shown) : [whole], sizeOf);
    const ends = endsOf(groupsOf({ field: target, part: null }, shown), sizeOf);
    const bands = starts.flatMap((start, from) =>
      ends.flatMap((end, to) => {
        const inEnd = new Set(end.nodes);
        const own = start.nodes.filter((node) => inEnd.has(node));
        return own.length > 0 ? [{ from, to, size: sizeOf(own), text: sum(own).text }] : [];
      }),
    );
    const all = sizeOf(shown);
    const percent = (size) => region().percentOf100(String(Math.round((size / all) * 100)));
    const named = (end) => ({
      name: end.name,
      text: say('share', { text: sum(end.nodes).text, share: percent(end.size) }),
    });
    const label = say('picture', { name: field.name, source: source?.name ?? whole.name, target: target.name });
    const points = [...bands]
      .sort((a, b) => b.size - a.size)
      .map(({ from, to, size, text }) => ({
        label: say('from', { source: starts[from].name, target: ends[to].name }),
        ...{ value: size, text },
      }));
    wrap.append(
      renderFlowLayout(doc, { label, starts: starts.map(named), ends: ends.map(named), ...flowPlaces(bands) }),
      renderChartLayout(doc, { points, maxVal: points[0].value }, { callbacks: {} }),
    );
  }
  if (left > 0) wrap.append(mk(doc, 'p', 'tk-chart-none', say('left', { count: left })));
  return wrap;
}

/** Where a flow goes from and to, under the layouts in the picker. `set` changes what is kept. */
export function flowRows(doc, body, { measures, fields, set }) {
  const row = (key, label, checked, change) =>
    menuRow(doc, { key: `flow-${key}`, label, checked, run: () => void set(change) });
  const { all, source, target } = sidesOf(measures, fields);
  if (all.length === 0) return void body.append(mk(doc, 'p', 'tk-nm-note', say('needGroup')));
  body.append(menuHeading(doc, say('source')), row('source-all', say('whole'), !source, { source: WHOLE }));
  // The one that is on the other side changes places with it.
  for (const field of all) {
    const swap = field === target ? { target: source?.id ?? null } : {};
    body.append(row(`source-${field.id}`, field.name, field === source, { source: field.id, ...swap }));
  }
  body.append(menuHeading(doc, say('target')));
  for (const field of all) {
    const swap = field === source ? { source: target?.id ?? WHOLE } : {};
    body.append(row(`target-${field.id}`, field.name, field === target, { target: field.id, ...swap }));
  }
}
