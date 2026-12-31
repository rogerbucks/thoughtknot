// The box of a cell that can have several links (#3542): what is chosen so far, and what becomes of the words that are typed.
// The box only looks for the next one. Words that were in the cell and name no row are chosen too, so they stay until the user
// takes them out.

import { untitled } from './common-words.js';
import { cellOf, isRef, joined, namesIn, partsOf } from './row-links.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataPickMany', {
  already: '{name} is in the cell already.',
  dropped: 'No row in {table} is called "{typed}", so it was not added.',
  droppedMany: 'More than one row in {table} is called "{typed}", so it was not added. Pick one in the list.',
});

/** What a cell has: `{ ref, name, state }` for a link, and `{ words, name }` for words. */
export const chosenIn = (raw, about) =>
  (raw ?? null) === null
    ? []
    : partsOf(raw).map((one) => (isRef(one) ? { ref: one, ...about(one) } : { words: one, name: one }));

/** What to save. A row that is made along with the link is still only a name. */
export function fromMany({ chosen, raw }) {
  const value = cellOf(chosen.map(({ ref, name }) => ref ?? name));
  const made = chosen.filter((one) => one.add);
  // The words of a new row can be in the cell already.
  if (value === (raw ?? null) && made.length === 0) return null;
  const names = chosen.filter((one) => one.ref).map(({ ref, name }) => [ref, name]);
  const more = { before: made.flatMap((one) => one.before), added: joined(made.map((one) => one.name)) };
  return { value, names, ...(made.length > 0 ? more : {}) };
}

/**
 * Gives a box `take`, for Enter while the rows are still on their way, and `leave`. Each looks up its own words, whatever is
 * typed after them. `ask` finds rows, `toAdd` makes what a new row is chosen by, or null when it can't be made.
 */
export function manyIn(ctx, own, { title, ask, toAdd }) {
  const { box } = own;
  let waits = 0;
  let last = Promise.resolve();
  const put = (one) => {
    const others = own.chosen.filter((it) => it.words !== one.name);
    if (one.ref && others.some(({ ref }) => ref === one.ref)) return;
    own.chosen = [...others, one];
    own.picked = { isMany: true };
    own.onChange?.();
  };
  const drop = (typed, exact) => {
    const there = own.chosen.find(({ ref, name }) => ref && name.toLowerCase().includes(typed.toLowerCase()));
    if (there && exact < 2) return void ctx.setStatus(say('already', there));
    ctx.setStatus(say(exact > 1 ? 'droppedMany' : 'dropped', { typed, table: title || untitled() }));
  };
  /** Puts in each name that is one row. The other words stay only where there would be nothing else. */
  const putNames = async (words) => {
    const others = [];
    let most = 0;
    for (const name of namesIn(words)) {
      const { exact, rows } = await ask(name);
      if (exact === 1) put(rows[0]);
      else others.push(name);
      most = Math.max(most, exact);
    }
    if (others.length === 0) return;
    if (own.chosen.length > 0) drop(others.join(', '), most);
    else put({ words, name: words });
  };
  const settle = async (words, isLeaving) => {
    try {
      const { exact, count, rows, first } = await ask(words);
      if (exact === 1) return void put(rows[0]);
      if (isLeaving || namesIn(words).length > 1) return void (await putNames(words));
      const isIn = ({ ref }) => own.chosen.some((one) => one.ref === ref);
      const free = rows.filter((one) => !isIn(one));
      const isClear = free.length > 0 && free[0].name !== free[1]?.name;
      const one = isClear ? free[0] : count === 0 ? toAdd(words, first) : null;
      if (one) put(one);
      else drop(words, free.length > 0 ? count : 0);
    } catch {
      put({ words, name: words });
    }
  };
  const look = (words, isLeaving) => {
    box.value = '';
    waits += 1;
    last = last.then(() => settle(words, isLeaving)).finally(() => (waits -= 1));
    return last;
  };
  own.take = (words) => look(words, false);
  /** What is typed is looked up once more. Null when there is nothing to wait for. */
  own.leave = () => {
    const words = box.value.trim();
    if (words) void look(words, true);
    return waits > 0 ? last : null;
  };
}
