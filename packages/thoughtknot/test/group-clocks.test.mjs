// Requirements: container_layouts
// A group with a timeline of its own (#3402): once, again and again, or on a click, while the group is on the main one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { clipsOf, goInside, goOutside, insideOf, timeInside, timesAt, viewOn } from '../web/group-clocks.js';
import { isInkEffect } from '../web/ink-effect.js';
import { readGroups } from '../web/ink-groups.js';
import { moveAt, planMoves } from '../web/ink-moves.js';
import { planPasses, showingAt } from '../web/ink-passes.js';
import { onPicked } from '../web/note-ink-parts.js';
import { choose, memberHere } from '../web/note-timeline-ink.js';
import { playButton } from '../web/note-play-change.js';
import { effectStops } from '../web/note-show-effects.js';
import { lengthOf } from '../web/note-timeline-data.js';
import { looksOn } from '../web/timeline-looks.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const LOOP = { id: 'g', of: ['a', 'b'], own: { how: 'loop', at: 1000, rounds: 3 } };
const cue = (id, target_node_id, at_ms, duration_ms, ink, more = {}) => ({
  ...{ id, target_node_id, at_ms, duration_ms, rev: 1 },
  props_json: { fx: { v: 1, id: `fx-${id}`, name: 'draw' }, ...(ink && { ink: { v: 1, ...ink } }), ...more },
});
const dataOf = (group, ...cues) => viewOn({ cues, moments: [], groups: readGroups([group]) });

test('the worked example of the design rules: a loop inside, and a Move and a Rub out on the group', () => {
  const inside = { id: 'in', kind: 'move', dx: 100, pace: 'steady', at: 0, length: 1000, strokes: ['x'], group: 'p', clock: 'g' }; // prettier-ignore
  const on = { id: 'on', kind: 'move', dy: 40, pace: 'steady', at: 1000, length: 2000, strokes: ['x'], group: 'g', about: new Map([['x', [0, 0, 10, 10]]]) }; // prettier-ignore
  const data = dataOf(LOOP, cue('in', 'a', 0, 1000, { kind: 'move', dx: 100, clock: 'g' }));
  const moves = planMoves([inside, on], new Map([['x', 1]]), new Map([['x', [0, 0, 10, 10]]]));
  const at = (ms) => (moveAt(moves, 'x', timesAt(data, ms)) ?? [1, 0, 0, 1, 0, 0]).slice(4).map(Math.round);
  assert.deepEqual([500, 1500, 2250, 3500, 4000, 9000].map(at), [[0, 0], [50, 10], [25, 25], [50, 40], [100, 40], [100, 40]]); // prettier-ignore

  const off = { id: 'off', kind: 'off', edge: 'even', order: 'once', at: 2000, length: 1000, strokes: ['x'] };
  const draw = { id: 'draw', kind: 'on', edge: 'even', order: 'once', at: 2500, length: 100, strokes: ['x'], clock: 'g' }; // prettier-ignore
  const shows = (effects, ms) => {
    const plan = planPasses(effects, new Map([['x', 100]]));
    return Number(showingAt(plan, 'x', timesAt(data, ms))[7].toFixed(2));
  };
  assert.deepEqual([1500, 2250, 3500].map((ms) => shows([off], ms)), [1, 0.75, 0]); // prettier-ignore
  assert.equal(shows([off, { ...draw, at: 0 }], 3500), 0, 'what goes for the group goes for all that is in it');
  assert.equal(shows([{ ...draw, at: 0 }], 1050), 0.5, 'and without that, the inside plays on');
});

test('the time inside: before, during, between rounds, and after', () => {
  const clip = { one: 1000, rounds: 3, rate: 1 };
  assert.deepEqual([-50, 0, 400, 1000, 2400, 3000, 9000].map((ms) => timeInside(clip, ms)), [0, 0, 400, 0, 400, 1000, 1000]); // prettier-ignore
  assert.equal(timeInside({ ...clip, rate: 2 }, 200), 400);
  assert.equal(timeInside(clip, 1, true), 1000, 'with less motion it is done at once');
  const [paused] = clipsOf(dataOf({ ...LOOP, own: { ...LOOP.own, pause: 500, rate: 0.5 } }, cue('in', 'a', 0, 1000, { kind: 'on', clock: 'g' }))); // prettier-ignore
  assert.deepEqual([paused.one, paused.long], [1500, 9000]);
});

test('each timeline has its own changes, and one that is not understood does nothing', () => {
  const [main, own, look, lost] = [
    cue('main', 'c', 0, 500, { kind: 'on' }),
    cue('own', 'a', 0, 1000, { kind: 'on', clock: 'g' }),
    cue('look', 'b', 200, 0, null, { opacity: 0, clock: 'g' }),
    cue('lost', 'a', 0, 9000, { kind: 'on', clock: 'gone' }),
  ];
  assert.ok(isInkEffect({ v: 1, kind: 'on', clock: 'g' }) && isInkEffect({ v: 1, kind: 'on', item: true, clock: 'g' }));
  const data = dataOf(LOOP, main, own, look, lost);
  const ids = (cues) => cues.map(({ id }) => id);
  assert.deepEqual([ids(data.cues), ids(data.plays), ids(data.all)], [['main'], ['main', 'own', 'look'], ['main', 'own', 'look', 'lost']]); // prettier-ignore
  assert.deepEqual(ids(data.lost), ['lost'], 'it can still be found, to take it off');
  assert.equal(lengthOf(data), 4000, 'three rounds after its start');
  const inside = insideOf({ ...data, moments: [{ at: 7000 }], unit: 'click' }, 'g');
  assert.deepEqual([ids(inside.cues), lengthOf(inside), inside.unit], [['own', 'look'], 1000, 'sec']);
  const seen = (ms) => looksOn(data.plays, timesAt(data, ms), false).get('node:b')?.opacity;
  assert.deepEqual([seen(1300), seen(2100)], [0, seen(1100)]);
  assert.deepEqual(effectStops(data, 'effect').map(({ to, near }) => [to, near]), [[500, 'c'], [4000, 'a']]); // prettier-ignore
  const newer = dataOf({ ...LOOP, own: { how: 'backwards' } }, main, own);
  assert.deepEqual([ids(newer.plays), lengthOf(newer)], [['main'], 500]);
});

test('going to a timeline of its own and back keeps every moment', () => {
  const plain = { id: 'g', of: ['a', 'b'] };
  const cues = [
    cue('one', 'a', 1500, 1000, { kind: 'on', pause: 200 }),
    cue('two', 'b', 2500, 500, null, { opacity: 0 }),
    cue('whole', 'note', 0, 500, { kind: 'move', dx: 4, group: 'g' }),
    cue('after', 'c', 2500, 100, { kind: 'on', follows: { id: 'one', how: 'after' } }),
  ];
  const data = dataOf(plain, ...cues);
  const { from, update } = goInside(data, 'g');
  assert.equal(from, 1500);
  const put = (all, changes) =>
    all.map((one) => ({ ...one, ...changes.find(({ id }) => id === one.id)?.patch, rev: one.rev + 1 }));
  const next = put(cues, update);
  assert.deepEqual(next.map(({ at_ms }) => at_ms), [0, 1000, 0, 2500]); // prettier-ignore
  assert.deepEqual([next[0].props_json.ink.clock, next[1].props_json.clock], ['g', 'g']);
  assert.equal(next[2].props_json.ink.clock, undefined, 'what is done to the group stays');
  assert.equal(next[3].props_json.ink.follows, undefined, 'nothing follows an effect on another timeline');
  const inside = dataOf({ ...plain, own: { how: 'follow', at: from, rate: 2 } }, ...next);
  const back = put(next, goOutside(inside, 'g'));
  assert.deepEqual(back.map(({ at_ms, duration_ms }) => [at_ms, duration_ms]).slice(0, 2), [[1500, 500], [2000, 250]]); // prettier-ignore
  assert.deepEqual([back[0].props_json.ink.clock, back[0].props_json.ink.pause], [undefined, 100]);
  const waits = dataOf({ ...plain, own: { how: 'press', at: from } }, ...next);
  assert.equal(put(next, goOutside(waits, 'g', { now: 700 }))[1].at_ms, 1700, 'one without a place begins here');
});

test('in the panel a group gets its own timeline, opens, plays, and goes back', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.createNode({ id: 'well', role: 'element', kind: 'note', title: 'Well', topic: 'garden' });
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'well', order_idx: 9 });
  await fx.ws.load();
  await fx.press('add-timeline');
  await rest();
  const ctx = fx.ws.inner();
  const tl = ctx.timeline;
  const saved = async () => (await fx.api(`${HERE}/timeline-cues?limit=5000`)).cues.map((one) => ({ ...one, props: JSON.parse(one.props_json) })); // prettier-ignore
  await fx.select('diary');
  tl.jump(2000);
  await fx.press('tl-fx-leave');
  await rest();
  tl.halt();
  await fx.press('tl-group');
  await fx.press('tl-in-well');
  await rest();
  assert.equal(tl.chosenItem().isGroup, true);
  const { id } = tl.chosenItem();
  await fx.press('tl-own-loop');
  await rest();
  const [clip] = tl.data.clips;
  assert.deepEqual([clip.how, clip.at, clip.rounds, clip.one, clip.long], ['loop', 2000, 3, 800, 2400]);
  assert.deepEqual((await saved()).map(({ at_ms, props }) => [at_ms, props.clock]), [[0, id]]); // prettier-ignore
  assert.deepEqual([tl.data.cues.length, tl.open], [0, null]);

  tl.jump(3200);
  await fx.press('tl-own-open');
  assert.equal(tl.open, id);
  assert.equal(tl.now(), 400, 'at the same moment');
  assert.ok(!fx.byKey('tl-add-moment') && !fx.byKey('tl-sounds') && fx.byKey('tl-main'));
  assert.equal(tl.data.cues.length, 1);
  tl.jump(500);
  assert.equal(tl.whenAt(tl.now())(), 3200, 'the rest of the note waits');
  await fx.select('well');
  assert.equal(tl.open, id, 'something else in the group is on the same timeline');
  await fx.press('tl-fx-leave');
  await rest();
  tl.halt();
  const made = (await saved()).find((one) => one.target_node_id === 'well');
  assert.deepEqual([made.at_ms, made.props.clock], [500, id]);
  // Play all goes on from where the note was, and stops with both times in step.
  await fx.press('tl-play-all');
  assert.equal(tl.isAll, true);
  tl.player.tick(100);
  await fx.press('tl-play-all');
  assert.deepEqual([tl.isAll, tl.reached >= 3300], [false, true]);
  assert.equal(Math.round(tl.now()), Math.round((tl.reached - 2000) % 1300));

  ctx.selectItem(null);
  assert.equal(await fx.pressKey('Escape', { ctrlKey: false, target: fx.hostEl }), true);
  assert.deepEqual([tl.open, ctx.local.timelineOpen], [null, true], 'Escape goes back to the note first');
  ctx.selectItem('well');
  assert.equal(tl.open, id);
  await fx.press('tl-main');
  assert.deepEqual([tl.open, tl.chosenItem().id], [null, id]);
  assert.ok(tl.now() >= 3300, 'at the time that was reached');
  await fx.press('tl-own-press');
  await rest();
  tl.jump(0);
  assert.ok(fx.byKey(`tl-mark-${id}`), 'it has a play button on the page');
  await fx.press(`tl-mark-${id}`);
  assert.equal(tl.marks.isOn(), true);
  await rest(200);
  assert.ok(tl.whenAt(0)(id) > 50, 'it plays while the note waits');
  assert.equal(tl.now(), 0);
  await fx.press('tl-own-main');
  await rest();
  assert.equal(fx.byKey(`tl-mark-${id}`), undefined);
  assert.equal(tl.marks.isOn(), false);
  assert.deepEqual((await saved()).map(({ at_ms, props }) => [at_ms, props.clock]).sort(), [[0, undefined], [500, undefined]]); // prettier-ignore
  await fx.click(fx.toastButton('Undo'));
  await rest();
  assert.equal(tl.data.clips.length, 1, 'one step of Undo');
  tl.toMain();
  ctx.selectItem(null);
  tl.show(id);
  assert.deepEqual([tl.open, tl.data.cues.length], [id, 2], 'it opens for "Play it" in the review too');
  // The same with a drawing selected, which is not in that group.
  tl.toMain();
  const drawing = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body: { target_id: 'diary', anchor_space: 'element', strokes: [{ path_json: [[0, 0], [1, 1]], color: '#111111', width: 2, ref_w: 9, ref_h: 9 }] } }); // prettier-ignore
  await fx.ws.load();
  ctx.local.ink.picked = drawing.ink_node.id;
  ctx.hostEl.clientWidth = 1200;
  playButton(ctx, { play: { note: 'garden', see: 'diary' }, now: { at: 0, end: 500, props: { clock: id } } }, 0)[0].onclick(); // prettier-ignore
  await rest();
  assert.deepEqual([tl.open, tl.player.playing, ctx.local.ink.picked], [id, true, null]);
  tl.halt();
  // The first thing in it leaves the note. The group still opens, with what is left.
  tl.toMain();
  ctx.selectItem(null);
  fx.db.db.prepare("UPDATE placements SET deleted_at = '2027-01-01T00:00:00Z' WHERE child_id = 'diary'").run();
  await fx.ws.load();
  assert.equal(memberHere(ctx, ['diary', 'well']), 'well');
  choose(ctx, id);
  assert.equal(tl.chosenItem().id, id);
  await fx.press('tl-own-open');
  assert.equal(tl.open, id);
  await fx.press('tl-close');
  await rest();
  assert.equal(tl.open, null);
  // The button on the note itself plays it with the panel closed, and then a group that waits has its own there too.
  await tl.change((now) => ({ set: { groups: now.deltas.groups.map((one) => ({ ...one, own: { how: 'press', at: 0 } })) } })); // prettier-ignore
  await rest();
  tl.marks.place();
  assert.equal(fx.byKey(`tl-mark-${id}`), undefined);
  tl.isPressed = true;
  tl.marks.place();
  assert.ok(fx.byKey(`tl-mark-${id}`));
  tl.isPressed = false;
  tl.marks.place();
});

test('an effect whose group lost its time can be taken off, and a wrong clock is refused', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add-timeline');
  await rest();
  const { timeline: tl } = fx.ws.inner();
  await fx.select('diary');
  await fx.press('tl-fx-leave');
  await rest();
  tl.halt();
  const saved = async () => (await fx.api(`${HERE}/timeline-cues?limit=5000`)).cues;
  const [{ id, rev, props_json: raw }] = await saved();
  const give = (clock) => fx.api(`${HERE}/timeline-cues/${id}`, { method: 'PATCH', body: { expected_rev: rev, patch: { props_json: { ...JSON.parse(raw), clock } } } }); // prettier-ignore
  for (const wrong of ['', 7, 'x'.repeat(101)]) await assert.rejects(give(wrong), /must be the id of a group/);
  fx.db.db.prepare("UPDATE timeline_cues SET props_json = json_set(props_json, '$.clock', 'gone')").run();
  await fx.ws.load();
  await rest();
  assert.deepEqual([tl.data.cues.length, tl.data.lost.length], [0, 1]);
  await fx.press(fx.all().find((el) => el.dataset.k?.startsWith('tl-off-')).dataset.k);
  await rest();
  assert.equal((await saved()).length, 0);
});

test('what begins before the group makes the group begin then, and every moment stays', () => {
  const inside = [cue('one', 'a', 0, 1000, { kind: 'on', clock: 'g' }), cue('two', 'b', 0, 0, null, { opacity: 0 })];
  const group = { id: 'g', of: ['a', 'b'], own: { how: 'follow', at: 2000, rate: 2 } };
  const { from, update } = goInside(dataOf(group, ...inside), 'g', ['b']);
  assert.equal(from, 0);
  assert.deepEqual(Object.fromEntries(update.map(({ id, patch }) => [id, patch.at_ms])), { one: 4000, two: 0 });
  const waits = goInside(dataOf({ ...group, own: { how: 'press', at: 2000 } }, ...inside), 'g', ['b']);
  assert.deepEqual(waits.update.map(({ id }) => id), ['two'], 'one that waits for a click has no place to keep'); // prettier-ignore
});

test('lines that an effect on another timeline is about are kept when new ones are picked', () => {
  const parts = [{ id: 'p', lines: ['x', 'y'] }];
  const data = { ...dataOf(LOOP, cue('own', 'a', 0, 1000, { kind: 'on', part: 'p', clock: 'g' })), deltas: { parts } };
  const { set } = onPicked(data, [cue('new', 'a', 0, 500, { kind: 'off' })], ['x']);
  assert.deepEqual(set.parts.map(({ lines }) => lines), [['x', 'y'], ['x']]); // prettier-ignore
});
