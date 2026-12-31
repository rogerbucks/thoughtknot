// The box where words are typed as they will look (#3451). What is stored is Markdown, and every letter of it is in the
// box too: the signs are only hidden, so each place in the box is the same place in the stored words. Highlights and
// drawings can go on using those places. It answers to the same names as an ordinary text box: `value`,
// `selectionStart`, `selectionEnd`, `setSelectionRange`, `readOnly` and `oninput`.

import {
  back,
  below,
  enter,
  forward,
  isOnEmbed,
  placeFor,
  placeLine,
  remove,
  tick,
  turn,
  type,
} from './note-screen-words-change.js';
import { lineAt, readLines } from './note-screen-words-read.js';
import { createSteps, drawLine, readBack } from './note-screen-words-draw.js';
import { mk } from './note-screen-menus.js';

const OWN_TYPE = 'text/x-thoughtknot-words';
const SIGNS = { formatBold: '**', formatItalic: '*', formatStrikeThrough: '~~' };

/** An older browser, or a page without a real screen, gets the ordinary text box. */
export const canShowLooks = (doc) =>
  Boolean(doc.createRange && doc.getSelection && 'onbeforeinput' in (doc.defaultView?.HTMLElement?.prototype ?? {}));

const lineOf = (box, node) => {
  let el = node;
  while (el && el.parentNode !== box) el = el.parentNode;
  return el;
};

/** `way` is for words that the user turned by hand. Without it, each line goes by its first letter.
 * `embed` draws what a line stands for (#3459). */
export function createWordsBox(doc, words = '', { way = null, embed = null } = {}) {
  const box = mk(doc, 'div', 'tk-w');
  box.contentEditable = 'true';
  box.setAttribute('role', 'textbox');
  box.setAttribute('aria-multiline', 'true');
  const read = (at) => {
    const all = readLines(text, at);
    if (way) for (const line of all) if (line.kind !== 'code') line.way = way;
    return all;
  };
  let text = words;
  let [start, end] = [text.length, text.length];
  let lines = [];
  let marks = [];
  let drawn = [];
  let memory = {};
  let isComposing = false;
  let isReadOnly = false;
  /** Where the cursor was put, as the browser tells it. Two places can look the same to it, and this keeps them apart. */
  let put = null;
  let steps = createSteps({ text, start, end });

  const showChosen = () => {
    const isOn = isOnEmbed(lines, start, end);
    box.classList.toggle('has-chosen', isOn);
    for (const { el, line } of drawn) el.classList.toggle('is-chosen', isOn && line.from === start);
  };

  const draw = (isAll = false) => {
    const cursor = start === end ? start : null;
    lines = read(cursor);
    const next = lines.map((line) => {
      const its = marks.filter((one) => one.start < line.to && one.end > line.from);
      const own = its.map((one) => [one.start - line.from, one.end - line.from, one.color]);
      const parts = line.parts.map((part) => [part.to - part.from, part.isSign, part.looks]);
      const signs = [line.isGap, line.step, line.way, line.kind];
      return { line, its, name: JSON.stringify([text.slice(line.from, line.to), signs, parts, own]) };
    });
    let head = 0;
    while (!isAll && head < Math.min(next.length, drawn.length) && next[head].name === drawn[head].name) head += 1;
    let tail = 0;
    const most = Math.min(next.length, drawn.length) - head;
    while (!isAll && tail < most && next.at(-1 - tail).name === drawn.at(-1 - tail).name) tail += 1;
    // What is shown in the words is kept, because drawing it again would read all of it again.
    const places = Map.groupBy(isAll ? drawn.filter(({ place }) => place) : [], ({ place }) => place.dataset.line);
    if (isAll) box.textContent = '';
    else for (const old of drawn.slice(head, drawn.length - tail)) old.el.remove();
    const after = tail > 0 && !isAll ? drawn.at(-tail).el : null;
    const all = next.map((one, i) => {
      const old = i < head ? drawn[i] : i >= next.length - tail ? drawn[i - next.length + drawn.length] : null;
      if (old) {
        const by = one.line.from - old.line.from;
        return {
          ...one,
          el: old.el,
          place: old.place,
          pieces: old.pieces.map(({ node, at }) => ({ node, at: at + by })),
        };
      }
      const pieces = [];
      const el = drawLine(doc, text, one.line, one.its, pieces);
      box.insertBefore(el, after);
      const src = text.slice(one.line.from, one.line.to);
      const place = one.line.kind === 'embed' ? (places.get(src)?.pop().place ?? embed?.(src, i)) : null;
      if (place) {
        // While words are typed it is one closed thing, which can be chosen and removed.
        Object.assign(place, { contentEditable: 'false', inert: true });
        place.dataset.line = src;
        el.append(place);
      }
      return { ...one, el, pieces, place };
    });
    drawn = all;
    box.classList.toggle('is-empty', text === '');
    showChosen();
  };

  /** A place in the words, as a place in the page. Letters that show go before signs, which the cursor can't be in. */
  const toPage = (at) => {
    const i = lines.findIndex((line) => at <= line.to);
    const { el, line, pieces } = drawn[i < 0 ? drawn.length - 1 : i];
    const place = Math.max(line.start, at);
    const own = pieces.find((one) => one.at <= place && place <= one.at + one.node.length);
    if (own) return [own.node, place - own.at];
    return [el, el.lastChild?.nodeName === 'BR' ? el.childNodes.length - 1 : el.childNodes.length];
  };
  const toWords = (node, offset) => {
    if (node === box) {
      const one = drawn[offset];
      return one ? one.line.from : text.length;
    }
    const el = lineOf(box, node);
    const one = drawn.find((it) => it.el === el);
    if (!one) return null;
    const range = doc.createRange();
    range.setStart(el, 0);
    range.setEnd(node, offset);
    return Math.min(one.line.to, one.line.from + range.toString().length);
  };
  const chosenNow = () => {
    const now = doc.getSelection();
    return now?.anchorNode && box.contains(now.anchorNode) && box.contains(now.focusNode) ? now : null;
  };
  const isPut = (now) =>
    put &&
    now.anchorNode === put[0] &&
    now.anchorOffset === put[1] &&
    now.focusNode === put[2] &&
    now.focusOffset === put[3];

  /** Takes over where the user put the cursor. */
  const look = () => {
    const now = chosenNow();
    if (!now || isPut(now) || isComposing) return;
    const [a, b] = [toWords(now.anchorNode, now.anchorOffset), toWords(now.focusNode, now.focusOffset)];
    if (a === null || b === null) return;
    const was = start;
    [start, end] = a < b ? [a, b] : [b, a];
    memory = {};
    put = [now.anchorNode, now.anchorOffset, now.focusNode, now.focusOffset];
    if (start !== end) return;
    const i = lines.findIndex((line) => start <= line.to);
    if (lines[i]?.isGap) {
      const next = lines[start >= was ? i + 1 : i - 1] ?? lines[i + 1] ?? lines[i - 1];
      return void choose(start >= was ? next.start : next.to);
    }
    if (lines[i]?.kind === 'embed') return void choose(start);
    // The address of a link shows while the cursor is in it.
    const before = drawn;
    draw();
    if (drawn.some(({ el }, n) => el !== before[n]?.el)) choose(start);
  };
  const choose = (from, to = from) => {
    const max = text.length;
    [start, end] = [Math.min(from, max), Math.min(to, max)].map((at) => Math.max(0, at));
    if (start === end) start = end = placeFor(lines, start);
    const line = lineAt(lines, start);
    if (start === end && line.kind === 'embed') [start, end] = [line.from, line.to];
    draw();
    const [a, b] = [toPage(start), toPage(end)];
    if (doc.activeElement !== box) return void (put = null);
    doc.getSelection().setBaseAndExtent(...a, ...b);
    const now = doc.getSelection();
    put = [now.anchorNode, now.anchorOffset, now.focusNode, now.focusOffset];
  };
  const show = () => {
    const el = drawn[lines.findIndex((line) => end <= line.to)]?.el;
    el?.scrollIntoView?.({ block: 'nearest' });
  };

  /** Puts a change in the box, and tells the one who listens. */
  const take = (next, kind, { isStep = true } = {}) => {
    const chosen = [start, end];
    const isNew = next.text !== text;
    if (isNew && isStep) steps.leaveFrom(start, end);
    ({ text } = next);
    [start, end] = [next.start, next.end];
    lines = read(start === end ? start : null);
    memory = next.join ? { join: next.join } : {};
    const { join } = memory;
    choose(start, end);
    memory = join ? { join } : {};
    if (!isNew) return;
    if (isStep) steps.add({ text, start, end }, kind);
    show();
    box.oninput?.({ inputType: kind, chosen });
  };
  const go = (by) => {
    const next = steps.go(by);
    if (next) take(next, by < 0 ? 'historyUndo' : 'historyRedo', { isStep: false });
  };

  const byKind = {
    insertText: (ev) => type(text, start, end, ev.data ?? '', memory),
    insertParagraph: () => enter(text, start, end),
    insertLineBreak: () => type(text, start, end, '\n'),
    deleteContentBackward: () => (start < end ? remove(text, start, end) : back(text, start)),
    deleteContentForward: () => (start < end ? remove(text, start, end) : forward(text, start)),
  };
  /** A change to the words the browser names, such as a corrected one, or the word before the cursor. */
  const byRange = (ev) => {
    const [range] = ev.getTargetRanges?.() ?? [];
    let [from, to] = [start, end];
    if (range) {
      const [a, b] = [toWords(range.startContainer, range.startOffset), toWords(range.endContainer, range.endOffset)];
      if (a !== null && b !== null) [from, to] = [a, b];
    }
    const { dataTransfer: data, inputType: kind } = ev;
    if (kind.startsWith('insert')) {
      const given = data?.getData(OWN_TYPE) || data?.getData('text/plain') || ev.data || '';
      return type(text, from, to, given.replace(/\r\n?/g, '\n'));
    }
    if (from === to || (start === end && start <= placeFor(lines, from))) {
      return kind.endsWith('Forward') ? forward(text, start) : back(text, start);
    }
    return remove(text, from, to);
  };

  /** Bold and such, before the words are typed. For chosen words the buttons beside the box do it. */
  const nextLook = (sign) => {
    memory = turn(memory, sign);
  };

  /** With something shown in the words chosen, a key removes it or writes below it, and never over it. */
  const takeBeside = (ev, kind) => {
    if (kind.startsWith('delete')) return void take(remove(text, start, end), kind);
    if (!kind.startsWith('insert')) return;
    const next = below(text, end);
    if (kind === 'insertParagraph' || kind === 'insertLineBreak') return void take(next, kind);
    const given = ev.dataTransfer?.getData(OWN_TYPE) || ev.dataTransfer?.getData('text/plain') || ev.data || '';
    take(type(next.text, next.start, next.end, given.replace(/\r\n?/g, '\n')), kind);
  };
  /** The arrow keys go past it. A browser would stop on the inside of its line. */
  const pass = (ev) => {
    const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[ev.key];
    if (!by || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    look();
    if (!isOnEmbed(lines, start, end)) return;
    ev.preventDefault();
    let i = lines.indexOf(lineAt(lines, start)) + by;
    if (lines[i]?.isGap) i += by;
    if (lines[i]) choose(by < 0 ? lines[i].to : lines[i].start);
    else if (by > 0) take(below(text, end), 'insertParagraph');
    show();
  };
  box.addEventListener('keydown', pass);

  box.addEventListener('beforeinput', (ev) => {
    look();
    const { inputType: kind } = ev;
    if (isReadOnly) return void ev.preventDefault();
    // These can't be stopped, so the box is read again after them.
    if (isComposing || kind === 'insertCompositionText' || !ev.cancelable) return;
    ev.preventDefault();
    if (kind === 'historyUndo') go(-1);
    else if (kind === 'historyRedo') go(1);
    else if (SIGNS[kind]) nextLook(SIGNS[kind]);
    else if (isOnEmbed(lines, start, end)) takeBeside(ev, kind);
    else if (byKind[kind]) take(byKind[kind](ev), kind);
    else if (/^(?:insert|delete)/.test(kind)) take(byRange(ev), kind);
  });

  const readAgain = () => {
    const now = readBack(box);
    if (now === text) return false;
    const sel = chosenNow();
    const caret = sel ? caretIn(sel) : now.length;
    steps.leaveFrom(start, end);
    text = now;
    [start, end] = [caret, caret];
    steps.add({ text, start, end }, 'composed');
    return true;
  };
  /** Where the cursor is after the browser changed the page, when the lines are not the ones that were drawn. */
  const caretIn = (now) => {
    const range = doc.createRange();
    range.setStart(box, 0);
    range.setEnd(now.focusNode, now.focusOffset);
    const holder = mk(doc, 'div');
    holder.append(range.cloneContents());
    return readBack(holder).length;
  };
  box.addEventListener('compositionstart', () => {
    look();
    isComposing = true;
  });
  // Runs before the `oninput` of the one who listens, so that `value` is right by then.
  box.addEventListener('input', () => {
    readAgain();
    if (isComposing) return;
    draw(true);
    choose(start, end);
  });
  box.addEventListener('compositionend', () => {
    isComposing = false;
    const isNew = readAgain();
    draw(true);
    choose(start, end);
    if (isNew || marks.length > 0) box.oninput?.({ inputType: 'insertCompositionText' });
  });

  box.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.defaultPrevented || !(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    const key = String(ev.key).toLowerCase();
    if (key === 'enter' && !ev.shiftKey) {
      look();
      const next = isReadOnly ? null : tick(text, lineAt(lines, start).from);
      if (next === null) return;
      ev.preventDefault();
      ev.stopPropagation();
      return void take({ text: next, start, end }, 'tick');
    }
    if (key !== 'z' && !(key === 'y' && ev.ctrlKey)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!isReadOnly) go(key === 'y' || ev.shiftKey ? 1 : -1);
  });
  const copy = (ev) => {
    look();
    if (start === end || !ev.clipboardData) return;
    ev.preventDefault();
    ev.clipboardData.setData('text/plain', String(doc.getSelection()) || text.slice(start, end));
    ev.clipboardData.setData(OWN_TYPE, text.slice(start, end));
    if (ev.type === 'cut' && !isReadOnly) take(remove(text, start, end), 'deleteByCut');
  };
  box.addEventListener('copy', copy);
  box.addEventListener('cut', copy);
  // A press on something shown in the words chooses all of it. The browser would put the cursor in its line after this.
  box.addEventListener('mousedown', (ev) => {
    const on = drawn.find(({ el, place }) => place && el.contains(ev.target));
    if (!on) return;
    ev.preventDefault();
    box.focus({ preventScroll: true });
    choose(on.line.from, on.line.to);
  });
  box.addEventListener('pointerdown', (ev) => {
    const at = ev.target.closest?.('.tk-w-tick') && drawn.find(({ el }) => el.contains(ev.target));
    if (!at) return;
    // The cursor stays where it is.
    ev.preventDefault();
    const next = isReadOnly ? null : tick(text, at.line.from);
    if (next !== null) take({ text: next, start, end }, 'tick');
  });
  const watch = () => (box.isConnected || !put ? look() : doc.removeEventListener('selectionchange', watch));
  doc.addEventListener('selectionchange', watch);
  box.addEventListener('focus', () => put ?? choose(start, end));

  Object.defineProperties(box, {
    value: {
      get: () => text,
      set(next) {
        text = String(next);
        [start, end] = [text.length, text.length];
        draw();
        choose(start);
        // As in an ordinary box, Undo does not go back past this.
        steps = createSteps({ text, start, end });
      },
    },
    selectionStart: { get: () => (look(), start) },
    selectionEnd: { get: () => (look(), end) },
    readOnly: {
      get: () => isReadOnly,
      set(next) {
        isReadOnly = Boolean(next);
        box.contentEditable = isReadOnly ? 'false' : 'true';
      },
    },
    placeholder: {
      set(next) {
        box.dataset.hint = next;
      },
    },
  });
  return Object.assign(box, {
    setSelectionRange: (from, to) => choose(from, to),
    /** Puts words in the place of others, as the buttons do. */
    put(from, to, next, a, b) {
      steps.pause();
      take({ text: text.slice(0, from) + next + text.slice(to), start: a, end: b }, 'insertText');
      steps.pause();
    },
    /** Puts something that is shown in the words on a line of its own (#3459). */
    putLine(from, to, line) {
      steps.pause();
      take(placeLine(text, from, to, line), 'insertText');
      steps.pause();
    },
    isOnEmbed: () => (look(), isOnEmbed(lines, start, end)),
    nextLook,
    /** Lays highlights over the words. Smaller ones come first, and show on top. */
    showMarks(next) {
      marks = next;
      if (isComposing) return;
      draw();
      choose(start, end);
    },
    /** The letters that show, and where each piece of them starts in the words. */
    pieces: () => drawn.flatMap((one) => one.pieces),
    begin: () => draw(true),
  });
}
