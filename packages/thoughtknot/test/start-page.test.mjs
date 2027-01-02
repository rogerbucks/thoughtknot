// What the app opens with (#3930), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STRATEGY } from '../web/app-screens.js';
import { togglePin } from '../web/side-bar-pins.js';
import { toggleStart } from '../web/start-page.js';
import { undoThis } from '../web/note-screen-undo.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const goal = (fx) =>
  fx.repo.createNode(
    {
      ...{ id: 'eat', role: 'element', kind: 'goals', title: 'Eat', topic: 'garden', content_json: { title: 'Eat' } },
      properties_json: { _mission_store: 'goals', _legacy_collection: 'goals' },
    },
    ME,
  );
const again = (t, from, start = 'all', more = {}) => openRealScreen(t, null, { from, start, width: 1440, ...more });
const openIn = (fx) => fx.ws.getActiveContainerId();

test('Strategy opens first, once there is something in it', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  assert.notEqual(openIn(await again(t, fx)), STRATEGY, 'who starts sees the notes');
  goal(fx);
  assert.equal(openIn(await again(t, fx)), STRATEGY);
  assert.notEqual(openIn(await again(t, fx, 'chosen')), STRATEGY);
  assert.notEqual(openIn(await again(t, fx, null)), STRATEGY);
});

test('the user chooses another one in the side bar, and it opens from then on', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  goal(fx);
  const ctx = fx.ws.inner();
  await toggleStart(ctx, 'jobs');
  await untilQuiet();
  assert.match(fx.said(), /opens here/);
  assert.match(fx.words(ctx.side.pins), /Opens at start/);
  for (const how of ['all', 'chosen']) assert.equal(openIn(await again(t, fx, how)), 'jobs');

  // Another choice takes its place, and Undo brings the first one back.
  await toggleStart(ctx, 'allotment');
  await untilQuiet();
  assert.equal(openIn(await again(t, fx)), 'allotment');
  await undoThis(ctx)();
  await untilQuiet();
  assert.equal(openIn(await again(t, fx)), 'jobs');

  // Chosen a second time, it is Strategy again, and no older choice comes back. The pin stays.
  await toggleStart(ctx, 'allotment');
  await toggleStart(ctx, 'allotment');
  await untilQuiet();
  assert.equal(openIn(await again(t, fx)), STRATEGY);
  assert.equal(ctx.local.pins.length, 2);

  // When the pin of the newest choice goes, it is Strategy again too.
  await toggleStart(ctx, 'jobs');
  await toggleStart(ctx, 'allotment');
  await togglePin(ctx, 'allotment');
  await untilQuiet();
  assert.equal(openIn(await again(t, fx)), STRATEGY);
});

test('a note that was asked for goes first, and the start page opens only once', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  goal(fx);
  const next = await openRealScreen(t, 'diary', { from: fx, start: 'all', width: 1440 });
  assert.equal(openIn(next), 'diary');
  await next.ws.load();
  assert.equal(openIn(next), 'diary');
});

test('a note that is gone is no start page, and no assistant hears of the choice', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  goal(fx);
  await toggleStart(fx.ws.inner(), 'seeds');
  await untilQuiet();
  const { view_overrides: seen } = await fx.assistant('/api/core/research/view-overrides');
  assert.deepEqual(seen, []);
  const { rev } = fx.repo.getNode('seeds');
  await fx.api('/api/core/research/nodes/seeds', { method: 'DELETE', body: { expected_rev: rev } });
  assert.equal(openIn(await again(t, fx)), STRATEGY);
});
