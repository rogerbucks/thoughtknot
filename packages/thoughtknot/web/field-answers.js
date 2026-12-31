// The answers of formulas on the notes of this screen (#3346). The screen and the server work them out with this. A book
// is opened with the notes as they are now, and each answer is worked out once, when it is first asked for.

import { Fraction } from './exact-fractions.js';
import { Mistake, NOT_A, canHaveFields, isNumberKind, takesFormula } from './field-values.js';
import { FormulaError, isFormula, parseFormula, shownFormula } from './formula-parse.js';
import { fail, runSteps, toRaw, toWork } from './formula-run.js';

const LOOP = 'This goes round in a circle, because it needs its own answer.';
/** The open book of each field. */
const books = new WeakMap();

/** `readProps` gives what a note holds, and `insideOf` the notes in it, or null when not all of them could be read. */
export function openBook({ fields, readProps, insideOf }) {
  const props = new Map();
  const book = {
    fields,
    byId: new Map(fields.map((f) => [f.id, f])),
    insideOf,
    answers: new Map(),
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

const storedIn = (book, node, field) => {
  const props = book.propsOf(node);
  return Object.hasOwn(props, field.key) ? props[field.key] : null;
};

/** The value of a field for another formula. Money counts as it is shown, and any other answer before it was rounded. */
function readExact(book, node, field) {
  const shown = answer(book, node, field);
  const exact = book.exact.get(`${node.id}|${field.id}`);
  return exact instanceof Fraction && isNumberKind(field.kind) && field.kind !== 'money' && !(shown instanceof Mistake)
    ? exact
    : toWork(field, shown);
}

function work(book, node, field, stored) {
  const find = (id) => book.byId.get(id) ?? fail('A field in this formula is no longer there.');
  const read = (one, id) => readExact(book, one, find(id));
  const inside = (id) => {
    const field = find(id);
    const nodes = book.insideOf(node) ?? fail('Not all the items inside could be read, so they are not added up.');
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
      fail(`${field.name} ${NOT_A[field.kind] ?? NOT_A.text} on ${wrong} ${wrong === 1 ? 'item' : 'items'} inside.`);
    return values;
  };
  // Many rows can have the same formula.
  if (!book.steps.has(stored)) book.steps.set(stored, parseFormula(stored));
  const value = runSteps(book.steps.get(stored), { own: (id) => read(node, id), inside });
  book.exact.set(`${node.id}|${field.id}`, value);
  return toRaw(field, value);
}

/** What a field of a note says. A formula gives its answer, or the Mistake in it. */
function answer(book, node, field) {
  const stored = storedIn(book, node, field);
  if (!isFormula(stored)) return stored;
  // Another kind of field holds it as text, with the names in it.
  if (!takesFormula(field)) return shownFormula(stored, book.fields);
  const key = `${node.id}|${field.id}`;
  if (book.answers.has(key)) return book.answers.get(key);
  if (book.running.has(key)) return new Mistake(LOOP, { isLoop: true });
  book.running.add(key);
  let out;
  try {
    out = work(book, node, field, stored);
  } catch (err) {
    if (err instanceof Mistake) out = err;
    else if (err instanceof FormulaError) out = new Mistake(err.message);
    // Either a number with too many digits, or too many formulas that wait for each other.
    else if (err instanceof RangeError) out = new Mistake('This is too big to work out.');
    else throw err;
  } finally {
    book.running.delete(key);
  }
  book.answers.set(key, out);
  return out;
}

/** The answer of a stored formula, or what is stored while no book is open for this field. */
export function answerFor(node, field, stored) {
  const book = isFormula(stored) && books.get(field);
  return book ? answer(book, node, field) : stored;
}
