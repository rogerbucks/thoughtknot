// The buttons for bold, headings, lists and links beside the words that are being changed (#3374). They put the same
// signs in the text that can be typed, so nobody has to learn them, and pressing one again takes the signs away.

import { readEmbed } from './note-embed-line.js';
import { wireRovingTabindex } from './container-nav-bar-core.js';
import { barButton, isMac, mk, withKeys } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenMarks', {
  bold: 'Bold',
  italic: 'Italic',
  heading: 'Heading',
  list: 'List',
  todo: 'To-do',
  steps: 'Numbered list',
  link: 'Link',
  toolbar: 'How the words look',
});

const LINE_SIGN = /^(\s*)(?:#{1,4}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/;
const LINES = Object.freeze({
  heading: { has: /^\s*#{1,4}\s/, sign: () => '## ' },
  list: { has: /^\s*[-*+]\s(?!\[[ xX]\]\s)/, sign: () => '- ' },
  todo: { has: /^\s*[-*+]\s+\[[ xX]\]\s/, sign: () => '- [ ] ' },
  steps: { has: /^\s*\d+[.)]\s/, sign: (at) => `${at + 1}. ` },
});
const NEW_ADDRESS = 'https://';
const LINK = /!?\[([^[\]\n]*)\]\([^()\n]*\)/g;
const lineStart = (text, at) => (at === 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1);

/** The chosen part of each line, without its spaces and the sign that makes it a heading or a list item. */
function chosenIn(text, start, end) {
  const parts = [];
  for (let at = lineStart(text, start); at <= end;) {
    const next = text.indexOf('\n', at);
    const stop = next < 0 ? text.length : next;
    const sign = LINE_SIGN.exec(text.slice(at, stop))?.[0].length || 0;
    let [from, to] = [Math.max(start, at + sign), Math.min(Math.max(end, at + sign), stop)];
    while (from < to && /\s/.test(text[from])) from += 1;
    while (to > from && /\s/.test(text[to - 1])) to -= 1;
    // What is shown in the words has no words of its own that could be bold.
    if ((to > from || start === end) && !readEmbed(text.slice(at, stop))) parts.push({ from, to });
    at = stop + 1;
  }
  return parts;
}

/** Takes signs off that are inside the chosen words, so that they can go around all of them. */
const takeOff = {
  '**': (words) => words.replace(/\*\*([^\n]+?)\*\*/g, '$1'),
  '*': (words) => words.replace(/(?<!\*)((?:\*\*)?)\*(?![*\s])([^*\n]*[^*\s])\*\1(?!\*)/g, '$1$2$1'),
};

/** How many stars there are tells bold from italic, because bold has two, italic one, and both together three. */
const hasSign = (count, sign) => (sign === '**' ? count >= 2 : count % 2 === 1);

/** Where the signs are when a part has them: around it, in it, or not at all. */
function signsOf(text, { from, to }, sign) {
  const around = [/\**$/.exec(text.slice(0, from)), /^\**/.exec(text.slice(to))];
  if (around.every(([stars]) => hasSign(stars.length, sign))) return 'around';
  const words = text.slice(from, to);
  const own = [/^\**/.exec(words), /\**$/.exec(words)];
  if (words.length <= 2 * sign.length || !own.every(([stars]) => hasSign(stars.length, sign))) return null;
  // Two marked words with a plain one in between have a sign at both ends as well.
  const plain = words.slice(sign.length, -sign.length);
  return takeOff[sign](words) === plain ? 'in' : null;
}

/**
 * Puts a sign on both sides of the chosen words in each line, or takes it off when all of them have it. The answer is
 * what to replace, and what to choose afterwards: `words` goes in the place of `from` to `to`.
 */
function wrap(text, start, end, sign) {
  const n = sign.length;
  const parts = chosenIn(text, start, end).map((part) => ({ ...part, has: signsOf(text, part, sign) }));
  if (parts.length === 0) return { from: start, to: end, words: text.slice(start, end), start, end };
  const isOff = parts.every(({ has }) => has);
  const edits = parts.map(({ from, to, has }) => {
    const words = text.slice(from, to);
    if (isOff && has === 'around') return { from: from - n, to: to + n, words };
    if (isOff) return { from, to, words: words.slice(n, -n) };
    return { from, to, words: has ? words : `${sign}${takeOff[sign](words)}${sign}` };
  });
  const [first, last] = [edits[0], edits.at(-1)];
  let words = '';
  let at = first.from;
  for (const edit of edits) {
    words += text.slice(at, edit.from) + edit.words;
    at = edit.to;
  }
  const [a, b] = [first.from, first.from + words.length];
  const inside = edits.length === 1 && !isOff ? n : 0;
  const isWhole = edits.length > 1 && start < a;
  return { from: a, to: last.to, words, start: isWhole ? start : a + inside, end: b - inside };
}

/** Makes every chosen line a heading, a list item or a step, or an ordinary line again when all of them are one. */
function lines(text, start, end, kind) {
  const from = lineStart(text, start);
  const next = text.indexOf('\n', Math.max(start, end - (end > start && text[end - 1] === '\n' ? 1 : 0)));
  const to = next < 0 ? text.length : next;
  const { has, sign } = LINES[kind];
  const old = text.slice(from, to).split('\n');
  const full = old.filter((line) => line.trim() && !readEmbed(line));
  const isOn = full.length > 0 && full.every((line) => has.test(line));
  let count = 0;
  const words = old
    .map((line) => {
      if ((!line.trim() && old.length > 1) || readEmbed(line)) return line;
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

/**
 * Makes a link of the chosen words, with the part that still has to be typed chosen. In a link, it takes that off. A
 * link stays in one line, so of more lines it takes the first. A picture, and a link among the words, are left alone.
 */
function link(text, start, end) {
  const on = [...text.matchAll(LINK)].find(
    ({ index, 0: whole }) => index < Math.max(end, start) && start < index + whole.length,
  );
  if (on) {
    const [whole, name] = on;
    const [from, to] = [on.index, on.index + whole.length];
    const isPicture = whole.startsWith('!');
    if (isPicture || start < from || end > to) return { from, to, words: whole, start, end };
    return { from, to, words: name, start: from, end: from + name.length };
  }
  const { from, to } = chosenIn(text, start, end)[0] || { from: start, to: start };
  const chosen = text.slice(from, to);
  if (/^https:\/\/[^\s<>()]+$/i.test(chosen)) {
    return { from, to, words: `[link](${chosen})`, start: from + 1, end: from + 5 };
  }
  const name = chosen.replace(/[[\]]/g, '') || 'link';
  const address = from + name.length + 3;
  return { from, to, words: `[${name}](${NEW_ADDRESS})`, start: address, end: address + NEW_ADDRESS.length };
}

/**
 * Where each letter of the replaced words is in the new ones, so that highlights stay on them. The buttons only add and
 * take off signs: at the start of a line, or for bold and links, around the words.
 */
export function keptBy(kind, was, now) {
  const kept = new Map();
  if (kind in LINES) {
    let [a, b] = [0, 0];
    const lines = now.split('\n');
    for (const [i, line] of was.split('\n').entries()) {
      const other = lines[i];
      let n = 0;
      while (n < Math.min(line.length, other.length) && line.at(-1 - n) === other.at(-1 - n)) n += 1;
      for (let at = 1; at <= n; at += 1) kept.set(a + line.length - at, b + other.length - at);
      a += line.length + 1;
      b += other.length + 1;
    }
    return kept;
  }
  const isSign = (letter) => (kind === 'link' ? /[![\]]/ : /\*/).test(letter);
  for (let a = 0, b = 0; a < was.length && b < now.length;) {
    if (was[a] === now[b]) kept.set(a++, b++);
    else if (isSign(was[a])) a += 1;
    else if (isSign(now[b])) b += 1;
    else break;
  }
  return kept;
}

export function mark(kind, text, start, end) {
  if (kind === 'bold') return wrap(text, start, end, '**');
  if (kind === 'italic') return wrap(text, start, end, '*');
  return kind === 'link' ? link(text, start, end) : lines(text, start, end, kind);
}

const BUTTONS = [
  { kind: 'bold', key: 'b' },
  { kind: 'italic', key: 'i' },
  { kind: 'heading' },
  { kind: 'list' },
  { kind: 'todo' },
  { kind: 'steps' },
  { kind: 'link' },
];

/** Changes the text the way typing does, so that the browser's own Undo in the box takes it back too. */
function apply(doc, box, kind, onSigns) {
  if (box.readOnly || box.isOnEmbed?.()) return;
  const sign = { bold: '**', italic: '*' }[kind];
  if (box.nextLook && sign && box.selectionStart === box.selectionEnd) {
    box.focus({ preventScroll: true });
    return void box.nextLook(sign);
  }
  const next = mark(kind, box.value, box.selectionStart, box.selectionEnd);
  onSigns?.({ ...next, kept: keptBy(kind, box.value.slice(next.from, next.to), next.words) });
  box.focus({ preventScroll: true });
  if (box.put) {
    box.put(next.from, next.to, next.words, next.start, next.end);
    return void onSigns?.(null);
  }
  box.setSelectionRange(next.from, next.to);
  const isDone = next.words ? doc.execCommand?.('insertText', false, next.words) : doc.execCommand?.('delete');
  if (!isDone) {
    box.value = box.value.slice(0, next.from) + next.words + box.value.slice(next.to);
    box.oninput?.();
  }
  box.setSelectionRange(next.start, next.end);
  onSigns?.(null);
}

/** `more` are other buttons for the same bar. `onSigns` is told what a button is going to do, and null after it. */
export function markButtons(doc, box, { more = [], onSigns } = {}) {
  const bar = mk(doc, 'div', 'tk-edit-marks');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', say('toolbar'));
  const all = BUTTONS.map(({ kind, key }) => {
    const button = barButton(doc, {
      key: `mark-${kind}`,
      label: say(kind),
      iconName: kind,
      run: () => apply(doc, box, kind, onSigns),
    });
    const letter = key?.toUpperCase();
    return key ? withKeys(button, `Control+${letter} Meta+${letter}`, `${isMac() ? '⌘' : 'Ctrl+'}${letter}`) : button;
  });
  all.push(...more);
  bar.append(...all);
  wireRovingTabindex(bar, all);
  box.addEventListener('keydown', (ev) => {
    const isPlain = (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && !ev.isComposing;
    const found = isPlain && BUTTONS.find(({ key }) => key && key === String(ev.key).toLowerCase());
    if (!found) return;
    ev.preventDefault();
    ev.stopPropagation();
    apply(doc, box, found.kind, onSigns);
  });
  return bar;
}
