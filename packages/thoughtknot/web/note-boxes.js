// Putting items in the boxes of Named boxes and Matrix (#3637), by a drag or from the menu of an item. Each is one step
// of Undo. A box is kept in the options of the note, and a cell of a matrix is the two fields of the item.

import { canHaveFields, formulaOf } from './field-values.js';
import { makeField } from './note-field-add.js';
import { hasFormula } from './note-fields-data.js';
import { counted, saveMany, setAllOnMany } from './note-many.js';
import { saveOptions } from './note-options.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-boxes', {
  put: 'Put in {name}',
  take: 'Take out of its box',
  isPut: 'Put {how} in {name}.',
  isTaken: 'Took {how} out of the box.',
  set: '{x}: {across}, {y}: {up}',
  setOne: '{name}: {value}',
  isSet: 'Set {what} on {how}.',
  clear: 'Clear {x} and {y}',
  isCleared: 'Cleared {what} on {how}.',
  both: '{x} and {y}',
  taken: '"{name}" is used for something else here. Rename that field first.',
  formula: '{name} is worked out by a formula',
  noFields: 'This has no fields',
});

/** Puts these items in a box of the set that shows, or in none. */
function putInBox(ctx, id, nodes, { key, name }) {
  const save = () =>
    saveOptions(ctx, id, ({ boxes }) => {
      const its = { ...boxes.in[boxes.set] };
      for (const node of nodes) {
        if (key === '') delete its[node.id];
        else its[node.id] = key;
      }
      return { boxes: { ...boxes, in: { ...boxes.in, [boxes.set]: its } } };
    });
  const how = counted(nodes.length);
  return saveMany(ctx, save, key === '' ? say('isTaken', { how }) : say('isPut', { how, name }));
}

/** Why the fields of these sides can't be set here, or null when they can. */
export function whyNotSides(nodes, sides) {
  const taken = sides.find((side) => side.taken);
  if (taken) return say('taken', { name: taken.taken.name });
  if (nodes.some((node) => !canHaveFields(node))) return say('noFields');
  const worked = sides.find(
    ({ field }) => field && (formulaOf(field) || nodes.some((node) => hasFormula(node, field))),
  );
  return worked ? say('formula', { name: worked.name }) : null;
}

/** Sets one or two sides of a matrix, each to one of its choices by number, or to nothing. The first makes the field. */
export async function setSides(ctx, nodes, wanted, message) {
  const pairs = [];
  for (const [side, nth] of wanted) {
    const made = { name: side.name, kind: 'choice', choices: side.choices.map(({ name }) => name) };
    const field = side.field ?? (nth === null ? null : await makeField(ctx, made));
    if (field) pairs.push([field, nth === null ? null : field.choices[nth].id]);
  }
  return setAllOnMany(ctx, nodes, () => pairs, message);
}

/** What the menu of an item does on one side of a matrix. */
export function setSide(ctx, nodes, side, nth) {
  const how = counted(nodes.length);
  const what = nth === null ? side.name : say('setOne', { name: side.name, value: side.choices[nth].name });
  return setSides(ctx, nodes, [[side, nth]], say(nth === null ? 'isCleared' : 'isSet', { what, how }));
}

/** What letting go in a box does, in words. `run` is null when it can't go there, and then `say` tells why. */
export function dropInBox(ctx, { nodes, from }, by, group) {
  if (by.layout === 'boxes') {
    const words = group.key === '' ? say('take') : say('put', { name: group.name });
    return { say: words, run: () => putInBox(ctx, from, nodes, group) };
  }
  const { x, y } = by;
  const why = whyNotSides(nodes, [x, y]);
  if (why) return { say: why, run: null };
  const how = counted(nodes.length);
  const names = { x: x.name, y: y.name };
  if (group.key === '') {
    const message = say('isCleared', { what: say('both', names), how });
    return { say: say('clear', names), run: () => setSides(ctx, nodes, [[x, null], [y, null]], message) }; // prettier-ignore
  }
  const [i, j] = group.cell;
  const what = say('set', { ...names, across: x.choices[i].name, up: y.choices[j].name });
  return { say: what, run: () => setSides(ctx, nodes, [[x, i], [y, j]], say('isSet', { what, how })) }; // prettier-ignore
}
