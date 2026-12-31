// How much room there is between the items of a note (#3398). It is one of the note's own options.

import { isShownInWords } from './note-embed-line.js';
import { holdBlocks } from './item-place.js';
import { SIZED, keepSizes } from './item-size.js';
import { followItems } from './kept-ink.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { SPACE, optionsOf, setOptions } from './note-options.js';
import { isMap, mapFor, spaceMap } from './note-screen-map.js';
import { blocksOn } from './note-screen-map-ink.js';
import { frameOf } from './note-screen-pictures.js';

const CHOICES = Object.freeze([
  [0.5, 'Close'],
  [1, 'Normal'],
  [1.75, 'Roomy'],
  [2.5, 'Wide'],
]);

const show = (body, space) => body.style.setProperty?.('--tk-space', String(space));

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
  for (const [value, label] of CHOICES) {
    seg.append(menuRow(doc, { key: `space-${value}`, label, checked: space === value, run: () => save(value) }));
  }
  const range = mk(doc, 'input', 'tk-nm-range');
  Object.assign(range, { type: 'range', ...{ min: SPACE.least, max: SPACE.most, step: 0.05 } });
  range.value = String(space);
  range.dataset.k = 'space-range';
  range.setAttribute('aria-label', 'Space between items');
  range.setAttribute('aria-valuetext', `${Math.round(space * 100)}%`);
  range.oninput = () => {
    range.setAttribute('aria-valuetext', `${Math.round(range.value * 100)}%`);
    for (const el of ui.treeHost.querySelectorAll('.tk-container-body')) {
      if (el.parentElement.dataset.nodeId === note.id) show(el, range.value);
    }
  };
  range.onchange = () => save(Number(range.value));
  body.textContent = '';
  body.append(menuHeading(doc, `Space between the items of "${note.title || 'Untitled'}"`), seg, range);
}

/** The row in the menu of a note that opens its spacing, where its layout has any. */
export function spaceRow(ctx, body, { note, key, button }) {
  const { screen, doc, ui } = ctx;
  const frame = [...(ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])].find(
    (el) => el.dataset.nodeId === note.id && !isShownInWords(el),
  );
  if (!frame || !SIZED.some((mode) => frame.classList.contains(`layout-${mode}`))) return;
  // On a map the places of the items change, and those are for the user to change.
  if (frame.classList.contains('layout-spatial') && !ctx.userApi()) return;
  const { space } = optionsOf(ctx, note.id);
  const hint = CHOICES.find(([value]) => value === space)?.[1].toLowerCase() ?? `${Math.round(space * 100)}%`;
  const run = () => {
    screen.fill.space = () => fillSpace(ctx, screen.body.space, note);
    screen.panels.open('space', button());
  };
  body.append(menuRow(doc, { key, label: 'Spacing', hint, run }));
}
