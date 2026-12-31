// Requirements: #3345
// The effects of a timeline in a note: how they are kept, undone and worked out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { TimelinePlayer, evaluateTimelineAt } from '../web/timeline-engine.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const effect = (id, name, props) => ({ ...props, fx: { v: 1, id, name } });
const post = (fx, at, body, method = 'POST') => fx.api(`${HERE}${at}`, { method, body });
const cuesOf = async (fx) => (await fx.api(`${HERE}/timeline-cues?limit=5000`)).cues;

async function withTimeline(t) {
  const fx = await openRealScreen(t);
  await post(fx, '/timelines', { id: 'tour', container_id: 'garden', name: 'Tour' });
  return fx;
}

const appear = (at, target = 'diary') => [
  {
    track_id: 'tour',
    target_node_id: target,
    at_ms: at,
    duration_ms: 0,
    props_json: effect('fx-a', 'appear', { opacity: 0 }),
  },
  {
    track_id: 'tour',
    target_node_id: target,
    at_ms: at,
    duration_ms: 800,
    props_json: effect('fx-a', 'appear', { opacity: 1 }),
  },
];

test('an effect of several rows is saved whole or not at all, and is one step of Undo named after the note', async (t) => {
  const fx = await withTimeline(t);
  const { cues } = await post(fx, '/timeline-cues/change', { create: appear(4000) });
  assert.equal(cues.length, 2);
  const bad = [appear(1000)[0], { ...appear(1000)[1], props_json: { opacity: 7 } }];
  await assert.rejects(post(fx, '/timeline-cues/change', { create: bad }), /opacity/);
  const [first, second] = cues;
  const stale = {
    update: [{ id: first.id, expected_rev: 1, patch: { at_ms: 9 } }],
    delete: [{ id: second.id, expected_rev: 7 }],
  };
  await assert.rejects(post(fx, '/timeline-cues/change', stale), /mismatch/i);
  assert.deepEqual(
    (await cuesOf(fx)).map((c) => [c.at_ms, c.rev]),
    [
      [4000, 1],
      [4000, 1],
    ],
  );

  const { undo } = await fx.api(`${HERE}/steps`);
  assert.equal(undo.label, 'Changed the timeline of "garden"');
  await post(fx, '/steps/undo', { step: undo.step });
  assert.equal((await cuesOf(fx)).length, 0);
  const { redo } = await fx.api(`${HERE}/steps`);
  assert.equal(redo.label, 'Changed the timeline of "garden"');
  await post(fx, '/steps/redo', { step: redo.step });
  assert.equal((await cuesOf(fx)).length, 2);
});

test('a change to an effect keeps its name in the log once the effect is off', async (t) => {
  const fx = await withTimeline(t);
  const [first, second] = (await post(fx, '/timeline-cues/change', { create: appear(4000) })).cues;
  const later = [first, second].map(({ id }) => ({ id, expected_rev: 1, patch: { at_ms: 5000 } }));
  await post(fx, '/timeline-cues/change', { update: later });
  const gone = [first, second].map(({ id }) => ({ id, expected_rev: 2 }));
  await post(fx, '/timeline-cues/change', { delete: gone });
  const { changes } = await fx.api(`${HERE}/steps/changes`);
  assert.equal(changes.filter((c) => c.label === 'Changed the timeline of "garden"').length, 3);
});

test('the log says when a timeline was added, taken off, or its moments changed', async (t) => {
  const fx = await withTimeline(t);
  const label = async () => (await fx.api(`${HERE}/steps`)).undo.label;
  assert.equal(await label(), 'Added a timeline to "garden"');
  const row = { target_container_id: 'garden', owner_id: 'app:timeline', persistence: 'saved', deltas_json: { v: 1 } };
  await post(fx, '/view-overrides', row);
  assert.equal(await label(), 'Changed the timeline of "garden"');
  const sound = { id: 'bell', container_id: 'garden', name: 'Bell', audio_node_id: 'diary', duration_ms: 900 };
  await post(fx, '/timelines', sound);
  assert.equal(await label(), 'Added a sound to "garden"');
  await post(fx, '/timelines/bell', {}, 'DELETE');
  assert.equal(await label(), 'Took a sound off "garden"');
  // Its file can be deleted for good while it is on the timeline.
  await post(fx, '/timelines', { ...sound, id: 'gone', audio_node_id: null });
  await post(fx, '/timelines/gone', {}, 'DELETE');
  assert.equal(await label(), 'Took a sound off "garden"');
  await post(fx, '/timelines/tour', {}, 'DELETE');
  assert.equal(await label(), 'Took the timeline off "garden"');
});

test('only the user can change effects, and an unknown setting is refused', async (t) => {
  const fx = await withTimeline(t);
  await assert.rejects(fx.assistant(`${HERE}/timeline-cues/change`, { method: 'POST', body: { create: appear(0) } }));
  assert.equal((await cuesOf(fx)).length, 0);
  const one = (props_json) => post(fx, '/timeline-cues/change', { create: [{ ...appear(0)[0], props_json }] });
  for (const props of [
    { say: 'x' },
    { dx: 'far' },
    { spot: 2 },
    { fx: { v: 1, id: 'a', name: 'x', more: 1 } },
    { fx: 'a' },
  ])
    await assert.rejects(one(props), `${JSON.stringify(props)} was let through`);
  await assert.rejects(post(fx, '/timeline-cues/change', {}), /between 1/);
});

test('the effects of an item in the bin wait, are counted, and come back with it', async (t) => {
  const fx = await withTimeline(t);
  await post(fx, '/timeline-cues/change', { create: appear(4000) });
  const waiting = async () => (await fx.api(`${HERE}/timelines`)).timelines[0].waiting;
  assert.equal(await waiting(), 0);
  await post(fx, '/nodes/diary', {}, 'DELETE');
  assert.deepEqual([await waiting(), (await cuesOf(fx)).length], [1, 0]);
  await post(fx, '/steps/undo', { step: (await fx.api(`${HERE}/steps`)).undo.step });
  assert.deepEqual([await waiting(), (await cuesOf(fx)).length], [0, 2]);
});

const at = (cues, ms, more) => evaluateTimelineAt(cues, ms, more).overrides.get('node:diary') ?? {};
const row = (at_ms, duration_ms, props_json, easing = 'linear') => ({
  target_node_id: 'diary',
  at_ms,
  duration_ms,
  props_json,
  easing,
});

test('an item that appears is hidden until then, and one that is dimmed first is not', () => {
  const show = [
    row(4000, 0, effect('a', 'appear', { opacity: 0 })),
    row(4000, 1000, effect('a', 'appear', { opacity: 1 })),
  ];
  assert.deepEqual(
    [0, 4000, 4500, 5000, 9000].map((ms) => at(show, ms).opacity),
    [0, 0, 0.5, 1, 1],
  );
  // The server's ids are random, so the row that hides it can have either one.
  for (const ids of [
    ['cue-a', 'cue-b'],
    ['cue-b', 'cue-a'],
  ]) {
    const named = show.map((cue, i) => ({ ...cue, id: ids[i] }));
    assert.deepEqual(
      [0, 4000, 4500, 9000].map((ms) => at(named, ms).opacity),
      [0, 0, 0.5, 1],
    );
  }
  const dim = row(1000, 1000, effect('b', 'dim', { opacity: 0.25 }));
  assert.equal(at([dim, ...show], 0).opacity, undefined);
  assert.equal(at([dim, ...show], 3000).opacity, 0.25);
  // A step that was recorded before there were effects keeps its meaning.
  assert.equal(at([row(4000, 0, { opacity: 0 })], 0).opacity, undefined);
});

test('a highlight comes and goes, a bounce goes past the end but never past full strength, and less motion jumps', () => {
  const light = [row(0, 400, { highlight: 1 }), row(2000, 400, { highlight: 0 })];
  assert.deepEqual(
    [200, 1000, 2200, 3000].map((ms) => at(light, ms).highlight),
    [0.5, 1, 0.5, 0],
  );
  const jump = [row(0, 1000, { scale: 1.2, opacity: 1 }, 'bounce')];
  assert.ok(at(jump, 700).scale > 1.2);
  assert.equal(at(jump, 700).opacity, 1);
  assert.equal(at(jump, 1000).scale, 1.2);
  assert.equal(at(light, 1, { isCalm: true }).highlight, 1);
});

test('the player stops at each moment, at the end of one effect, and at the length it is given', () => {
  const player = new TimelinePlayer({ cues: [row(0, 1000, { opacity: 0 })], schedule: () => 0, cancelSchedule() {} });
  player.lengthMs = 6000;
  player.stops = [0, 2000, 4000];
  player.play();
  player.tick(3000);
  assert.deepEqual([player.playing, player.currentTimeMs], [false, 2000]);
  player.play();
  player.until = 2500;
  player.tick(1000);
  assert.deepEqual([player.playing, player.currentTimeMs], [false, 2500]);
  player.pause();
  player.play();
  player.tick(1000);
  assert.deepEqual([player.playing, player.currentTimeMs], [true, 3500]);
  // It stops at the end of one effect only once, and not again when it is played from the start.
  player.until = 3800;
  player.tick(1000);
  player.seek(3700);
  player.play();
  player.tick(200);
  assert.deepEqual([player.playing, player.currentTimeMs], [true, 3900]);
  player.stops = [];
  player.tick(9000);
  assert.deepEqual([player.playing, player.currentTimeMs], [false, 6000]);
});

test('the player stops where it should with a sound on, and the sound stops there too', () => {
  const audioEl = { paused: true, currentTime: 0 };
  Object.assign(audioEl, {
    play: async () => void (audioEl.paused = false),
    pause: () => void (audioEl.paused = true),
  });
  const player = new TimelinePlayer({ audioEl, schedule: () => 0, cancelSchedule() {} });
  player.lengthMs = 6000;
  player.stops = [2000];
  player.play();
  audioEl.currentTime = 2.016;
  player.tick(16);
  assert.deepEqual([player.playing, player.currentTimeMs, audioEl.paused, audioEl.currentTime], [false, 2000, true, 2]);
});

const inkRow = (ink, more = {}) => ({
  track_id: 'tour',
  target_node_id: 'diary',
  at_ms: 1000,
  duration_ms: 2000,
  props_json: effect('fx-i', 'draw', { ink }),
  ...more,
});

test('an effect on ink is one row, and only what can be read in full is stored', async (t) => {
  const fx = await withTimeline(t);
  const good = { v: 1, kind: 'style', color: 'pink', width: 2, edge: 'faded', repeat: 3, back: true };
  const { cues } = await post(fx, '/timeline-cues/change', { create: [inkRow(good)] });
  assert.deepEqual(JSON.parse(cues[0].props_json).ink, good);
  const bad = [
    null,
    [],
    'on',
    { kind: 'on' },
    { v: 2, kind: 'on' },
    { v: 1, kind: 'melt' },
    { v: 1, kind: 'on', color: 'pink' },
    { v: 1, kind: 'on', edge: 'constructor' },
    { v: 1, kind: 'on', amount: 0 },
    { v: 1, kind: 'on', amount: '1' },
    { v: 1, kind: 'on', repeat: 21 },
    { v: 1, kind: 'on', repeat: 1.5 },
    { v: 1, kind: 'on', back: 1 },
    { v: 1, kind: 'style', color: 'url(#x)' },
    { v: 1, kind: 'on', note: 'words' },
  ];
  for (const ink of bad) {
    await assert.rejects(post(fx, '/timeline-cues/change', { create: [inkRow(ink)] }), /ink/, JSON.stringify(ink));
  }
  assert.equal((await cuesOf(fx)).length, 1);
});

test('an effect on ink goes and comes back with its item, and none is left when the bin is emptied', async (t) => {
  const fx = await withTimeline(t);
  await post(fx, '/timeline-cues/change', { create: [inkRow({ v: 1, kind: 'on' })] });
  const [before] = await cuesOf(fx);
  const { undo } = await fx.api(`${HERE}/steps`);
  await post(fx, '/steps/undo', { step: undo.step });
  assert.equal((await cuesOf(fx)).length, 0);
  const { redo } = await fx.api(`${HERE}/steps`);
  await post(fx, '/steps/redo', { step: redo.step });
  const [again] = await cuesOf(fx);
  assert.deepEqual([again.id, again.props_json], [before.id, before.props_json]);
  await fx.api(`${HERE}/nodes/diary`, { method: 'PATCH', body: { expected_rev: 1, patch: { title: 'Changed' } } });
  assert.deepEqual(await cuesOf(fx), [again], 'a change to the item leaves it alone');
  await post(fx, '/nodes/diary', {}, 'DELETE');
  assert.equal((await cuesOf(fx)).length, 0);
  await post(fx, '/bin/put-back', { id: 'diary' });
  assert.equal((await cuesOf(fx))[0].props_json, before.props_json);
  await post(fx, '/nodes/diary', {}, 'DELETE');
  await post(fx, '/bin/empty', { as_at: (await fx.api(`${HERE}/bin`)).as_at });
  assert.equal((await fx.api(`${HERE}/timelines`)).timelines[0].waiting, 0, 'nothing is left that waits');
});

test('an assistant can change nothing of an effect on ink, or of what is kept beside the timeline', async (t) => {
  const fx = await withTimeline(t);
  const [cue] = (await post(fx, '/timeline-cues/change', { create: [inkRow({ v: 1, kind: 'on' })] })).cues;
  const asked = [
    ['/timeline-cues/change', 'POST', { create: [inkRow({ v: 1, kind: 'off' })] }],
    ['/timeline-cues/change', 'POST', { delete: [{ id: cue.id, expected_rev: 1 }] }],
    [`/timeline-cues/${cue.id}`, 'PATCH', { expected_rev: 1, patch: { props_json: {} } }],
    [
      '/view-overrides',
      'POST',
      { target_container_id: 'garden', owner_id: 'app:timeline', persistence: 'saved', deltas_json: { v: 1 } },
    ],
  ];
  for (const [at, method, body] of asked) {
    await assert.rejects(fx.assistant(`${HERE}${at}`, { method, body }), `${method} ${at} was let through`);
  }
  assert.deepEqual(await cuesOf(fx), [cue]);
});
