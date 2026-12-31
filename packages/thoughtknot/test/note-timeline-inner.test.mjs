// Requirements: #3345, #3588
// A note inside a note with a timeline of its own: in step, again and again, in turn, and with its own play button.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createInner, innerTime, readInner, waysFor } from '../web/note-timeline-inner.js';
import { bothLooks } from '../web/timeline-looks.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const until = async (isSo) => {
  for (let i = 0; i < 600 && !isSo(); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(isSo());
};
const isSeen = (fx, key) => {
  const el = fx.byKey(key);
  return Boolean(el && !el.hidden);
};
const post = (fx, at, body) => fx.api(`${HERE}/${at}`, { method: 'POST', body });

/** The garden, with a note "Beds" in it that has an item and a timeline of 400 ms. */
async function start(t, { starts = 'bar', isOuter = true, outer = null } = {}) {
  const fx = await openRealScreen(t, 'garden');
  await post(fx, 'nodes', { id: 'beds', role: 'container', kind: 'note', title: 'Beds', topic: 'garden' });
  await post(fx, 'nodes', { id: 'peas', role: 'element', kind: 'note', title: 'Peas', topic: 'garden' });
  await post(fx, 'placements', { parent_id: 'garden', child_id: 'beds', order_idx: 90 });
  await post(fx, 'placements', { parent_id: 'beds', child_id: 'peas', order_idx: 0 });
  const effect = (track, target, at, long) => ({
    track_id: track,
    target_node_id: target,
    at_ms: at,
    duration_ms: long,
    props_json: { opacity: 0.5 },
  });
  await post(fx, 'timelines', { id: 'track-beds', container_id: 'beds', name: 'Timeline' });
  const create = [effect('track-beds', 'peas', 0, 400)];
  if (isOuter) {
    await post(fx, 'timelines', { id: 'track-garden', container_id: 'garden', name: 'Timeline' });
    if (!outer) create.push(effect('track-garden', 'diary', 0, 200));
  }
  await post(fx, 'timeline-cues/change', { create });
  const deltas_json = { v: 1, unit: 'sec', starts };
  const own = { owner_id: 'app:timeline', persistence: 'saved', deltas_json };
  await post(fx, 'view-overrides', { target_container_id: 'beds', ...own });
  if (outer)
    await post(fx, 'view-overrides', { target_container_id: 'garden', ...own, deltas_json: { v: 1, ...outer } });
  await fx.ws.load();
  const tl = () => fx.ws.inner().timeline;
  const look = (id) => [...tl().shown.keys()].find((el) => el.dataset.nodeId === id);
  return { ...fx, tl, look };
}

test('looks add up, and the time inside follows how it runs', () => {
  const sum = bothLooks({ opacity: 0.5, dx: 4, fill: 'red' }, { opacity: 0.5, dx: 2, fill: 'blue', visible: false });
  assert.deepEqual([sum.opacity, sum.dx, sum.fill, sum.visible], [0.25, 6, 'red', false]);
  const one = { at: 100, long: 400 };
  const at = (how) => [0, 300, 900].map((ms) => innerTime({ ...one, how }, ms));
  assert.deepEqual(at('follow'), [0, 200, 400]);
  assert.deepEqual(at('loop'), [0, 200, 0]);
  assert.deepEqual(at('turn'), [0, 400, 400]);
  const ways = (unit) => waysFor({ unit: 'sec' }, unit);
  assert.deepEqual(ways('click'), ['turn', 'press'], 'two clocks can not keep in step');
  assert.equal(ways('sec').length, 4);
});

test('a note inside shows its play button only when its timeline plays on a click', async (t) => {
  const none = await start(t, { isOuter: false });
  assert.equal(isSeen(none, 'tl-press-beds'), false);

  const fx = await start(t, { isOuter: false, starts: 'press' });
  assert.equal(isSeen(fx, 'tl-press-beds'), true);
  assert.equal(fx.byKey('tl-press-beds').getAttribute('aria-label'), 'Play Beds');
  await fx.press('tl-press-beds');
  assert.equal(isSeen(fx, 'tl-press-beds-hold'), true);
  assert.ok(fx.look('peas'), 'it plays in the note around it');
  await fx.press('tl-press-beds-hold');
  assert.equal(fx.byKey('tl-press-beds').getAttribute('aria-label'), 'Play on');
  await fx.press('tl-press-beds-stop');
  assert.equal(Boolean(fx.look('peas')), false);
  await fx.press('tl-press-beds');
  await until(() => !fx.tl().inner.isOn());
  assert.equal(fx.look('peas'), undefined, 'at the end it is itself again');
});

test('in step it runs with the timeline around it, and the choice is kept there', async (t) => {
  const fx = await start(t);
  const { tl } = fx;
  assert.deepEqual(
    tl().data.inner.map(({ id, how, at }) => [id, how, at]),
    [['beds', 'follow', 0]],
  );
  assert.equal(isSeen(fx, 'tl-press-beds'), false);
  await fx.press('tl-open');
  fx.ws.inner().selectItem('beds');
  tl().jump(200);
  assert.ok(fx.look('peas'));
  await fx.press('tl-inner-here');
  await until(() => tl().data.inner[0].at === 200);
  assert.equal(tl().data.inner[0].long, 400);
  await fx.press('tl-inner-press');
  await until(() => tl().data.inner[0].how === 'press');
  assert.equal(isSeen(fx, 'tl-press-beds'), true);
  assert.equal(tl().data.inner[0].at, 200, 'and the rest of the choice stays');
});

test('taking a turn, the timeline around it waits and then goes on', async (t) => {
  const fx = await start(t);
  const { tl } = fx;
  await fx.press('tl-open');
  fx.ws.inner().selectItem('beds');
  tl().jump(100);
  await fx.press('tl-inner-turn');
  await until(() => tl().data.inner[0].how === 'turn');
  await fx.press('tl-inner-here');
  await until(() => tl().data.inner[0].at > 0);
  tl().jump(0);
  tl().play();
  await until(() => tl().inner.turn === 'beds');
  const { player } = tl();
  assert.deepEqual([player.playing, tl().isRunning()], [false, true]);
  const at = player.currentTimeMs;
  tl().toggle();
  assert.deepEqual([tl().isRunning(), tl().inner.turn], [false, 'beds'], 'Pause is for the one that has its turn');
  tl().toggle();
  await until(() => tl().inner.turn === null);
  assert.ok(player.playing || player.currentTimeMs > at);
  await until(() => !tl().isRunning());
  assert.equal(Math.round(player.currentTimeMs), 200);
  tl().jump(0);
  tl().play();
  await until(() => tl().inner.turn === 'beds');
  tl().jump(0);
  assert.deepEqual([tl().inner.turn, tl().isRunning()], [null, false], 'moving the playhead ends the turn');
});

test('a turn that ends while its last sound still runs waits for that sound', async () => {
  let heard = ['bell'];
  let isOver = false;
  const sounds = {
    playing: () => heard,
    hush: () => (heard = []),
    follow() {},
    prime() {},
    hold: () => (heard = []),
    resume: () => (heard = ['bell']),
    show() {},
  };
  const ctx = { ui: { treeHost: {} }, local: { timelines: [], triedTimelines: new Map() } };
  const tl = { player: {}, paint() {}, redraw() {}, isCalm: () => false, afterTurn: () => (isOver = true) };
  const inner = createInner(ctx, tl, ({ player }) => Object.assign(sounds, { player }));
  const data = { unit: 'click', moments: [], cues: [{ at_ms: 0, duration_ms: 100 }], sounds: [] };
  inner.show([{ id: 'beds', how: 'turn', at: 0, long: 100, title: 'Beds', data }]);
  assert.equal(inner.takeTurn(0), true);
  sounds.player.seek(100);
  sounds.player.pause();
  await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual([isOver, inner.isPlaying()], [false, true]);
  inner.toggleTurn();
  assert.deepEqual([isOver, inner.isPlaying()], [false, false], 'Pause holds the sound');
  inner.toggleTurn();
  assert.deepEqual([sounds.player.currentTimeMs, inner.isPlaying()], [100, true], 'and Play goes on with it');
  heard = [];
  await until(() => isOver);
  assert.equal(inner.turn, null);
});

/** Plays until the note inside has had its turn, and gives where the timeline around it was. */
async function oneTurn(tl) {
  await until(() => tl().inner.turn === 'beds');
  const at = Math.round(tl().now());
  await until(() => tl().inner.turn === null);
  return at;
}
const MOMENTS = [
  { id: 'a', at: 0, name: 'Start' },
  { id: 'b', at: 500, name: 'Beds' },
];

test('on clicks a turn at a moment runs once, and again only after the playhead went back', async (t) => {
  const outer = { unit: 'click', moments: MOMENTS, inner: { beds: { how: 'turn', at: 0 } } };
  const { tl, press } = await start(t, { outer });
  await press('tl-open');
  tl().play();
  assert.equal(await oneTurn(tl), 0);
  assert.equal(tl().isRunning(), false, 'it waits at the moment');
  tl().play();
  assert.deepEqual([tl().inner.turn, tl().player.playing], [null, true]);
  await until(() => !tl().isRunning());
  assert.equal(Math.round(tl().now()), 500);
  tl().play();
  assert.equal(await oneTurn(tl), 0, 'from the start again');
  tl().jump(0);
  tl().play();
  await until(() => tl().inner.turn === 'beds');
  tl().step(1);
  assert.deepEqual([tl().inner.turn, tl().player.playing], [null, true], 'Next ends the turn and goes on');
});

test('with nothing else on the timeline a turn runs, and one that repeats gives it a length', async (t) => {
  const { tl, press } = await start(t, {
    outer: { unit: 'sec', moments: [], inner: { beds: { how: 'turn', at: 0 } } },
  });
  await press('tl-open');
  for (const _ of [1, 2]) {
    tl().play();
    assert.equal(await oneTurn(tl), 0);
  }
  await tl().change(() => ({ set: { inner: { beds: { how: 'loop', at: 0 } } } }));
  tl().play();
  assert.equal(tl().player.playing, true);
  tl().halt();
});

test('presenting runs a turn at a later moment once, also when it is the last one', async (t) => {
  const { tl, ws } = await start(t, {
    outer: { unit: 'click', moments: MOMENTS, inner: { beds: { how: 'turn', at: 500 } } },
  });
  const { show } = ws.inner();
  t.after(() => show.stop());
  show.start('moments');
  const stopAt = () => (tl().isRunning() ? null : Math.round(tl().now()));
  show.step(1);
  await until(() => stopAt() === 480);
  show.step(1);
  assert.equal(await oneTurn(tl), 500);
  assert.equal(tl().isRunning(), false);
  show.step(-1);
  show.step(1);
  await until(() => tl().inner.turn === 'beds');
  show.pause(true);
  assert.deepEqual([tl().isRunning(), tl().inner.turn], [false, 'beds'], 'it waits where it is');
  show.pause(false);
  assert.equal(tl().isRunning(), true);
  assert.equal(await oneTurn(tl), 500);
  show.stop();
  assert.equal(tl().inner.isDue(500), true, 'after presenting it can have its turn again');
});

test('with a play button on the note, a turn plays, can wait, and is not lost when the note is drawn again', async (t) => {
  const outer = { unit: 'sec', starts: 'press', moments: [], inner: { beds: { how: 'turn', at: 0 } } };
  const { tl, press, ws, byKey } = await start(t, { outer });
  await press('tl-press');
  await until(() => tl().inner.turn === 'beds');
  await press('tl-press-hold');
  assert.deepEqual([tl().isRunning(), byKey('tl-press-stop').hidden], [false, false]);
  await ws.load();
  assert.deepEqual([tl().inner.turn, tl().isPressed], ['beds', true]);
  await press('tl-press');
  assert.equal(await oneTurn(tl), 0);
});

test('two notes at one time each have their turn, and one that leaves the page ends its turn', () => {
  const sounds = { playing: () => [], hush() {}, follow() {}, prime() {}, hold() {}, show() {} };
  const ctx = { ui: { treeHost: {} }, local: { timelines: [], triedTimelines: new Map() } };
  const tl = { player: {}, paint() {}, redraw() {}, isCalm: () => false, afterTurn() {} };
  const players = [];
  const inner = createInner(ctx, tl, ({ player }) => (players.push(player), sounds));
  const data = { unit: 'sec', moments: [], cues: [{ at_ms: 0, duration_ms: 100 }], sounds: [] };
  const both = ['a', 'b'].map((id) => ({ id, how: 'turn', at: 0, long: 100, title: id, data }));
  inner.show(both);
  inner.takeTurn(0);
  assert.equal(inner.turn, 'a');
  players[0].seek(100);
  players[0].pause();
  assert.deepEqual([inner.turn, inner.takeTurn(0), inner.turn], [null, true, 'b']);
  inner.show(both.slice(0, 1));
  assert.deepEqual([inner.turn, inner.takeTurn(0)], [null, false]);
});

test('pressing Play on one note inside pauses the other', () => {
  const sounds = { playing: () => [], hush() {}, follow() {}, prime() {}, hold() {}, show() {} };
  const ctx = { ui: { treeHost: {} }, local: { timelines: [], triedTimelines: new Map() } };
  const tl = { player: {}, paint() {}, redraw() {}, isCalm: () => false, afterTurn() {} };
  const players = [];
  const inner = createInner(ctx, tl, ({ player }) => (players.push(player), sounds));
  const data = { unit: 'sec', moments: [], cues: [{ at_ms: 0, duration_ms: 5000 }], sounds: [] };
  inner.show(['a', 'b'].map((id, at) => ({ id, how: 'turn', at: at * 100, long: 5000, title: id, data })));
  inner.takeTurn(0);
  inner.takeTurn(100);
  assert.deepEqual(
    players.map((one) => one.playing),
    [false, true],
  );
  inner.stop();
});

test('a drawing in the note inside is drawn by its own timeline, and is itself again afterwards', async (t) => {
  const fx = await start(t);
  const { tl } = fx;
  const line = { color: '#ff0000', width: 2, coord_unit: 'norm', ref_w: 100, ref_h: 50, path_json: [[0, 0.2], [1, 0.2]] }; // prettier-ignore
  const kept = { as: 'card', w: 100 };
  await post(fx, 'ink/annotate?by=me', { target_id: 'peas', anchor_space: 'element', strokes: [line], kept });
  const ink = { track_id: 'track-beds', target_node_id: 'peas', at_ms: 0, duration_ms: 400 };
  await post(fx, 'timeline-cues/change', { create: [{ ...ink, props_json: { ink: { v: 1, kind: 'on' } } }] });
  await fx.ws.load();
  const parts = () => fx.all().filter((el) => el.classList.contains('is-tl-part')).length;
  assert.equal(parts(), 0);
  await fx.press('tl-open');
  tl().jump(200);
  assert.equal(parts(), 1);
  await fx.press('tl-close');
  assert.equal(parts(), 0);
});

test('an effect on one line of a drawing plays on that line in the note inside too', async (t) => {
  const fx = await start(t);
  const line = (y) => ({ color: '#ff0000', width: 2, coord_unit: 'norm', ref_w: 100, ref_h: 50, path_json: [[0, y], [1, y]] }); // prettier-ignore
  const kept = { as: 'card', w: 100 };
  const strokes = [line(0.2), line(0.8)];
  await post(fx, 'ink/annotate?by=me', { target_id: 'peas', anchor_space: 'element', strokes, kept });
  await fx.ws.load();
  const second = fx.all().filter((el) => el.dataset?.line)[1].dataset.line;
  const deltas = { v: 1, unit: 'sec', starts: 'bar', parts: [{ id: 'one', lines: [second] }] };
  fx.db.db
    .prepare("UPDATE view_overrides SET deltas_json = ? WHERE target_container_id = 'beds'")
    .run(JSON.stringify(deltas));
  const cue = { track_id: 'track-beds', target_node_id: 'peas', at_ms: 0, duration_ms: 400 };
  await post(fx, 'timeline-cues/change', { create: [{ ...cue, props_json: { ink: { v: 1, kind: 'on', part: 'one' } } }] }); // prettier-ignore
  await fx.ws.load();
  await fx.press('tl-open');
  fx.tl().jump(200);
  const undrawn = fx.all().filter((el) => el.classList.contains('is-tl-undrawn'));
  assert.deepEqual(undrawn.map((el) => el.dataset.line), [second]); // prettier-ignore
});

test('a held key moves where the note inside begins at each press, also before the panel is drawn again', async (t) => {
  const { tl, press, byKey } = await start(t);
  await press('tl-open');
  await press('tl-details');
  const bar = byKey('tl-n-beds');
  const right = { key: 'ArrowRight', preventDefault() {}, stopPropagation() {} };
  for (const _ of [1, 2, 3]) bar.onkeydown(right);
  await until(() => tl().data.inner[0].at === 300);
});

test('on dates the way a note inside runs can be chosen, and nothing is left of one that is gone', async (t) => {
  const fx = await start(t);
  const { tl, press, ws } = fx;
  const own = { owner_id: 'app:timeline', persistence: 'saved' };
  await post(fx, 'view-overrides', { target_container_id: 'garden', ...own, deltas_json: { v: 1, unit: 'date' } });
  await ws.load();
  await press('tl-open');
  ws.inner().selectItem('beds');
  assert.equal(isSeen(fx, 'tl-press-beds'), false, 'not before it is chosen');
  await press('tl-inner-press');
  await until(() => isSeen(fx, 'tl-press-beds'));
  await press('tl-close');
  await fx.api(`${HERE}/timelines/track-beds`, { method: 'DELETE', body: {} });
  await ws.load();
  assert.deepEqual(tl().data.inner, []);
  await fx.api(`${HERE}/timelines/track-garden`, { method: 'DELETE', body: {} });
  let sounds = 'old';
  tl().sounds.show = (data) => (sounds = data);
  await ws.load();
  assert.deepEqual([tl().data, sounds], [null, null]);
});

test('an item that was moved out of the note inside is no longer changed by its timeline', async (t) => {
  const fx = await start(t);
  await fx.press('tl-open');
  fx.tl().jump(200);
  assert.ok(fx.look('peas'));
  const { placements } = await fx.api(`${HERE}/placements?parent_id=beds`);
  const { id, rev } = placements.find((p) => p.child_id === 'peas');
  await fx.api(`${HERE}/placements/${id}`, { method: 'DELETE', body: { expected_rev: rev } });
  await post(fx, 'placements', { parent_id: 'garden', child_id: 'peas', order_idx: 95 });
  await fx.ws.load();
  fx.tl().jump(200);
  assert.equal(Boolean(fx.look('peas')), false);
});

test('an item that comes into the note inside after the rest was drawn gets its look too', async (t) => {
  const fx = await start(t);
  await fx.press('tl-open');
  fx.tl().jump(200);
  const el = fx.look('peas');
  const { parentNode } = el;
  el.remove();
  fx.tl().inner.show(readInner(fx.ws.inner(), fx.tl().data));
  fx.tl().paint();
  assert.equal(Boolean(fx.look('peas')), false);
  parentNode.append(el);
  fx.tl().inner.cameLate();
  fx.tl().paint();
  assert.equal(Boolean(fx.look('peas')), true);
});
