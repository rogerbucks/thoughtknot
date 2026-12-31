// A note with nothing in it is ready to be written in (#3451): the place for its words has the cursor, no title or kind
// has to come first, and its first words become its name.

import { mk } from './note-screen-menus.js';
import { firstWords, plainWords } from './note-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenWrite', {
  startTyping: 'Start typing',
  startTypingNote: 'Start typing in this note',
});

const ITEM = '[data-node-id]';
const NAME_LENGTH = 80;
/** Names that the app gave, and not the user. They are stored in English whatever the language. */
// eslint-disable-next-line thoughtknot/words-in-a-list -- stored and compared, never shown from here
const GIVEN = new Set(['', 'Untitled', 'New Note', 'New Text']);

/** The name that a note gets from its words: the first line that says something. */
export const nameFrom = (words) => {
  const first = words.split('\n').find((line) => /[\p{L}\p{N}]/u.test(line));
  return first ? plainWords(first.replace(/^(\s*[-*+]\s+)\[[ xX]\]\s+/, '$1'), NAME_LENGTH) : '';
};

/** The new name for a note when its words change, or null. A name that the user chose is left alone. */
export function renamed(node, was, now) {
  const title = node.title ?? '';
  const next = nameFrom(now);
  const isOurs = GIVEN.has(title) || (was.trim() !== '' && title === nameFrom(was));
  return isOurs && next && next !== title ? next : null;
}

/** The place for the first words of the open note. When the note has just been opened, the cursor is there. */
export function offerWriting(ctx, node) {
  const { doc, local, ui } = ctx;
  const root = ui.treeHost.querySelector?.('.is-root');
  if (!root || !ctx.canEditWords(node) || root.dataset.nodeId !== node.id) return false;
  const isOwn = (el) => el.closest(ITEM) === root;
  if ([...root.querySelectorAll('[data-words]')].some(isOwn)) return false;
  const place = mk(doc, 'div', 'tk-write-here');
  place.dataset.words = firstWords(node);
  place.dataset.hint = say('startTyping');
  place.tabIndex = 0;
  place.setAttribute('role', 'button');
  place.setAttribute('aria-label', say('startTypingNote'));
  const start = () => void ctx.editWords(node.id, { el: root });
  place.onkeydown = (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    ev.stopPropagation();
    start();
  };
  const page = [...root.children].findLast((el) => /tk-(?:container|element)-head|tk-note-page/.test(el.className));
  root.insertBefore(place, page ? page.nextSibling : root.firstChild);
  // Once for each time it is opened, so that Esc is not undone by the next drawing.
  // The panel that made it gives the focus back first.
  // A map, a table and such are opened for their items, so there the user presses first.
  const isForWords = !/\blayout-(?!flow\b|list\b)/.test(root.className);
  if (isForWords && local.writeNext === node.id) setTimeout(() => place.isConnected && start(), 0);
  local.writeNext = null;
  return true;
}
