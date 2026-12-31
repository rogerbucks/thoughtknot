// Reads a formula, such as `=[Cost] * [Quantity]`, into steps (#3346). It never runs as code. A field is named in square
// brackets. What is stored has the id of the field there, so renaming a field changes no formula.

import { Fraction } from './exact-fractions.js';
import { exactNumber } from './field-values.js';

export class FormulaError extends Error {}
const TOO_LONG = 'A formula can have 2000 characters at most.';
const refuse = (text) => {
  throw new FormulaError(text);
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
      if (rest[0] === '[') refuse('A square bracket is missing.');
      if (/^["“”]/.test(rest))
        refuse(rest[0] === '"' ? 'A quote mark is missing.' : 'Use straight quote marks, like "this".');
      refuse(`"${[...rest][0]}" can't be used in a formula.`);
    }
    const [, field, words, number, name, sign] = m;
    if (field !== undefined) out.push({ is: 'field', name: field.slice(1, -1).trim() });
    else if (words !== undefined) out.push({ is: 'words', words: words.replaceAll('""', '"') });
    else if (number !== undefined)
      out.push({ is: 'number', number: exactNumber(number) ?? refuse('That number is too long.') });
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
    if (this.deep > MOST_DEEP) refuse('This formula has too many brackets inside each other.');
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
    if (this.sign(...signs)) refuse('Compare two things at a time, and join them with AND.');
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
    if (!token) refuse('Something is missing at the end.');
    this.at += 1;
    if (token.is === 'number') return { is: 'value', value: Fraction.of(token.number) };
    if (token.is === 'words') return { is: 'value', value: token.words };
    if (token.is === 'field') return { is: 'field', id: this.idOf(token.name) };
    if (token.is === 'name') return this.call(token.name);
    if (token.sign !== '(') refuse(`Something is missing before "${token.sign}".`);
    const inside = this.all();
    if (!this.sign(')')) refuse('A closing bracket is missing.');
    return inside;
  }

  call(typed) {
    const name = typed.toUpperCase();
    if (name === 'INSIDE') refuse('Put "inside" in a sum, such as SUM(inside [Cost]).');
    if (!Object.hasOwn(CALLS, name))
      refuse(`There is no calculation called ${typed}. A field goes in brackets: [${typed}].`);
    if (!this.sign('(')) refuse(`${name} needs brackets after it, such as ${name}([Cost]).`);
    const values = [];
    if (!this.sign(')')) {
      do values.push(this.value(name));
      while (this.sign(','));
      if (!this.sign(')')) {
        const at = said(this.next);
        refuse(at ? `A comma or a closing bracket is missing before ${at}.` : 'A closing bracket is missing.');
      }
    }
    const [least, most] = CALLS[name];
    if (values.length < least) refuse(least === 1 ? `${name} needs a value.` : `${name} needs a test and an answer.`);
    if (values.length > most) refuse(`${name} takes ${most} values at most.`);
    return { is: 'call', name, values };
  }

  value(name) {
    if (this.next?.is !== 'name' || this.next.name.toUpperCase() !== 'INSIDE') return this.all();
    if (!OVER_MANY.includes(name)) refuse(`${name} can't use "inside". Put it in a sum, such as SUM(inside [Cost]).`);
    this.at += 1;
    if (this.next?.is !== 'field') refuse('After "inside" comes a field, such as inside [Cost].');
    return { is: 'inside', id: this.idOf(this.tokens[this.at++].name) };
  }
}

export const isFormula = (raw) => typeof raw === 'string' && raw.startsWith('=') && raw.length > 1;

/** Reads a stored formula. Throws a FormulaError that says what is wrong with it. */
export function parseFormula(text, idOf = (id) => id) {
  if (text.length > MOST_STORED) refuse(TOO_LONG);
  const tokens = readTokens(text.replace(/^\s*=/, ''));
  if (tokens.length === 0) refuse('The formula is empty.');
  const reader = new Reader(tokens, idOf);
  const steps = reader.all();
  if (reader.next) refuse(`${said(reader.next)} doesn't fit there.`);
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
    return found?.id ?? refuse(name ? `There is no field called ${name}.` : 'A field is missing between the brackets.');
  };
  parseFormula(typed, idOf);
  const stored = `=${swapNames(typed.trim().replace(/^=/, ''), idOf).trim()}`;
  if (shownFormula(stored, fields).length > MOST_LETTERS) refuse(TOO_LONG);
  return stored;
}

/** What the user sees of a stored formula. */
export const shownFormula = (stored, fields) =>
  swapNames(stored, (id) => fields.find((f) => f.id === id)?.name ?? 'deleted field');

/** Refuses a total that names a field outside a sum. There are many rows, so on its own a field has no single value. */
export function checkTotal(steps) {
  const walk = (one, isIn) => {
    if (one.is === 'inside') refuse('A total goes over the rows of the table, so leave out "inside".');
    if (one.is === 'field' && !isIn) refuse('In a total, a field goes in a sum, such as SUM([Cost]).');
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
