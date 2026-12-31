// Requirements: #3345
// Moving an item in the timeline: with the buttons, by dragging it on the page, and never in the note itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { describeLook, lookAt } from '../web/note-timeline-fx.js';
import { bindMoving, withDrag } from '../web/note-timeline-fine.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const until = async (isSo) => {
  for (let i = 0; i < 600 && !isSo(); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(isSo());
};

test('an item is moved with buttons at the time of the playhead, and the note stays as it is', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add-timeline');
  await until(() => fx.byKey('tl-play'));
  await fx.select('diary');
  await fx.press('tl-fine');
  const tl = () => fx.ws.inner().timeline;
  const before = JSON.stringify(fx.repo.listPlacements?.({ parent_id: 'garden' }) ?? fx.repo.getNode('diary'));
  assert.equal(fx.byKey('tl-move-right') ?? null, null, 'only while it is on');
  await fx.press('tl-move');
  tl().jump(2000);
  const place = () => {
    const { dx, dy } = lookAt(tl().data.cues, 'diary', 2000);
    return [dx, dy];
  };
  await fx.press('tl-move-right');
  await until(() => place()[0] === 10);
  await fx.press('tl-move-down');
  await until(() => place()[1] === 10);
  assert.deepEqual(place(), [10, 10]);
  assert.deepEqual([describeLook({ dx: 10, dy: 0 }), describeLook({ dx: 0, dy: 0 })], ['moved', 'in its place']);
  assert.equal(tl().data.cues.length, 1, 'the same time is one change');
  await fx.press('tl-move-home');
  await until(() => place()[0] === 0);
  const after = JSON.stringify(fx.repo.listPlacements?.({ parent_id: 'garden' }) ?? fx.repo.getNode('diary'));
  assert.equal(after, before);
  await fx.press('tl-close');
  assert.equal(tl().isMoving, false, 'closing the panel turns it off');
});

test('the pen and "Move it" are never on together, and the last one taken up has the drag', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add-timeline');
  await until(() => fx.byKey('tl-play'));
  await fx.select('diary');
  await fx.press('tl-fine');
  await fx.press('tl-move');
  const { timeline: tl, inkController } = fx.ws.inner();
  const state = () => [tl.isMoving, inkController.getState().drawMode];
  assert.deepEqual(state(), [true, false]);
  await fx.press('pen');
  assert.deepEqual(state(), [false, true]);
  await fx.press('pen');
  await fx.select('diary');
  if (!fx.byKey('tl-move')) await fx.press('tl-fine');
  await fx.press('pen');
  await fx.press('tl-move');
  assert.deepEqual(state(), [true, false]);
});

test('an item follows the pointer, also on a zoomed page, and one press moves nothing', async () => {
  const heard = {};
  const scroll = { addEventListener: (type, fn) => (heard[type] = fn), setPointerCapture() {} };
  const around = { offsetWidth: 100, getBoundingClientRect: () => ({ width: 200 }) };
  const words = {};
  const el = { contains: (one) => one === words, parentElement: around, closest: () => null };
  const track = { id: 'track' };
  const saved = [];
  const tl = {
    ...{ isMoving: true, isFine: true, dragged: null, data: { track, cues: [] } },
    ...{ now: () => 3000, halt() {}, paint() {}, chosenItem: () => ({ id: 'a', el }) },
    change: async (make, message) => saved.push([make({ track, cues: [] }).cues.create[0], message]),
  };
  bindMoving({ ui: { scroll }, local: { timelineOpen: true } }, tl);
  const send = (type, x, y, target = words) => {
    let isTaken = false;
    const ev = { type, target, pointerId: 1, clientX: x, clientY: y, preventDefault: () => (isTaken = true) };
    return [heard[type]({ ...ev, stopPropagation() {} }), isTaken];
  };
  assert.equal(send('pointerdown', 0, 0, {})[1], false, 'the rest of the page works as always');
  send('pointerdown', 10, 10);
  send('pointermove', 50, 30);
  assert.deepEqual(tl.dragged, { id: 'a', dx: 20, dy: 10 });
  assert.equal(withDrag(new Map(), tl.dragged).size, 1);
  await send('pointerup', 50, 30)[0];
  assert.deepEqual([saved[0][0].props_json.dx, saved[0][0].props_json.dy], [20, 10]);
  assert.match(saved[0][1], /Moved at 0:03/);
  assert.equal(tl.dragged, null);
  assert.equal(send('click', 50, 30)[1], true, 'letting go chooses nothing');

  send('pointerdown', 10, 10);
  send('pointermove', 11, 11);
  await send('pointerup', 11, 11)[0];
  send('pointerdown', 10, 10);
  send('pointermove', 90, 90);
  await send('pointercancel', 90, 90)[0];
  assert.deepEqual([saved.length, tl.dragged], [1, null]);

  // Escape puts it back, and letting go after that saves nothing.
  assert.equal(tl.letGo, null);
  send('pointerdown', 10, 10);
  send('pointermove', 90, 90);
  tl.letGo();
  send('pointermove', 95, 95);
  assert.equal(tl.dragged, null);
  await send('pointerup', 95, 95)[0];
  assert.deepEqual([saved.length, tl.letGo], [1, null]);

  tl.chosenItem = () => ({ id: 'ink', isInk: true });
  assert.equal(send('pointerdown', 10, 10)[1], false, 'a drawing is not dragged');
});
