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

test('a list that is still read says so, and not that there is nothing', () => {
  const words = (el) => [el._text, ...el.children.map(words)].join(' ');
  const doc = makeFakeDoc();
  const reading = words(renderContainersAndNarrativesSection({ doc, loading: 'Loading your notes…' }));
  assert.match(reading, /Loading your notes/);
  assert.doesNotMatch(reading, /\(0\)|Nothing here/);
  assert.match(words(renderContainersAndNarrativesSection({ doc })), /\(0\).*Nothing here yet/);
});
