// The rules that filter and colour the items of a note, and the parts of a value they can look at (#3346). A rule names a
// field by its id. One that is not filled in yet does nothing.

import { compareNumbers } from './exact-decimals.js';
import { dayOf, exactNumber, isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { currencyOfItem } from './money-groups.js';
import { rawOf } from './note-fields-data.js';
import { choiceName } from './known-names.js';
import { isFact } from './record-facts.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteRules', {
  name: 'Name',
  checked: 'Checked',
  month: 'Month',
  word: 'First word',
  number: 'Number in it',
});
/** What can be asked of a value, as it stands in a list to pick from. */
const sayAsk = wordsFor('ruleAsks', {
  has: 'contains',
  hasnot: 'does not contain',
  exactly: 'is exactly',
  starts: 'starts with',
  filled: 'is filled in',
  empty: 'is empty',
  over: 'is over',
  under: 'is under',
  least: 'is at least',
  most: 'is at most',
  between: 'is between',
  is: 'is',
  isnot: 'is not',
  week: 'is in the next 7 days',
  after: 'is after',
  before: 'is before',
  on: 'is on',
  yes: 'is yes',
  no: 'is not yes',
  top: 'is in the top {top}',
  low: 'is in the lowest {top}',
  above: 'is above average',
  shade: 'shades from low to high',
  twice: 'appears twice',
});
/** The same as whole sentences. `name` is the field. */
const sayRule = wordsFor('ruleWords', {
  has: '{name} contains {value}',
  hasnot: '{name} does not contain {value}',
  exactly: '{name} is exactly {value}',
  starts: '{name} starts with {value}',
  filled: '{name} is filled in',
  empty: '{name} is empty',
  over: '{name} is over {value}',
  under: '{name} is under {value}',
  least: '{name} is at least {value}',
  most: '{name} is at most {value}',
  between: '{name} is between {value} and {to}',
  is: '{name} is {value}',
  isnot: '{name} is not {value}',
  week: '{name} is in the next 7 days',
  after: '{name} is after {value}',
  before: '{name} is before {value}',
  on: '{name} is on {value}',
  yes: '{name} is yes',
  no: '{name} is not yes',
  top: '{name} is in the top {top}',
  low: '{name} is in the lowest {top}',
  above: '{name} is above average',
  shade: '{name} shades from low to high',
  twice: '{name} appears twice',
  month: '{name} (month)',
  word: '{name} (first word)',
  number: '{name} (number in it)',
});

export const NAME = Object.freeze({
  id: 'name',
  kind: 'text',
  get name() {
    return say('name');
  },
});
export const CHECKED = Object.freeze({
  id: 'checked',
  kind: 'yesno',
  isFixed: true,
  get name() {
    return say('checked');
  },
});

const PARTS = Object.freeze({ date: ['month'], text: ['word', 'number'] });
/** The parts of a value of this kind to go by, besides all of it, with their names. */
export const partsOf = (kind) => (PARTS[kind] ?? []).map((part) => [part, say(part)]);

const NOTHING = Object.freeze({ rank: 2 });

/** The first number in a text. A line before it is a minus only where no word or number leads up to it, as in INV-2. */
function numberIn(text) {
  const plain = text.replace(/(\d),(?=\d{3}\b)/g, '$1');
  return /(?:(?<![\p{L}\d])-)?\d+(?:\.\d+)?/u.exec(plain)?.[0] ?? null;
}

/** What a note has for a field, ready to compare. `rank` is 1 for what doesn't fit the field, and 2 for nothing. */
export function keyFor(node, field, part = null) {
  if (field === CHECKED) return { rank: 0, value: node.trust_status === 'official' ? 0 : 1 };
  const raw = field === NAME ? node.title : rawOf(node, field);
  if (isEmptyValue(raw)) return NOTHING;
  const { fits, value } = readValue(field, raw);
  if (!fits) return { rank: 1, value, isText: true };
  if (field.kind === 'date') return { rank: 0, value: part === 'month' ? Number(value.slice(5, 7)) : dayOf(value) };
  if (field.kind === 'yesno') return { rank: 0, value: value ? 0 : 1 };
  if (field.kind === 'choice') return { rank: 0, value: field.choices.findIndex((c) => c.id === value) };
  if (isNumberKind(field.kind)) return { rank: 0, value, isExact: true };
  if (part === 'number') {
    // 1.5 and 1.50 are one number.
    const found = exactNumber(numberIn(value));
    return found === null ? { rank: 1, value, isText: true } : { rank: 0, value: found, isExact: true };
  }
  return { rank: 0, value: part === 'word' ? value.trim().split(/\s+/)[0] : value, isText: true };
}

const FILLED = [
  ['filled', 0],
  ['empty', 0],
];
/** For each kind of value: what can be asked of it, how many values that takes, and its words where they differ. */
const OPS = Object.freeze({
  text: [['has', 1], ['hasnot', 1], ['is', 1, 'exactly'], ['starts', 1], ...FILLED],
  number: [['over', 1], ['under', 1], ['least', 1], ['most', 1], ['between', 2], ['is', 1], ...FILLED],
  choice: [['is', 1], ['isnot', 1], ['least', 1], ['most', 1], ...FILLED],
  date: [['week', 0], ['over', 1, 'after'], ['under', 1, 'before'], ['between', 2], ['is', 1, 'on'], ...FILLED],
  month: [['is', 1], ['isnot', 1], ...FILLED],
  yesno: [
    ['yes', 0],
    ['no', 0],
  ],
});
const TOP = 3;
const COLOUR_OPS = Object.freeze({
  number: [
    ['top', 0],
    ['low', 0],
    ['above', 0],
    ['shade', 0],
  ],
  text: [['twice', 0]],
});

/** What a rule compares: the kind of its field, or of the part it looks at. */
export function kindOf(field, part = null) {
  if (part === 'month' || (part === 'number' && field.kind === 'text')) return part;
  if (isNumberKind(field.kind)) return 'number';
  return Object.hasOwn(OPS, field.kind) ? field.kind : 'text';
}

const opsOf = (kind, forColour) => [...OPS[kind], ...((forColour && COLOUR_OPS[kind]) || [])];
/** What can be asked of a field, with the words for it. */
export const opsFor = (field, part, { forColour = false } = {}) =>
  opsOf(kindOf(field, part), forColour).map(([op, , word = op]) => [op, sayAsk(word, { top: TOP })]);

const opOf = (rule) => opsOf(kindOf(rule.field, rule.part), true).find(([op]) => op === rule.op);
export const needs = (rule) => opOf(rule)?.[1] ?? 0;

/** One value of a rule, ready to compare, or null while it is not a value of that kind. */
function wanted({ field, part }, text) {
  const words = typeof text === 'string' ? text.trim() : '';
  if (!words) return null;
  const kind = kindOf(field, part);
  if (kind === 'text') return words.toLowerCase();
  if (kind === 'month') return Number(words) >= 1 && Number(words) <= 12 ? Number(words) : null;
  if (kind === 'choice') {
    const at = field.choices.findIndex((c) => c.id === words);
    return at < 0 ? null : at;
  }
  if (kind === 'date') return dayOf(words);
  const { fits, value } = readValue(field.kind === 'text' ? { kind: 'number' } : field, words);
  return fits ? value : null;
}

const today = () => {
  const now = new Date();
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);
};

const TEXT_TESTS = Object.freeze({
  has: (text, want) => text.includes(want),
  hasnot: (text, want) => !text.includes(want),
  is: (text, want) => text.trim() === want,
  starts: (text, want) => text.trimStart().startsWith(want),
});
const TESTS = Object.freeze({
  over: (by) => by[0] > 0,
  under: (by) => by[0] < 0,
  least: (by) => by[0] >= 0,
  most: (by) => by[0] <= 0,
  is: (by) => by[0] === 0,
  isnot: (by) => by[0] !== 0,
  // Either end can be typed first.
  between: (by) => Math.sign(by[0]) * Math.sign(by[1]) <= 0,
});

/** The rules that look at the other items as well. */
function amongAll({ field, part, op }, nodes) {
  const keys = nodes.map((node) => keyFor(node, field, part)).filter((key) => key.rank === 0);
  const same = (key) => String(key.value).trim().toLowerCase();
  if (op === 'twice') {
    const seen = Map.groupBy(keys, same);
    return (key) => (seen.get(same(key))?.length ?? 0) > 1;
  }
  const values = keys.map((key) => key.value).sort(compareNumbers);
  if (op === 'top') return (key) => compareNumbers(key.value, values.at(-Math.min(TOP, values.length))) >= 0;
  if (op === 'low') return (key) => compareNumbers(key.value, values[Math.min(TOP, values.length) - 1]) <= 0;
  if (op === 'shade') return () => true;
  const middle = values.reduce((sum, x) => sum + Number(x), 0) / values.length;
  return (key) => Number(key.value) > middle;
}

/** Makes the test of a rule, or null while the rule is not filled in. `nodes` are all the items of the note. */
export function testOf(rule, nodes) {
  const { field, part, op } = rule;
  if (!opOf(rule)) return null;
  const key = (node) => keyFor(node, field, part);
  if (op === 'empty') return (node) => key(node).rank === 2;
  if (op === 'filled') return (node) => key(node).rank !== 2;
  if (op === 'yes' || op === 'no') return (node) => (key(node).rank === 0 && key(node).value === 0) === (op === 'yes');
  const isIt = (test) => (node) => {
    const own = key(node);
    return own.rank === 0 && test(own);
  };
  if (op === 'week') {
    const now = today();
    return isIt(({ value }) => value >= now && value <= now + 7);
  }
  if (needs(rule) === 0) return isIt(amongAll(rule, nodes));
  const want = [rule.value, rule.to].slice(0, needs(rule)).map((text) => wanted(rule, text));
  if (want.includes(null)) return null;
  if (kindOf(field, part) === 'text') {
    return (node) => {
      const own = key(node);
      return own.rank === 2 ? op === 'hasnot' : TEXT_TESTS[op](own.value.toLowerCase(), want[0]);
    };
  }
  const compare = (value) => want.map((one) => (typeof one === 'string' ? compareNumbers(value, one) : value - one));
  if (op === 'isnot') return (node) => key(node).rank !== 0 || TESTS.isnot(compare(key(node).value));
  return isIt(({ value }) => TESTS[op](compare(value)));
}

/** Tells how strong the shade of an item is, from 0 to 1. The range is worked out once for all of them. */
export function shadesOf({ field, part }, nodes) {
  const keys = nodes.map((node) => keyFor(node, field, part)).filter((key) => key.rank === 0);
  const amounts = keys.map((key) => Number(key.value));
  const [least, most] = [Math.min(...amounts), Math.max(...amounts)];
  return (node) => (most === least ? 1 : (Number(keyFor(node, field, part).value) - least) / (most - least));
}

const shortDate = (text) => region().day(text);

/** A rule as a person would say it, such as `Cost is over 200`. */
export function ruleWords(rule) {
  const { field, part } = rule;
  const kind = kindOf(field, part);
  const read = (text) => {
    if (!text) return '…';
    if (kind === 'choice')
      return field.choices.find((c) => c.id === text)?.name ?? (isFact(field) ? choiceName(text) : '…');
    if (kind === 'month') return region().months()[Number(text) - 1] ?? '…';
    if (kind === 'number') {
      if (field.kind === 'money') return region().money(text, currencyOfItem(field, null));
      // The number in words such as INV-2027 is part of a name, and has no thousands.
      return region().number(text, { useGrouping: isNumberKind(field.kind) });
    }
    return kind === 'date' ? shortDate(text) : text;
  };
  const name = part ? sayRule(part, { name: field.name }) : field.name;
  const found = opOf(rule);
  if (!found) return name;
  const [op, , word = op] = found;
  return sayRule(word, { name, value: read(rule.value), to: read(rule.to), top: TOP });
}
