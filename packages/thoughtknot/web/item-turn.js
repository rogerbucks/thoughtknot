// Turning and flipping items on a canvas (#3455). The angle is kept with the place of an item, in degrees to the right,
// so the same item can stand another way in another note. An item has its place by the box round it as it is turned, so
// everything that lines things up or makes them make way goes by what is seen.

const { abs, cos, round, sin, PI } = Math;
/** Sums of sines leave crumbs, and a quarter turn has to give whole pixels. */
const clean = (n) => round(n * 1000) / 1000;

const turns = new WeakMap();

/** An angle from just over -180 to 180, to a tenth of a degree. */
export function tidyAngle(degrees) {
  // Counted in tenths, because whole numbers leave no crumbs.
  const tenths = round(((degrees % 360) + 360) * 10) % 3600;
  return (tenths > 1800 ? tenths - 3600 : tenths) / 10;
}

/** The angle in a look that came from the store. Anything that can't be read is none. */
export const angleIn = (turn) => (Number.isFinite(turn) ? tidyAngle(turn) : 0);
/** Which ways an item is mirrored: `x` is left to right, and `y` top to bottom. */
export const flipIn = (flip) => (['x', 'y', 'xy'].includes(flip) ? flip : null);

/** A step of so much to the right and down, turned. */
export function turnedStep([x, y], degrees) {
  const by = (degrees * PI) / 180;
  return [clean(x * cos(by) - y * sin(by)), clean(x * sin(by) + y * cos(by))];
}

/** How wide and high the box round something is that is turned. */
export function roundOf(w, h, degrees) {
  const by = (degrees * PI) / 180;
  const [c, s] = [abs(cos(by)), abs(sin(by))];
  return [clean(w * c + h * s), clean(w * s + h * c)];
}

/** Turns the box of an item, or puts it upright. */
export function turnBox(slot, degrees) {
  if (degrees) turns.set(slot, degrees);
  else if (!turns.delete(slot)) return;
  slot.style.rotate = degrees ? `${degrees}deg` : '';
  slot.classList.toggle('is-turned', Boolean(degrees));
}

export const turnOfBox = (slot) => turns.get(slot) ?? 0;

/** The box of a turned item that something is in, or null. Its places on the screen are not those of upright things. */
export const turnedAround = (el) => el?.closest?.('.is-turned') ?? null;

/**
 * Runs something with the item that `el` is in standing upright, for as long as that takes. Nothing of it is seen. What is
 * measured by the box of a turned item, such as the words in it, would be wrong otherwise.
 */
export function upright(el, run) {
  const slot = turnedAround(el);
  const by = slot ? turnOfBox(slot) : 0;
  if (!by) return run();
  // The class stays, because without it the item could open for reading.
  turns.delete(slot);
  slot.style.rotate = '';
  try {
    return run();
  } finally {
    turns.set(slot, by);
    slot.style.rotate = `${by}deg`;
  }
}

/** How large things on a canvas show. A turned item can't say it itself. */
export function zoomAround(slot) {
  const body = slot.parentElement;
  return body.getBoundingClientRect().width / body.offsetWidth || 1;
}

/** Where a place in a turned item is on the screen. `at` is by its middle, in its own pixels. */
export function onScreen(slot, at) {
  const box = slot.getBoundingClientRect();
  const zoom = zoomAround(slot);
  const [x, y] = turnedStep(at, turnOfBox(slot));
  return [(box.left + box.right) / 2 + x * zoom, (box.top + box.bottom) / 2 + y * zoom];
}

/**
 * How far the corner of the box round an item goes when its size or angle changes and one place of it stays. `pin` says
 * which: [0, 0] is the middle, and [-1, -1] the corner across from the one that is dragged.
 */
export function shiftFor(was, now, pin = [0, 0]) {
  const placeOf = ({ w, h, turn }) => {
    const [across, down] = roundOf(w, h, turn);
    const [x, y] = turnedStep([(pin[0] * w) / 2, (pin[1] * h) / 2], turn);
    return [across / 2 + x, down / 2 + y];
  };
  const [a, b] = [placeOf(was), placeOf(now)];
  return [clean(a[0] - b[0]), clean(a[1] - b[1])];
}

/** The other way round. Two of the same are none. */
export function flipped(flip, way) {
  const one = way === 'across' ? 'x' : 'y';
  const has = new Set(flip ?? '');
  if (!has.delete(one)) has.add(one);
  return ['x', 'y'].filter((each) => has.has(each)).join('') || null;
}
