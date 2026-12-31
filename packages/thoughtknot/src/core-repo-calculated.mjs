// Checks the formula of a field that is worked out on every note (#3346). The field holds the formula, and the notes hold
// nothing for it. It is refused when it would hide values that are there, or when it needs its own answer.
import { FORMULAS } from '../web/field-cells.js';
import { answerFor, openBook } from '../web/field-answers.js';
import { Mistake, formulaOf } from '../web/field-values.js';
import { fieldsIn, isFormula, parseFormula } from '../web/formula-parse.js';
import { bookOf, readFormula } from './core-repo-formulas.mjs';
import { HAS_FIELDS } from './core-repo-fields-kept.mjs';
import { Refusal } from './schema.mjs';

const circle = (name) =>
  new Refusal('schema', `This formula would go round in a circle: ${name} would need its own answer.`);

/** The calculated fields that this one needs on the same note, all the way down. */
function needsItself(field, byId) {
  const seen = new Set();
  const visit = (one) => {
    const formula = one && formulaOf(one);
    if (!formula) return false;
    for (const id of fieldsIn(parseFormula(formula)).own) {
      if (id === field.id) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      if (visit(byId.get(id))) return true;
    }
    return false;
  };
  return visit(field);
}

/**
 * The settings to store for a field with a formula. `field` is what it will be, `fields` are all of them as they are, and
 * `used` is how many notes have a value of their own for it. `was` is the formula it has, and that one can name a field
 * that was deleted since.
 */
export function readCalculated(db, field, fields, used, was = null) {
  const { formula, ...rest } = field.settings;
  if (formula === undefined || formula === null) return rest;
  if (field.kind === 'choice')
    throw new Refusal('schema', 'A choice is picked from a list, so it can not hold a formula.');
  if (rest.start || rest.end || fields.some((f) => [f.settings.start, f.settings.end].includes(field.id))) {
    throw new Refusal('schema', 'Linked dates work each other out, so they can not hold a formula.');
  }
  if (formula === was) return field.settings;
  if (used > 0) {
    const where = used === 1 ? '1 note has' : `${used} notes have`;
    throw new Refusal('conflict', `${where} a value for "${field.name}" already. Make a new field for the formula.`);
  }
  if (!isFormula(typeof formula === 'string' ? formula.trim() : formula)) {
    throw new Refusal('schema', 'A formula starts with "=".');
  }
  const stored = readFormula(formula, fields);
  const { own, inside } = fieldsIn(parseFormula(stored));
  if (own.size + inside.size === 0) throw new Refusal('schema', 'Put a field in the formula, such as [Cost].');
  const next = { ...field, settings: { ...rest, formula: stored } };
  refuseCircles(db, next, fields);
  return next.settings;
}

/** Refuses a formula for every note that would need its own answer, by itself or through what a note holds. */
export function refuseCircles(db, next, fields) {
  const all = [...fields.filter((f) => f.id !== next.id), next];
  if (needsItself(next, new Map(all.map((f) => [f.id, f])))) throw circle(next.name);
  // One note can have a formula of its own that needs this field.
  const nodes = db
    .prepare(
      `SELECT n.* FROM nodes n WHERE n.deleted_at IS NULL AND ${HAS_FIELDS} AND json_type(n.properties_json, '$.${FORMULAS}') = 'object'`,
    )
    .all();
  openBook(bookOf(db, all));
  for (const node of nodes) {
    const answer = answerFor(node, next, {});
    if (answer instanceof Mistake && answer.isLoop) throw circle(`${next.name} on "${node.title || node.id}"`);
  }
}
