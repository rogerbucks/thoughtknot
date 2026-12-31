// What typing does to Markdown whose signs are not shown (#3451). Every function takes the text and what is chosen in it,
// and gives the new text with the cursor. Signs always stay in pairs, and words that are not touched stay as they are.

import { lineAt, readLines, seenIn, wayFrom } from './note-screen-words-read.js';

const isBlank = (words) => !words.trim();
const splice = (text, from, to, words) => text.slice(0, from) + words + text.slice(to);
const done = (text, start, end = start) => ({ text, start, end });

/** The nearest place where the cursor can be: not in a sign, and not in front of the ones that a line starts with. */
export function placeFor(lines, at) {
  const line = lineAt(lines, at);
  const sign = line.parts.find((part) => part.isSign && part.from < at && at < part.to);
  return Math.max(line.start, sign?.to ?? at);
}

const hasAddress = (lines, at) => lineAt(lines, at).parts.some((part) => part.looks.includes('address'));

/** Takes words away. Signs go when all of the words between them do, and otherwise they stay. */
export function remove(text, from, to) {
  if (from <= 0 && to >= text.length) return done('', 0);
  const lines = readLines(text, from);
  const start = placeFor(lines, from);
  const first = lineAt(lines, start);
  const gone = new Uint8Array(text.length);
  gone.fill(1, start, Math.max(start, to));
  for (const line of lines) {
    if (line.to < start || line.from > to) continue;
    for (const { from: a, start: b, end: c, to: d } of line.pairs) {
      const isEmpty = start <= b && to >= c;
      gone.fill(isEmpty ? 1 : 0, a, b);
      gone.fill(isEmpty ? 1 : 0, c, d);
    }
    // A line that joins the one before it leaves its own signs behind.
    if (line !== first && to < line.start) gone.fill(1, line.from, line.start);
  }
  let next = '';
  let caret = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (gone[i]) continue;
    next += text[i];
    if (i < start) caret += 1;
  }
  return done(next, caret);
}

/** Where the letters that show are, with the letters that belong together, such as an emoji, as one. */
function lettersOf(text, line) {
  const at = line.parts.filter(({ isSign }) => !isSign).flatMap(({ from, to }) => range(from, to));
  const seen = at.map((i) => text[i]).join('');
  const Cut = globalThis.Intl?.Segmenter;
  const cuts = Cut ? [...new Cut(undefined, { granularity: 'grapheme' }).segment(seen)] : [];
  const pieces = cuts.length > 0 ? cuts.map(({ index, segment }) => [index, segment.length]) : at.map((_, i) => [i, 1]);
  return pieces.map(([i, n]) => ({ from: at[i], to: at[i + n - 1] + 1 }));
}
const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);

/** The Backspace key, with nothing chosen. At the start of a line it first takes off what the line is. */
export function back(text, at) {
  const lines = readLines(text, at);
  const line = lineAt(lines, at);
  const caret = placeFor(lines, at);
  const letter = lettersOf(text, line).findLast(({ to }) => to <= caret);
  if (caret > line.start && letter) return remove(text, letter.from, letter.to);
  const sign = line.signs.at(-1);
  if (sign) {
    // A to-do is a sign in a list item. Both go at once, because the user sees one box.
    const from = sign.name === 'task' ? line.signs.at(-2).from : sign.from;
    return done(splice(text, from, sign.to, ''), from + caret - sign.to);
  }
  const i = lines.indexOf(line);
  if (i === 0) return done(text, caret);
  const before = lines[i - 1].isGap && i > 1 ? lines[i - 2] : lines[i - 1];
  // Something shown in the words is chosen first, so that a second press takes it away and not the first.
  if (before.kind === 'embed') return done(text, before.from, before.to);
  return done(splice(text, before.to, line.from, ''), before.to);
}

/** The Delete key, with nothing chosen. */
export function forward(text, at) {
  const lines = readLines(text, at);
  const line = lineAt(lines, at);
  const caret = placeFor(lines, at);
  const letter = lettersOf(text, line).find(({ from }) => from >= caret);
  if (letter) return { ...remove(text, letter.from, letter.to) };
  const i = lines.indexOf(line);
  const next = lines[i + 1]?.isGap && lines[i + 2] ? lines[i + 2] : lines[i + 1];
  if (next?.kind === 'embed') return done(text, next.from, next.to);
  return next ? done(splice(text, line.to, next.start, ''), line.to) : done(text, caret);
}

/** Whether what is chosen is all of one thing that is shown in the words, and nothing else. */
export function isOnEmbed(lines, from, to) {
  const line = lineAt(lines, from);
  return line.kind === 'embed' && line.from === from && line.to === to;
}

/** Makes room for words below something that is shown, because typing never writes over it. */
export const below = (text, to) => done(splice(text, to, to, '\n\n'), to + 2);

/** With something shown chosen: a key that deletes removes it, and one that writes does so below it, never over it. */
export function besideEmbed(text, from, to, kind, words = '') {
  if (kind.startsWith('delete')) return remove(text, from, to);
  if (!kind.startsWith('insert')) return null;
  const next = below(text, to);
  if (kind === 'insertParagraph' || kind === 'insertLineBreak') return next;
  return type(next.text, next.start, next.end, words);
}

const FORWARD = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };

/**
 * Where an arrow key goes from something shown that is chosen. In words read from the right, left is forward. `at` is null
 * when nothing comes after it, and there is no result for another key, or when there is nothing before it.
 */
export function passEmbed(text, lines, from, key, isFromRight = false) {
  const first = lines.map((one) => (['embed', 'code'].includes(one.kind) ? null : wayFrom(seenIn(text, one))));
  const isRight = (first.find(Boolean) ?? (isFromRight ? 'rtl' : 'ltr')) === 'rtl';
  const isAcross = key === 'ArrowLeft' || key === 'ArrowRight';
  const by = (FORWARD[key] ?? 0) * (isAcross && isRight ? -1 : 1);
  if (!by) return null;
  let i = lines.indexOf(lineAt(lines, from)) + by;
  if (lines[i]?.isGap) i += by;
  if (lines[i]) return { at: by < 0 ? lines[i].to : lines[i].start };
  return { at: by < 0 ? from : null };
}

/** Puts something in the words on a line of its own, in the place of what is chosen. The cursor goes below it. */
export function placeLine(text, from, to, line) {
  const [before, after] = [text.slice(0, from).replace(/[^\S\n]+$/, ''), text.slice(to).replace(/^[^\S\n]+/, '')];
  const above = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const under = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const start = `${before}${above}${line}`;
  return done(`${start}${under}${after}`, start.length + 2);
}

/**
 * Backspace and Delete, also for a word or a line. `from` and `to` are what the browser would take away. When that is
 * the end of a line, or only signs that do not show, it is up to the two above.
 */
export function takeAway(text, { start, end, from, to, kind }) {
  const lines = readLines(text, start);
  const isForward = kind.endsWith('Forward');
  const isBare = isForward
    ? kind === 'deleteContentForward' || from >= lineAt(lines, from).to || to <= placeFor(lines, from)
    : start <= placeFor(lines, from);
  if (from === to || (start === end && isBare)) return isForward ? forward(text, start) : back(text, start);
  return remove(text, from, to);
}

/** Pairs of signs that the cursor is in, the outer ones first. */
const around = (line, at) => line.pairs.filter(({ start, end }) => start <= at && at <= end);

/** At the edge of marked words, the place outside of their signs. */
function outside(line, at) {
  let place = at;
  for (const pair of around(line, at).reverse()) {
    if (pair.end === place) place = pair.to;
    else if (pair.start === place) place = pair.from;
  }
  return place;
}

const SIGN = { bold: '**', italic: '*', gone: '~~' };

/**
 * Bold and such, turned on or off before the next words are typed. The answer is what `type` has to remember. Right
 * after bold words and a space, turning bold off is only not going on with it.
 */
export function turn({ join, looks = [] }, sign) {
  if (join?.signs === sign) return {};
  return { looks: looks.includes(sign) ? looks.filter((one) => one !== sign) : [...looks, sign] };
}

/** At the end of bold words, turning bold off is going on behind them. */
function leave(line, at, looks) {
  const left = [...looks];
  let place = at;
  for (const pair of around(line, at).reverse()) {
    const i = left.indexOf(SIGN[pair.look]);
    if (pair.end !== place || i < 0) break;
    place = pair.to;
    left.splice(i, 1);
  }
  return { place, left };
}

const START_TASK = /^(\s*)(?:[-*+]\s+)?(?:\[([ xX]?)\]|\/todo)$/;

/**
 * Puts typed words in. `memory` is what an earlier key left behind: `looks`, signs to put around the next words, and
 * `join`, marked words that end before the space just typed and go on after it.
 */
export function type(text, from, to, words, memory = {}) {
  const cut = to > from ? remove(text, from, to) : done(text, from);
  const lines = readLines(cut.text, cut.start);
  let at = placeFor(lines, cut.start);
  const line = lineAt(lines, at);
  const isPlain = line.kind === 'code' || line.kind === 'table' || hasAddress(lines, at);
  ({ text } = cut);
  if (isPlain || words.includes('\n')) return done(splice(text, at, at, words), at + words.length);
  const task = words === ' ' && START_TASK.exec(text.slice(line.from, at));
  if (task) {
    const sign = `${task[1]}- [${/x/i.test(task[2] ?? '') ? 'x' : ' '}] `;
    return done(splice(text, line.from, at, sign), line.from + sign.length);
  }
  const { join } = memory;
  const { place: next, left: looks } = leave(line, at, memory.looks ?? []);
  if (next !== at) {
    if (looks.length === 0) return done(splice(text, next, next, words), next + words.length);
    at = next;
  }
  if (join?.at === at && !isBlank(words) && !/^[*~`]/.test(words)) {
    const { signs, close } = join;
    const inner = text.slice(close + signs.length, at) + words;
    return done(splice(text, close, at, inner + signs), close + inner.length);
  }
  if (looks.length > 0 && !isBlank(words)) {
    const signs = looks.join('');
    at = outside(line, at);
    const whole = signs + words + looks.toReversed().join('');
    return done(splice(text, at, at, whole), at + signs.length + words.length);
  }
  // A space at the end of marked words would keep italic ones from being italic, so it goes behind the signs.
  const ends = isBlank(words) ? around(line, at).filter(({ end, look }) => end === at && look !== 'code') : [];
  if (ends.length > 0) {
    const place = outside(line, at);
    const signs = text.slice(at, place);
    const caret = place + words.length;
    return { ...done(splice(text, place, place, words), caret), join: { at: caret, close: at, signs } };
  }
  if (join?.at === at && isBlank(words)) {
    const caret = at + words.length;
    return { ...done(splice(text, at, at, words), caret), join: { ...join, at: caret } };
  }
  return done(splice(text, at, at, words), at + words.length);
}

/** What the next item of a list starts with. */
function nextSign(text, line) {
  const own = text.slice(line.from, line.start);
  if (line.kind === 'task') return own.replace(/\[[xX]\]/, '[ ]');
  return own.replace(/(\d+)(?=[.)]\s+$)/, (n) => String(Number(n) + 1));
}

/** The Enter key: the next paragraph, or the next item. On an empty item it ends the list. */
export function enter(text, from, to) {
  const next = to > from ? remove(text, from, to) : done(text, from);
  ({ text } = next);
  const lines = readLines(text, next.start);
  const at = placeFor(lines, next.start);
  const line = lineAt(lines, at);
  const put = (words, place = at) => done(splice(text, place, place, words), place + words.length);
  if (line.kind === 'code' || line.kind === 'table' || line.kind === 'rule') return put('\n');
  const isEmpty = isBlank(seenIn(text, line));
  const isItem = line.signs.some(({ name }) => name !== 'heading');
  if (isEmpty && isItem) {
    const before = lines[lines.indexOf(line) - 1];
    const space = before && before.to > before.from ? '\n' : '';
    return done(splice(text, line.from, line.to, space), line.from + space.length);
  }
  if (isEmpty && !line.signs.length) return put('\n');
  // At the start of a line, the line goes down as it is, with its tick, and the new one above it is empty.
  if (at === line.start && line.signs.length > 0) {
    const above = isItem ? `${text.slice(line.from, at).replace(/\[[xX]\]/, '[ ]')}\n` : '\n\n';
    const own = line.kind === 'step' ? nextSign(text, line) : text.slice(line.from, at);
    return done(splice(text, line.from, at, above + own), line.from + above.length + own.length);
  }
  const newLine = isItem ? `\n${nextSign(text, line)}` : '\n\n';
  const place = outside(line, at);
  const open = around(line, place).filter(({ start, end }) => start < place && place < end);
  const link = open.find(({ look }) => look === 'link');
  if (link) return put(newLine, link.to);
  // Marked words that are cut in two are marked on both sides.
  const starts = open.map((pair) => text.slice(pair.from, pair.start)).join('');
  const ends = open
    .map((pair) => text.slice(pair.end, pair.to))
    .reverse()
    .join('');
  return done(splice(text, place, place, ends + newLine + starts), place + (ends + newLine + starts).length);
}

/** Ticks a to-do, or takes the tick off. It changes one letter. */
export function tick(text, from) {
  const line = readLines(text).find((one) => one.from === from);
  if (line?.kind !== 'task') return null;
  const at = line.signs.at(-1).from + 1;
  return splice(text, at, at + 1, line.isDone ? ' ' : 'x');
}
