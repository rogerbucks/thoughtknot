// Reads a formula, such as `=[Cost] * [Quantity]`, into steps (#3346). It never runs as code. A field is named in square
// brackets. What is stored has the id of the field there, so renaming a field changes no formula.

import { Fraction } from './exact-fractions.js';
import { exactNumber } from './field-values.js';
import { wordsFor } from './words.js';

const say = wordsFor('formulaFaults', {
  tooLong: 'A formula can have {most} characters at most.',
  bracket: 'A square bracket is missing.',
  quote: 'A quote mark is missing.',
  straight: 'Use straight quote marks, like "this".',
  cantUse: '"{sign}" can\'t be used in a formula.',
  bigNumber: 'That number is too long.',
  tooDeep: 'This formula has too many brackets inside each other.',
  twoAtOnce: 'Compare two things at a time, and join them with AND.',
  atEnd: 'Something is missing at the end.',
  before: 'Something is missing before "{sign}".',
  closing: 'A closing bracket is missing.',
  insideAlone: 'Put "inside" in a sum, such as SUM(inside [Cost]).',
  noCall: 'There is no calculation called {name}. A field goes in brackets: [{name}].',
  needsBrackets: '{name} needs brackets after it, such as {name}([Cost]).',
  comma: 'A comma or a closing bracket is missing before {sign}.',
  needsValue: '{name} needs a value.',
  needsTest: '{name} needs a test and an answer.',
  tooMany: '{name} takes {most} values at most.',
  cantInside: '{name} can\'t use "inside". Put it in a sum, such as SUM(inside [Cost]).',
  afterInside: 'After "inside" comes a field, such as inside [Cost].',
  empty: 'The formula is empty.',
  doesntFit: "{sign} doesn't fit there.",
  noField: 'There is no field called {name}.',
  noName: 'A field is missing between the brackets.',
  gone: 'deleted field',
  rows: 'A total goes over the rows of the table, so leave out "inside".',
  needsSum: 'In a total, a field goes in a sum, such as SUM([Cost]).',
});

/** `sign` is there when a comma is missing before it, because some languages have a semicolon in its place. */
export class FormulaError extends Error {
  constructor(text, sign = null) {
    super(text);
    this.sign = sign;
  }
}
const refuse = (text, sign) => {
  throw new FormulaError(text, sign);
};

/** As the user sees it. What is stored has an id for each name, and is longer. */
const MOST_LETTERS = 2000;
const MOST_STORED = 100_000;
const MOST_DEEP = 40;
/** Each calculation, with how many values it takes. */
export const CALLS = Object.freeze({
  SUM: [1, Infinity],
  AVERAGE: [1, Infinity],
  MIN: [1, Infinity],
  MAX: [1, Infinity],
  COUNT: [1, Infinity],
  PRODUCT: [1, Infinity],
  ROUND: [1, 2],
  IF: [2, 3],
  AND: [1, Infinity],
  OR: [1, Infinity],
});
/** The ones that can take a field of all the items inside. */
export const OVER_MANY = Object.freeze(['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'PRODUCT']);

const TOKEN =
  /\s*(?:(\[[^[\]]*\])|"((?:[^"]|"")*)"|(\d+(?:\.\d*)?|\.\d+)|([\p{L}_][\p{L}\d_]*)|(<=|>=|<>|[-−+*×/÷=<>(),%≤≥≠]))/uy;
const SAME = Object.freeze({ '−': '-', '×': '*', '÷': '/', '≤': '<=', '≥': '>=', '≠': '<>' });

function readTokens(text) {
  const out = [];
  TOKEN.lastIndex = 0;
  const end = text.trimEnd().length;
  while (TOKEN.lastIndex < end) {
    const from = TOKEN.lastIndex;
    const m = TOKEN.exec(text);
    if (!m) {
      const rest = text.slice(from).trim();
      if (rest[0] === '[') refuse(say('bracket'));
      if (/^["“”]/.test(rest)) refuse(say(rest[0] === '"' ? 'quote' : 'straight'));
      refuse(say('cantUse', { sign: [...rest][0] }));
    }
    const [, field, words, number, name, sign] = m;
    if (field !== undefined) out.push({ is: 'field', name: field.slice(1, -1).trim() });
    else if (words !== undefined) out.push({ is: 'words', words: words.replaceAll('""', '"') });
    else if (number !== undefined) out.push({ is: 'number', number: exactNumber(number) ?? refuse(say('bigNumber')) });
    else if (name !== undefined) out.push({ is: 'name', name });
    else out.push({ is: 'sign', sign: SAME[sign] ?? sign });
  }
  return out;
}

const said = (token) => {
  if (!token) return null;
  if (token.is === 'field') return `[${token.name}]`;
  if (token.is === 'words') return `"${token.words}"`;
  return token.number ?? token.name ?? token.sign;
};

/** Reads by the usual order: brackets, minus, times, plus, comparing, AND, OR. */
class Reader {
  constructor(tokens, idOf) {
    Object.assign(this, { tokens, idOf, at: 0, deep: 0 });
  }

  get next() {
    return this.tokens[this.at];
  }

  sign(...signs) {
    if (this.next?.is !== 'sign' || !signs.includes(this.next.sign)) return null;
    return this.tokens[this.at++].sign;
  }

  word(word) {
    if (this.next?.is !== 'name' || this.next.name.toUpperCase() !== word) return false;
    this.at += 1;
    return true;
  }

  chain(read, take) {
    let left = read();
    for (let op = take(); op; op = take()) left = { is: 'op', op, left, right: read() };
    return left;
  }

  all() {
    this.deep += 1;
    if (this.deep > MOST_DEEP) refuse(say('tooDeep'));
    const both = () =>
      this.chain(
        () => this.compared(),
        () => this.word('AND') && 'AND',
      );
    const out = this.chain(both, () => this.word('OR') && 'OR');
    this.deep -= 1;
    return out;
  }

  compared() {
    const signs = ['=', '<>', '<=', '>=', '<', '>'];
    const left = this.added();
    const op = this.sign(...signs);
    if (!op) return left;
    const right = this.added();
    if (this.sign(...signs)) refuse(say('twoAtOnce'));
    return { is: 'op', op, left, right };
  }

  added() {
    return this.chain(
      () => this.multiplied(),
      () => this.sign('+', '-'),
    );
  }

  multiplied() {
    return this.chain(
      () => this.signed(),
      () => this.sign('*', '/'),
    );
  }

  signed() {
    let isMinus = false;
    for (let sign = this.sign('-', '+'); sign; sign = this.sign('-', '+')) isMinus = isMinus !== (sign === '-');
    const of = this.one();
    const value = this.sign('%') ? { is: 'percent', of } : of;
    return isMinus ? { is: 'minus', of: value } : value;
  }

  one() {
    const token = this.next;
    if (!token) refuse(say('atEnd'));
    this.at += 1;
    if (token.is === 'number') return { is: 'value', value: Fraction.of(token.number) };
    if (token.is === 'words') return { is: 'value', value: token.words };
    if (token.is === 'field') return { is: 'field', id: this.idOf(token.name) };
    if (token.is === 'name') return this.call(token.name);
    if (token.sign !== '(') refuse(say('before', { sign: token.sign }));
    const inside = this.all();
    if (!this.sign(')')) refuse(say('closing'));
    return inside;
  }

  call(typed) {
    const name = typed.toUpperCase();
    if (name === 'INSIDE') refuse(say('insideAlone'));
    if (!Object.hasOwn(CALLS, name)) refuse(say('noCall', { name: typed }));
    if (!this.sign('(')) refuse(say('needsBrackets', { name }));
    const values = [];
    if (!this.sign(')')) {
      do values.push(this.value(name));
      while (this.sign(','));
      if (!this.sign(')')) {
        const at = said(this.next);
        if (at) refuse(say('comma', { sign: at }), at);
        refuse(say('closing'));
      }
    }
    const [least, most] = CALLS[name];
    if (values.length < least) refuse(say(least === 1 ? 'needsValue' : 'needsTest', { name }));
    if (values.length > most) refuse(say('tooMany', { name, most }));
    return { is: 'call', name, values };
  }

  value(name) {
    if (this.next?.is !== 'name' || this.next.name.toUpperCase() !== 'INSIDE') return this.all();
    if (!OVER_MANY.includes(name)) refuse(say('cantInside', { name }));
    this.at += 1;
    if (this.next?.is !== 'field') refuse(say('afterInside'));
    return { is: 'inside', id: this.idOf(this.tokens[this.at++].name) };
  }
}

export const isFormula = (raw) => typeof raw === 'string' && raw.startsWith('=') && raw.length > 1;

/** Reads a stored formula. Throws a FormulaError that says what is wrong with it. */
export function parseFormula(text, idOf = (id) => id) {
  if (text.length > MOST_STORED) refuse(say('tooLong', { most: String(MOST_LETTERS) }));
  const tokens = readTokens(text.replace(/^\s*=/, ''));
  if (tokens.length === 0) refuse(say('empty'));
  const reader = new Reader(tokens, idOf);
  const steps = reader.all();
  if (reader.next) refuse(say('doesntFit', { sign: said(reader.next) }));
  return steps;
}

const swapNames = (text, swap) =>
  text.replace(/"(?:[^"]|"")*"|\[([^[\]]*)\]/g, (all, name) => (name === undefined ? all : `[${swap(name.trim())}]`));

/** What is stored for what was typed: each name becomes the id of its field. Throws when it can't be read. */
export function storedFormula(typed, fields) {
  const idOf = (name) => {
    const low = name.toLowerCase();
    // `Cost` and `cost` can both be there, so the name as it is written comes first.
    const found =
      fields.find((f) => f.name === name) ??
      fields.find((f) => f.name.toLowerCase() === low) ??
      fields.find((f) => f.id === name);
    return found?.id ?? refuse(name ? say('noField', { name }) : say('noName'));
  };
  parseFormula(typed, idOf);
  const stored = `=${swapNames(typed.trim().replace(/^=/, ''), idOf).trim()}`;
  if (shownFormula(stored, fields).length > MOST_LETTERS) refuse(say('tooLong', { most: String(MOST_LETTERS) }));
  return stored;
}

/** What the user sees of a stored formula. */
export const shownFormula = (stored, fields) =>
  swapNames(stored, (id) => fields.find((f) => f.id === id)?.name ?? say('gone'));

/** Refuses a total that names a field outside a sum. There are many rows, so on its own a field has no single value. */
export function checkTotal(steps) {
  const walk = (one, isIn) => {
    if (one.is === 'inside') refuse(say('rows'));
    if (one.is === 'field' && !isIn) refuse(say('needsSum'));
    const now = isIn || (one.is === 'call' && OVER_MANY.includes(one.name));
    for (const next of [one.of, one.left, one.right, ...(one.values ?? [])]) if (next) walk(next, now);
  };
  walk(steps, false);
}

/** The fields that a formula uses, by id: of the item itself, and of what is inside it. */
export function fieldsIn(steps) {
  const out = { own: new Set(), inside: new Set() };
  const walk = (one) => {
    if (one.is === 'field') out.own.add(one.id);
    if (one.is === 'inside') out.inside.add(one.id);
    for (const next of [one.of, one.left, one.right, ...(one.values ?? [])]) if (next) walk(next);
  };
  walk(steps);
  return out;
}
