// The choices of a column in a data table (#3542). A cell holds the id of its choice, so that the choice can be renamed. The
// app makes each id, and nobody types one by accident, so a typed word is only ever the name of a choice. A choice that was
// removed stays in the list as gone, and so does its name, for the cells that still have it.
import crypto from 'node:crypto';
import { readChoices } from './core-repo-fields.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const ID = /^choice-[0-9a-f]{12}$/;
const isId = (value) => typeof value === 'string' && value.length === 19 && ID.test(value);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export const newChoiceId = () => `choice-${crypto.randomBytes(6).toString('hex')}`;
export const liveChoices = ({ choices }) => choices.filter((c) => !c.gone);

/** The choices of a new column. Whoever makes it gives names alone. */
export function firstChoices(raw) {
  const names = Array.isArray(raw) ? raw.map((one) => (isPlainObject(one) ? one.name : one)) : raw;
  if (Array.isArray(names) && !names.every((name) => typeof name === 'string')) {
    throw new Refusal('schema', 'Each choice needs a name.');
  }
  return readChoices(names).map(({ name }, i) => ({ id: newChoiceId(), name, place: i + 1 }));
}

/** The choice that a change is about: by its id, by its name, or a new one. A name that is back is the same choice. */
export function choiceFor(column, id, to) {
  if (id !== undefined) {
    const known = isId(id) ? column.choices.find((c) => c.id === id) : null;
    if (!known) throw new Refusal('not_found', 'That choice is not there. Read the table again.');
    return known;
  }
  const byName = (list) => list.find((c) => same(c.name, to));
  return byName(liveChoices(column)) ?? byName(column.choices) ?? { id: newChoiceId(), place: null };
}

export const choiceNamed = (column, name, except) =>
  liveChoices(column).find((c) => c.id !== except && same(c.name, name)) ?? null;

const maps = new WeakMap();
/** The choices by id. A change of the choices makes a new list, so this never goes stale. */
function byId({ choices }) {
  if (!maps.has(choices)) maps.set(choices, new Map(choices.map((c) => [c.id, c])));
  return maps.get(choices);
}

/** A value in words. The id of a choice says nothing to the user, also when the choice or the kind is another now. */
export const asWords = (column, value) => (isId(value) ? (byId(column).get(value)?.name ?? value) : value);

/** A value as a reader gets it: an id only when it is a choice of this column now. */
export function asRead(column, value) {
  if (!isId(value)) return value;
  const found = byId(column).get(value);
  return !found || (column.kind === 'choice' && !found.gone) ? value : found.name;
}

/** Gives what is stored for a value of this column: the id of a choice, or the value as it was typed. */
export function choiceReader(column) {
  if (column.kind !== 'choice') return (value) => value;
  const live = liveChoices(column);
  const ids = new Map(live.map((c) => [c.name.toLowerCase(), c.id]));
  return (value) => (value === null || isId(value) ? value : (ids.get(value.trim().toLowerCase()) ?? value));
}

/** The name and the place of a choice go back by themselves, each only when the entry had changed it. */
const CHOICE_PARTS = ['name', 'place'];
export const choiceBack = (before, after, now) => ({
  ...now,
  ...Object.fromEntries(CHOICE_PARTS.filter((one) => before[one] !== after[one]).map((one) => [one, before[one]])),
});
export const wasChoiceTouched = (before, after, now) =>
  CHOICE_PARTS.some((one) => before[one] !== after[one] && now[one] !== after[one]);
