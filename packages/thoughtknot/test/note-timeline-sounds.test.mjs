// Requirements: #3345
// Sounds on the timeline of a real screen with the real routes: added, set, moved, undone and taken off.
import assert from 'node:assert/strict';
import test from 'node:test';
import { capture } from '../web/note-files.js';
import { ProgressiveRenderer } from '../web/container-renderer.js';
import { timelineOf } from '../web/note-timeline-data.js';
import { addSound, heardIn } from '../web/note-timeline-sounds.js';
import { recordVoice, voiceName } from '../web/note-timeline-sound-add.js';
import { useRegion } from '../web/region.js';
import { buildCapturePlan, extractCaptureItems } from '../web/uxin-capture-and-tabs.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const until = async (isSo) => {
  for (let i = 0; i < 400 && !(await isSo()); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(await isSo());
};

/** A screen with a timeline, where a sound file is as long as `seconds` says. */
async function withTimeline(t, { seconds = 30 } = {}) {
  const fx = await openRealScreen(t, 'garden');
  const ctx = fx.ws.inner();
  const make = ctx.doc.createElement.bind(ctx.doc);
  const elements = [];
  ctx.doc.createElement = (tag) => {
    const el = make(tag);
    if (tag !== 'audio') return el;
    elements.push(el);
    let src = '';
    Object.defineProperty(el, 'src', {
      get: () => src,
      set(value) {
        src = value;
        el.duration = seconds;
        setTimeout(() => (seconds ? el.ondurationchange?.() : el.onerror?.()), 0);
      },
    });
    Object.assign(el, { currentTime: 0, volume: 1, isOn: false, play: async () => void (el.isOn = true) });
    el.pause = () => (el.isOn = false);
    return el;
  };
  await fx.press('add-timeline');
  await until(() => fx.byKey('tl-play'));
  const bytes = Buffer.from('ID3\x04\0\0\0\0\0\0bell', 'latin1');
  const file = { name: 'Bell.mp3', type: 'audio/mpeg', size: bytes.length, bytes };
  const items = extractCaptureItems({ files: [file] });
  const [node] = await capture(ctx, buildCapturePlan({ containerId: 'garden', defaultTopic: 'garden', items }));
  const sounds = () => timelineOf(ctx, 'garden').sounds;
  // What is saved is known at once, and what plays and the panel follow when the items have been drawn.
  const tl = ctx.timeline;
  const { show } = tl.sounds;
  let drawn = null;
  tl.sounds.show = (data) => {
    show(data);
    drawn = data;
  };
  const untilDrawn = (isSo) => until(() => drawn?.sounds.some(isSo));
  return { fx, ctx, node, sounds, elements, tl, untilDrawn };
}

test('a sound goes on at the playhead, is set and moved, and each change is one step of Undo', async (t) => {
  const { fx, ctx, node, sounds, tl, untilDrawn } = await withTimeline(t);
  tl.jump(2000);
  await addSound(ctx, tl, node);
  const [one] = sounds();
  assert.deepEqual([one.nodeId, one.at, one.from, one.to, one.kind], [node.id, 2000, 0, 30_000, 'music']);
  assert.match(fx.said(), /"Bell" plays from 0:02/);
  await fx.press('tl-sounds');
  await fx.press('tl-kind-speech');
  await untilDrawn((one) => one.kind === 'speech');
  const words = fx.byKey('tl-sound-words');
  words.value = ' Good morning ';
  words.onchange();
  await untilDrawn((one) => one.words === 'Good morning');
  await fx.press('tl-sound-later');
  await untilDrawn((one) => one.at === 2500);
  const from = fx.byKey('tl-sound-from');
  from.value = '29950';
  from.onchange();
  await untilDrawn((one) => one.from > 0);
  assert.equal(sounds()[0].from, 29_900, 'something is left to hear');
  await fx.press(`tl-sound-on-${one.id}`);
  await untilDrawn((one) => one.isOff);
  await fx.press(`tl-sound-off-${one.id}`);
  await until(() => sounds().length === 0);
  assert.equal((await fx.api(`${HERE}/timelines`)).timelines.length, 1);
  assert.ok(
    ctx.local.nodes.some((n) => n.id === node.id),
    'the file stays in the note',
  );
  await fx.click(fx.toastButton('Undo'));
  await until(() => sounds().length === 1);
  assert.deepEqual([sounds()[0].kind, sounds()[0].words, sounds()[0].isOff], ['speech', 'Good morning', true]);
});

test('its words are shown while it plays, and all of it stops with the timeline and goes off with it', async (t) => {
  const { fx, ctx, node, sounds, elements, tl, untilDrawn } = await withTimeline(t);
  await addSound(ctx, tl, node, 'speech');
  const [{ id }] = sounds();
  await tl.change((now) => ({ set: { sounds: { [id]: { ...now.deltas.sounds[id], words: 'Hello' } } } }));
  await untilDrawn((one) => one.words === 'Hello');
  tl.play();
  tl.player.tick(500);
  const shown = () => fx.all().find((el) => el.className === 'tk-tl-words');
  assert.deepEqual([shown().hidden, shown().textContent], [false, 'Hello']);
  assert.equal(elements.filter((el) => el.isOn).length, 1);
  await fx.press('tl-play');
  assert.equal(shown().hidden, true);
  assert.equal(elements.filter((el) => el.isOn).length, 0);
  await fx.press('tl-set');
  await fx.press('tl-remove');
  await until(async () => (await fx.api(`${HERE}/timelines`)).timelines.length === 0);
});

test('updated speech words show and play before the note items finish drawing', async (t) => {
  const { fx, ctx, node, sounds, elements, tl } = await withTimeline(t);
  await addSound(ctx, tl, node, 'speech');
  const [{ id }] = sounds();
  const { run } = ProgressiveRenderer.prototype;
  const finish = [];
  t.after(() => {
    for (const done of finish.splice(0)) done();
  });
  t.mock.method(ProgressiveRenderer.prototype, 'run', function late(onDone, onChunk) {
    return run.call(this, (stats) => finish.push(() => onDone(stats)), onChunk);
  });
  await tl.change((now) => ({ set: { sounds: { [id]: { ...now.deltas.sounds[id], words: 'Hello' } } } }));
  assert.equal(finish.length, 1, 'the items have not finished drawing yet');
  tl.play();
  tl.player.tick(500);
  const shown = () => fx.all().find((el) => el.className === 'tk-tl-words');
  assert.deepEqual([shown().hidden, shown().textContent], [false, 'Hello']);
  assert.equal(elements.filter((el) => el.isOn).length, 1);
  finish.shift()();
  await fx.press('tl-play');
  assert.equal(shown().hidden, true);
  assert.equal(elements.filter((el) => el.isOn).length, 0);
});

test('the sound stops when another screen takes its place, and pauses with a presentation that waits', async (t) => {
  const { fx, ctx, node, elements, tl, untilDrawn } = await withTimeline(t);
  await addSound(ctx, tl, node, 'music');
  await untilDrawn((one) => one.kind === 'music');
  const heard = () => elements.filter((el) => el.isOn).length;
  tl.play();
  tl.player.tick(500);
  assert.equal(heard(), 1);
  ctx.hostEl.getClientRects = () => [];
  await until(() => heard() === 0);
  assert.equal(tl.player.playing, false);
  ctx.hostEl.getClientRects = () => [1];

  await tl.change(() => ({ set: { unit: 'click', moments: [{ id: 'a', at: 0, name: 'Start' }] } }));
  // The panel has a way to pause it too, and Play goes on with it.
  tl.jump(0);
  tl.play();
  tl.player.pause();
  assert.equal(heard(), 1);
  await fx.press('tl-quiet');
  assert.deepEqual([heard(), Boolean(fx.byKey('tl-quiet'))], [0, false]);
  tl.play();
  tl.player.pause();
  assert.equal(heard(), 1);
  tl.sounds.hush();
  await until(() => !fx.byKey('tl-quiet'));
  ctx.show.start('moments');
  t.after(() => ctx.show.stop());
  tl.jump(0);
  tl.sounds.reach(0, 0);
  assert.deepEqual([heard(), tl.player.playing], [1, false], 'it runs on while the playhead waits');
  ctx.show.pause(true);
  assert.equal(heard(), 0);
  ctx.show.pause(false);
  assert.equal(heard(), 1);
});

test('the panel keeps the keyboard where it was, and says when a device sets the loudness itself', async (t) => {
  const { fx, ctx, node, tl, untilDrawn } = await withTimeline(t);
  await addSound(ctx, tl, node, 'music');
  await untilDrawn((one) => one.kind === 'music');
  // Each slider knows whether it is still in the panel, because the panel can be drawn more than once.
  const plain = ctx.doc.createElement;
  ctx.doc.createElement = (tag) => {
    const el = plain(tag);
    if (tag === 'input') Object.defineProperty(el, 'isConnected', { get: () => fx.all().includes(el) });
    return el;
  };
  await fx.press('tl-sounds');
  const slider = fx.byKey('tl-sound-volume');
  slider.focus();
  slider.value = '50';
  slider.onchange();
  await untilDrawn((one) => one.volume === 0.5);
  const now = fx.byKey('tl-sound-volume');
  assert.deepEqual([now === slider, ctx.doc.activeElement?.dataset.k], [false, 'tl-sound-volume']);
  assert.equal(now.disabled, false);

  delete tl.isLoudFixed;
  const make = ctx.doc.createElement;
  ctx.doc.createElement = (tag) => {
    const el = make(tag);
    if (tag === 'audio') Object.defineProperty(el, 'volume', { get: () => 1, set() {} });
    return el;
  };
  ctx.screen.fill.sounds();
  await until(() => fx.byKey('tl-sound-volume').disabled);
});

test('a sound that takes a while to open is not put on the timeline of another note', async (t) => {
  const { ctx, node, sounds, tl } = await withTimeline(t);
  const adding = addSound(ctx, tl, node, 'music');
  const { noteId } = tl;
  tl.noteId = 'diary';
  await adding;
  tl.noteId = noteId;
  assert.equal(sounds().length, 0);
});

test('a recording keeps its whole name where dates have slashes', (t) => {
  t.after(() => useRegion());
  useRegion({ language: 'ja-JP' });
  assert.match(voiceName(new Date(2026, 11, 31, 14)), /^My voice, 2026-12-31/);
});

test('without sounds of its own a timeline plays those of the note in step with it, from when that one begins', () => {
  const sound = { id: 'a', at: 100 };
  const inner = (how) => [{ how, at: 500, data: { sounds: [sound] } }];
  assert.deepEqual(heardIn({ sounds: [], inner: inner('follow') }), [{ id: 'a', at: 600 }]);
  assert.deepEqual(heardIn({ sounds: [], inner: inner('press') }), []);
  const loop = { how: 'loop', at: 500, long: 1000, data: { sounds: [sound] } };
  const all = heardIn({ cues: [], moments: [{ at: 3000 }], sounds: [], inner: [loop] });
  assert.deepEqual(
    all.map(({ id, at, of }) => [id, at, of]),
    [
      ['a', 600, undefined],
      ['a#1', 1600, 'a'],
      ['a#2', 2600, 'a'],
    ],
    'one that repeats is heard each time round',
  );
  const onClicks = { ...loop, long: 100, data: { ...loop.data, unit: 'click' } };
  for (const [unit, one] of [
    ['click', loop],
    ['click', onClicks],
    ['sec', onClicks],
  ])
    // prettier-ignore
    assert.deepEqual(
      heardIn({ cues: [], moments: [{ at: 3000 }], sounds: [], unit, inner: [one] }).map(({ id }) => id),
      ['a'],
      'on clicks a sound runs on by itself, so it begins once',
    );
  assert.deepEqual(heardIn({ sounds: [{ id: 'b', at: 0 }], inner: inner('follow') }), [{ id: 'b', at: 0 }]);
  assert.deepEqual(heardIn(null), []);
});

test('a file that this browser can’t play stays in the note, and is not put on the timeline', async (t) => {
  const { ctx, node, sounds, tl } = await withTimeline(t, { seconds: 0 });
  const said = [];
  await addSound({ ...ctx, setStatus: (words) => said.push(words) }, tl, node);
  assert.equal(sounds().length, 0);
  assert.match(said[0], /"Bell" is in the note, but this browser can’t play it/);
});

test('a voice is recorded into the note where it was started, and a refused microphone is said in words', async (t) => {
  const { fx, ctx, tl } = await withTimeline(t);
  t.after(() => tl.recording?.cancel());
  const said = [];
  const tracks = [{ stop: () => (tracks[0].isStopped = true) }];
  let options = null;
  class Recorder {
    static isTypeSupported = (type) => type === 'audio/webm';
    state = 'inactive';
    constructor(_stream, given) {
      options = given;
      this.mimeType = given.mimeType;
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: { size: 9 } });
      this.finished = this.onstop();
    }
  }
  let refuse = null;
  const bytes = Buffer.from('\x1aE\xdf\xa3voice', 'latin1');
  const win = {
    MediaRecorder: Recorder,
    File: function File(_parts, name, { type }) {
      return { name, type, size: bytes.length, bytes };
    },
    navigator: {
      mediaDevices: {
        getUserMedia: async () => {
          if (refuse) throw Object.assign(new Error('no'), { name: refuse });
          return { getTracks: () => tracks };
        },
      },
    },
  };
  const doc = Object.create(ctx.doc, { defaultView: { value: win } });
  const mine = Object.assign(Object.create(ctx), { doc, setStatus: (words) => said.push(words) });
  const added = [];
  await recordVoice(mine, tl, (node) => added.push(node));
  assert.ok(tl.recording);
  const bin = () => fx.byKey('tl-recording-drop');
  assert.equal(bin().getAttribute('aria-label'), 'Stop without keeping it');
  bin().onclick({ detail: 1 });
  // The second click of a double-click, and a key that is held down, are the same press.
  bin().onclick({ detail: 2 });
  assert.ok(tl.recording, 'one press by accident loses nothing');
  assert.equal(bin().getAttribute('aria-label'), 'Yes, throw it away');
  // The panel has the same button, and it asks as well.
  await fx.press('tl-sounds');
  assert.match(fx.byKey('tl-sound-cancel').children[0]._text, /Yes, throw it away/);
  fx.byKey('tl-sound-cancel').onclick({ detail: 1 });
  assert.ok(tl.recording);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 1000 });
  bin().onclick({ detail: 1 });
  t.mock.timers.reset();
  await until(() => said.some((words) => /Nothing was kept/.test(words)));
  assert.equal(tl.recording, null);
  assert.equal(tracks[0].isStopped, true, 'the microphone is off');
  await recordVoice(mine, tl, (node) => added.push(node));
  tl.recording.keep();
  await until(() => added.length === 1);
  assert.match(added[0].title, /^My voice, /);
  assert.equal(options.audioBitsPerSecond, 64_000, 'an hour fits');

  tracks[0].isStopped = false;
  await recordVoice(mine, tl, (node) => added.push(node));
  assert.ok(fx.byKey('tl-recording-keep'), 'it can be stopped wherever the panel is');
  await fx.press('tl-close');
  await until(() => tl.recording === null && added.length === 2);
  assert.equal(tracks[0].isStopped, true, 'closing the timeline turns the microphone off');
  assert.equal(fx.byKey('tl-recording-keep') ?? null, null);

  // The user goes to other notes while it records, or while the browser still asks.
  await fx.press('tl-open');
  let base = ctx.coreBase();
  const other = Object.assign(Object.create(mine), { coreBase: () => base });
  await recordVoice(other, tl, (node) => added.push(node));
  base = '/api/core/personal';
  tl.recording.keep();
  const voices = async () => (await fx.api(`${HERE}/nodes`)).nodes.filter((n) => /^My voice/.test(n.title)).length;
  await until(async () => (await voices()) === 3);
  assert.equal(added.length, 2, 'it is kept where it was started, and on no other timeline');
  tracks[0].isStopped = false;
  const asked = recordVoice(mine, tl, (node) => added.push(node));
  await fx.press('tl-close');
  await asked;
  assert.deepEqual([tl.recording, tracks[0].isStopped], [null, true]);
  await fx.press('tl-open');
  tracks[0].isStopped = false;
  Recorder.prototype.start = () => {
    throw new Error('busy');
  };
  await recordVoice(mine, tl, () => {});
  assert.deepEqual([tl.recording, tracks[0].isStopped], [null, true], 'the microphone goes off when it fails');
  assert.match(said.at(-1), /did not start. busy/);
  refuse = 'NotAllowedError';
  await recordVoice(mine, tl, () => {});
  assert.match(said.at(-1), /microphone is not allowed/);
});

test('in a note that repeats, one element plays the sound each time round, and goes when the sound does', async (t) => {
  const { node, elements, tl } = await withTimeline(t);
  const sound = {
    id: 'bell',
    nodeId: node.id,
    at: 0,
    from: 0,
    to: 900,
    volume: 1,
    isOff: false,
    kind: 'music',
    words: '',
  };
  const data = { cues: [], moments: [{ at: 3000 }], sounds: [], inner: [{ how: 'loop', at: 0, long: 1000, data: { sounds: [sound] } }] }; // prettier-ignore
  t.after(() => tl.sounds.show(null));
  tl.sounds.show(data);
  const heard = [];
  for (const ms of [100, 1100, 2100]) {
    tl.sounds.follow({ playing: true, ms });
    tl.sounds.show(data);
    // The item in the note has a player of its own, which stays silent.
    heard.push(elements.flatMap((el, i) => (el.isOn ? [i] : [])).join());
  }
  assert.equal(heard[0].length, 1);
  assert.deepEqual(heard, [heard[0], heard[0], heard[0]]);
  tl.sounds.show(null);
  assert.equal(
    elements.some((el) => el.isOn),
    false,
  );
});
