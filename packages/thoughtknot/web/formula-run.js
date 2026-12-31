// Works out a formula for one item (#3346). Empty stays empty and never counts as zero, and what can't be worked out is a
// Mistake that says why in plain words.

import { Fraction } from './exact-fractions.js';
import { Mistake, currencyDigits, dateOf, dayOf, isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { isNotKind } from './field-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('formulaAnswers', {
  tooFar: 'That date is too far away.',
  number: 'a number',
  date: 'a date',
  yesno: 'yes or no',
  words: 'words',
  holdsNumbers: 'This works out to {what}, and {name} holds numbers.',
  holdsDates: 'This works out to {what}, and {name} holds dates.',
  holdsYesno: 'This works out to {what}, and {name} holds yes or no.',
  tooBig: 'This is too big to work out.',
  needsNumber: 'This needs a number, and got {what}.',
  needsYesno: 'This needs yes or no, and got {what}.',
  twoDates: "Two dates can't be added.",
  wholeDays: 'A date moves by whole days.',
  cantCompare: "Can't compare {what} with {other}.",
  digits: 'ROUND takes 0 to 20 digits after the point.',
  byNothing: "Can't divide by 0.",
});
/** An answer that its field can't hold, by the kind of the field. */
const sayNotFit = wordsFor('formulaDoesNotFit', {
  number: 'This works out to {answer}, which is not a number.',
  money: 'This works out to {answer}, which is not an amount in this currency.',
  duration: 'This works out to {answer}, which is not a number of days, from 1.',
});

const HUNDRED = new Fraction(100n);
const DAYS = Object.freeze({ least: -719_162, most: 2_932_896 });

export const fail = (why, more) => {
  throw new Mistake(why, more);
};

/** A date in a formula: days since 1970. Taking one from another gives a number of days. */
class Day {
  constructor(day) {
    this.day = day;
    if (day < DAYS.least || day > DAYS.most) fail(say('tooFar'));
  }
}

/** A stored value, ready to work with. 40 in a percentage counts as 0.4. */
export function toWork(field, raw) {
  if (raw instanceof Mistake) throw raw;
  if (isEmptyValue(raw)) return null;
  const { fits, value } = readValue(field, raw);
  if (!fits) fail(isNotKind(field.kind, field.name));
  if (field.kind === 'percent') return Fraction.of(value).over(HUNDRED);
  if (isNumberKind(field.kind)) return Fraction.of(value);
  if (field.kind === 'date') return new Day(dayOf(value));
  if (field.kind === 'choice') return field.choices.find((c) => c.id === value).name;
  return value;
}

const nameOf = (value) => {
  if (value instanceof Fraction) return say('number');
  if (value instanceof Day) return say('date');
  return say(typeof value === 'boolean' ? 'yesno' : 'words');
};

/** An answer as a value of its field, the way it would be stored. Money is rounded once, to what can be paid. */
export function toRaw(field, value) {
  if (value === null || value === '') return null;
  const wrong = (key) => fail(say(key, { what: nameOf(value), name: field.name }));
  if (isNumberKind(field.kind)) {
    if (!(value instanceof Fraction)) wrong('holdsNumbers');
    if (field.kind === 'percent') return String(value.times(HUNDRED));
    const out = String(field.kind === 'money' ? value.rounded(currencyDigits(field.settings?.currency)) : value);
    if (out.length > 40) fail(say('tooBig'));
    if (!readValue(field, out).fits) fail(sayNotFit(field.kind, { answer: out }));
    return out;
  }
  if (field.kind === 'date') return value instanceof Day ? dateOf(value.day) : wrong('holdsDates');
  if (field.kind === 'yesno') return typeof value === 'boolean' ? value : wrong('holdsYesno');
  if (value instanceof Day) return dateOf(value.day);
  // This is kept with the note and can be compared, so it is the same in every language.
  // eslint-disable-next-line thoughtknot/words-in-a-list -- stored
  return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value);
}

const number = (value) => (value instanceof Fraction ? value : fail(say('needsNumber', { what: nameOf(value) })));

function add(op, a, b) {
  if (a instanceof Day && b instanceof Day) {
    return op === '-' ? new Fraction(BigInt(a.day - b.day)) : fail(say('twoDates'));
  }
  if (!(a instanceof Day)) {
    if (b instanceof Day && op === '+') return add('+', b, a);
    return op === '+' ? number(a).plus(number(b)) : number(a).minus(number(b));
  }
  if (!number(b).isWhole) fail(say('wholeDays'));
  return new Day(a.day + Number(b.n) * (op === '-' ? -1 : 1));
}

const TESTS = Object.freeze({
  '=': (by) => by === 0,
  '<>': (by) => by !== 0,
  '<': (by) => by < 0,
  '>': (by) => by > 0,
  '<=': (by) => by <= 0,
  '>=': (by) => by >= 0,
});

/** Words beside a date or a yes or no are read as one, so `[Done] = "yes"` works. */
function alike(value, other) {
  if (typeof value !== 'string') return value;
  if (other instanceof Day && dayOf(value) !== null) return new Day(dayOf(value));
  if (typeof other === 'boolean') return readValue({ kind: 'yesno' }, value).value;
  return value;
}

function order(a, b) {
  if (a instanceof Fraction && b instanceof Fraction) return a.compare(b);
  if (a instanceof Day && b instanceof Day) return Math.sign(a.day - b.day);
  if (typeof a !== typeof b || typeof a === 'object') fail(say('cantCompare', { what: nameOf(a), other: nameOf(b) }));
  if (typeof a === 'boolean') return Number(a) - Number(b);
  const [x, y] = [a.trim().toLowerCase(), b.trim().toLowerCase()];
  return x === y ? 0 : x < y ? -1 : 1;
}

function compare(op, a, b) {
  // `[Cost] = ""` asks if it is empty. Any other comparison with nothing has no answer.
  if ((a ?? '') === '' || (b ?? '') === '') {
    const isBoth = (a ?? '') === (b ?? '');
    const isAsked = a === '' || b === '';
    if (!isAsked || !['=', '<>'].includes(op)) return null;
    return isBoth === (op === '=');
  }
  return TESTS[op](order(alike(a, b), alike(b, a)));
}

const yesNo = (value) =>
  value === null || typeof value === 'boolean' ? value : fail(say('needsYesno', { what: nameOf(value) }));

/** AND is settled by one no and OR by one yes. Otherwise nothing among them leaves it empty. */
function join(op, values) {
  const settles = op === 'OR';
  let out = !settles;
  for (const get of values) {
    const value = yesNo(get());
    if (value === settles) return settles;
    if (value === null) out = null;
  }
  return out;
}

const OVER = Object.freeze({
  SUM: (all) => all.map(number).reduce((sum, x) => sum.plus(x)),
  AVERAGE: (all) => OVER.SUM(all).over(new Fraction(BigInt(all.length))),
  PRODUCT: (all) => all.map(number).reduce((sum, x) => sum.times(x)),
  MIN: (all) => all.reduce((least, x) => (order(x, least) < 0 ? x : least)),
  MAX: (all) => all.reduce((most, x) => (order(x, most) > 0 ? x : most)),
});

function call({ name, values }, get, many) {
  if (name === 'IF') {
    const is = yesNo(get(values[0]));
    if (is === null) return null;
    return is ? get(values[1]) : values[2] ? get(values[2]) : null;
  }
  const lazy = values.map((one) => () => get(one));
  if (name === 'AND' || name === 'OR') return join(name, lazy);
  if (name === 'ROUND') {
    const [value, digits = new Fraction(0n)] = lazy.map((one) => one());
    if (value === null || digits === null) return null;
    const by = Number(number(digits).n);
    if (!digits.isWhole || by < 0 || by > 20) fail(say('digits'));
    return number(value).rounded(by);
  }
  const all = values.flatMap((one) => many(one) ?? [get(one)]).filter((x) => (x ?? '') !== '');
  if (name === 'COUNT') return new Fraction(BigInt(all.length));
  return all.length === 0 ? null : OVER[name](all);
}

/**
 * Works out the steps. `own` gives a field of the item itself, and `inside` that field of all the items in it. For a
 * total, `perRow` works out what is in a sum once for each row.
 */
export function runSteps(steps, { own, inside, perRow = null }) {
  const many = (one) => {
    if (one.is === 'inside') return inside(one.id);
    return perRow && one.is !== 'value' ? perRow(one) : null;
  };
  const get = (one) => {
    if (one.is === 'value') return one.value;
    if (one.is === 'field') return own(one.id);
    if (one.is === 'call') return call(one, get, many);
    if (one.is === 'minus' || one.is === 'percent') {
      const value = get(one.of);
      if (value === null) return null;
      return one.is === 'percent' ? number(value).over(HUNDRED) : new Fraction(0n).minus(number(value));
    }
    const { op } = one;
    if (op === 'AND' || op === 'OR') return join(op, [() => get(one.left), () => get(one.right)]);
    const [a, b] = [get(one.left), get(one.right)];
    if (Object.hasOwn(TESTS, op)) return compare(op, a, b);
    if ((a ?? '') === '' || (b ?? '') === '') return null;
    if (op === '+' || op === '-') return add(op, a, b);
    if (op === '*') return number(a).times(number(b));
    return number(a).over(number(b)) ?? fail(say('byNothing'));
  };
  return get(steps);
}
