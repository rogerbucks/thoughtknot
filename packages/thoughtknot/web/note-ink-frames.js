// The frames of a flip-book in the full view of a drawing (#3402): a strip with a number for each frame, to add, change, look
// at and delete them. What is on the paper is the frame that is chosen, and every tool there works on that one.

import { POSE_MS } from './ink-frames.js';
import { booksFor, bookNow, changeFrames, frameLines } from './note-ink-frame-lines.js';
import { hasJoints, jointRow } from './note-ink-joints.js';
import { draw } from './note-screen-ink-full-view.js';
import { barButton, keepFocus, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-frames', {
  open: 'Flip-book',
  openLong: 'Flip-book: draw it in several poses',
  frames: 'Frames',
  frame: 'Frame {number} of {all}',
  add: 'Add frame',
  addLong: 'Add a frame after this one, as a copy of it',
  delete: 'Delete frame',
  preview: 'Preview',
  previewLong: 'Play the frames three times',
  joints: 'Joints',
  jointsLong: 'Joints: where a line bends, and where lines hold together',
  near: 'Before and after',
  nearLong: 'Show the frames before and after this one, faint',
  play: 'Play on timeline',
  playLong: 'Put the frames on the timeline',
  close: 'Close frames',
  grip: 'What the arrow keys move',
  all: 'Whole line',
  start: 'Its start',
  end: 'Its end',
  bend: 'Bend {number}',
  hint: 'Drag the end of a line to bend a pose. Drag its middle to move it.',
  made: 'Flip-book made. This is frame 2: change it to the next pose.',
  added: 'Frame {number} added.',
  deleted: 'Frame {number} deleted.',
});

const ROUNDS = 3;
/** What the arrow keys can move of a line: all of it, one of its ends, or a bend, by its place. */
function gripsOf(f) {
  const [line] = f.lines.filter(({ id }) => f.picks.includes(id));
  const bends = line && hasJoints(f, line) ? (f.book.joints.bends[line.limb ?? line.id] ?? []) : [];
  const names = ['all', 'start', 'end'].map((one) => ({ grip: one, key: one, text: say(one) }));
  const more = bends.toSorted((a, b) => a - b).map((grip, i) => ({ grip, key: `bend${i + 1}`, text: say('bend', { number: i + 1 }) })); // prettier-ignore
  return [...names, ...more];
}

/** Shows another frame. */
async function goTo(f, at) {
  stopPreview(f);
  await f.flush();
  if (!f.book) return;
  f.book.at = at;
  f.picks = [];
  f.refresh();
}

/** The row with the frames takes room from the paper. */
function show(f) {
  f.refresh();
  f.keepInView();
}

/** Shows the frames of the drawing, and makes the second one when it has none yet. */
export async function startFrames(f) {
  await f.ready();
  const { picks } = f;
  const all = booksFor(f);
  const book = picks.length > 0 ? all.find((one) => picks.some((id) => one.lines.includes(id))) : all[0];
  Object.assign(f, { mode: 'select', picks: [] });
  if (book) {
    f.book = { part: book.id, at: 0, isNear: true, grip: 'all' };
    return show(f);
  }
  const lines = picks.length > 0 ? picks : f.lines.map(({ id }) => id);
  const { ctx } = f;
  await changeFrames(f, { do: 'start', lines }, say('made'));
  const made = booksFor(f).find((one) => one.lines.some((id) => lines.includes(id)));
  if (!made || ctx.local.ink.full !== f) return null;
  f.book = { part: made.id, at: 1, isNear: true, grip: 'all' };
  return show(f);
}

async function add(f) {
  await f.flush();
  const { at, count, frame } = f.book;
  // The screen shows the new one as soon as it is there.
  f.book.at = at + 1;
  f.picks = [];
  await changeFrames(f, { do: 'add', at, frame: frame?.id }, say('added', { number: at + 2 }));
  if (f.book?.count === count) await goTo(f, at);
}

export async function deleteFrame(f) {
  await f.flush();
  const { at, frame } = f.book;
  f.picks = [];
  await changeFrames(f, { do: 'delete', at, frame: frame?.id, rev: frame?.rev }, say('deleted', { number: at + 1 }));
}

export function stopPreview(f) {
  if (!f.playing) return;
  clearTimeout(f.playing);
  Object.assign(f, { playing: null, shown: null });
  draw(f);
  f.tools();
}

/** Plays the frames on the paper, at the speed that a new effect has. */
async function preview(f) {
  if (f.playing) return stopPreview(f);
  await f.flush();
  if (!f.book) return null;
  const { count } = f.book;
  // Someone who wants less movement gets each pose once, for a second.
  const isCalm = f.ctx.timeline.isCalm();
  const [most, ms] = isCalm ? [count, 1000] : [count * ROUNDS, POSE_MS];
  let n = 0;
  const step = () => {
    if (n === most || !bookNow(f) || f.ctx.local.ink.full !== f) return stopPreview(f);
    f.shown = frameLines(f, n % count);
    n += 1;
    f.playing = setTimeout(step, ms);
    draw(f);
    return null;
  };
  step();
  f.tools();
  return null;
}

async function toTimeline(f) {
  const { ctx } = f;
  await f.flush();
  f.close();
  await ctx.timeline.openPanel(true);
  await ctx.timeline.playFrames();
}

const closeFrames = async (f) => {
  if (f.mode === 'joints') f.mode = 'select';
  await goTo(f, 0);
  f.book = null;
  f.refresh();
};

/** The button in the row under the paper. */
export const framesButton = (f) =>
  barButton(f.ctx.doc, {
    key: 'full-frames',
    label: say('openLong'),
    text: say('open'),
    run: () => void startFrames(f),
  });

/** The row with the frames, above the tools. */
export function drawStrip(f) {
  const { strip, book, ctx } = f;
  const { doc } = ctx;
  strip.hidden = !book;
  if (!book) return void (strip.textContent = '');
  const act = (key, run, more = {}) => {
    const label = more.isShort ? say(key) : say(`${key}Long`);
    return barButton(doc, { key: `frame-${key}`, label, text: say(key), run: () => void run(f), ...more });
  };
  const list = mk(doc, 'div', 'tk-frame-list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', say('frames'));
  for (let at = 0; at < book.count; at += 1) {
    const label = say('frame', { number: at + 1, all: book.count });
    const run = () => void goTo(f, at);
    list.append(barButton(doc, { key: `frame-${at + 1}`, label, text: String(at + 1), pressed: at === book.at, run }));
  }
  const near = () => {
    book.isNear = !book.isNear;
    f.refresh();
  };
  const isOne = f.picks.length === 1 && f.mode === 'select';
  const grips = mk(doc, 'div', '');
  grips.setAttribute('role', 'group');
  grips.setAttribute('aria-label', say('grip'));
  const hold = (grip) => () => {
    book.grip = grip;
    drawStrip(f);
    f.paper.focus({ preventScroll: true });
  };
  const all = gripsOf(f);
  // A bend is of one line, and another one is picked now.
  if (!all.some(({ grip }) => grip === book.grip)) book.grip = 'all';
  const its = all.map(({ grip, key, text }) =>
    barButton(doc, { key: `frame-grip-${key}`, label: text, text, pressed: book.grip === grip, run: hold(grip) }),
  );
  const joints = () => {
    f.mode = f.mode === 'joints' ? 'select' : 'joints';
    f.picks = [];
    draw(f);
    f.tools();
  };
  grips.append(mk(doc, 'span', 'tk-frame-hint', say('grip')), ...its);
  keepFocus(doc, strip, () => {
    strip.textContent = '';
    const row = mk(doc, 'div', 'tk-frame-row');
    row.append(
      list,
      act('add', add, { iconName: 'add' }),
      act('delete', deleteFrame, { iconName: 'bin', isShort: true }),
      act('preview', preview, { iconName: f.playing ? 'pause' : 'play', pressed: Boolean(f.playing) }),
      act('joints', joints, { pressed: f.mode === 'joints' }),
      act('near', near, { pressed: book.isNear }),
      act('play', toTimeline),
      act('close', closeFrames, { isShort: true }),
    );
    strip.append(
      row,
      ...(f.mode === 'joints' ? jointRow(f) : [isOne ? grips : mk(doc, 'span', 'tk-frame-hint', say('hint'))]),
    );
    list.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });
}
