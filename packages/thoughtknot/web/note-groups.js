// Items of a note under headings, by the values of a field (#3346): which groups there are, and what is in each.

import { compareNumbers } from './exact-decimals.js';
import { NAME, CHECKED, keyFor, partsOf } from './note-rules.js';
import { dateOf } from './field-values.js';
import { inWords, rawOf } from './note-fields-data.js';
import { extractNodeTags } from './tags-ui.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const words = wordsFor('noteGroups', {
  tags: 'Tags',
  monthYear: 'Month and year',
  all: 'All of it',
  under: '{from} to under {to}',
  doesNotFit: 'Does not fit {name}',
  checked: 'Checked',
  notChecked: 'Not checked',
  yes: 'Yes',
  no: 'No',
  noTags: 'No tags',
  without: 'No {name}',
});

/** Tags are not a field, but a note can be grouped by them. An item with two tags is in both groups. */
export const TAGS = Object.freeze({
  id: 'tags',
  kind: 'tags',
  get name() {
    return words('tags');
  },
});
/** The layouts that can show headings between their items. */
export const GROUPED_LAYOUTS = Object.freeze([
  'table',
  'flow',
  'document',
  'grid',
  'board',
  'gallery',
  'fold',
  'checklist',
]);
const MOST_VALUES = 8;
const BANDS = 5;

export const partsFor = (field) => {
  if (field.kind === 'date') return [[null, words('monthYear')], ...partsOf('date')];
  return field.kind === 'text' ? [[null, words('all')], ...partsOf('text')] : [];
};

/** A round step that makes about five bands of a range: 1, 2 or 5 with noughts. */
function stepFor(range) {
  const rough = range / BANDS;
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= rough);
  return Math.max(step, 1);
}

/** Numbers stand under their own value while there are few, and under bands such as `100 to under 200` when there are many. */
function numberGroups(field, part, nodes) {
  const say = (x) => (part ? x : inWords(field, x));
  const values = nodes.map((node) => keyFor(node, field, part)).filter((key) => key.rank === 0);
  const sorted = [...new Set(values.map((key) => key.value))].sort(compareNumbers);
  if (sorted.length <= MOST_VALUES)
    return (value) => ({ key: value, name: say(value), at: sorted.indexOf(value), value });
  const step = stepFor(Number(sorted.at(-1)) - Number(sorted[0]));
  return (value) => {
    const from = Math.floor(Number(value) / step) * step;
    return {
      key: String(from),
      name: words('under', { from: say(String(from)), to: say(String(from + step)) }),
      at: from,
    };
  };
}

const monthGroup = (month) => ({
  key: String(month),
  name: region().months()[month - 1],
  at: month,
  value: { month },
});
function dateGroup(value) {
  const [year, month] = dateOf(value).split('-');
  const name = `${region().months()[Number(month) - 1]} ${year}`;
  return { key: `${year}-${month}`, name, at: Number(year + month), value: { year, month: Number(month) } };
}

/** `value` is what an item gets when it is put in the group, where that is one value. */
function placer(field, part, nodes) {
  if (field === TAGS) {
    return (node) => extractNodeTags(node).map((tag) => ({ key: tag, name: `#${tag}`, at: tag }));
  }
  const isNumber = part === 'number' || ['number', 'money', 'percent', 'duration'].includes(field.kind);
  const byNumber = isNumber && numberGroups(field, part, nodes);
  // Writing a date or an amount in words takes time, and many items have the same.
  const known = new Map();
  const once = (value, make) => {
    if (!known.has(value)) known.set(value, [make(value)]);
    return known.get(value);
  };
  return (node) => {
    const { rank, value } = keyFor(node, field, part);
    if (rank === 2) return [];
    if (rank === 1) return [{ key: 'misfit', name: words('doesNotFit', { name: field.name }), at: null }];
    if (byNumber) return once(value, byNumber);
    if (field.kind === 'date') return once(value, part === 'month' ? monthGroup : dateGroup);
    if (field === CHECKED)
      return [{ key: String(value), name: value === 0 ? words('checked') : words('notChecked'), at: value }];
    if (field.kind === 'yesno')
      return [{ key: String(value), name: value === 0 ? words('yes') : words('no'), at: value, value: value === 0 }];
    if (field.kind === 'choice') {
      const { id, name } = field.choices[value];
      return [{ key: id, name, at: value, value: id }];
    }
    const text = (part ? value : String(field === NAME ? node.title : rawOf(node, field))).trim();
    return [{ key: text.toLowerCase(), name: text, at: text, value: text }];
  };
}

/** The groups of a field that can be told without looking at the items. */
function everyPlace(field) {
  if (field.kind === 'choice') return field.choices.map(({ id, name }, at) => ({ key: id, name, at, value: id }));
  if (field.kind !== 'yesno' || field === CHECKED) return [];
  return [true, false].map((value, at) => ({ key: String(at), name: value ? words('yes') : words('no'), at, value }));
}

const compare = (a, b) => (typeof a === 'string' ? region().compare(a, b) : a - b);

/**
 * The groups of these items, in order, each with its items in the order they came. What doesn't fit the field comes after
 * the others, and what has nothing comes last. With `hasEmpty` the choices that no item has are there too, and the group
 * for none, so that an item can be put in them. A layout with boxes of its own says itself which there are.
 */
export function groupsOf(
  { field, part, every, none: noneName, placesOf: own },
  nodes,
  { isDown = false, hasEmpty = false } = {},
) {
  const placesOf = own ?? placer(field, part, nodes);
  const found = new Map();
  const none = [];
  for (const node of nodes) {
    const places = placesOf(node);
    if (places.length === 0) none.push(node);
    for (const place of places) {
      if (!found.has(place.key)) found.set(place.key, { ...place, nodes: [] });
      found.get(place.key).nodes.push(node);
    }
  }
  for (const place of hasEmpty ? (every ?? everyPlace(field)) : [])
    if (!found.has(place.key)) found.set(place.key, { ...place, nodes: [] });
  const groups = [...found.values()].sort((a, b) => {
    if (a.at === null || b.at === null) return Number(a.at === null) - Number(b.at === null);
    return isDown ? compare(b.at, a.at) : compare(a.at, b.at);
  });
  if (none.length > 0 || (hasEmpty && field !== CHECKED))
    groups.push({
      key: '',
      name: noneName ?? (field === TAGS ? words('noTags') : words('without', { name: field.name })),
      nodes: none,
    });
  return groups.map(({ at: _at, ...group }) => group);
}
