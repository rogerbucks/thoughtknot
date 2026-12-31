// Where a formula of one note is kept (#3346): under `_formulas`, beside the value, with the answer it had when it was last
// saved. That answer is the value too, so a version of the app that knows no formulas still shows it. When the two no
// longer say the same, something was typed over it, and what was typed wins. The formula then waits until the user decides.

import { isEmptyValue, takesFormula } from './field-values.js';
import { isFormula } from './formula-parse.js';

export const FORMULAS = '_formulas';
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const own = (from, key) => (isObject(from) && Object.hasOwn(from, key) ? from[key] : null);
const same = (a, b) => (isEmptyValue(a) ? isEmptyValue(b) : a === b);

/** What a note has for a field: a value, and the formula it comes from. `waiting` is one that was typed over. */
export function cellOf(props, field) {
  const value = own(props, field.key);
  const kept = takesFormula(field) ? own(own(props, FORMULAS), field.key) : null;
  const text = own(kept, 'text');
  if (!isFormula(text)) return { value, formula: null, waiting: null };
  return same(value, own(kept, 'answer'))
    ? { value, formula: text, waiting: null }
    : { value, formula: null, waiting: text };
}

/** The answer that a formula had when it was last saved. */
export const lastAnswer = (props, field) => own(own(own(props, FORMULAS), field.key), 'answer');

/** The properties with this value for a field, and with this formula or none. `answer` is its last one. */
export function withCell(props, field, value, formula = null, answer = value) {
  const next = { ...props };
  if (isEmptyValue(value)) delete next[field.key];
  else next[field.key] = value;
  const formulas = { ...own(props, FORMULAS) };
  delete formulas[field.key];
  if (formula) formulas[field.key] = { text: formula, answer: isEmptyValue(answer) ? null : answer };
  delete next[FORMULAS];
  if (Object.keys(formulas).length > 0) next[FORMULAS] = formulas;
  return next;
}
