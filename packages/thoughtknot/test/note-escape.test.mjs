// Requirements: container_layouts
// Escape ends the innermost thing on the note screen, and only then may it close the note (#3337).
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderContainersAndNarrativesSection } from '../web/containers-ui.js';
import { openTimeline } from '../web/note-timeline.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

test('Escape puts the pen away, then closes the timeline, and is then for the window', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const ctx = fx.ws.inner();
  await openTimeline(ctx, true);
  await rest();
  ctx.toggleDraw();
  const isDrawing = () => Boolean(ctx.inkController.getState().drawMode);
  assert.deepEqual([isDrawing(), ctx.local.timelineOpen], [true, true]);
  const press = (more = {}) => fx.pressKey('Escape', { ctrlKey: false, target: fx.hostEl, ...more });
  await press({ isComposing: true });
  assert.ok(isDrawing(), 'that one is for the keyboard of the language');
  assert.equal(await press(), true);
  assert.deepEqual([isDrawing(), ctx.local.timelineOpen], [false, true]);
  assert.equal(await press(), true);
  assert.equal(ctx.local.timelineOpen, false);
  assert.equal(await press(), false, 'nothing is open any more');
});

test('Escape in the middle of a line leaves that line out and keeps the pen', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const ctx = fx.ws.inner();
  const { inkController: pen, ui } = ctx;
  const count = () => fx.db.db.prepare('SELECT COUNT(*) AS n FROM ink_strokes').get().n;
  const was = count();
  ctx.toggleDraw();
  const begin = () => {
    pen.beginStroke({ targetEl: ui.scroll, fallbackContainerId: 'garden', x: 5, y: 5 });
    pen.appendPoint(60, 60);
  };
  const press = () => fx.pressKey('Escape', { ctrlKey: false, target: fx.hostEl });
  begin();
  assert.equal(await press(), true);
  pen.appendPoint(90, 90);
  assert.equal(pen.endStroke(), null, 'lifting the pen after that saves nothing');
  await rest(1500);
  assert.deepEqual([pen.getState().drawMode, count()], [true, was]);
  // A line that was finished before is not touched.
  begin();
  assert.ok(pen.endStroke());
  assert.equal(await press(), true);
  await rest(1500);
  assert.deepEqual([pen.getState().drawMode, count()], [false, was + 1]);
});

test('a list that is still read says so, and not that there is nothing', () => {
  const words = (el) => [el._text, ...el.children.map(words)].join(' ');
  const doc = makeFakeDoc();
  const reading = words(renderContainersAndNarrativesSection({ doc, loading: 'Loading your notes…' }));
  assert.match(reading, /Loading your notes/);
  assert.doesNotMatch(reading, /\(0\)|Nothing here/);
  assert.match(words(renderContainersAndNarrativesSection({ doc })), /\(0\).*Nothing here yet/);
});
