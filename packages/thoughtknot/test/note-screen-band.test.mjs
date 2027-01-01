// Requirements: container_layouts
// A drag on empty space selects, and the right button or Space moves the view (#3936).
import assert from 'node:assert/strict';
import test from 'node:test';
import { bindViewPan } from '../web/view-pan.js';
import { measureDrawnSize, scrollAfterZoom } from '../web/container-nav-bar-core.js';
import { bindBand } from '../web/note-screen-band.js';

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

/** A note with two items on it, as far as the selection box looks. */
function fakeNote() {
  const heard = {};
  const listen = (name, fn) => (heard[name] ??= []).push(fn);
  const item = (id, left) => ({
    dataset: { nodeId: id },
    parentElement: { closest: () => ({ dataset: { nodeId: 'open' } }) },
    getBoundingClientRect: () => ({ left, top: 10, right: left + 100, bottom: 60 }),
  });
  const items = [item('a', 10), item('b', 200)];
  const made = () => ({ style: {}, setAttribute() {}, remove() {} });
  const ctx = {
    doc: { addEventListener: listen, createElement: made },
    hostEl: { append() {}, getClientRects: () => [1] },
    ui: {
      treeHost: { querySelectorAll: () => items },
      scroll: {
        clientWidth: 500,
        clientHeight: 500,
        addEventListener: listen,
        getBoundingClientRect: () => ({ left: 0, top: 0 }),
      },
    },
    local: { activeContainerId: 'open', placements: items.map((el) => ({ child_id: el.dataset.nodeId, parent_id: 'open' })) }, // prettier-ignore
    userApi: () => true,
    drawItemBar() {},
  };
  const send = (name, more = {}) => {
    const ev = { target: { matches: () => true }, pointerId: 1, pointerType: 'mouse', button: 0, ...more };
    ev.preventDefault = () => (ev.isTaken = true);
    ev.stopPropagation = () => (ev.isStopped = true);
    for (const fn of heard[name] ?? []) fn(ev);
    return ev;
  };
  const drag = (from, to, more = {}) => {
    send('pointerdown', { clientX: from[0], clientY: from[1] });
    send('pointermove', { clientX: to[0], clientY: to[1] });
    send('pointerup', { clientX: to[0], clientY: to[1], ...more });
    return send('click');
  };
  bindBand(ctx, '.empty');
  return { ctx, send, drag };
}

test('a box on empty space selects what it touches, Shift adds to it, and Escape gives it up', () => {
  const { ctx, send, drag } = fakeNote();
  assert.equal(drag([0, 0], [150, 100]).isStopped, true, 'letting go is not a press on the note');
  assert.deepEqual(ctx.local.picked.ids, ['a']);
  drag([180, 0], [250, 100], { shiftKey: true });
  assert.deepEqual(ctx.local.picked.ids, ['a', 'b']);
  assert.equal(send('pointerdown', { clientX: 0, clientY: 0 }).isTaken, true, 'no words are selected');
  send('pointermove', { clientX: 400, clientY: 100 });
  send('keydown', { key: 'Escape' });
  send('pointerup', { clientX: 400, clientY: 100 });
  assert.deepEqual(ctx.local.picked.ids, ['a', 'b']);
  assert.equal(send('click').isStopped, undefined, 'a press alone goes on to the note');
});

test('zooming with the pointer keeps what is under it there', () => {
  assert.deepEqual(scrollAfterZoom({ scroll: [100, 50], point: [200, 100], from: 1, to: 2 }), [400, 200]);
  assert.deepEqual(scrollAfterZoom({ scroll: [400, 200], point: [200, 100], from: 2, to: 1 }), [100, 50]);
});

test('Space stops the page from scrolling and says that it did nothing else, so the timeline still plays', () => {
  const { view, doc, send } = fakeView();
  const inside = {};
  view.contains = (el) => el === inside;
  bindViewPan(view, { doc });
  for (const target of [doc.body, view, inside]) {
    const ev = send('keydown', { key: ' ', target });
    assert.deepEqual([ev.isTaken, ev.onlyStopsScroll], [true, true]);
  }
  assert.equal(send('keydown', { key: ' ', target: {} }).isTaken, undefined, 'elsewhere it is left alone');
  const taken = send('keydown', { key: ' ', target: inside, defaultPrevented: true });
  assert.equal(taken.onlyStopsScroll, undefined, 'what someone took stays taken');
});

test('Shift and a box keep the item that was selected with a press', () => {
  const { ctx, drag } = fakeNote();
  ctx.local.selectedNodeId = 'b';
  drag([0, 0], [150, 100], { shiftKey: true });
  assert.deepEqual(ctx.local.picked.ids, ['b', 'a']);
});
