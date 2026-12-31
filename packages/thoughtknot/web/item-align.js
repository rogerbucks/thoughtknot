// Lines up boxes with each other or with a page, and makes the room between them the same (#3337, section 7). A box is
// `{ l, t, r, b }`. What comes back is how far each one moves, in the order in which they were given.

const { max, min } = Math;
const SIDES = Object.freeze({
  left: ['l', 'r', 0],
  centre: ['l', 'r', 0.5],
  right: ['l', 'r', 1],
  top: ['t', 'b', 0],
  middle: ['t', 'b', 0.5],
  bottom: ['t', 'b', 1],
});
const EVEN = Object.freeze({ across: ['l', 'r'], down: ['t', 'b'] });
export const ALIGNS = Object.freeze(Object.keys(SIDES));
export const EVENS = Object.freeze(Object.keys(EVEN));

export const around = (boxes) => ({
  ...{ l: min(...boxes.map((o) => o.l)), t: min(...boxes.map((o) => o.t)) },
  ...{ r: max(...boxes.map((o) => o.r)), b: max(...boxes.map((o) => o.b)) },
});

/** Several boxes line up with the outer edges of them all. One alone lines up with the `page`. */
export function alignBy(boxes, how, page) {
  if (EVEN[how]) {
    const [lo, hi] = EVEN[how];
    const order = boxes.map((box, i) => ({ box, i })).sort((a, b) => a.box[lo] + a.box[hi] - b.box[lo] - b.box[hi]);
    const by = boxes.map(() => [0, 0]);
    if (boxes.length < 3) return by;
    // The first and the last stay, and what is left between them is shared out.
    const [first, last] = [order[0].box, order.at(-1).box];
    const inside = order.slice(1, -1);
    const room = last[lo] - first[hi] - inside.reduce((sum, { box }) => sum + box[hi] - box[lo], 0);
    let at = first[hi] + room / (boxes.length - 1);
    for (const { box, i } of inside) {
      by[i][lo === 'l' ? 0 : 1] = at - box[lo];
      at += box[hi] - box[lo] + room / (boxes.length - 1);
    }
    return by;
  }
  const [lo, hi, part] = SIDES[how];
  const to = boxes.length > 1 ? around(boxes) : page;
  const placeOf = (box) => box[lo] + (box[hi] - box[lo]) * part;
  return boxes.map((box) => (lo === 'l' ? [placeOf(to) - placeOf(box), 0] : [0, placeOf(to) - placeOf(box)]));
}
