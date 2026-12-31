// The frames of a part of a drawing (#3402): a flip-book. Frame 1 is the lines of the drawing itself. Each later frame has a
// row of its own beside the drawing, with where its lines go, how thick they are and with which pen. A `limb` is one line
// through all the frames, by the id that it has in the first one where it is. The rules are in docs/design/ink-effects.md.

import { NONE, readJoints } from './ink-joints.js';
import { placer } from './ink-first.js';
import { sampled } from './ink-moves.js';
import { lastsFor, phaseAt, timeFor } from './ink-passes.js';
import { isPen } from './ink-style.js';

/** What the name of a row with a frame starts with. The rest is the id of the frame. */
export const FRAME = 'frame/';
export const MOST_FRAMES = 60;
export const MOST_FRAME_LINES = 400;
/** How long each pose shows at first. */
export const POSE_MS = 100;
/** Older lines can have a colour by its name, or a short one. */
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,30}|rgba?\([\d\s.,%/]{5,40}\))$/i;
const { floor, hypot, max, min } = Math;

const isText = (id) => typeof id === 'string' && id.length > 0 && id.length <= 200;
const isPath = (path) =>
  Array.isArray(path) &&
  path.length > 1 &&
  path.length <= 20_000 &&
  path.every((at) => Array.isArray(at) && at.length > 1 && at.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6));

/** Whether this can be a line of a frame. */
export const isFrameLine = (one) =>
  isText(one?.id) &&
  isText(one.limb) &&
  isPath(one.points) &&
  Number.isFinite(one.width) &&
  one.width > 0 &&
  one.width <= 200 &&
  COLOR.test(one.color) &&
  (one.pen === null || isPen(one.pen));

/** A frame from its row, or null when it can't be read. */
export function readFrame(row) {
  if (!row?.name?.startsWith(FRAME)) return null;
  try {
    const { lines } = JSON.parse(row.deltas_json);
    if (!Array.isArray(lines) || !lines.every(isFrameLine)) return null;
    return { id: row.name.slice(FRAME.length), row: row.id, rev: row.rev, drawing: row.target_container_id, lines };
  } catch {
    return null;
  }
}

/** The ids of the later frames of a part, in their order. */
export const framesIn = (part) => (Array.isArray(part?.frames) ? part.frames.filter(isText) : []);

/**
 * The parts with frames, each with its drawing, its later `frames`, and `stored` and `widths`: where its own lines are
 * kept and how thick, by their id. `rowOf` gives the line with an id, and `pointsOf` its points. One whose frames can't be read has none.
 */
export function posedParts(parts, frames, { rowOf, pointsOf }) {
  const out = new Map();
  for (const part of parts) {
    if (framesIn(part).length === 0) continue;
    const lines = part.lines.map(rowOf).filter(Boolean);
    if (lines.length === 0) continue;
    const drawing = lines[0].ink_node_id;
    const its = framesIn(part)
      .map((id) => frames.find((one) => one.id === id && one.drawing === drawing))
      .filter(Boolean);
    if (its.length === 0) continue;
    const stored = new Map(lines.map((line) => [line.stroke_id, pointsOf(line)]));
    const widths = new Map(lines.map((line) => [line.stroke_id, line.width]));
    out.set(part.id, {
      id: part.id,
      drawing,
      lines: part.lines,
      frames: its,
      stored,
      widths,
      joints: readJoints(part.joints ?? NONE),
    });
  }
  return out;
}

/**
 * What takes the places that a part is kept at to the ones it has now, for its later frames. `was` and `now` have the
 * points of its own lines by id. Null when it has none in both.
 */
export function carrier(was, now) {
  const ids = [...now.keys()].filter((id) => was.get(id)?.length === now.get(id).length);
  if (ids.length === 0) return null;
  return placer(
    ids.flatMap((id) => was.get(id)),
    ids.flatMap((id) => now.get(id)),
  );
}

/** Whether all of these lines went together. One line that got another shape or place is a pose of its own. */
export function wentTogether(was, now) {
  const to = carrier(was, now);
  if (!to) return false;
  const all = [...now.values()].flat();
  const wide = max(1, ...[0, 1].map((n) => max(...all.map((at) => at[n])) - min(...all.map((at) => at[n]))));
  return [...now].every(([id, points]) => {
    const from = was.get(id);
    return (
      from?.length === points.length &&
      from.every((at, i) => {
        const [x, y] = to(at);
        return hypot(x - points[i][0], y - points[i][1]) <= wide * 0.002;
      })
    );
  });
}

const ENDED = 1e-6;

/**
 * Which frame shows at a time, `by` how much it is on its way to `next`, and what plays it. Before a flip it is the first
 * frame, and after it what it came to. The one that began last counts.
 */
export function poseAt(flips, count, when, isCalm = false) {
  let now = { at: 0, by: 0, next: null };
  let began = -Infinity;
  for (const flip of flips) {
    const ms = timeFor(flip, when);
    if (ms < flip.at || flip.at < began) continue;
    began = flip.at;
    const isBack = flip.way === 'back';
    const { isBack: isBoth = false, repeat = 1 } = flip;
    if (isCalm || ms >= flip.at + lastsFor(flip) - ENDED) {
      now = { at: isBoth !== isBack ? 0 : count - 1, by: 0, next: null };
      continue;
    }
    const phase = phaseAt(flip, when);
    const along = min(count - ENDED, max(0, (isBack ? 1 - phase : phase) * count));
    const at = floor(along);
    // The last one goes on to the first only when that comes after it.
    const isRound = repeat > 1 && !isBoth;
    const next = at < count - 1 ? at + 1 : isRound ? 0 : null;
    now = { at, by: flip.smooth && next !== null ? along - at : 0, next };
  }
  return now;
}

/** A line on its way to where the same limb is in the next frame. */
export function between(from, to, by) {
  const [a, b] = [sampled(from), sampled(to)];
  return a.map(([x, y], i) => [x + (b[i][0] - x) * by, y + (b[i][1] - y) * by]);
}

/** A copy of a frame, to change. Each line stays the same limb. */
export const copyFrame = (lines, newId) => lines.map((line) => ({ ...line, id: newId() }));

/** Where along a line a place is, from 0 to 1. */
export function alongAt(points, [x, y]) {
  let [best, done, all] = [{ far: Infinity, at: 0 }, 0, 0];
  for (let i = 1; i < points.length; i += 1) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const long = hypot(bx - ax, by - ay);
    const part = long ? min(1, max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long ** 2)) : 0;
    const far = hypot(ax + (bx - ax) * part - x, ay + (by - ay) * part - y);
    if (far < best.far) best = { far, at: done + long * part };
    done += long;
    all = done;
  }
  return all ? best.at / all : 0;
}

/** What a hold on a line takes along: its `start`, its `end`, or `all` of it, as in the middle of it or on a closed one. */
export function gripAt(points, at) {
  const long = points.slice(1).reduce((sum, [x, y], i) => sum + hypot(x - points[i][0], y - points[i][1]), 0);
  const [first, last] = [points[0], points.at(-1)];
  if (hypot(first[0] - last[0], first[1] - last[1]) <= long * 0.06) return 'all';
  const along = alongAt(points, at);
  return along < 0.35 ? 'start' : along > 0.65 ? 'end' : 'all';
}

/** Moves one end of a line. The other end stays put, and what is between goes along by how near it is. */
export function pulled(points, grip, [dx, dy]) {
  if (grip === 'all') return points.map(([x, y, ...more]) => [x + dx, y + dy, ...more]);
  const last = points.length - 1;
  return points.map(([x, y, ...more], i) => {
    const by = grip === 'end' ? i / last : 1 - i / last;
    return [x + dx * by, y + dy * by, ...more];
  });
}
