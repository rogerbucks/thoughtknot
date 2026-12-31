// Requirements: #3532
// A line that is drawn shows under the mouse, also where the pad is wider or narrower than what it was made for.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { makeFakeDoc } from './fake-dom.mjs';
import { PAGE_WORDS } from './page-words.mjs';

function load(file) {
  const doc = makeFakeDoc();
  const window = { ...PAGE_WORDS };
  const code = fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
  vm.runInNewContext(code, { window, document: doc });
  return { doc, window };
}

/** Lays a drawing out as a browser does: as large as fits, in the middle. Says where a place in it is on the screen. */
function layOut(svg, { left, top, width, height }) {
  const [, , w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
  const scale = Math.min(width / w, height / h);
  const at = { a: scale, b: 0, c: 0, d: scale, e: left + (width - w * scale) / 2, f: top + (height - h * scale) / 2 };
  svg.getScreenCTM = () => at;
  svg.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height });
  svg.setPointerCapture = () => {};
  return ([x, y]) => [at.e + x * scale, at.f + y * scale];
}
const PULL = [
  [411, 230],
  [640, 260],
  [869, 280],
];
const isUnder = (line, showsAt, pull) =>
  line.forEach((at, i) =>
    showsAt(at).forEach((n, way) => assert.ok(Math.abs(n - pull[i][way]) <= 1.5, `${showsAt(at)}, not ${pull[i]}`)),
  );

test('a sketch in New note is under the mouse on a wide pad and on a phone', () => {
  const { doc, window } = load('floating-note-composer.js');
  for (const box of [
    { left: 386, top: 200, width: 508, height: 110 },
    { left: 38, top: 200, width: 314, height: 110 },
  ]) {
    let strokes = [];
    const pad = window.__TK_FLOATING_NOTE__.createInkPad(
      doc,
      () => strokes,
      (next) => (strokes = next),
    );
    const svg = pad.wrap.children.at(-1);
    const showsAt = layOut(svg, box);
    const pull = PULL.map(([x, y]) => [box.left + ((x - 386) * box.width) / 508, y]);
    const [first, ...others] = pull.map(([clientX, clientY]) => ({
      clientX,
      clientY,
      pointerId: 1,
      preventDefault() {},
    }));
    svg.dispatch('pointerdown', first);
    for (const ev of others) svg.dispatch('pointermove', ev);
    svg.dispatch('pointerup', others.at(-1));
    assert.equal(strokes.length, 1);
    isUnder(strokes[0], showsAt, pull);
  }
});

test('ink on the hill is under the mouse on a wide screen', () => {
  const { window } = load('mm-stage2.js');
  const saved = [];
  const draw = () => window.__TK_STAGE2__.renderHillWithInkCard({ onSaveHillInk: (line) => saved.push(line) });
  const all = (el) => [el, ...(el.children ?? []).flatMap(all)];
  all(draw())
    .find((el) => /Ink on Hill/.test(el.textContent) && el.onclick)
    .onclick();
  const names = [];
  window.__TK_A11Y__ = { makeActivatable: (_el, name) => names.push(name) };
  window.__TK_STAGE2__.renderHillWithInkCard({ goals: [{ id: 'g', title: 'Fix the gate' }] });
  assert.equal(names[0], 'Inspect goal Fix the gate', 'a screen reader says what it is');
  delete window.__TK_A11Y__;
  const svg = all(draw()).find((el) => el.getAttribute?.('viewBox'));
  const showsAt = layOut(svg, { left: 100, top: 50, width: 1300, height: 205 });
  const pull = [
    [300, 80],
    [1200, 240],
  ];
  const [from, to] = pull.map(([clientX, clientY]) => ({ clientX, clientY, pointerId: 1, preventDefault() {} }));
  svg.onpointerdown(from);
  svg.onpointermove(to);
  svg.onpointerup(to);
  isUnder(saved[0], showsAt, pull);
});
