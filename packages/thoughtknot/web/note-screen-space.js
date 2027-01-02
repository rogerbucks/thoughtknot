// How much room there is between the items of a note (#3398). It is one of the note's own options.

import { isShownInWords } from './note-embed-line.js';
import { whileStill } from './ink-on-items.js';
import { canvasOf, holdBlocks } from './item-place.js';
import { SIZED, keepSizes, placeAgain } from './item-size.js';
import { followItems } from './kept-ink.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { showsOthers } from './note-views.js';
import { SPACE, optionsOf, setOptions } from './note-options.js';
import { isMap, mapFor, spaceMap } from './note-screen-map.js';
import { blocksOn } from './note-screen-map-ink.js';
import { frameOf } from './note-screen-pictures.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenSpace', {
  close: 'Close',
  normal: 'Normal',
  roomy: 'Roomy',
  wide: 'Wide',
  spaceBetweenItems: 'Space between items',
  spaceIn: 'Space between the items of "{title}"',
  spacing: 'Spacing',
});

const CHOICES = Object.freeze([
  [0.5, 'close'],
  [1, 'normal'],
  [1.75, 'roomy'],
  [2.5, 'wide'],
]);

/** Setting it makes the browser style everything in the note again, so only where it is another one (#3942). */
const show = (body, space) => {
  if (body.style.getPropertyValue?.('--tk-space') !== String(space))
    body.style.setProperty?.('--tk-space', String(space));
};

/** Puts what moved on the open canvas in its place. Everything keeps its space (#3962). */
export function showMoved(ctx, { inks, links }) {
  const root = frameOf(ctx.ui);
  // Which items are under one drawing changes only with that.
  if (inks.length > 0) holdBlocks(root, blocksOn(ctx, root));
  // This draws what goes along with them too.
  whileStill(root, () => placeAgain(canvasOf(root), links.length === 0));
  ctx.screen?.zoom?.again();
}

/** Gives every note on the screen its own space, and every item its size. */
export function showSizes(ctx) {
  const { treeHost } = ctx.ui;
  for (const body of treeHost.querySelectorAll?.('.tk-container-body') ?? []) {
    show(body, optionsOf(ctx, body.parentElement?.dataset.nodeId).space);
  }
  const root = frameOf(ctx.ui);
  if (root) holdBlocks(root, isMap(root) ? blocksOn(ctx, root) : []);
  keepSizes(treeHost);
  // The items are where they belong only now.
  followItems(treeHost);
  // A note that shows whole is fitted again, now that all of it is there.
  ctx.screen?.zoom?.again();
}

function fillSpace(ctx, body, note) {
  const { doc, ui } = ctx;
  const { space } = optionsOf(ctx, note.id);
  const save = (value) =>
    mapFor(ctx, note.id) ? spaceMap(ctx, note, value) : setOptions(ctx, note.id, () => ({ space: value }));
  const seg = mk(doc, 'div', 'tk-nm-seg is-spaces');
  for (const [value, name] of CHOICES) {
    seg.append(
      menuRow(doc, { key: `space-${value}`, label: say(name), checked: space === value, run: () => save(value) }),
    );
  }
  const range = mk(doc, 'input', 'tk-nm-range');
  Object.assign(range, { type: 'range', ...{ min: SPACE.least, max: SPACE.most, step: 0.05 } });
  range.value = String(space);
  range.dataset.k = 'space-range';
  range.setAttribute('aria-label', say('spaceBetweenItems'));
  range.setAttribute('aria-valuetext', `${Math.round(space * 100)}%`);
  range.oninput = () => {
    range.setAttribute('aria-valuetext', `${Math.round(range.value * 100)}%`);
    for (const el of ui.treeHost.querySelectorAll('.tk-container-body')) {
      if (el.parentElement.dataset.nodeId === note.id) show(el, range.value);
    }
  };
  range.onchange = () => save(Number(range.value));
  body.textContent = '';
  body.append(menuHeading(doc, say('spaceIn', { title: note.title || untitled() })), seg, range);
}

/** The row in the menu of a note that opens its spacing, where its layout has any. */
export function spaceRow(ctx, body, { note, key, button }) {
  const { screen, doc, ui } = ctx;
  const frame = [...(ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])].find(
    (el) => el.dataset.nodeId === note.id && !isShownInWords(el),
  );
  if (!frame || !SIZED.some((mode) => frame.classList.contains(`layout-${mode}`))) return;
  // On a map the places of the items change, and those are for the user to change.
  if (frame.classList.contains('layout-spatial') && (!ctx.userApi() || showsOthers(ctx.local, note.id))) return;
  const { space } = optionsOf(ctx, note.id);
  const known = CHOICES.find(([value]) => value === space);
  const hint = known ? say(known[1]).toLowerCase() : `${Math.round(space * 100)}%`;
  const run = () => {
    screen.fill.space = () => fillSpace(ctx, screen.body.space, note);
    screen.panels.open('space', button());
  };
  body.append(menuRow(doc, { key, label: say('spacing'), hint, run }));
}
