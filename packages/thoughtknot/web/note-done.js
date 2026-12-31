// What is done in a checklist (#3631). Done is a field of the item like any other, a yes or no with that name, so a table
// can show it and a total can count it. It says nothing about whether a note is checked.

import { canHaveFields, formulaOf, isKnownAs } from './field-values.js';
import { makeKnownField } from './note-field-add.js';
import { draftKey, hasFormula, rawOf, saveField } from './note-fields-data.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-done', {
  name: 'Done',
  taken: '"{name}" is used for something else here. Rename that field first.',
});

// The key of the field, which is the same in every language.
// eslint-disable-next-line thoughtknot/words-in-a-list
const MADE_AS = 'Done';
const isNamed = ({ name }) => ['done', say('name').toLowerCase()].includes(name.toLowerCase());
/** The one with that name. With none, it is the one that was made as Done, whatever the user calls it now. */
function fieldNow({ local }) {
  const all = local.fields.filter(({ kind }) => kind === 'yesno');
  return all.find(isNamed) ?? all.find((field) => isKnownAs(field, MADE_AS)) ?? null;
}

/** Whether an item can be ticked off at all. A drawing on the note can't. */
export const canBeDone = (node) => Boolean(node) && !node._virtual && canHaveFields(node);

export function isDone(ctx, node) {
  const field = fieldNow(ctx);
  return Boolean(field && canBeDone(node)) && [true, 'yes', 'true'].includes(String(rawOf(node, field)).toLowerCase());
}

/** A formula that works it out can't be ticked over. */
export function isWorkedOut(ctx, node) {
  const field = fieldNow(ctx);
  return Boolean(field) && (formulaOf(field) !== null || hasFormula(node, field));
}

export const asStored = (places) =>
  [...places].sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0) || (a.id < b.id ? -1 : 1));

/** The places of a note with what is done after the rest. The order that is stored stays, so a tick can be taken back. */
export function doneLast(ctx, places, nodesById) {
  const own = asStored(places);
  const done = new Set(own.filter((place) => isDone(ctx, nodesById.get(place.child_id))));
  if (done.size === 0) return places;
  return [...own.filter((place) => !done.has(place)), ...done].map((place, i) => ({ ...place, order_idx: i }));
}

/** Ids of the flashcards that the user knows, as they are kept in the options of a note. */
export const readKnown = (raw) => (Array.isArray(raw) ? raw.filter((id) => typeof id === 'string') : []);

/** Ticks an item off, or takes that back, as one step of Undo. The first tick makes the field. */
export async function setDone(ctx, node, value) {
  const other = ctx.local.fields.find((field) => field.kind !== 'yesno' && isNamed(field));
  if (!fieldNow(ctx) && other) return void ctx.setStatus(say('taken', { name: other.name }));
  try {
    if (!fieldNow(ctx)) await makeKnownField(ctx, MADE_AS, { name: say('name'), kind: 'yesno' });
    const field = fieldNow(ctx);
    await saveField(ctx, node.id, field, value ? 'yes' : 'no');
    // The field itself does not show here, so why it could not be saved is said, and not kept for later.
    const key = draftKey(ctx, node, field);
    const { why, isClash } = ctx.local.fieldDrafts.get(key) ?? {};
    if (!why || isClash) return;
    ctx.local.fieldDrafts.delete(key);
    ctx.setStatus(why);
  } catch (err) {
    await ctx.loadStage();
    ctx.setStatus(err.message);
  }
}
