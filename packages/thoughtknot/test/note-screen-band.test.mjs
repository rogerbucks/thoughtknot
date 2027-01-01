// Requirements: container_layouts
// A drag on empty space selects, and the right button or Space moves the view (#3936).
import assert from 'node:assert/strict';
import test from 'node:test';
import { bindViewPan } from '../web/view-pan.js';
import { measureDrawnSize } from '../web/container-nav-bar-core.js';

/** A view that can be scrolled, and the page round it, which only keep what listens. */
function fakeView() {
  const heard = {};
  const listen = (name, fn) => (heard[name] ??= []).push(fn);
  const body = {};
  const view = {
    scrollLeft: 100,
    scrollTop: 100,
    clientWidth: 500,
    clientHeight: 500,
    addEventListener: listen,
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    getClientRects: () => [1],
  };
  const doc = { body, addEventListener: listen, removeEventListener() {} };
  const send = (name, more = {}) => {
    const ev = { target: view, pointerId: 1, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50, ...more };
    ev.preventDefault = () => (ev.isTaken = true);
    ev.stopPropagation = () => {};
    for (const fn of heard[name] ?? []) fn(ev);
    return ev;
  };
  return { view, doc, send };
}

test('the right button, the middle button and Space move the view, and the left button alone does not', () => {
  for (const [button, isSpace, moves] of [
    [2, false, true],
    [1, false, true],
    [0, true, true],
    [0, false, false],
  ]) {
    const { view, doc, send } = fakeView();
    bindViewPan(view, { doc });
    if (isSpace) send('keydown', { key: ' ', target: doc.body });
    send('pointerdown', { button });
    send('pointermove', { clientX: 20, clientY: 10 });
    assert.deepEqual([view.scrollLeft, view.scrollTop], moves ? [130, 140] : [100, 100]);
  }
});

test('the menu of the right button does not open on the canvas, and does in a box that is typed in', () => {
  const { view, doc, send } = fakeView();
  bindViewPan(view, { doc });
  assert.equal(send('contextmenu', { button: 2 }).isTaken, true);
  assert.equal(send('contextmenu', { button: 2, target: { closest: () => ({}) } }).isTaken, undefined);
  assert.equal(send('contextmenu', { button: 0 }).isTaken, undefined, 'the menu key still opens it');
});

test('fit goes by what is drawn, and not by the size of the layers', () => {
  const card = (offsetLeft, offsetTop) => ({ offsetLeft, offsetTop, offsetWidth: 220, offsetHeight: 84 });
  const line = { getBBox: () => ({ x: 10, y: 10, width: 700, height: 20 }) };
  assert.deepEqual(measureDrawnSize([{ children: [card(60, 60), card(300, 400)] }, { children: [line] }]), {
    width: 750,
    height: 524,
  });
  assert.deepEqual(measureDrawnSize([{ children: [] }]), { width: 0, height: 0 });
});
