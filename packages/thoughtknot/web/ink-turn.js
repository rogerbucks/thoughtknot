// Turning and flipping drawings (#3455). The lines themselves turn, because a drawing belongs on what it was drawn over.
// How far a drawing is turned is kept with it as `turn`, in degrees to the right, so that it can be put upright again.

import { boxOf, turned } from './drawn-lines.js';

/** How near a quarter turn has to be for the pull, and one step with Shift, in degrees. */
const NEAR = 4;
export const STEP = 15;
const { abs, atan2, round, PI } = Math;

/** An angle from just over -180 to 180, to a tenth of a degree. */
export function tidyAngle(degrees) {
  const by = round(((degrees % 360) + 360) * 10) / 10;
  const angle = by % 360;
  return angle > 180 ? round((angle - 360) * 10) / 10 : angle;
}

/** How far the drawing in this row is turned. Anything that can't be read is not. */
export function turnOf(node) {
  const raw = node?.properties_json;
  try {
    const { turn } = (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
    return Number.isFinite(turn) ? tidyAngle(turn) : 0;
  } catch {
    return 0;
  }
}

/** Turns lines as one. `was` gives the angle that the drawing of a line has now, or nothing for a part of a drawing. */
export function turnLines(lines, by, was, around) {
  return turned(lines, by, around).map((line) => {
    const from = line.turn ?? was(line);
    return from === undefined ? line : { ...line, turn: tidyAngle(from + by) };
  });
}

/** Mirrors lines as one: left to right, or top to bottom. What leaned to one side leans to the other one after that. */
export function flipLines(lines, way, was) {
  const { left, top, right, bottom } = boxOf(lines);
  const to = way === 'across' ? ([x, y]) => [left + right - x, y] : ([x, y]) => [x, top + bottom - y];
  return lines.map((line) => {
    const from = was(line);
    return { ...line, points: line.points.map(to), ...(from === undefined ? {} : { turn: tidyAngle(-from) }) };
  });
}

/**
 * How far a drag of the handle turns what stood at `start`. It is pulled to the quarter turns. With Shift it goes in
 * steps, and with Ctrl or Command it goes just where the pointer is.
 */
export function turnBy(start, [mx, my], [ax, ay], [bx, by], { shiftKey, ctrlKey, metaKey }) {
  const to = start + ((atan2(by - my, bx - mx) - atan2(ay - my, ax - mx)) * 180) / PI;
  if (shiftKey) return tidyAngle(round(to / STEP) * STEP - start);
  const quarter = round(to / 90) * 90;
  return tidyAngle((!ctrlKey && !metaKey && abs(to - quarter) <= NEAR ? quarter : to) - start);
}
