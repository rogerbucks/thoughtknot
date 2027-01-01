// Joints in the full view of a drawing (#3402): the dots on the paper, the press that adds or takes one off, and what a drag
// of a limb with joints does. See web/ink-joints.js for the rules.

import { dotsOf, foundIn, isJointed, jointAt, movedAll, newPins, posed, without } from './ink-joints.js';
import { changeFrames, frameLines, limbOf } from './note-ink-frame-lines.js';
import { barButton, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-joints', {
  find: 'Find them',
  findLong: 'Find the joints: sharp corners, and ends that touch another line',
  hint: 'Press a knee or an elbow to bend it there. Press where lines meet to pin them. Press a dot to take it off.',
  bend: 'Bend {number}',
  pin: 'Pin {number}',
  off: 'Take off {name}',
  bendAdded: 'Bend added.',
  pinned: { one: '{count} line is pinned there. The other one carries it.', other: '{count} lines are pinned there.' },
  bendOff: 'Bend taken off.',
  pinOff: 'Pin taken off.',
  found: { one: '{count} joint found.', other: '{count} joints found.' },
  noMore: 'No more joints found. Press on a line to add one.',
  noneFound: 'No joints found. Press on a line to add one.',
  nothing: 'Press on a line, away from its ends, or where two lines meet.',
});

const SVG = 'http://www.w3.org/2000/svg';
const REACH = { mouse: 14, touch: 22 };

const pointsBy = (lines) => new Map(lines.map((line) => [limbOf(line), line.points]));
/** The limbs of the frame on the paper. */
const limbsNow = (f) => pointsBy(f.lines.filter((line) => f.book.at > 0 || f.book.lines.includes(line.id)));
const limbsIn = (f) => Array.from({ length: f.book.count }, (_, at) => pointsBy(frameLines(f, at)));
const dotsNow = (f) => dotsOf(f.book.joints, limbsNow(f));

/** Draws a round dot for each bend and a square one for each pin, while the frames are open. */
export function drawDots(f) {
  if (!f.book?.joints || f.shown) return;
  const size = (f.mode === 'joints' ? 6 : 4) / f.zoom;
  for (const { at, of } of dotsNow(f)) {
    const dot = f.ctx.doc.createElementNS(SVG, 'rect');
    const its = { x: at[0] - size, y: at[1] - size, width: size * 2, height: size * 2, rx: of ? size / 4 : size };
    for (const [name, value] of Object.entries(its)) dot.setAttribute(name, String(value));
    dot.setAttribute('class', `tk-frame-dot${of ? ' is-pin' : ''}`);
    dot.setAttribute('stroke-width', String(2 / f.zoom));
    f.now.append(dot);
  }
}

const saveJoints = (f, joints, message) => changeFrames(f, { do: 'joints', joints, was: f.book.joints }, message);
const takeOff = (f, dot) => saveJoints(f, without(f.book.joints, dot), say(dot.of ? 'pinOff' : 'bendOff'));

/** A press on the paper with the tool for joints. */
export function pressJoint(f, place, pointerType) {
  const reach = (pointerType === 'mouse' ? REACH.mouse : REACH.touch) / f.zoom;
  const farFrom = ({ at }) => Math.hypot(at[0] - place[0], at[1] - place[1]);
  const [dot] = dotsNow(f).toSorted((a, b) => farFrom(a) - farFrom(b));
  if (dot && farFrom(dot) < reach) return takeOff(f, dot);
  const { joints } = f.book;
  const next = jointAt(joints, limbsNow(f), place, reach, limbsIn(f));
  if (next === joints) return void f.ctx.setStatus(say('nothing'));
  const count = newPins(next, joints).length;
  return saveJoints(f, next, count > 0 ? say('pinned', { count }) : say('bendAdded'));
}

async function find(f) {
  const { joints } = f.book;
  const found = foundIn(limbsIn(f), limbsNow(f), joints);
  const bendsOf = ({ bends }) => Object.values(bends).flat().length;
  const count = bendsOf(found) - bendsOf(joints) + newPins(found, joints).length;
  const hasAny = bendsOf(joints) + joints.pins.length > 0;
  if (count === 0) return void f.ctx.setStatus(say(hasAny ? 'noMore' : 'noneFound'));
  return saveJoints(f, found, say('found', { count }));
}

/** The row under the frames while joints are added: Find them, and a button for each joint to take it off. */
export function jointRow(f) {
  const { doc } = f.ctx;
  const row = mk(doc, 'div', 'tk-frame-row');
  row.append(barButton(doc, { key: 'joint-find', label: say('findLong'), text: say('find'), run: () => void find(f) }));
  const count = { bend: 0, pin: 0 };
  for (const dot of dotsNow(f)) {
    const kind = dot.of ? 'pin' : 'bend';
    count[kind] += 1;
    const name = say(kind, { number: count[kind] });
    const key = `joint-${kind}-${count[kind]}`;
    row.append(
      barButton(doc, { key, label: say('off', { name }), text: `${name} ×`, run: () => void takeOff(f, dot) }),
    );
  }
  return [row, mk(doc, 'span', 'tk-frame-hint', say('hint'))];
}

export const hasJoints = (f, line) => Boolean(f.book?.joints) && isJointed(f.book.joints, limbOf(line));

/**
 * What a drag of a limb with joints does, as a function of how far. `at` is where along it the hold is, or `all` for all of
 * it. It gives the lines that changed.
 */
export function poser(f, line, at) {
  const { joints } = f.book;
  const [now, id] = [limbsNow(f), limbOf(line)];
  const frames = limbsIn(f);
  const by = new Map(f.lines.map((one) => [limbOf(one), one]));
  return (far) => {
    const went = at === 'all' ? movedAll(joints, now, id, far) : posed(joints, now, id, at, far, frames);
    return [...went].map(([limb, points]) => ({ ...by.get(limb), points }));
  };
}
