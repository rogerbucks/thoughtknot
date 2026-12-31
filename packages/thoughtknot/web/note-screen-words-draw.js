// How the box where words are typed is drawn and read back, and its own Undo (#3451).

import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenWordsDraw', {
  done: 'Done',
});

const PAUSE_MS = 1000;
const MAX_STEPS = 500;
const TAGS = { bold: 'strong', italic: 'em', gone: 'del', code: 'code' };

/** Undo and Redo for the box. Letters typed without a pause are one step. */
export function createSteps(first) {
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
export function drawLine(doc, text, line, marks, pieces) {
  const kind = line.isGap ? 'gap' : line.kind;
  const el = mk(doc, 'div', `tk-w-line is-${kind}${line.level ? ` tk-md-h${line.level}` : ''}`);
  // Something shown in the words has a way of its own.
  if (line.kind !== 'embed') el.setAttribute('dir', line.way);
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
    box.setAttribute('aria-label', say('done'));
    el.prepend(box);
  }
  // Without a letter to stand on, the cursor needs this.
  if (line.start === line.to) el.append(mk(doc, 'br'));
  return el;
}

/** What is in the box after the browser changed it by itself, as it does while letters are being composed. */
export function readBack(box) {
  const lines = [''];
  const walk = (el) => {
    for (const node of el.childNodes) {
      // What is shown in the words is not part of them. The line it stands for is beside it.
      if (node.classList?.contains('tk-embed')) continue;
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
