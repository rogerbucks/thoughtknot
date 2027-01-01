// The list beside Undo and Redo (#3938): what each change was, where and when, the next one first. Picking a line takes
// that change and the ones above it, because they came later. Notes and the whiteboard both use it.
import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { drawTracked } from './track-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('undoList', {
  where: 'In "{name}"',
  undoCount: { one: 'Undo {count} change', other: 'Undo {count} changes' },
  redoCount: { one: 'Redo {count} change', other: 'Redo {count} changes' },
  undoHint: 'Pick how far back to go. Newer changes above it go too.',
  redoHint: 'Pick how far forward to go. The changes above it come back too.',
  older: 'Older changes are in History.',
});
const countOf = (kind, count) => say(kind === 'undo' ? 'undoCount' : 'redoCount', { count });

/** The time alone for a change of today, and the day with it for an older one. */
const whenOf = (at) => {
  const { today, time, moment } = region();
  return today(new Date(at)) === today() ? time(at) : moment(at);
};

/** One change in words: what, then where and when, then the line that changed. */
function drawWords(doc, { label, where, at, line }) {
  const words = mk(doc, 'span', 'tk-step-words');
  const what = mk(doc, 'span', 'tk-step-what', label);
  what.dir = 'auto';
  const place = [where && say('where', { name: where }), at && whenOf(at)].filter(Boolean).join(' · ');
  words.append(what);
  if (place) words.append(mk(doc, 'span', 'tk-step-where', place));
  if (line) words.append(drawTracked(doc, line.was, line.now, { tag: 'span' }));
  return words;
}

/**
 * Draws one list. `lines` has the next change first, and `run` gets how many to take. What would go along is marked while
 * the pointer or the focus is on a line, and the head says how many that is.
 */
export function drawSteps(doc, { kind, lines, more = false, run }) {
  const box = mk(doc, 'div', 'tk-steps');
  const hint = say(kind === 'undo' ? 'undoHint' : 'redoHint');
  const head = mk(doc, 'p', 'tk-steps-head', hint);
  const list = mk(doc, 'ol', 'tk-steps-list');
  const buttons = [];
  const mark = (count) => {
    head.textContent = count ? countOf(kind, count) : hint;
    buttons.forEach((b, i) => b.classList.toggle('is-taken', i < count));
  };
  lines.forEach((line, i) => {
    const b = mk(doc, 'button', 'tk-step');
    b.type = 'button';
    b.dataset.k = `${kind}-to-${i + 1}`;
    b.append(drawWords(doc, line), mk(doc, 'span', 'sr-only', `. ${countOf(kind, i + 1)}`));
    b.onpointerenter = b.onfocus = () => mark(i + 1);
    b.onpointerleave = b.onblur = () => mark(0);
    b.onclick = () => run(i + 1);
    buttons.push(b);
    const li = mk(doc, 'li', '');
    li.append(b);
    list.append(li);
  });
  box.onkeydown = (ev) => {
    const at = buttons.indexOf(doc.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[ev.key];
    if (at < 0 || to === undefined) return;
    ev.preventDefault();
    buttons[Math.max(0, Math.min(to, buttons.length - 1))].focus();
  };
  box.append(head, list);
  if (more) box.append(mk(doc, 'p', 'tk-steps-head', say('older')));
  return box;
}
