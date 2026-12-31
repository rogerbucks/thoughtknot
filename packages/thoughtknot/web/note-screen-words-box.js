// The box where words are typed as they will look (#3451). What is stored is Markdown, and every letter of it is in the
// box too: the signs are only hidden, so each place in the box is the same place in the stored words. Highlights and
// drawings can go on using those places. It answers to the same names as an ordinary text box: `value`,
// `selectionStart`, `selectionEnd`, `setSelectionRange`, `readOnly` and `oninput`.

import { back, enter, forward, placeFor, remove, tick, turn, type } from './note-screen-words-change.js';
import { readLines } from './note-screen-words-read.js';
import { mk } from './note-screen-menus.js';

const PAUSE_MS = 1000;
const MAX_STEPS = 500;
const OWN_TYPE = 'text/x-thoughtknot-words';
const TAGS = { bold: 'strong', italic: 'em', gone: 'del', code: 'code' };
const SIGNS = { formatBold: '**', formatItalic: '*', formatStrikeThrough: '~~' };

/** An older browser, or a page without a real screen, gets the ordinary text box. */
export const canShowLooks = (doc) =>
  Boolean(doc.createRange && doc.getSelection && 'onbeforeinput' in (doc.defaultView?.HTMLElement?.prototype ?? {}));

/** Undo and Redo for the box. Letters typed without a pause are one step. */
function createSteps(first) {
  const steps = [first];
  let at = 0;
  let last = { kind: '', time: 0 };
  return {
    add(state, kind) {
      const now = Date.now();
      const isSame =
        kind === 'insertText' && last.kind === kind && now - last.time < PAUSE_MS && at === steps.length - 1;
      last = { kind, time: now };
      steps.length = at + 1;
      if (isSame && at > 0) steps[at] = state;
      else steps.push(state);
      if (steps.length > MAX_STEPS) steps.shift();
      at = steps.length - 1;
    },
    /** Where the cursor was when the next change began. */
    leaveFrom(start, end) {
      if (at === steps.length - 1) steps[at] = { ...steps[at], start, end };
    },
    /** What comes next is a step of its own. */
    pause() {
      last = { kind: '', time: 0 };
    },
    go(by) {
      if (!steps[at + by]) return null;
      last = { kind: '', time: 0 };
      return steps[(at += by)];
    },
  };
}

/** Draws one line. Marks are laid over the parts, so a highlight can begin in the middle of a bold word. */
function drawLine(doc, text, line, marks, pieces) {
  const kind = line.isGap ? 'gap' : line.kind;
  const el = mk(doc, 'div', `tk-w-line is-${kind}${line.level ? ` tk-md-h${line.level}` : ''}`);
  el.setAttribute('dir', line.way);
  if (line.signs.some(({ name }) => name === 'quote')) el.classList.add('is-quote');
  if (line.step) el.dataset.step = `${line.step}.`;
  if (line.isDone) el.classList.add('is-done');
  const list = line.signs.find(({ name }) => name === 'bullet' || name === 'step');
  const indent = list ? /^\s*/.exec(text.slice(list.from, list.to))[0].length : 0;
  if (indent) el.style.setProperty('--tk-w-in', Math.min(8, Math.ceil(indent / 2)));
  for (const part of line.parts) {
    if (part.isSign) {
      el.append(mk(doc, 'span', 'tk-w-sign', text.slice(part.from, part.to)));
      continue;
    }
    const edges = [part.from, part.to, ...marks.flatMap((one) => [one.start, one.end])];
    const cuts = [...new Set(edges)].filter((at) => at >= part.from && at <= part.to).sort((a, b) => a - b);
    for (const [i, end] of cuts.slice(1).entries()) {
      const node = doc.createTextNode(text.slice(cuts[i], end));
      pieces.push({ node, at: cuts[i] });
      let inner = node;
      for (const look of part.looks.toReversed()) {
        const outer = mk(doc, TAGS[look] ?? 'span', look === 'code' ? 'tk-md-inline-code' : `tk-w-${look}`);
        outer.append(inner);
        inner = outer;
      }
      const top = marks.find((one) => one.start <= cuts[i] && one.end >= end);
      if (top) {
        const mark = mk(doc, 'mark', 'tk-w-mark');
        mark.dataset.color = top.color;
        mark.append(inner);
        inner = mark;
      }
      el.append(inner);
    }
  }
  if (line.kind === 'task') {
    const box = mk(doc, 'span', 'tk-w-tick');
    box.contentEditable = 'false';
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(line.isDone));
    box.setAttribute('aria-label', 'Done');
    el.prepend(box);
  }
  // Without a letter to stand on, the cursor needs this.
  if (line.start === line.to) el.append(mk(doc, 'br'));
  return el;
}

/** What is in the box after the browser changed it by itself, as it does while letters are being composed. */
function readBack(box) {
  const lines = [''];
  const walk = (el) => {
    for (const node of el.childNodes) {
      if (node.nodeType === 3) lines[lines.length - 1] += node.data;
      else if (node.nodeName === 'BR') {
        if (node.nextSibling) lines.push('');
      } else if (node.nodeName === 'DIV' || node.nodeName === 'P') {
        if (node !== box.firstChild) lines.push('');
        walk(node);
      } else walk(node);
    }
  };
  walk(box);
  return lines.join('\n');
}

const lineOf = (box, node) => {
  let el = node;
  while (el && el.parentNode !== box) el = el.parentNode;
  return el;
};

export function createWordsBox(doc, words = '') {
  const box = mk(doc, 'div', 'tk-w');
  box.contentEditable = 'true';
  box.setAttribute('role', 'textbox');
  box.setAttribute('aria-multiline', 'true');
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

  const draw = (isAll = false) => {
    const cursor = start === end ? start : null;
    lines = readLines(text, cursor);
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
    if (isAll) box.textContent = '';
    else for (const old of drawn.slice(head, drawn.length - tail)) old.el.remove();
    const after = tail > 0 && !isAll ? drawn.at(-tail).el : null;
    const all = next.map((one, i) => {
      const old = i < head ? drawn[i] : i >= next.length - tail ? drawn[i - next.length + drawn.length] : null;
      if (old) {
        const by = one.line.from - old.line.from;
        return { ...one, el: old.el, pieces: old.pieces.map(({ node, at }) => ({ node, at: at + by })) };
      }
      const pieces = [];
      const el = drawLine(doc, text, one.line, one.its, pieces);
      box.insertBefore(el, after);
      return { ...one, el, pieces };
    });
    drawn = all;
    box.classList.toggle('is-empty', text === '');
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
    // The address of a link shows while the cursor is in it.
    const before = drawn;
    draw();
    if (drawn.some(({ el }, n) => el !== before[n]?.el)) choose(start);
  };
  const choose = (from, to = from) => {
    const max = text.length;
    [start, end] = [Math.min(from, max), Math.min(to, max)].map((at) => Math.max(0, at));
    if (start === end) start = end = placeFor(lines, start);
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
    lines = readLines(text, start === end ? start : null);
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
    if (key !== 'z' && !(key === 'y' && ev.ctrlKey)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!isReadOnly) go(key === 'y' || ev.shiftKey ? 1 : -1);
  });
  const copy = (ev) => {
    look();
    if (start === end || !ev.clipboardData) return;
    ev.preventDefault();
    ev.clipboardData.setData('text/plain', String(doc.getSelection()));
    ev.clipboardData.setData(OWN_TYPE, text.slice(start, end));
    if (ev.type === 'cut' && !isReadOnly) take(remove(text, start, end), 'deleteByCut');
  };
  box.addEventListener('copy', copy);
  box.addEventListener('cut', copy);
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
