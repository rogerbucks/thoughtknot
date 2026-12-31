// Totals under the columns of a table and beside the headings of groups (#3346). They cover the items that show.

import { compareNumbers, over, plus, sumOf } from './exact-decimals.js';
import { Mistake, canHaveFields, currencyDigits, dateOf, isNumberKind, readValue } from './field-values.js';
import { totalOver } from './field-answers.js';
import { isFormula } from './formula-parse.js';
import { inWords } from './note-fields-data.js';
import { CHECKED, keyFor } from './note-rules.js';

const COUNTS = Object.freeze({ count: 'Filled in', different: 'Different values' });
const TOTALS = Object.freeze({
  number: { sum: 'Sum', average: 'Average', middle: 'Middle', lowest: 'Lowest', highest: 'Highest', ...COUNTS },
  date: { lowest: 'Earliest', highest: 'Latest', ...COUNTS },
  yesno: { ticked: 'Percent yes', ...COUNTS },
  checked: { ticked: 'Percent checked' },
  other: COUNTS,
});

/** The totals that make sense for a field, by name. */
export function totalsFor(field) {
  if (field === CHECKED) return TOTALS.checked;
  return isNumberKind(field.kind) ? TOTALS.number : (TOTALS[field.kind] ?? TOTALS.other);
}

/** Which total a field has. Money adds up until the user says otherwise. */
export function totalKind(totals, field) {
  const kind = Object.hasOwn(totals, field.id) ? totals[field.id] : field.kind === 'money' ? 'sum' : null;
  return isFormula(kind) || Object.hasOwn(totalsFor(field), kind) ? kind : null;
}

function digitsFor(field, values) {
  if (field.kind === 'money') return currencyDigits(field.settings.currency);
  // A data table can have more rows than one call can take as arguments.
  return values.reduce((most, x) => Math.max(most, x.split('.')[1]?.length ?? 0), 2);
}

function ofNumbers(field, values, kind) {
  if (kind === 'sum') return sumOf(values);
  if (kind === 'average') return over(sumOf(values), String(values.length), digitsFor(field, values));
  const sorted = [...values].sort(compareNumbers);
  if (kind === 'lowest') return sorted[0];
  if (kind === 'highest') return sorted.at(-1);
  const at = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[at];
  return over(plus(sorted[at - 1], sorted[at]), '2', digitsFor(field, values) + 1);
}

const same = (field, node) => {
  const key = keyFor(node, field);
  return key.isText ? key.value.trim().toLowerCase() : `=${key.value}`;
};

/**
 * One total over some items, each counted once. `leftOut` is how many have a value that doesn't fit the field: it is not
 * in the total, and it is never taken for zero. `size` is there for a number. The text is empty when there is nothing to add up.
 */
export function totalOf(field, kind, items, fields = []) {
  const nodes = [...new Set(items)].filter((node) => field === CHECKED || canHaveFields(node));
  if (isFormula(kind)) {
    const answer = totalOver(fields, nodes.filter(canHaveFields), field, kind);
    return answer instanceof Mistake
      ? { text: '', leftOut: 0, why: answer.why }
      : { text: inWords(field, answer), leftOut: 0 };
  }
  const keys = nodes.map((node) => [node, keyFor(node, field)]);
  const filled = keys.filter(([, key]) => key.rank !== 2);
  const fits = keys.filter(([, key]) => key.rank === 0);
  const leftOut = filled.length - fits.length;
  if (kind === 'count') return { text: String(filled.length), leftOut: 0 };
  if (kind === 'different')
    return { text: String(new Set(filled.map(([node]) => same(field, node))).size), leftOut: 0 };
  if (kind === 'ticked') {
    if (nodes.length === 0) return { text: '', leftOut };
    const yes = fits.filter(([, key]) => key.value === 0).length;
    return { text: `${over(String(yes * 100), String(nodes.length), 0)}%`, leftOut };
  }
  if (fits.length === 0) return { text: '', leftOut };
  if (field.kind === 'date') {
    const days = fits.map(([, key]) => key.value).sort((a, b) => a - b);
    return { text: inWords(field, dateOf(kind === 'lowest' ? days[0] : days.at(-1))), leftOut };
  }
  const total = ofNumbers(
    field,
    fits.map(([, key]) => key.value),
    kind,
  );
  // An average of days need not be a whole number, and a sum can be more than one item may hold.
  const isShown = readValue(field, total).fits;
  const text = isShown ? inWords(field, total) : `${total}${field.kind === 'duration' ? ' days' : ''}`;
  return { text, leftOut, size: Number(total) };
}
