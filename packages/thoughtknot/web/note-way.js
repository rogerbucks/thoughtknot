// Which way a note is read (#3454). It goes by the first words of the note, or by its name when it has no others, and the
// user can set it by hand. Its items, pins, columns and tables then start from that side. The app's own bars don't turn.

import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { wayFrom } from './note-screen-words-read.js';
import { firstWords, plainWords, readWords } from './note-words.js';
import { optionsOf, setOptions } from './note-options.js';

const ITEM = '[data-node-id]';
const NAMES = Object.freeze([
  [null, 'By its words'],
  ['ltr', 'From the left'],
  ['rtl', 'From the right'],
]);
/** Enough to find a first letter, without reading all of a long note. */
const START = 400;

/** The way a note is read, or null when it has no letters. Then it goes with the note around it. */
export function wayOfNote(ctx, node) {
  const words = plainWords(readWords(node, firstWords(node)).slice(0, START), START);
  return optionsOf(ctx, node.id).way ?? wayFrom(words) ?? wayFrom(node.title ?? '');
}

export const isFromRight = (el) => el?.closest('[data-way]')?.dataset.way === 'rtl';

/** Turns the open note, and each note in it, to the way it is read. */
export function showWays(ctx) {
  const { local, ui } = ctx;
  const byId = new Map(local.nodes.map((node) => [node.id, node]));
  for (const el of ui.treeHost.querySelectorAll?.(ITEM) ?? []) {
    const node = byId.get(el.dataset.nodeId);
    // A row of a table goes with its table, or its cells would not be under their columns.
    const way = node && el.tagName !== 'TR' && wayOfNote(ctx, node);
    if (!way) continue;
    el.dataset.way = way;
    el.setAttribute('dir', way);
    // The places on a map are where the user put them, so only what is in the items turns.
    for (const body of el.children) if (body.classList.contains('layout-body-spatial')) body.setAttribute('dir', 'ltr');
    if (optionsOf(ctx, node.id).way) turnWords(el, way);
  }
}

/** By hand is for all of the words, also a line that starts with a name in other letters. Code stays as it is. */
function turnWords(el, way) {
  for (const words of el.querySelectorAll('[data-words]')) {
    if (words.closest(ITEM) !== el) continue;
    for (const block of words.querySelectorAll('[dir]')) block.setAttribute('dir', way);
  }
}

/** The choice in the menu of a note or an item. */
export function wayRows(ctx, body, { note, key }) {
  if (note._virtual || !ctx.canEditWords(note)) return;
  const { doc } = ctx;
  const title = 'Reads';
  const now = optionsOf(ctx, note.id).way;
  const group = mk(doc, 'div', 'tk-nm-seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', title);
  for (const [way, label] of NAMES) {
    const run = () => setOptions(ctx, note.id, () => ({ way }));
    group.append(menuRow(doc, { key: `${key}-${way ?? 'auto'}`, label, checked: now === way, run }));
  }
  body.append(menuHeading(doc, title), group);
}
