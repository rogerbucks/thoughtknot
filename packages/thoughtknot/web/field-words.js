// The kinds of fields in the user's words, and what to say about a value that doesn't fit its kind (#3470). The English
// names of the kinds are in `field-values.js`, because the server and assistants use those.
import { FIELD_KINDS } from './field-values.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const sayKind = wordsFor('fieldKinds', { ...FIELD_KINDS });
const sayKindIn = wordsFor('fieldKindsInside', {
  text: 'text',
  number: 'number',
  money: 'money',
  percent: 'percent',
  yesno: 'yes or no',
  choice: 'choices',
  date: 'date',
  duration: 'duration',
});
const sayWrong = wordsFor('fieldValueWrong', {
  quoted: '"{value}"',
  text: '{value} is not text.',
  number: '{value} is not a number.',
  money: '{value} is not an amount in this currency.',
  percent: '{value} is not a percentage.',
  yesno: '{value} is not yes or no.',
  choice: '{value} is not one of the choices.',
  date: '{value} is not a date.',
  duration: '{value} is not a number of days, from 1.',
});
const sayThis = wordsFor('fieldThisWrong', {
  text: 'This is not text.',
  number: 'This is not a number.',
  money: 'This is not an amount in this currency.',
  percent: 'This is not a percentage.',
  yesno: 'This is not yes or no.',
  choice: 'This is not one of the choices.',
  date: 'This is not a date.',
  duration: 'This is not a number of days, from 1.',
});
const sayInside = wordsFor('fieldInsideWrong', {
  text: { one: '{name} is not text on {count} item inside.', other: '{name} is not text on {count} items inside.' },
  number: {
    one: '{name} is not a number on {count} item inside.',
    other: '{name} is not a number on {count} items inside.',
  },
  money: {
    one: '{name} is not an amount in this currency on {count} item inside.',
    other: '{name} is not an amount in this currency on {count} items inside.',
  },
  percent: {
    one: '{name} is not a percentage on {count} item inside.',
    other: '{name} is not a percentage on {count} items inside.',
  },
  yesno: {
    one: '{name} is not yes or no on {count} item inside.',
    other: '{name} is not yes or no on {count} items inside.',
  },
  choice: {
    one: '{name} is not one of the choices on {count} item inside.',
    other: '{name} is not one of the choices on {count} items inside.',
  },
  date: { one: '{name} is not a date on {count} item inside.', other: '{name} is not a date on {count} items inside.' },
  duration: {
    one: '{name} is not a number of days, from 1 on {count} item inside.',
    other: '{name} is not a number of days, from 1 on {count} items inside.',
  },
});

/** A kind from a newer app is shown as text here. */
const known = (kind) => (sayKind.has(kind) ? kind : 'text');

/** The name of a kind, such as "Yes or no". */
export const kindName = (kind) => sayKind(known(kind));
/** The name of a kind in the middle of a sentence. */
export const kindInside = (kind) => sayKindIn(known(kind));
/** Every kind with its name, in their usual order. */
export const kindNames = () => Object.keys(FIELD_KINDS).map((kind) => [kind, sayKind(kind)]);

/** What is wrong with values that don't fit, such as `"abc" is not a number.` */
export function notFit(kind, ...values) {
  const quoted = values.map((value) => sayWrong('quoted', { value }));
  return sayWrong(known(kind), { value: region().list(quoted, 'disjunction') });
}
/** The same after a name or an answer, such as `Cost is not a number.` */
export const isNotKind = (kind, what) => sayWrong(known(kind), { value: what });
/** The same for how many of the items inside have a value that doesn't fit. */
export const notFitInside = (kind, name, count) => sayInside(known(kind), { name, count });
/** The same, beside the value itself. */
export const thisIsNotFit = (kind) => sayThis(known(kind));
