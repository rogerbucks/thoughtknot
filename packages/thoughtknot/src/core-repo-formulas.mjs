// Checks a formula before it is stored on a note (#3346): it has to be readable, name fields that are there, and not need
// its own answer. What it works out to is never stored.
import { answerFor, openBook } from '../web/field-answers.js';
import { Mistake } from '../web/field-values.js';
import { FormulaError, fieldsIn, parseFormula, storedFormula } from '../web/formula-parse.js';
import { HAS_FIELDS } from './core-repo-fields-kept.mjs';
import { Refusal } from './schema.mjs';

/** The text to store for a formula that was typed, with an id for each name. An assistant sends names, and a screen ids. */
export function readFormula(text, fields) {
  try {
    return storedFormula(text, fields);
  } catch (err) {
    if (err instanceof FormulaError) throw new Refusal('schema', err.message);
    throw err;
  }
}

/** The ids of the fields in a stored formula. */
export function fieldsOfFormula(stored) {
  const { own, inside } = fieldsIn(parseFormula(stored));
  return [...own, ...inside];
}

/** What a book needs to work out answers from the notes as they are in the vault. */
export function bookOf(db, fields) {
  const read = db.prepare(`SELECT n.* FROM nodes n JOIN placements p ON p.child_id = n.id
    WHERE p.parent_id = ? AND p.deleted_at IS NULL AND n.deleted_at IS NULL AND ${HAS_FIELDS} GROUP BY n.id`);
  return { fields, readProps: (node) => JSON.parse(node.properties_json), insideOf: (node) => read.all(node.id) };
}

/** Whether stored text can be read as a formula, with fields that are there. */
export function canWork(stored, fields) {
  try {
    return fieldsOfFormula(stored).every((id) => fields.some((f) => f.id === id));
  } catch (err) {
    if (err instanceof FormulaError) return false;
    throw err;
  }
}

/** Refuses formulas that go round in a circle. It looks at the notes as they were just written, before that is kept. */
export function refuseLoops(db, fields, cells) {
  openBook(bookOf(db, fields));
  for (const { node, field } of cells) {
    const answer = answerFor(node, field, JSON.parse(node.properties_json)[field.key]);
    if (answer instanceof Mistake && answer.isLoop) {
      throw new Refusal('schema', `This formula would go round in a circle: ${field.name} would need its own answer.`);
    }
  }
}
