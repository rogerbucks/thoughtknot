// The list that opens on "/" while words are typed (#3459): what a line can be, and what of the user's can be shown there.
// What is typed after the "/" narrows it, and stays in the words when nothing is chosen.

import { openPlaceMenu } from './note-embed-menu.js';
import { mark } from './note-screen-marks.js';
import { lineAt, readLines } from './note-screen-words-read.js';
import { wordsFor } from './words.js';

const TYPED = /(?:^|\s)\/([^\n/]{0,40})$/;
const PLAIN = new Set(['code', 'table', 'embed']);

const say = wordsFor('slash', {
  todo: 'To-do',
  todoHint: 'can be ticked',
  heading: 'Heading',
  list: 'List',
  steps: 'Numbered list',
});

/** The "/" before the cursor with what was typed after it, or null. */
export function slashIn(text, at) {
  if (PLAIN.has(lineAt(readLines(text), at).kind)) return null;
  const [, query] = TYPED.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1, at)) ?? [];
  return query === undefined ? null : { from: at - query.length - 1, query };
}

/** Where the cursor is on the screen. In an empty line the browser does not say, and then it is the line. */
function cursorBox(doc, box) {
  const now = doc.getSelection();
  if (!now?.rangeCount) return box.getBoundingClientRect();
  const [at] = now.getRangeAt(0).getClientRects();
  const el = now.focusNode.nodeType === 1 ? now.focusNode : now.focusNode.parentElement;
  return at ?? el.getBoundingClientRect();
}

/** Listens to the box. Call `typed` after each change, and `close` when the box goes. */
export function createSlash(ctx, box, noteId) {
  const { doc } = ctx;
  let menu = null;
  const close = () => {
    menu?.close();
    menu = null;
  };
  const now = () => (box.selectionStart === box.selectionEnd ? slashIn(box.value, box.selectionStart) : null);
  /** Takes the "/" and what was typed after it out, and makes the line what was chosen. */
  const turnInto = (kind) => () => {
    const { from } = now() ?? {};
    if (from === undefined) return;
    box.put(from, box.selectionStart, '', from, from);
    const next = mark(kind, box.value, from, from);
    box.put(next.from, next.to, next.words, next.start, next.end);
  };
  const row = (kind) => ({
    key: `slash-${kind}`,
    label: say(kind),
    hint: kind === 'todo' ? say('todoHint') : null,
    iconName: kind,
    run: turnInto(kind),
  });
  const insert = (line) => {
    // A new table is saved first, and by then the user may have typed on. It goes in where the cursor is.
    box.putLine(now()?.from ?? box.selectionEnd, box.selectionEnd, line);
  };
  const typed = (ev) => {
    const found = now();
    if (!found) return close();
    const at = cursorBox(doc, box);
    if (menu) return void (menu.update(found.query, at) || close());
    // It opens for a "/" that was just typed, and not for one that was there.
    if (found.query !== '' || ev?.inputType !== 'insertText') return;
    const rows = ['todo', 'heading', 'list', 'steps'].map(row);
    menu = openPlaceMenu({ ctx, box, at, query: '', noteId, rows, insert, onClose: () => (menu = null) });
  };
  box.addEventListener('keydown', (ev) => menu?.press(ev) && ev.stopImmediatePropagation(), true);
  const follow = () => menu && !now() && close();
  box.addEventListener('keyup', follow);
  box.addEventListener('pointerup', follow);
  return { typed, close, isOpen: () => Boolean(menu) };
}
