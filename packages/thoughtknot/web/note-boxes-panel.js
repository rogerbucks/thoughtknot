// What can be chosen for Named boxes, Matrix and Pyramid (#3637): which boxes there are, in the panel of the layout, and
// which one an item is in, in the menu of the item. That does the same as a drag.

import {
  BOX_SETS,
  MATRICES,
  MOST_BOXES,
  MOST_CAUSES,
  boxesIn,
  matrixOf,
  nameOfSet,
  sidesFor,
} from './note-box-sets.js';
import { dropInBox, setSide, whyNotSides } from './note-boxes.js';
import { groupedBy, optionsOf, setOptions } from './note-options.js';
import { barButton, focusKey, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-boxes-panel', {
  which: 'Which boxes',
  own: 'Your boxes',
  causes: 'Groups of causes',
  name: 'Name of box {no}',
  remove: 'Delete the box {name}',
  add: 'Add a box',
  fresh: 'New box',
  nameGroup: 'Name of group {no}',
  removeGroup: 'Delete the group {name}',
  addGroup: 'Add a group',
  freshGroup: 'New group',
  matrix: 'What it compares',
  across: 'Across',
  up: 'Up',
  two: 'For your own, make two fields with set choices first.',
  shape: 'Which way it goes',
  pyramid: 'Pyramid',
  pyramidIs: 'widest at the bottom',
  funnel: 'Funnel',
  funnelIs: 'widest at the top',
  box: 'Box',
  boxGroup: 'Group',
  none: 'Not placed',
});

/** Cause and effect has groups, and the others have boxes. */
const sayOf = (set, id, given) => say(set === 'causes' ? `${id}Group` : id, given);

const setBoxes = (ctx, id, change) => setOptions(ctx, id, ({ boxes }) => ({ boxes: { ...boxes, ...change(boxes) } }));

/** Their own boxes start as the ones that show, with what is in them. */
function chooseSet(boxes, set) {
  if (set !== 'own' || boxes.own.length > 0) return { set };
  return { set, own: boxesIn(boxes, boxes.set), in: { ...boxes.in, own: { ...boxes.in[boxes.set] } } };
}

/** A new id that no box of this note has or had, so that nothing is in it yet. */
function freshId(boxes, set) {
  const now = boxesIn(boxes, set);
  const used = new Set([...now.map(({ id }) => id), ...Object.values(boxes.in[set] ?? {})]);
  let no = now.length + 1;
  while (used.has(`box-${no}`)) no += 1;
  return `box-${no}`;
}

function ownRow(ctx, noteId, set, { id, name }, i) {
  const { doc } = ctx;
  const change = (to) => void setBoxes(ctx, noteId, (boxes) => ({ [set]: to(boxesIn(boxes, set)) }));
  const row = mk(doc, 'div', 'tk-box-name');
  const input = mk(doc, 'input', 'tk-nm-input');
  Object.assign(input, { type: 'text', value: name });
  input.dataset.k = `box-name-${id}`;
  input.setAttribute('aria-label', sayOf(set, 'name', { no: i + 1 }));
  input.onchange = () => {
    const next = input.value.trim();
    // A box without a name could not be told from the others.
    if (!next) return void (input.value = name);
    change((all) => all.map((box) => (box.id === id ? { ...box, name: next } : box)));
  };
  input.onkeydown = (ev) => {
    if (ev.key === 'Enter' && !ev.isComposing) input.blur();
  };
  const run = () => change((all) => all.filter((box) => box.id !== id));
  row.append(
    input,
    barButton(doc, { key: `box-off-${id}`, label: sayOf(set, 'remove', { name }), iconName: 'close', run }),
  );
  return row;
}

/** Which boxes a note has, and the names of the user's own. */
export function boxRows(ctx, body, note) {
  const { doc } = ctx;
  const { boxes } = optionsOf(ctx, note.id);
  body.append(menuHeading(doc, say('which')));
  for (const set of BOX_SETS) {
    const run = () => void setBoxes(ctx, note.id, (now) => chooseSet(now, set));
    body.append(menuRow(doc, { key: `boxes-${set}`, label: nameOfSet(set), checked: boxes.set === set, run }));
  }
  if (boxes.set === 'own') nameRows(ctx, body, note, 'own', MOST_BOXES);
}

/** The groups of causes, to rename, add and delete. */
export const causeRows = (ctx, body, note) => nameRows(ctx, body, note, 'causes', MOST_CAUSES);

function nameRows(ctx, body, note, set, most) {
  const { doc } = ctx;
  const now = boxesIn(optionsOf(ctx, note.id).boxes, set);
  const title = say(set === 'own' ? 'own' : 'causes');
  body.append(menuHeading(doc, title), ...now.map((box, i) => ownRow(ctx, note.id, set, box, i)));
  if (now.length >= most) return;
  const run = async () => {
    let id = null;
    await setBoxes(ctx, note.id, (boxes) => {
      // Two quick presses are done one after the other, and each has an id of its own.
      id = freshId(boxes, set);
      return { [set]: [...boxesIn(boxes, set), { id, name: sayOf(set, 'fresh') }].slice(0, most) };
    });
    const input = ctx.hostEl.querySelector?.(`[data-k="box-name-${id}"]`);
    input?.focus();
    input?.select?.();
  };
  body.append(menuRow(doc, { key: 'boxes-add', label: sayOf(set, 'add'), run: () => void run() }));
}

const setMatrix = (ctx, id, patch) => setOptions(ctx, id, ({ matrix }) => ({ matrix: { ...matrix, ...patch } }));

/** What a matrix compares, and its two fields where those are the user's own. */
export function matrixRows(ctx, body, note) {
  const { doc, local } = ctx;
  const now = matrixOf(optionsOf(ctx, note.id), local.fields);
  const sides = sidesFor(local.fields);
  body.append(menuHeading(doc, say('matrix')));
  for (const kind of MATRICES) {
    const run = () => void setMatrix(ctx, note.id, { kind });
    const isOff = kind === 'fields' && sides.length < 2;
    body.append(
      menuRow(doc, { key: `matrix-${kind}`, label: nameOfSet(kind), checked: now.kind === kind, disabled: isOff, run }),
    );
  }
  if (sides.length < 2) body.append(mk(doc, 'p', 'tk-nm-note', say('two')));
  if (now.kind !== 'fields') return;
  for (const [side, other] of [
    ['x', 'y'],
    ['y', 'x'],
  ]) {
    body.append(menuHeading(doc, say(side === 'x' ? 'across' : 'up')));
    for (const field of sides) {
      const checked = now[side].field === field;
      // The one that is on the other side changes places with it.
      const swap = now[other].field === field ? now[side].field.id : now[other].field.id;
      const run = () => void setMatrix(ctx, note.id, { [side]: field.id, [other]: swap });
      body.append(menuRow(doc, { key: `matrix-${side}-${field.id}`, label: field.name, checked, run }));
    }
  }
}

/** Whether the widest level is at the bottom or at the top. */
export function funnelRows(ctx, body, note) {
  const { doc } = ctx;
  const { isFunnel } = optionsOf(ctx, note.id);
  body.append(menuHeading(doc, say('shape')));
  for (const [shape, is] of [
    ['pyramid', false],
    ['funnel', true],
  ]) {
    const run = () => void setOptions(ctx, note.id, () => ({ isFunnel: is }));
    const given = { key: `shape-${shape}`, label: say(shape), hint: say(`${shape}Is`), checked: isFunnel === is, run };
    body.append(menuRow(doc, given));
  }
}

function choiceSeg(ctx, body, { key, title, choices, now, pick }) {
  const { doc } = ctx;
  const seg = mk(doc, 'div', 'tk-nm-seg tk-box-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', title);
  for (const [id, label] of choices) {
    const k = `${key}-${id === '' ? 'none' : id}`;
    const run = () => {
      if (id !== now) void ctx.screen.run(() => pick(id), { stays: true }).then(() => focusKey(ctx, k));
    };
    seg.append(menuRow(doc, { key: k, label, checked: id === now, run }));
  }
  body.append(menuHeading(doc, title), seg);
}

/** Which box or cell these items are in, in their menu. */
export function placeRows(ctx, body, { target, nodes, from }) {
  const by = groupedBy(ctx, from);
  if (!by?.layout) return;
  const keys = new Set(nodes.map((node) => by.placesOf(node)[0]?.key ?? ''));
  const now = keys.size === 1 ? [...keys][0] : null;
  if (by.layout !== 'matrix') {
    const choices = [...by.every.map(({ key, name }) => [key, name]), ['', by.none]];
    const pick = (id) =>
      dropInBox(ctx, { nodes, from }, by, by.every.find(({ key }) => key === id) ?? { key: '' }).run();
    return void choiceSeg(ctx, body, {
      key: `${target}-box`,
      title: by.set ? sayOf(by.set, 'box') : by.field.name,
      choices,
      now,
      pick,
    });
  }
  const { x, y } = by;
  const why = whyNotSides(nodes, [x, y]);
  if (why) return void body.append(menuHeading(ctx.doc, by.field.name), mk(ctx.doc, 'p', 'tk-nm-note', why));
  for (const [nth, side] of [x, y].entries()) {
    const own = new Set(nodes.map((node) => by.sidesOf(node)[nth]));
    const isOne = own.size === 1;
    const at = isOne ? [...own][0] : null;
    choiceSeg(ctx, body, {
      key: `${target}-side${nth}`,
      title: side.name,
      choices: [...side.choices.map(({ name }, i) => [i, name]), ['', say('none')]],
      now: at === -1 ? '' : at,
      pick: (i) => setSide(ctx, { nodes, from }, by, side, i === '' ? null : i),
    });
  }
}
