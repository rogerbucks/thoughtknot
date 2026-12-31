// The answers of formulas on the notes of this screen (#3346). The screen and the server work them out with this. A book
// is opened with the notes as they are now, and each answer is worked out once, when it is first asked for.

import { cellOf } from './field-cells.js';
import { Fraction } from './exact-fractions.js';
import { Mistake, NOT_A, canHaveFields, isNumberKind, formulaOf, isEmptyValue } from './field-values.js';
import { FormulaError, checkTotal, fieldsIn, isFormula, parseFormula } from './formula-parse.js';
import { fail, runSteps, toRaw, toWork } from './formula-run.js';
import { wordsFor } from './words.js';

const say = wordsFor('fieldAnswers', {
  goesRoundCircle: 'This goes round in a circle, because it needs its own answer.',
  fieldFormulaNo: 'A field in this formula is no longer there.',
  notAllItems: 'Not all the items inside could be read, so they are not added up.',
  inside: { one: '{name} {why} on {count} item inside.', other: '{name} {why} on {count} items inside.' },
  tooBigWork: 'This is too big to work out.',
  formulaNotOne: 'This formula is not one.',
  thatIsOn: { one: '{why} That is on {count} row.', other: '{why} That is on {count} rows.' },
});

/** The open book of each field. */
const books = new WeakMap();

/**
 * `readProps` gives what a note holds, and `insideOf` the notes in it, or null when not all of them could be read. `answers`
 * are known already, by the ids of the note and the field.
 */
export function openBook({ fields, readProps, insideOf, answers = new Map() }) {
  const props = new Map();
  const book = {
    fields,
    byId: new Map(fields.map((f) => [f.id, f])),
    insideOf,
    answers,
    /** What an answer was before it was rounded to be shown. */
    exact: new Map(),
    steps: new Map(),
    running: new Set(),
  };
  book.propsOf = (node) => {
    if (!props.has(node.id)) props.set(node.id, readProps(node));
    return props.get(node.id);
  };
  for (const field of fields) books.set(field, book);
}

const cellIn = (book, node, field) => cellOf(book.propsOf(node), field);

const find = (book, id) => book.byId.get(id) ?? fail(say('fieldFormulaNo'));

/** Many rows can have the same formula. */
function stepsOf(book, stored) {
  if (!book.steps.has(stored)) book.steps.set(stored, parseFormula(stored));
  return book.steps.get(stored);
}

/** A field that is worked out everywhere is on the notes that have one of its fields, or hold an item that does. */
function isOn(book, node, field, seen = new Set()) {
  if (!canHaveFields(node)) return false;
  const formula = formulaOf(field);
  if (!formula) {
    const cell = cellIn(book, node, field);
    return cell.formula !== null || !isEmptyValue(cell.value);
  }
  const key = `${node.id}|${field.id}`;
  if (seen.has(key)) return false;
  seen.add(key);
  const has = (one, id) => book.byId.has(id) && isOn(book, one, book.byId.get(id), seen);
  const { own, inside } = fieldsIn(stepsOf(book, formula));
  if ([...own].some((id) => has(node, id))) return true;
  if (inside.size === 0) return false;
  const nodes = book.insideOf(node);
  // What is inside could not all be read, and then the answer says so.
  if (!nodes) return node.role === 'container';
  return nodes.some((one) => [...inside].some((id) => has(one, id)));
}

/** The value of a field for another formula. Money counts as it is shown, and any other answer before it was rounded. */
function readExact(book, node, field) {
  const shown = answer(book, node, field);
  const exact = book.exact.get(`${node.id}|${field.id}`);
  return exact instanceof Fraction && isNumberKind(field.kind) && field.kind !== 'money' && !(shown instanceof Mistake)
    ? exact
    : toWork(field, shown);
}

function work(book, node, field, stored) {
  const read = (one, id) => readExact(book, one, find(book, id));
  const inside = (id) => {
    const field = find(book, id);
    const nodes = book.insideOf(node) ?? fail(say('notAllItems'));
    let wrong = 0;
    const values = [];
    for (const one of nodes.filter(canHaveFields)) {
      try {
        values.push(read(one, id));
      } catch (err) {
        if (!(err instanceof Mistake) || err.isLoop) throw err;
        wrong += 1;
      }
    }
    if (wrong > 0)
      fail(
        say('inside', {
          name: field.name,
          why: NOT_A[field.kind] ?? NOT_A.text,
          count: wrong,
        }),
      );
    return values;
  };
  const value = runSteps(stepsOf(book, stored), { own: (id) => read(node, id), inside });
  book.exact.set(`${node.id}|${field.id}`, value);
  return toRaw(field, value);
}

/** The answer, or the Mistake that came up on the way to it. */
function tried(fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof Mistake) return err;
    if (err instanceof FormulaError) return new Mistake(err.message);
    // Either a number with too many digits, or too many formulas that wait for each other.
    if (err instanceof RangeError) return new Mistake(say('tooBigWork'));
    throw err;
  }
}

/** What a field of a note says. A formula gives its answer, or the Mistake in it. */
function answer(book, node, field) {
  const everywhere = formulaOf(field);
  const cell = cellIn(book, node, field);
  const stored = everywhere ?? cell.formula;
  if (stored === null) return cell.value;
  if (!isFormula(stored)) return new Mistake(say('formulaNotOne'));
  const key = `${node.id}|${field.id}`;
  if (book.answers.has(key)) return book.answers.get(key);
  if (book.running.has(key)) return new Mistake(say('goesRoundCircle'), { isLoop: true });
  book.running.add(key);
  const out = tried(() => (everywhere && !isOn(book, node, field) ? null : work(book, node, field, stored)));
  book.running.delete(key);
  book.answers.set(key, out);
  return out;
}

/** What a field of a note says, from what the note holds. While no book is open, that is the value it has. */
export function answerFor(node, field, props) {
  const book = books.get(field);
  if (book) return answer(book, node, field);
  return formulaOf(field) ? null : cellOf(props, field).value;
}

/** Whether a field that is worked out everywhere shows on this note. */
export const isOnNote = (node, field) => {
  const book = books.get(field);
  return Boolean(book) && tried(() => isOn(book, node, field)) !== false;
};

/** A total of the user's own over some rows, as a value of `as`. A value that doesn't fit makes the total a Mistake. */
export function totalOver(fields, nodes, as, stored) {
  const book = fields.length > 0 && books.get(fields[0]);
  if (!book) return null;
  const read = (one, id) => readExact(book, one, find(book, id));
  const own = () => fail('In a total, a field goes in a sum, such as SUM([Cost]).');
  const perRow = (steps) => {
    let wrong = 0;
    let why = '';
    const out = [];
    for (const node of nodes) {
      const one = tried(() => runSteps(steps, { own: (id) => read(node, id), inside: own }));
      if (one instanceof Mistake) [wrong, why] = [wrong + 1, one.why];
      else out.push(one);
    }
    if (wrong > 0) fail(say('thatIsOn', { why, count: wrong }));
    return out;
  };
  return tried(() => {
    const steps = stepsOf(book, stored);
    checkTotal(steps);
    return toRaw(as, runSteps(steps, { own, inside: own, perRow }));
  });
}
