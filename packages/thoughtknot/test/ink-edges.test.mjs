// Requirements: #3337
// A drawing goes over the edge of its item, unless that item scrolls (web/ink-edges.js), and the bar with the pens
// leaves the button that stops drawing free.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { openEdges } from '../web/ink-edges.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

/** A page, a box on it with an edge, and an item in the box with a drawing on it. */
function make({ isLong = false } = {}) {
  const doc = makeFakeDoc();
  const [root, slot, el, svg] = ['div', 'div', 'div', 'svg'].map((tag) => doc.createElement(tag));
  root.classList.add('is-root');
  root.append(slot);
  slot.append(el);
  el.append(svg);
  const styleOf = (one) => ({
    overflow: one === el ? 'visible' : 'auto',
    ...{ borderLeftWidth: '1px', borderRightWidth: '1px', paddingInlineEnd: '4px' },
  });
  doc.defaultView = { getComputedStyle: styleOf };
  for (const one of [root, slot, el]) {
    one.ownerDocument = doc;
    // The drawing makes it look as if there is more to scroll to.
    const high = () => (isLong || svg.style.display !== 'none' ? 300 : 100);
    Object.defineProperties(one, {
      ...{ clientHeight: { value: 100 }, scrollHeight: { get: high }, clientWidth: { value: 188 } },
      ...{ scrollWidth: { value: 188 }, offsetWidth: { value: 200 } },
    });
  }
  const isOpen = () => [root, slot, el].map((one) => one.classList.contains('is-ink-open'));
  return { slot, isOpen, one: { el, svg }, svg };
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
  const { ui } = fx.ws.inner();
  const [, run] = seen.find(([el]) => el === ui.floats);
  Object.defineProperty(ui.floats, 'offsetWidth', { value: 320, writable: true });
  run();
  assert.ok(fx.hostEl.classList.contains('has-wide-floats'));
  ui.floats.offsetWidth = 102;
  run();
  assert.ok(!fx.hostEl.classList.contains('has-wide-floats'));
});
