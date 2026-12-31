// Requirements: #3345
// The sounds of a timeline, with elements that only remember what they were told.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lengthOf } from '../web/note-timeline-data.js';
import { createSounds } from '../web/note-timeline-sound.js';

const sound = (id, more) => ({
  id,
  at: 0,
  from: 0,
  to: 4000,
  volume: 1,
  isOff: false,
  kind: 'sound',
  words: '',
  ...more,
});

function desk(list, { onClicks = false, refuse = null } = {}) {
  const els = new Map();
  const said = { words: [], refused: 0 };
  let settle = null;
  const elementOf = ({ id: own, of: id = own }) => {
    if (!els.has(id)) {
      const el = { currentTime: 0, volume: 1, playbackRate: 1, isPlaying: false, starts: 0, ended: false };
      el.play = () => {
        if (refuse) return Promise.reject(Object.assign(new Error('no'), { name: refuse }));
        el.starts += 1;
        el.isPlaying = true;
        return Promise.resolve();
      };
      el.pause = () => (el.isPlaying = false);
      els.set(id, el);
    }
    return els.get(id);
  };
  const sounds = createSounds({
    elementOf,
    onWords: (words) => said.words.push(words),
    onRefused: () => (said.refused += 1),
    isOnClicks: () => onClicks,
    every: (fn) => ((settle = fn), 1),
    stop: () => (settle = null),
  });
  sounds.set(list);
  return { sounds, els, said, settle: () => settle?.(), hasTimer: () => settle !== null };
}

test('a sound follows the playhead: where it starts, after a jump, at another speed, and until it is over', () => {
  const { sounds, els, hasTimer } = desk([sound('a', { at: 1000, from: 500, to: 2500 })]);
  sounds.follow({ playing: true, ms: 900 });
  assert.deepEqual(sounds.playing(), []);
  sounds.follow({ playing: true, ms: 1200 });
  const el = els.get('a');
  assert.deepEqual([el.isPlaying, el.currentTime], [true, 0.7]);
  el.currentTime = 0.75;
  sounds.follow({ playing: true, ms: 1300, speed: 2 });
  assert.deepEqual([el.currentTime, el.playbackRate], [0.75, 2], 'so near that nobody hears it');
  el.currentTime = 0.9;
  sounds.follow({ playing: true, ms: 1300, speed: 1 });
  assert.equal(el.currentTime, 0.8, 'a tenth of a second is put right');
  sounds.follow({ playing: true, ms: 2500, speed: 2 });
  assert.equal(el.currentTime, 2);
  sounds.follow({ playing: false, ms: 2600 });
  assert.equal(el.isPlaying, false);
  sounds.follow({ playing: true, ms: 2700 });
  sounds.follow({ playing: true, ms: 3000 });
  assert.equal(el.isPlaying, false, 'it is over at 3 seconds');
  sounds.hush();
  assert.equal(hasTimer(), false);
});

test('music gets softer in steps while someone speaks, and comes back', () => {
  const { sounds, els, settle, said } = desk([
    sound('m', { kind: 'music', to: 60_000, volume: 0.8 }),
    sound('s', { kind: 'speech', at: 1000, words: 'Good morning' }),
  ]);
  sounds.follow({ playing: true, ms: 0 });
  assert.equal(els.get('m').volume, 0.8);
  sounds.follow({ playing: true, ms: 1000 });
  settle();
  assert.ok(els.get('m').volume > 0.6 && els.get('m').volume < 0.8);
  for (let i = 0; i < 9; i += 1) settle();
  assert.ok(Math.abs(els.get('m').volume - 0.28) < 0.001);
  assert.equal(els.get('s').volume, 1);
  sounds.follow({ playing: true, ms: 5000 });
  for (let i = 0; i < 9; i += 1) settle();
  assert.ok(Math.abs(els.get('m').volume - 0.8) < 0.001);
  assert.deepEqual(said.words, ['Good morning', null]);
});

test('on clicks a sound starts when its time is reached and runs on while the playhead waits', () => {
  const list = [sound('a', { at: 1000 }), sound('b', { at: 3000 })];
  const { sounds, els, settle } = desk(list, { onClicks: true });
  sounds.follow({ playing: true, ms: 0 });
  sounds.follow({ playing: true, ms: 500 });
  // It stops at the moment, which is where the sound is.
  sounds.follow({ playing: false, ms: 1000 });
  assert.deepEqual(sounds.playing(), ['a']);
  els.get('a').currentTime = 2;
  settle();
  sounds.follow({ playing: true, ms: 1100 });
  assert.deepEqual([els.get('a').starts, els.get('a').currentTime], [1, 2], 'going on does not start it again');
  sounds.hold(1200);
  assert.equal(els.get('a').isPlaying, false);
  sounds.follow({ playing: true, ms: 1200 });
  assert.deepEqual([els.get('a').isPlaying, els.get('a').currentTime], [true, 2], 'a pause goes on where it was');
  els.get('a').currentTime = 4;
  settle();
  assert.deepEqual(sounds.playing(), []);
  sounds.hold(1200);
  sounds.follow({ playing: true, ms: 2000 });
  sounds.follow({ playing: true, ms: 3000 });
  assert.deepEqual(sounds.playing(), ['b'], 'what was before the start stays silent');
});

test('on clicks every sound plays again the second time, and what a moment jumps over begins', () => {
  const { sounds, els } = desk([sound('a', { at: 0 }), sound('b', { at: 900 })], { onClicks: true });
  const through = () => {
    for (const ms of [0, 500, 1000]) sounds.follow({ playing: true, ms });
    sounds.follow({ playing: false, ms: 1000 });
  };
  through();
  sounds.follow({ playing: false, ms: 0 });
  through();
  assert.deepEqual([els.get('a').starts, els.get('b').starts], [2, 2]);

  const next = desk([sound('music', { to: 90_000 }), sound('late', { at: 900 })], { onClicks: true });
  for (const ms of [0, 100]) next.sounds.follow({ playing: true, ms });
  next.sounds.follow({ playing: false, ms: 100 });
  next.sounds.follow({ playing: false, ms: 1000 });
  next.sounds.reach(100, 1000);
  assert.deepEqual(next.sounds.playing(), ['music', 'late']);
  assert.equal(next.els.get('music').starts, 1, 'the music runs on');
});

test('a sound that is turned off while it is paused stays off', () => {
  const { sounds, els } = desk([sound('a')], { onClicks: true });
  sounds.follow({ playing: true, ms: 0 });
  sounds.hold(100);
  sounds.set([sound('a', { isOff: true })]);
  sounds.follow({ playing: true, ms: 100 });
  assert.equal(els.get('a').isPlaying, false);
});

test('one that is off or was taken away is silent, and a browser that wants a press first says so', async () => {
  const { sounds, els } = desk([sound('a'), sound('b', { isOff: true })]);
  sounds.follow({ playing: true, ms: 10 });
  assert.deepEqual(sounds.playing(), ['a']);
  sounds.set([]);
  assert.equal(els.get('a').isPlaying, false);
  const shy = desk([sound('a')], { refuse: 'NotAllowedError' });
  shy.sounds.follow({ playing: true, ms: 10 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(shy.said.refused, 1);
  assert.deepEqual(shy.sounds.playing(), []);
});

test('the press on Play lets every sound play later, without a word of it heard', async () => {
  const { sounds, els } = desk([sound('a', { at: 5000 })]);
  sounds.prime();
  assert.deepEqual([els.get('a').muted, els.get('a').isPlaying], [true, true]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual([els.get('a').muted, els.get('a').isPlaying], [false, false]);
  sounds.prime();
  assert.equal(els.get('a').starts, 1);
});

test('a timeline is as long as its sounds, and on clicks only their start counts', () => {
  const data = { cues: [], moments: [], sounds: [sound('a', { at: 2000 }), sound('b', { at: 9000, isOff: true })] };
  assert.equal(lengthOf({ ...data, unit: 'sec' }), 6000);
  assert.equal(lengthOf({ ...data, unit: 'click' }), 2100, 'long enough for it to begin');
});

test('one element plays each time round of a sound, also after going back to an earlier one', () => {
  const again = (n) => sound(`a#${n}`, { at: n * 4000, of: 'a' });
  const { sounds, els } = desk([sound('a', {}), again(1), again(2)]);
  sounds.follow({ playing: true, ms: 1000 });
  const el = els.get('a');
  for (const [ms, id, at] of [
    [4500, 'a#1', 0.5],
    [9000, 'a#2', 1],
    [2000, 'a', 2],
  ]) {
    // prettier-ignore
    sounds.follow({ playing: true, ms });
    assert.deepEqual([sounds.playing(), el.currentTime, el.isPlaying], [[id], at, true]);
  }
  sounds.follow({ playing: true, ms: 12000 });
  assert.equal(el.isPlaying, false);
});
