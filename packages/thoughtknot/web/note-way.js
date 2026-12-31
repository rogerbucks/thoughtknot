// Which way a note is read (#3454). It goes by the first words of the note, or by its name when it has no others, and the
// user can set it by hand. Its items, pins, columns and tables then start from that side. The app's own bars go with the language of the app.

import { readEmbed } from './note-embed-line.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { wayFrom } from './note-screen-words-read.js';
import { firstWords, plainWords, readWords } from './note-words.js';
import { optionsOf, setOptions } from './note-options.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteWay', {
  words: 'By its words',
  ltr: 'From the left',
  rtl: 'From the right',
  reads: 'Reads',
});

const ITEM = '[data-node-id]';
/** The ways, as they are stored. Null goes by the words. */
const WAYS = Object.freeze([null, 'ltr', 'rtl']);
/** Enough to find a first letter, without reading all of a long note. */
const START = 400;

/** The way a note is read, or null when it has no letters. Then it goes with the note around it. */
export function wayOfNote(ctx, node) {
  // Something shown in the words has a name of its own, which says nothing about them.
  const own = readWords(node, firstWords(node))
    .split('\n')
    .filter((line) => !readEmbed(line));
  const words = plainWords(own.join('\n').slice(0, START), START);
  return optionsOf(ctx, node.id).way ?? wayFrom(words) ?? wayFrom(node.title ?? '');
}

/** Whether this is read from the right. What is in no note goes with the page. */
export const isFromRight = (el) =>
  (el?.closest('[data-way]')?.dataset.way ?? el?.ownerDocument?.documentElement?.dir) === 'rtl';

/** The arrow key as it would be in a note that is read from the left, so that what is next is next. */
export const keyIn = (key, el) => (isFromRight(el) && { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' }[key]) || key;

/** Setting the same direction again would still make the browser work out how everything in it looks. */
const turn = (el, way) => el.getAttribute('dir') !== way && el.setAttribute('dir', way);

/** Turns the open note, and each note in it, to the way it is read. Or only `some` of them. */
export function showWays(ctx, some = ctx.ui.treeHost.querySelectorAll?.(ITEM) ?? []) {
  const { scroll, treeHost } = ctx.ui ?? {};
  // What scrolls, zooms or can be wider than the screen starts from the left, or its far side could not be reached.
  if (scroll) turn(scroll, 'ltr');
  // What is in it goes with the page, until a note has a way of its own.
  if (isFromRight(scroll)) for (const el of treeHost.children) if (!el.dataset.way) turn(el, 'rtl');
  const byId = new Map(ctx.local.nodes.map((node) => [node.id, node]));
  for (const el of some) {
    const node = byId.get(el.dataset.nodeId);
    // A row of a table goes with its table, or its cells would not be under their columns.
    const way = node && el.tagName !== 'TR' && wayOfNote(ctx, node);
    // The places on a map are where the user put them, so only what is in the items turns.
    for (const body of el.children) if (body.classList.contains('layout-body-spatial')) turn(body, 'ltr');
    if (!way) continue;
    if (el.dataset.way !== way) el.dataset.way = way;
    turn(el, way);
    if (optionsOf(ctx, node.id).way) turnWords(el, way);
  }
}

/** What is shown while its words are typed, with what is in it. */
export function turnShown(ctx, el) {
  if (el)
    showWays(
      ctx,
      [el, ...el.querySelectorAll(ITEM)].filter((one) => one.dataset.nodeId),
    );
  return el;
}

/** The parts of the words that are read in a direction of their own. */
const PARTS = '[dir], li, .tk-md-task > span, th, td';

/**
 * By hand is for all of the words, also a line that starts with a name in other letters. Code stays as it is, and so does
 * another note that is shown in them.
 */
function turnWords(el, way) {
  for (const words of el.querySelectorAll('[data-words]')) {
    if (words.closest(ITEM) !== el) continue;
    for (const part of words.querySelectorAll(PARTS)) {
      if (part.closest(ITEM) !== el || part.tagName === 'PRE') continue;
      turn(part, way);
      part.classList.add('tk-as-set');
    }
  }
}

/** The choice in the menu of a note or an item. */
export function wayRows(ctx, body, { note, key }) {
  if (note._virtual || !ctx.canEditWords(note)) return;
  const { doc } = ctx;
  const title = say('reads');
  const now = optionsOf(ctx, note.id).way;
  const group = mk(doc, 'div', 'tk-nm-seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', title);
  for (const way of WAYS) {
    const label = say(way ?? 'words');
    const run = () => setOptions(ctx, note.id, () => ({ way }));
    group.append(menuRow(doc, { key: `${key}-${way ?? 'auto'}`, label, checked: now === way, run }));
  }
  body.append(menuHeading(doc, title), group);
}
