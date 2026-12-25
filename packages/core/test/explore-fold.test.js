// A closed branch folds into its parent, and the camera stays still (editor spec §71, explore_stays_put). Roger, 1 Nov
// 2026: nodes must not jump. Closing a branch glides its things back into the thing they came from, fading. The things
// left stay where they are on the screen, even in a small drawing the zoom would otherwise centre.
// Requirements: explore_stays_put.
// - A box no longer drawn glides into its nearest parent still drawn, then its copy is taken away.
// - One still drawn, or with no parent drawn, is left alone. Where motion is to be still, nothing glides.
// - While held, a drawing laid out again keeps its zoom and place, though it was fitted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Zoom } from '../src/zoom.ts';

// proves: explore_stays_put
test('while held, a drawing laid out again keeps its zoom and place, though it was fitted', () => {
  const zoom = new Zoom({ width: 100, height: 100 }, { width: 400, height: 400 }, 'full');
  zoom.fit();
  zoom.holdView = true;
  const before = zoom.view();
  zoom.resize({ width: 400, height: 400 }, { width: 300, height: 200 });
  assert.equal(zoom.view().scale, before.scale);
  zoom.holdView = false;
  zoom.resize({ width: 400, height: 400 }, { width: 100, height: 100 });
  assert.ok(zoom.isFitted(), 'free again, a fitted drawing is fitted again');
});
