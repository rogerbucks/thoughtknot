// The buttons for bold, headings, lists and links beside the words that are being changed (#3374). They put the same
// signs in the text that can be typed, so nobody has to learn them, and pressing one again takes the signs away.

import { wireRovingTabindex } from './container-nav-bar-core.js';
import { barButton, isMac, mk, withKeys } from './note-screen-menus.js';

const LINE_SIGN = /^(\s*)(?:#{1,4}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/;
const LINES = Object.freeze({
  heading: { has: /^\s*#{1,4}\s/, sign: () => '## ' },
  list: { has: /^\s*[-*+]\s/, sign: () => '- ' },
  steps: { has: /^\s*\d+[.)]\s/, sign: (at) => `${at + 1}. ` },
});
const NEW_ADDRESS = 'https://';

/**
 * Puts a sign on both sides of the chosen words, or takes it off. The answer is what to replace, and what to choose
 * afterwards: `words` goes in the place of `from` to `to`.
 */
function wrap(text, start, end, sign) {
  const n = sign.length;
  let [a, b] = [start, end];
  // A sign next to a space is not read as one, and a line can't be crossed.
  while (a < b && /\s/.test(text[a])) a += 1;
  while (b > a && /\s/.test(text[b - 1])) b -= 1;
  const inner = text.slice(a, b);
  // How many stars there are tells bold from italic, because bold has two, italic one, and both together three.
  const before = /\**$/.exec(text.slice(0, a))[0].length;
  const after = /^\**/.exec(text.slice(b))[0].length;
  const isOn = (count) => (n === 2 ? count >= 2 : count % 2 === 1);
  if (isOn(before) && isOn(after)) return { from: a - n, to: b + n, words: inner, start: a - n, end: b - n };
  const own = [/^\**/.exec(inner)[0].length, /\**$/.exec(inner)[0].length];
  if (inner.length > 2 * n && own.every(isOn)) {
    return { from: a, to: b, words: inner.slice(n, -n), start: a, end: b - 2 * n };
  }
  const words = inner
    .split('\n')
    .map((line) => (line.trim() || !inner ? line.replace(/^(\s*)(.*?)(\s*)$/, `$1${sign}$2${sign}$3`) : line))
    .join('\n');
  const isOneLine = !inner.includes('\n');
  return { from: a, to: b, words, start: a + (isOneLine ? n : 0), end: a + words.length - (isOneLine ? n : 0) };
}

/** Makes every chosen line a heading, a list item or a step, or an ordinary line again when all of them are one. */
function lines(text, start, end, kind) {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const next = text.indexOf('\n', Math.max(start, end - (end > start && text[end - 1] === '\n' ? 1 : 0)));
  const to = next < 0 ? text.length : next;
  const { has, sign } = LINES[kind];
  const old = text.slice(from, to).split('\n');
  const full = old.filter((line) => line.trim());
  const isOn = full.length > 0 && full.every((line) => has.test(line));
  let count = 0;
  const words = old
    .map((line) => {
      if (!line.trim() && old.length > 1) return line;
      const plain = line.replace(LINE_SIGN, '$1');
      return isOn ? plain : plain.replace(/^\s*/, (space) => `${space}${sign(count++)}`);
    })
    .join('\n');
  // One line keeps the cursor where it was in the words. More lines stay chosen.
  const moved = Math.max(from, start + words.length - (to - from));
  return old.length > 1
    ? { from, to, words, start: from, end: from + words.length }
    : { from, to, words, start: moved, end: Math.max(moved, end + words.length - (to - from)) };
}

/** Makes a link of the chosen words, with the part that still has to be typed chosen. */
function link(text, start, end) {
  const chosen = text.slice(start, end).trim();
  if (/^https:\/\/[^\s<>()]+$/i.test(chosen)) {
    return { from: start, to: end, words: `[link](${chosen})`, start: start + 1, end: start + 5 };
  }
  const name = chosen.replace(/\s*\n\s*/g, ' ').replace(/[[\]]/g, '') || 'link';
  const address = start + name.length + 3;
  return {
    from: start,
    to: end,
    words: `[${name}](${NEW_ADDRESS})`,
    start: address,
    end: address + NEW_ADDRESS.length,
  };
}

export function mark(kind, text, start, end) {
  if (kind === 'bold') return wrap(text, start, end, '**');
  if (kind === 'italic') return wrap(text, start, end, '*');
  return kind === 'link' ? link(text, start, end) : lines(text, start, end, kind);
}

const BUTTONS = [
  { kind: 'bold', label: 'Bold', key: 'b' },
  { kind: 'italic', label: 'Italic', key: 'i' },
  { kind: 'heading', label: 'Heading' },
  { kind: 'list', label: 'List' },
  { kind: 'steps', label: 'Numbered list' },
  { kind: 'link', label: 'Link' },
];

/** Changes the text the way typing does, so that the browser's own Undo in the box takes it back too. */
function apply(doc, box, kind) {
  if (box.readOnly) return;
  const next = mark(kind, box.value, box.selectionStart, box.selectionEnd);
  box.focus({ preventScroll: true });
  box.setSelectionRange(next.from, next.to);
  const isDone = next.words ? doc.execCommand?.('insertText', false, next.words) : doc.execCommand?.('delete');
  if (!isDone) {
    box.value = box.value.slice(0, next.from) + next.words + box.value.slice(next.to);
    box.oninput?.();
  }
  box.setSelectionRange(next.start, next.end);
}

export function markButtons(doc, box) {
  const bar = mk(doc, 'div', 'tk-edit-marks');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'How the words look');
  const all = BUTTONS.map(({ kind, label, key }) => {
    const button = barButton(doc, { key: `mark-${kind}`, label, iconName: kind, run: () => apply(doc, box, kind) });
    const letter = key?.toUpperCase();
    return key ? withKeys(button, `Control+${letter} Meta+${letter}`, `${isMac() ? '⌘' : 'Ctrl+'}${letter}`) : button;
  });
  bar.append(...all);
  wireRovingTabindex(bar, all);
  box.addEventListener('keydown', (ev) => {
    const isPlain = (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && !ev.isComposing;
    const found = isPlain && BUTTONS.find(({ key }) => key && key === String(ev.key).toLowerCase());
    if (!found) return;
    ev.preventDefault();
    ev.stopPropagation();
    apply(doc, box, found.kind);
  });
  return bar;
}
