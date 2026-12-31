// The rules that filter and colour the items of a note, and the parts of a value they can look at (#3346). A rule names a
// field by its id. One that is not filled in yet does nothing.

import { dateOf, dayOf, isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { rawOf } from './note-fields-data.js';

export const NAME = Object.freeze({ id: 'name', name: 'Name', kind: 'text' });
export const CHECKED = Object.freeze({ id: 'checked', name: 'Checked', kind: 'yesno', isFixed: true });

/** The parts of a value to go by, besides all of it. */
export const PARTS = Object.freeze({
  date: [['month', 'Month']],
  text: [
    ['word', 'First word'],
    ['number', 'Number in it'],
  ],
});

export const MONTHS = Object.freeze(
  Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(2027, i, 1)).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' }),
  ),
);

/** Exact, also for amounts that a plain number can't hold. */
export function compareNumbers(a, b) {
  const rough = Number(a) - Number(b);
  if (rough !== 0) return rough;
  if (a === b) return 0;
  const digits = (x) => (x.split('.')[1] ?? '').length;
  const scale = Math.max(digits(a), digits(b));
  const whole = (x) => BigInt(x.replace('.', '') + '0'.repeat(scale - digits(x)));
  const [x, y] = [whole(a), whole(b)];
  return x < y ? -1 : Number(x > y);
}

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
    const found = numberIn(value);
    return found === null ? { rank: 1, value, isText: true } : { rank: 0, value: found, isExact: true };
  }
  return { rank: 0, value: part === 'word' ? value.trim().split(/\s+/)[0] : value, isText: true };
}

const FILLED = [
  ['filled', 'is filled in', 0],
  ['empty', 'is empty', 0],
];
/** For each kind of value: what can be asked of it, in words, and how many values that takes. */
const OPS = Object.freeze({
  text: [
    ['has', 'contains', 1],
    ['hasnot', 'does not contain', 1],
    ['is', 'is exactly', 1],
    ['starts', 'starts with', 1],
    ...FILLED,
  ],
  number: [
    ['over', 'is over', 1],
    ['under', 'is under', 1],
    ['least', 'is at least', 1],
    ['most', 'is at most', 1],
    ['between', 'is between', 2],
    ['is', 'is', 1],
    ...FILLED,
  ],
  choice: [['is', 'is', 1], ['isnot', 'is not', 1], ['least', 'is at least', 1], ['most', 'is at most', 1], ...FILLED],
  date: [
    ['week', 'is in the next 7 days', 0],
    ['over', 'is after', 1],
    ['under', 'is before', 1],
    ['between', 'is between', 2],
    ['is', 'is on', 1],
    ...FILLED,
  ],
  month: [['is', 'is', 1], ['isnot', 'is not', 1], ...FILLED],
  yesno: [
    ['yes', 'is yes', 0],
    ['no', 'is not yes', 0],
  ],
});
const TOP = 3;
const COLOUR_OPS = Object.freeze({
  number: [
    ['top', `is in the top ${TOP}`, 0],
    ['low', `is in the lowest ${TOP}`, 0],
    ['above', 'is above average', 0],
    ['shade', 'shades from low to high', 0],
  ],
  text: [['twice', 'appears twice', 0]],
});

/** What a rule compares: the kind of its field, or of the part it looks at. */
export function kindOf(field, part = null) {
  if (part === 'month' || (part === 'number' && field.kind === 'text')) return part;
  if (isNumberKind(field.kind)) return 'number';
  return Object.hasOwn(OPS, field.kind) ? field.kind : 'text';
}

export const opsFor = (field, part, { forColour = false } = {}) => {
  const kind = kindOf(field, part);
  return [...OPS[kind], ...((forColour && COLOUR_OPS[kind]) || [])];
};

const opOf = (rule) => opsFor(rule.field, rule.part, { forColour: true }).find(([op]) => op === rule.op);
export const needs = (rule) => opOf(rule)?.[2] ?? 0;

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

const shortDate = (text) => {
  const day = dayOf(text);
  if (day === null) return text;
  const about = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
  return new Date(`${dateOf(day)}T00:00:00Z`).toLocaleDateString(undefined, about);
};

/** A rule as a person would say it, such as `Cost is over 200`. */
export function ruleWords(rule) {
  const { field, part } = rule;
  const kind = kindOf(field, part);
  const say = (text) => {
    if (!text) return '…';
    if (kind === 'choice') return field.choices.find((c) => c.id === text)?.name ?? '…';
    if (kind === 'month') return MONTHS[Number(text) - 1] ?? '…';
    return kind === 'date' ? shortDate(text) : text;
  };
  const about = part ? ` (${PARTS[field.kind].find(([one]) => one === part)[1].toLowerCase()})` : '';
  const values = [rule.value, rule.to].slice(0, needs(rule)).map(say);
  return [`${field.name}${about}`, opOf(rule)?.[1], values.join(' and ')].filter(Boolean).join(' ');
}
