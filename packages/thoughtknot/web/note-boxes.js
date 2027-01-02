// Putting items in the boxes of Named boxes and Matrix (#3637), by a drag or from the menu of an item. Each is one step
// of Undo. A box is kept in the options of the note, and a cell of a matrix is the two fields of the item.

import { canHaveFields, formulaOf } from './field-values.js';
import { madeAs, makeKnownField } from './note-field-add.js';
import { hasFormula } from './note-fields-data.js';
import { counted, saveMany, setAllOnMany } from './note-many.js';
import { optionsOf, saveOptions } from './note-options.js';
import { dropInOverlap } from './note-overlap.js';
import { canKeep } from './record-facts.js';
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
  noFact: 'This kind of record has no {name}',
});

/** Puts these items in a box of the set that shows, or in none. */
function putInBox(ctx, id, nodes, set, { key, name }) {
  const save = () =>
    saveOptions(ctx, id, ({ boxes }) => {
      const its = { ...boxes.in[set] };
      for (const node of nodes) {
        if (key === '') delete its[node.id];
        else its[node.id] = key;
      }
      return { boxes: { ...boxes, in: { ...boxes.in, [set]: its } } };
    });
  const how = counted(nodes.length);
  return saveMany(ctx, save, key === '' ? say('isTaken', { how }) : say('isPut', { how, name }));
}

/** Why the fields of these sides can't be set here, or null when they can. */
export function whyNotSides(nodes, sides) {
  const taken = sides.find((side) => side.taken);
  if (taken) return say('taken', { name: taken.taken.name });
  if (nodes.some((node) => !canHaveFields(node))) return say('noFields');
  const gone = sides.find(({ field }) => field && nodes.some((node) => !canKeep(node, field)));
  if (gone) return say('noFact', { name: gone.field.name });
  const worked = sides.find(
    ({ field }) => field && (formulaOf(field) || nodes.some((node) => hasFormula(node, field))),
  );
  return worked ? say('formula', { name: worked.name }) : null;
}

/** What the field of a side is made as. */
const wordOf = ({ word, name }) => (word ? madeAs(word) : name);

/** Sets one or two sides of a matrix, each to one of its choices by number, or to nothing. The first makes the field. */
async function setSides(ctx, { nodes, from }, { kind, x, y }, wanted, message) {
  const pairs = [];
  const now = optionsOf(ctx, from).matrix;
  const sides = kind === 'fields' ? { x: x.field.id, y: y.field.id } : {};
  // From the first item on it stays the same matrix, also when other fields are made after it.
  if (now.kind !== kind || (sides.x && (now.x !== sides.x || now.y !== sides.y)))
    await saveOptions(ctx, from, ({ matrix }) => ({ matrix: { ...matrix, kind, ...sides } }), { isFound: true });
  for (const [side, nth] of wanted) {
    const made = { name: side.name, kind: 'choice', choices: side.choices.map(({ name }) => name) };
    const field = side.field ?? (nth === null ? null : await makeKnownField(ctx, wordOf(side), made));
    if (field) pairs.push([field, nth === null ? null : (side.field ? side : field).choices[nth].id]);
  }
  return setAllOnMany(ctx, nodes, () => pairs, message);
}

/** What the menu of an item does on one side of a matrix. */
export function setSide(ctx, { nodes, from }, by, side, nth) {
  const how = counted(nodes.length);
  const what = nth === null ? side.name : say('setOne', { name: side.name, value: side.choices[nth].name });
  return setSides(ctx, { nodes, from }, by, [[side, nth]], say(nth === null ? 'isCleared' : 'isSet', { what, how }));
}

/** What letting go in a box does, in words. `run` is null when it can't go there, and then `say` tells why. */
export function dropInBox(ctx, { nodes, from }, by, group) {
  if (by.layout === 'overlap') return dropInOverlap(ctx, { nodes, from }, by, group);
  if (by.set) {
    const words = group.key === '' ? say('take') : say('put', { name: group.name });
    return { say: words, run: () => putInBox(ctx, from, nodes, by.set, group) };
  }
  const { x, y } = by;
  const why = whyNotSides(nodes, [x, y]);
  if (why) return { say: why, run: null };
  const how = counted(nodes.length);
  const names = { x: x.name, y: y.name };
  if (group.key === '') {
    const message = say('isCleared', { what: say('both', names), how });
    return { say: say('clear', names), run: () => setSides(ctx, { nodes, from }, by, [[x, null], [y, null]], message) }; // prettier-ignore
  }
  const [i, j] = group.cell;
  const what = say('set', { ...names, across: x.choices[i].name, up: y.choices[j].name });
  return { say: what, run: () => setSides(ctx, { nodes, from }, by, [[x, i], [y, j]], say('isSet', { what, how })) }; // prettier-ignore
}
