// Items of a note under headings, by the values of a field (#3346): which groups there are, and what is in each.

import { compareNumbers } from './exact-decimals.js';
import { NAME, CHECKED, keyFor, partsOf } from './note-rules.js';
import { dateOf, isCurrencyFromItem } from './field-values.js';
import { currencyOfItem, orderCurrencies } from './money-groups.js';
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
  const isPerItem = isCurrencyFromItem(field) && !part;
  const entries = nodes.map((node) => ({ node, key: keyFor(node, field, part) })).filter(({ key }) => key.rank === 0);
  if (isPerItem) {
    const withCur = entries.map(({ node, key }) => ({
      node,
      value: key.value,
      cur: currencyOfItem(field, node) || 'invalid',
    }));
    const distinct = new Set(withCur.map((e) => e.cur));
    if (distinct.size > 1) {
      const order = [...orderCurrencies([...distinct]), ...(distinct.has('invalid') ? ['invalid'] : [])];
      const byPair = new Map();
      for (const e of withCur) if (!byPair.has(`${e.cur}|${e.value}`)) byPair.set(`${e.cur}|${e.value}`, e);
      const pairs = [...byPair.values()].sort(
        (a, b) => order.indexOf(a.cur) - order.indexOf(b.cur) || compareNumbers(a.value, b.value),
      );
      const indexOf = new Map(pairs.map((p, i) => [`${p.cur}|${p.value}`, i]));
      return (value, node) => {
        const key = `${currencyOfItem(field, node) || 'invalid'}|${value}`;
        return { key, name: inWords(field, value, byPair.get(key)?.node ?? node), at: indexOf.get(key) ?? 0, value };
      };
    }
  }
  const sampleNode = isPerItem ? (entries[0]?.node ?? null) : null;
  const say = (x, node = sampleNode) => (part ? x : inWords(field, x, node));
  const sorted = [...new Set(entries.map(({ key }) => key.value))].sort(compareNumbers);
  if (sorted.length <= MOST_VALUES) {
    return (value, node) => ({
      key: isPerItem ? `${currencyOfItem(field, node) || 'invalid'}|${value}` : value,
      name: say(value, node),
      at: sorted.indexOf(value),
      value,
    });
  }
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
  const isPerItem = isCurrencyFromItem(field) && !part;
  // Writing a date or an amount in words takes time, and many items have the same.
  const known = new Map();
  const once = (cacheKey, make, ...args) => {
    if (!known.has(cacheKey)) known.set(cacheKey, [make(...args)]);
    return known.get(cacheKey);
  };
  return (node) => {
    const { rank, value } = keyFor(node, field, part);
    if (rank === 2) return [];
    if (rank === 1) return [{ key: 'misfit', name: words('doesNotFit', { name: field.name }), at: null }];
    if (byNumber) {
      const cacheKey = isPerItem ? `${currencyOfItem(field, node) || 'invalid'}|${value}` : value;
      return once(cacheKey, byNumber, value, node);
    }
    if (field.kind === 'date') return once(value, part === 'month' ? monthGroup : dateGroup, value);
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
