// Requirements: #3337
// A drawing goes over the edge of its item, unless that item scrolls (web/ink-edges.js), and the bar with the pens
// leaves the button that stops drawing free.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { openEdges } from '../web/ink-edges.js';
import { drawKeptInk } from '../web/kept-ink.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

/** A page, a box on it with an edge, and an item in the box with a drawing on it. */
function make({ isLong = false } = {}) {
  const page = { isLong };
  const doc = makeFakeDoc();
  const [root, slot, el, svg] = ['div', 'div', 'div', 'svg'].map((tag) => doc.createElement(tag));
  root.classList.add('is-root');
  root.append(slot);
  slot.append(el);
  el.append(svg);
  const styleOf = (one) => ({
    overflow: one === el || one.classList.contains('is-ink-open') ? 'visible' : 'auto',
    ...{ borderLeftWidth: '1px', borderRightWidth: '1px', paddingInlineEnd: '4px' },
  });
  doc.defaultView = { getComputedStyle: styleOf };
  for (const one of [root, slot, el]) {
    one.ownerDocument = doc;
    // The drawing makes it look as if there is more to scroll to.
    const high = () => (page.isLong || svg.style.display !== 'none' ? 300 : 100);
    Object.defineProperties(one, {
      ...{ clientHeight: { value: 100 }, scrollHeight: { get: high }, clientWidth: { value: 188 } },
      ...{ scrollWidth: { value: 188 }, offsetWidth: { value: 200 } },
    });
  }
  const isOpen = () => [root, slot, el].map((one) => one.classList.contains('is-ink-open'));
  return { slot, el, isOpen, one: { el, svg }, svg, page };
}

test('an item with nothing to scroll to lets its drawings go over the edge, and keeps its width', () => {
  const { slot, isOpen, one, svg } = make();
  openEdges([{ one, isOver: true }]);
  assert.deepEqual(isOpen(), [false, true, false]);
  assert.equal(slot.style.paddingInlineEnd, '14px', 'the room for a scrollbar is still kept');
  assert.equal(svg.style.display, '');
  const other = { el: one.el, svg };
  openEdges([{ one: other, isOver: true }]);
  openEdges([{ one: other, isOver: false }]);
  assert.deepEqual(isOpen(), [false, true, false], 'the first one still goes over it');
  openEdges([{ one, isOver: false }]);
  assert.deepEqual([isOpen()[1], slot.style.paddingInlineEnd], [false, '']);
});

test('a line over the edge of its item opens it, one inside does not, and it cuts off again once it scrolls', () => {
  const lines = (x) => [{ id: 'l', points: [[0.1, 0.1], [x, 0.5]], size: { width: 200, height: 100 }, width: 2 }]; // prettier-ignore
  for (const [x, isOver] of [
    [0.9, false],
    [1.2, true],
  ]) {
    const { el, svg, isOpen, page } = make();
    svg.remove();
    Object.assign(el, { offsetHeight: 100, clientLeft: 0, clientTop: 0 });
    // The picture is another one here, so what is drawn never looks like more to scroll to.
    svg.style.display = 'none';
    drawKeptInk([{ el, w: null, drawings: [{ id: 'd', lines: lines(x), isFree: false }] }]);
    assert.deepEqual(isOpen(), [false, isOver, false]);
    page.isLong = true;
    el.dispatch('load');
    assert.deepEqual(isOpen(), [false, false, false]);
  }
});

test('an item is as high as the lowest line on it, unless the drawing changes shape with it', () => {
  for (const [isFree, w, least] of [
    [false, 200, '140px'],
    [true, 200, '0px'],
    [true, null, '0px'],
  ]) {
    const { el, svg } = make();
    svg.remove();
    Object.assign(el, { offsetHeight: 100, clientLeft: 0, clientTop: 0 });
    let low = '';
    el.style.setProperty = (name, value) => name === '--tk-ink-low' && (low = value);
    const size = { width: 200, height: 100 };
    const lines = [{ id: 'l', points: [[0.1, 0.1], [0.2, 1.3]], size, width: 2 }]; // prettier-ignore
    drawKeptInk([{ el, w, drawings: [{ id: 'd', lines, isFree }] }]);
    assert.equal(low, least);
  }
});

test('one that scrolls keeps its edge', () => {
  const { isOpen, one } = make({ isLong: true });
  openEdges([{ one, isOver: true }]);
  assert.deepEqual(isOpen(), [false, false, false]);
});

test('the pens go above the round buttons when those have words', async (t) => {
  const css = fs.readFileSync(new URL('../web/note-pens.css', import.meta.url), 'utf8');
  assert.match(css, /\.has-wide-floats > \.tk-pen-bar \{[^}]*bottom: 76px/);
  const seen = [];
  const was = globalThis.ResizeObserver;
  t.after(() => (globalThis.ResizeObserver = was));
  globalThis.ResizeObserver = class {
    constructor(run) {
      Object.assign(this, { run, unobserve() {}, disconnect() {} });
    }
    observe(el) {
      seen.push([el, this.run]);
    }
  };
  const fx = await openRealScreen(t, 'garden');
  const { ui, hostEl } = fx.ws.inner();
  const [, run] = seen.find(([el]) => el === ui.floats);
  Object.defineProperty(ui.floats, 'offsetWidth', { value: 320, writable: true });
  run();
  assert.ok(hostEl.classList.contains('has-wide-floats'));
  ui.floats.offsetWidth = 102;
  run();
  assert.ok(!hostEl.classList.contains('has-wide-floats'));
});

test('a closed item cuts off what hung far below it, and keeps a ring drawn round it', () => {
  const size = { width: 200, height: 300 };
  for (const [className, low, isCut] of [
    ['is-folded', 0.9, true],
    ['is-folded', 0.4, false],
    ['', 0.9, false],
  ]) {
    const { el, svg } = make();
    svg.remove();
    el.className = className;
    Object.assign(el, { clientLeft: 0, clientTop: 0 });
    let isLate = false;
    Object.defineProperty(el, 'offsetHeight', {
      get: () => ((isLate ||= Boolean(el.querySelector('.tk-kept-ink'))), 100),
    });
    const lines = [{ id: 'l', points: [[-0.05, -0.05], [1.05, low]], size, width: 2 }]; // prettier-ignore
    drawKeptInk([{ el, w: null, drawings: [{ id: 'd', lines, isFree: false }] }]);
    assert.equal(el.querySelector('.tk-kept-ink').classList.contains('is-cut'), isCut, `${className} ${low}`);
    assert.equal(isLate, false, 'measured before the drawing is added, or the page is laid out twice');
  }
});
