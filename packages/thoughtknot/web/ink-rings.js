// A shape with holes (#3495) is one line, so that it moves, turns, changes size and is kept as any other. From where its
// outline starts and ends it goes straight to each hole, round it, and straight back. Each place where it leaves for a hole
// or comes back is there twice, one after the other. Only a line whose pen says so is read like this.

export const HOLED = 'holes';

const isSame = (a, b) => a[0] === b[0] && a[1] === b[1];

/** One line from rings that each end where they start. The first one is the outline. */
export function holed([outline, ...holes]) {
  if (holes.length === 0) return outline;
  const [start] = outline;
  return [...outline, ...holes.flatMap((hole) => [start, ...hole, hole[0], start])];
}

/**
 * The rings of a line: its outline, and then its holes. Of any other line, that is the line itself. It is also that when
 * the rings can't be found any more, as while it changes into another shape.
 */
export function ringsOf(points, pen) {
  if (pen?.inside !== HOLED) return [points];
  const rings = [];
  let from = 0;
  while (from < points.length) {
    let hasLeft = false;
    let end = from;
    for (; end < points.length; end += 1) {
      if (!isSame(points[end], points[from])) hasLeft = true;
      else if (hasLeft && (end + 1 === points.length || isSame(points[end + 1], points[from]))) break;
    }
    if (end === points.length) return [points];
    rings.push(points.slice(from, end + 1));
    // After a hole comes the way back to the start, which is there twice when there is one more hole.
    from = end + (rings.length > 1 ? 4 : 2);
  }
  return rings;
}

/**
 * Takes the ways between the rings out of pieces of a line, `[from, to, ...]` by its length from 0 to 1. Gives a function
 * that makes one or more of each piece, or nothing when it is a line without rings.
 */
export function withoutJumps(points) {
  const rings = ringsOf(points, { inside: HOLED });
  if (rings.length === 1) return null;
  const far = [0];
  for (let i = 1; i < points.length; i += 1) {
    far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  let at = 0;
  const spans = rings.map((ring, i) => {
    const from = at;
    at += ring.length + (i > 0 ? 3 : 1);
    return [from, from + ring.length - 1].map((n) => far[n] / far.at(-1));
  });
  return ([from, to, ...more]) =>
    spans.flatMap(([a, b]) =>
      Math.min(to, b) > Math.max(from, a) ? [[Math.max(from, a), Math.min(to, b), ...more]] : [],
    );
}
