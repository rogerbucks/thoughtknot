// Playing the frames of a flip-book on a timeline (#3402): the button for it, and the settings of a flip. `duration_ms` is
// one round. When the speed fits the bar, the bar stays as long as it is while the rounds change. When it is steady, each
// pose keeps its time, and a longer bar has more rounds.

import { POSE_MS } from './ink-frames.js';
import { MOST_ROUNDS } from './ink-effect.js';
import { barButton, mk } from './note-screen-menus.js';
import { parseCueProps } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-flip', {
  make: 'Flip-book',
  makeLong: 'Make a flip-book: draw it in several poses',
  frames: 'Frames',
  framesLong: 'Change the frames of the flip-book',
  speed: 'Speed',
  fit: 'Fits the bar',
  steady: 'Steady',
  fitLong: 'A longer bar plays slower',
  steadyLong: 'A longer bar plays more rounds',
  pose: 'Each pose shows',
  poseIs: 'Each pose shows for {seconds} s.',
  rounds: 'Rounds',
  roundsIn: 'Rounds in the bar',
  slower: 'Slower ½×',
  slowerLong: 'Half the speed',
  faster: 'Faster 2×',
  fasterLong: 'Twice the speed',
  way: 'Direction',
  forward: 'Forward',
  back: 'Back',
  both: 'There and back',
  smooth: 'Smooth',
  smoothLong: 'Fill in the movement between the poses',
  seconds: '{seconds} s',
  times: '{number}×',
});

/** How long a pose can show, in milliseconds. The steps grow with the time. */
const POSES = [20, 40, 60, 80, 100, 150, 200, 300, 500, 800, 1000, 1500, 2000, 3000, 5000, 10_000];
const ROUNDS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50, MOST_ROUNDS];
const [LEAST, MOST] = [POSES[0], POSES.at(-1)];
const { max, min, round } = Math;
const inSeconds = (ms) => Number((ms / 1000).toFixed(2));

/** The flip-book of a drawing, when it has one. */
export const bookOf = ({ timeline: tl }, drawing) =>
  [...(tl?.data?.poses?.values() ?? [])].find((one) => one.drawing === drawing) ?? null;
const countOf = (book) => book.frames.length + 1;

/** What a new flip has, on the part with the frames. */
export function flipFor(book) {
  const count = countOf(book);
  return { length: count * POSE_MS, ink: { v: 1, kind: 'flip', part: book.id, repeat: 3 } };
}

/** The button that opens the frames of the chosen drawing, or makes them. */
export function flipButton(ctx, item) {
  const book = bookOf(ctx, item.id);
  const words = book
    ? { label: say('framesLong'), text: say('frames') }
    : { label: say('makeLong'), text: say('make') };
  return barButton(ctx.doc, { key: 'tl-frames', ...words, cls: 'tk-tl-fx', run: () => void ctx.openFrames(item.id) });
}

const roundsNow = (n) => max(1, min(MOST_ROUNDS, round(n)));

/** What each setting makes of a flip. `duration_ms` is one round and `repeat` how many. */
export const FLIPS = Object.freeze({
  /** More rounds in the same time, or with a steady speed in more time. */
  rounds({ duration_ms: one, ink }, value) {
    const { speed, repeat = 1 } = ink;
    const next = speed === 'steady' ? one : max(LEAST, round((one * repeat) / value));
    return { duration_ms: next, ink: { ...ink, repeat: value } };
  },
  pose: ({ ink }, value, count) => ({ duration_ms: value * count, ink }),
  speed: ({ duration_ms, ink }, value) => ({ duration_ms, ink: { ...ink, speed: value } }),
  smooth: ({ duration_ms, ink }) => ({ duration_ms, ink: { ...ink, smooth: !ink.smooth } }),
  /** Half or twice the speed. The bar stays as long as it is where that comes out in whole rounds. */
  times({ duration_ms: one, ink }, by, count) {
    const { repeat = 1 } = ink;
    const next = max(LEAST * count, min(MOST * count, round(one / by)));
    const rounds = (repeat * one) / next;
    const isWhole = Math.abs(rounds - round(rounds)) < 0.01 && rounds >= 1 && rounds <= MOST_ROUNDS;
    return { duration_ms: next, ink: { ...ink, repeat: isWhole ? round(rounds) : repeat } };
  },
  way({ duration_ms, ink }, value) {
    const { back = false, repeat = 1, way: _way, ...more } = ink;
    const isBoth = value === 'both';
    const rounds = back === isBoth ? repeat : roundsNow(isBoth ? repeat / 2 : repeat * 2);
    return { duration_ms, ink: { ...more, repeat: rounds, back: isBoth, way: value === 'back' ? 'back' : 'forward' } };
  },
});

/** A bar that is made longer or shorter: slower, or with a steady speed more rounds. Null for what is no flip. */
export function stretched(cue, by) {
  const { ink, ...props } = parseCueProps(cue.props_json);
  if (ink?.kind !== 'flip' || ink.speed !== 'steady') return null;
  return { props_json: { ...props, ink: { ...ink, repeat: roundsNow((ink.repeat ?? 1) + Math.sign(by)) } } };
}

/** The settings of a flip. */
export function renderFlip(ctx, cue, ink) {
  const { doc, timeline: tl } = ctx;
  const book = tl.data.poses?.get(ink.part);
  const box = mk(doc, 'div', 'tk-tl-choices');
  if (!book) return box;
  const count = countOf(book);
  const set = (key, value) =>
    void tl.change((data) => {
      const own = data.cues.find(({ id }) => id === cue.id);
      if (!own) return null;
      const { ink: was, ...props } = parseCueProps(own.props_json);
      const { duration_ms, ink: next } = FLIPS[key]({ duration_ms: own.duration_ms, ink: was }, value, count);
      return {
        cues: {
          update: [{ id: own.id, expected_rev: own.rev, patch: { duration_ms, props_json: { ...props, ink: next } } }],
        },
      };
    });
  const list = (key, label, options, value) => {
    const el = mk(doc, 'select', 'tk-tl-select');
    el.dataset.k = `tl-flip-${key}`;
    for (const [id, text] of options) {
      const option = mk(doc, 'option', '', text);
      option.value = String(id);
      el.append(option);
    }
    el.value = String(value);
    el.onchange = () => set(key, typeof value === 'number' ? Number(el.value) : el.value);
    const its = mk(doc, 'label', 'tk-tl-label', `${say(label)} `);
    its.append(el);
    return its;
  };
  const numbers = (all, now, words) => [...new Set([...all, now])].sort((a, b) => a - b).map((n) => [n, words(n)]);
  const isSteady = ink.speed === 'steady';
  const pose = cue.duration_ms / count;
  const button = (key, run, more = {}) =>
    barButton(doc, { key: `tl-flip-${key}`, label: say(`${key}Long`), text: say(key), run, ...more });
  box.append(
    list('speed', 'speed', ['fit', 'steady'].map((one) => [one, say(one)]), ink.speed ?? 'fit'), // prettier-ignore
    ...(isSteady
      ? [
          list(
            'pose',
            'pose',
            numbers(POSES, pose, (n) => say('seconds', { seconds: inSeconds(n) })),
            pose,
          ),
        ]
      : []),
    list('rounds', isSteady ? 'rounds' : 'roundsIn', numbers(ROUNDS, ink.repeat, (n) => say('times', { number: n })), ink.repeat), // prettier-ignore
    button('slower', () => set('times', 0.5)),
    button('faster', () => set('times', 2)),
    list('way', 'way', ['forward', 'back', 'both'].map((one) => [one, say(one)]), ink.isBack ? 'both' : ink.way), // prettier-ignore
    button('smooth', () => set('smooth'), { pressed: Boolean(ink.smooth) }),
    button('frames', () => void ctx.openFrames(book.drawing)),
    mk(doc, 'span', 'tk-tl-hint', `${say(isSteady ? 'steadyLong' : 'fitLong')}. ${say('poseIs', { seconds: inSeconds(pose) })}`), // prettier-ignore
  );
  return box;
}
