// Requirements: container_layouts
// The view of a canvas stays where it is when the note is drawn again (#3455).
import assert from 'node:assert/strict';
import test from 'node:test';
import { holdView, viewNow } from '../web/note-screen-canvas.js';
import { openRealScreen } from './note-screen-fixture.mjs';

test('a canvas that is drawn in several steps goes back to where it was before the first one', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const { scroll } = ctx.ui;
  Object.assign(scroll, { scrollLeft: 300, scrollTop: 200 });
  ctx.local.viewWas = viewNow(ctx);
  // While it is drawn it is too small for that for a moment, so the browser scrolls it.
  Object.assign(scroll, { scrollLeft: 40, scrollTop: 0 });
  holdView(ctx);
  assert.deepEqual(viewNow(ctx), [300, 200]);
  ctx.local.viewWas = null;
  // More room before its start moves the view along by as much.
  ctx.local.canvasRoom.room = [-50, -20];
  holdView(ctx);
  assert.deepEqual(viewNow(ctx), [350, 220]);
  // The page itself remembers the place before it draws.
  Object.assign(scroll, { scrollLeft: 120, scrollTop: 90 });
  const { treeHost } = ctx.ui;
  const { appendChild } = treeHost;
  treeHost.appendChild = (el) => (Object.assign(scroll, { scrollLeft: 0, scrollTop: 0 }), appendChild(el));
  await fx.ws.load();
  assert.deepEqual([viewNow(ctx), ctx.local.viewWas], [[120, 90], null]);
});
