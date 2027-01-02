// Totals under the columns of a table and beside the headings of groups (#3346). They cover the items that show.

import { compareNumbers, over, plus, sumOf } from './exact-decimals.js';
import {
  Mistake,
  canHaveFields,
  currencyDigits,
  dateOf,
  isCurrencyFromItem,
  isNumberKind,
  readValue,
} from './field-values.js';
import { totalOver } from './field-answers.js';
import { isFormula } from './formula-parse.js';
import { currencyOfItem, orderCurrencies } from './money-groups.js';
import { inWords } from './note-fields-data.js';
import { CHECKED, keyFor } from './note-rules.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTotals', {
  sum: 'Sum',
  average: 'Average',
  middle: 'Middle',
  lowest: 'Lowest',
  highest: 'Highest',
  earliest: 'Earliest',
  latest: 'Latest',
  yes: 'Percent yes',
  checked: 'Percent checked',
  filled: 'Filled in',
  different: 'Different values',
  formula: 'Formula',
  days: { one: '{shown} day', other: '{shown} days' },
});
/** The same totals inside a sentence, with what they come to. */
const sayTotal = wordsFor('noteTotalsInWords', {
  sum: 'sum {total}',
  average: 'average {total}',
  middle: 'middle {total}',
  lowest: 'lowest {total}',
  highest: 'highest {total}',
  earliest: 'earliest {total}',
  latest: 'latest {total}',
  yes: 'percent yes {total}',
  checked: 'percent checked {total}',
  filled: 'filled in {total}',
  different: 'different values {total}',
  formula: 'formula {total}',
});

/** Which totals each kind of field has, with the key of the name of each. */
const COUNTS = Object.freeze({ count: 'filled', different: 'different' });
const TOTALS = Object.freeze({
  number: { sum: 'sum', average: 'average', middle: 'middle', lowest: 'lowest', highest: 'highest', ...COUNTS },
  date: { lowest: 'earliest', highest: 'latest', ...COUNTS },
  yesno: { ticked: 'yes', ...COUNTS },
  checked: { ticked: 'checked' },
  other: COUNTS,
});

function keysFor(field) {
  if (field === CHECKED) return TOTALS.checked;
  return isNumberKind(field.kind) ? TOTALS.number : (TOTALS[field.kind] ?? TOTALS.other);
}

/** The totals that make sense for a field, by name. */
export const totalsFor = (field) =>
  Object.fromEntries(Object.entries(keysFor(field)).map(([kind, key]) => [kind, say(key)]));

/** The name of one total. A formula has no name of its own. */
export const totalName = (field, kind) => say(keysFor(field)[kind] ?? 'formula');

/** A total as it is said in a sentence, such as "sum 12". */
export const totalInWords = (field, kind, total) => sayTotal(keysFor(field)[kind] ?? 'formula', { total });

/** Which total a field has. Money adds up until the user says otherwise. */
export function totalKind(totals, field) {
  const kind = Object.hasOwn(totals, field.id) ? totals[field.id] : field.kind === 'money' ? 'sum' : null;
  return isFormula(kind) || Object.hasOwn(keysFor(field), kind) ? kind : null;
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
 * in the total, and it is never taken for zero. `size` is there for a number, a count and a percentage, because the text is written the reader's way. The text is empty when there is nothing to add up.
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
  const counted = (size) => ({ text: region().number(size), leftOut: 0, size });
  if (kind === 'count') return counted(filled.length);
  if (kind === 'different') return counted(new Set(filled.map(([node]) => same(field, node))).size);
  if (kind === 'ticked') {
    if (nodes.length === 0) return { text: '', leftOut };
    const yes = fits.filter(([, key]) => key.value === 0).length;
    const size = over(String(yes * 100), String(nodes.length), 0);
    return { text: region().percentOf100(size), leftOut, size: Number(size) };
  }
  if (fits.length === 0) return { text: '', leftOut };
  if (field.kind === 'date') {
    const days = fits.map(([, key]) => key.value).sort((a, b) => a - b);
    return { text: inWords(field, dateOf(kind === 'lowest' ? days[0] : days.at(-1))), leftOut };
  }
  if (isCurrencyFromItem(field) && ['sum', 'average', 'middle', 'lowest', 'highest'].includes(kind)) {
    const grouped = Map.groupBy(fits, ([node]) => currencyOfItem(field, node));
    const totalLeftOut = leftOut + (grouped.get('')?.length ?? 0);
    const currencies = orderCurrencies([...grouped.keys()]);
    const byCurrency = {};
    for (const cur of currencies) {
      const groupVals = grouped.get(cur).map(([, key]) => key.value);
      const val = ofNumbers({ ...field, settings: { ...field.settings, currency: cur } }, groupVals, kind);
      byCurrency[cur] = { text: region().money(val, cur), size: Number(val), raw: val };
    }
    return {
      text: currencies.map((c) => byCurrency[c].text).join(' · '),
      leftOut: totalLeftOut,
      currencies,
      byCurrency,
      ...(currencies.length === 1 ? { size: Number(byCurrency[currencies[0]].raw), currency: currencies[0] } : {}),
    };
  }
  const total = ofNumbers(
    field,
    fits.map(([, key]) => key.value),
    kind,
  );
  // An average of days need not be a whole number, and a sum can be more than one item may hold.
  const isShown = readValue(field, total).fits;
  const inDays = () => say('days', { count: Number(total), shown: region().number(total) });
  const text = isShown ? inWords(field, total) : field.kind === 'duration' ? inDays() : total;
  return { text, leftOut, size: Number(total) };
}
