// The menu of a row in the side bar (#3851). It has all that can be done with the row, so that nothing needs a drag or a
// double press. An assistant's window has no such menus, because only the user arranges the notes.

import { untitled } from './common-words.js';
import { barButton, createPanels, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { canMove, listTargets } from './note-screen-move.js';
import { isGroup, placesOf, whereItIs } from './note-screen-used.js';
import {
  canHold,
  holderFor,
  isElsewhere,
  makeGroup,
  moveRow,
  putRow,
  removeGroup,
  stepsOf,
  whatIn,
} from './side-bar-jobs.js';
import { saveThingRows } from './save-this.js';
import { takeOff } from './saved-here.js';
import { movePin, pinFor, pinsOf, togglePin } from './side-bar-pins.js';
import { titleIn, treeOf } from './side-bar-tree.js';
import { startLine } from './start-page.js';
import { wordsFor } from './words.js';

const say = wordsFor('sideMenu', {
  title: 'Change it',
  more: 'Change {name}',
  rename: 'Rename',
  moveTo: 'Move to...',
  up: 'Move up',
  down: 'Move down',
  newGroup: 'New group',
  aNewGroup: 'A new group',
  pin: 'Pin to the side bar',
  unpin: 'Take it off the side bar',
  takeOff: 'Take it off this list',
  asItWas: 'the thing itself stays',
  removeGroup: 'Remove the group, keep its notes',
  inPlaces: { one: 'it goes from {count} place', other: 'it goes from all {count} places' },
  move: 'Move {name} to',
  topLevel: 'not in a group',
  also: 'Also show in another topic',
  staysToo: 'it stays here too',
  find: 'Find by name',
  findNote: 'Find a note',
  none: 'There is no other note that can take it.',
});
const MOST = 40;
const PANEL = 'side-row';

export function bindMenu(ctx) {
  const { doc, side } = ctx;
  // Drawn when it opens, for the row whose button was pressed.
  const onChange = (key) => key && side.menuOf && fill(ctx, side.menuOf);
  side.panels = createPanels({ doc, hostEl: side.bar, onChange });
  side.menu = side.panels.add(PANEL, say('title'));
  // A press beside the bar closes its menu, and a press in the bar closes those of the note.
  side.main.addEventListener('pointerdown', () => side.panels.close({ refocus: false }));
  side.bar.addEventListener('pointerdown', () => ctx.panels?.close({ refocus: false }));
}

/** Closes the menu and lets go of the names in it, and of what the user was doing with a row. */
export function forgetMenu({ side }) {
  if (!side) return;
  side.panels.close({ refocus: false });
  side.menu.textContent = '';
  side.stopDrag();
  Object.assign(side, { menuOf: null, menuKey: null, naming: null, pressed: null });
}

/** On every draw, because the user can choose another language. */
export const nameMenu = ({ side }) => side.panels.rename(() => say('title'));

/** The button for the menu of a row or a pin. `key` tells it from the others. */
export function dotsFor(ctx, of, { key, name }) {
  const { doc, side } = ctx;
  const dots = barButton(doc, {
    ...{ key, label: say('more', { name }), iconName: 'more', cls: 'tk-side-dots', menu: true },
    run: (el) => {
      const isSame = side.panels.current() && side.menuKey === key;
      if (isSame) return side.panels.close();
      Object.assign(side, { menuOf: of, menuKey: key });
      side.panels.open(PANEL, el);
    },
  });
  Object.assign(dots.dataset, { panel: PANEL, each: '1', tkNoWords: '' });
  return dots;
}

/** Whether a row has a menu. All topics, the records of a topic and what is in no topic are not notes. */
export const hasMenu = (ctx, { node, saved }) => Boolean(ctx.userApi()) && Boolean(saved || (node && !node._virtual));

function fill(ctx, of) {
  const { side } = ctx;
  side.menu.textContent = '';
  if (of.pin) fillPin(ctx, of.pin);
  else if (of.saved) fillSaved(ctx, of);
  else fillRow(ctx, of);
}

/** One line of the menu, which closes before the job starts. */
const lineFor =
  (ctx) =>
  (key, label, run, more = {}) => {
    const line = menuRow(ctx.doc, { key, label, ...more, run: () => (ctx.side.panels.close(), void run()) });
    ctx.side.menu.append(line);
  };

function fillPin(ctx, pin) {
  const row = lineFor(ctx);
  const pins = pinsOf(ctx);
  const at = pins.findIndex((one) => one.row.id === pin.row.id);
  row('side-m-up', say('up'), () => movePin(ctx, pin, -1), { disabled: at <= 0 });
  row('side-m-down', say('down'), () => movePin(ctx, pin, 1), { disabled: at === pins.length - 1 });
  row('side-m-start', ...startLine(ctx, pin.id, pin.of));
  row('side-m-pin', say('unpin'), () => togglePin(ctx, pin.id, pin.of));
}

function fillSaved(ctx, { id, saved, startNaming }) {
  const row = lineFor(ctx);
  row('side-m-rename', say('rename'), () => startNaming(id));
  row('side-m-off', say('takeOff'), () => takeOff(ctx, saved), { hint: say('asItWas') });
}

function fillRow(ctx, { id, path, startNaming }) {
  const { side } = ctx;
  const row = lineFor(ctx);
  const tree = treeOf(ctx);
  const isTopic = tree.isTopic(id);
  const { nodes } = whatIn(ctx, path);
  const [node] = nodes;
  if (isTopic) row('side-m-group', say('newGroup'), () => makeGroup(ctx, id));
  if (canMove(ctx, nodes)) {
    const { up, down } = stepsOf(ctx, path);
    row('side-m-rename', say('rename'), () => startNaming(id));
    const choose = () => chooseWhere(ctx, { path, node });
    side.menu.append(menuRow(ctx.doc, { key: 'side-m-move', label: say('moveTo'), run: choose }));
    row('side-m-up', say('up'), () => moveRow(ctx, path, up), { disabled: !up });
    row('side-m-down', say('down'), () => moveRow(ctx, path, down), { disabled: !down });
  }
  if (isGroup(node))
    return row('side-m-remove', say('removeGroup'), () => removeGroup(ctx, id), { hint: usedIn(ctx, id) });
  const from = path.split('/').at(-2) ?? null;
  side.menu.append(...saveThingRows(ctx, side.menu, { node, from, close: () => side.panels.close() }));
  row('side-m-start', ...startLine(ctx, id));
  row('side-m-pin', say(pinFor(ctx, id) ? 'unpin' : 'pin'), () => togglePin(ctx, id));
}

/** A group that shows in several places goes from all of them, so the menu says so first. */
const usedIn = (ctx, id) => {
  const count = new Set(placesOf(ctx.local, id).map((place) => place.parent_id)).size;
  return count > 1 ? say('inPlaces', { count }) : undefined;
};

/** The groups of the topic come first, then a new one, and then the other topics. Typing a name finds any other note. */
function chooseWhere(ctx, { path, node }) {
  const { doc, side } = ctx;
  const body = side.menu;
  const tree = treeOf(ctx);
  const what = whatIn(ctx, path);
  const row = (list, to, hint) =>
    list.append(
      menuRow(doc, {
        ...{ key: `side-to-${to.id}`, label: titleIn(tree, to.id), hint },
        run: () => (side.panels.close(), void putRow(ctx, path, to.id)),
      }),
    );
  const input = mk(doc, 'input', 'tk-nm-input');
  Object.assign(input, { type: 'search', placeholder: say('find') });
  input.dataset.k = 'side-find';
  input.setAttribute('aria-label', say('findNote'));
  const list = mk(doc, 'div', 'tk-nm-list');
  const draw = () => {
    const isAway = ({ id }) => isElsewhere(ctx, path, id);
    // One that it is in already, in another topic, is no place to show it as well.
    const isIn = new Set(tree.holdersOf(node.id));
    const all = listTargets(ctx, { ...what, keep: false }, input.value).filter(
      (to) => !isIn.has(to.id) && canHold(to, node),
    );
    const isTyped = input.value.trim() !== '';
    const near = all.filter((to) => !isAway(to) && (isTyped || isGroup(to) || tree.isTopic(to.id)));
    const far = all.filter((to) => isAway(to) && (isTyped || tree.isTopic(to.id)));
    list.textContent = '';
    for (const to of near.slice(0, MOST))
      row(list, to, tree.isTopic(to.id) ? say('topLevel') : whereItIs(ctx.local, to.id));
    const holder = holderFor(ctx, path);
    if (!isTyped && !isGroup(node) && ctx.local.nodes.some((n) => n.id === holder)) {
      const run = () => (side.panels.close(), void makeGroup(ctx, holder, path));
      list.append(menuRow(doc, { key: 'side-to-new', label: say('aNewGroup'), run }));
    }
    if (far.length > 0) list.append(menuHeading(doc, say('also')));
    for (const to of far.slice(0, MOST)) row(list, to, say('staysToo'));
    if (list.children.length === 0) list.append(mk(doc, 'p', 'tk-nm-note', say('none')));
  };
  input.oninput = draw;
  draw();
  body.textContent = '';
  body.append(menuHeading(doc, say('move', { name: `"${node.title || untitled()}"` })), input, list);
  input.focus?.();
}
