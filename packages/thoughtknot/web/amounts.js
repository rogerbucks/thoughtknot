// Where numbers stand in a picture (#3654): the marks along a scale, blocks as big as their amounts, and points on a
// hill. All of it is in parts of the picture, from 0 to 100, so nothing has to be measured. It knows nothing of the screen.

const { abs, ceil, cos, floor, log10, max, min, PI, round } = Math;

/** Round marks from the lowest to the highest, with zero always there. Decimals are kept short. */
export function scaleOf(values, { least = 0, most = 0 } = {}) {
  const low = values.reduce((a, b) => min(a, b), least);
  const high = values.reduce((a, b) => max(a, b), most);
  const range = high - low || 1;
  const ten = 10 ** floor(log10(range / 4));
  const step = [1, 2, 5, 10].map((n) => n * ten).find((n) => range / n <= 5);
  const [first, last] = [floor(low / step), ceil((high || step) / step)];
  // A sum of steps would gather small errors, such as 0.30000000000000004.
  const digits = max(0, -floor(log10(step)));
  const marks = Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toFixed(min(20, digits))),
  );
  const [from, to] = [marks[0], marks.at(-1)];
  return { marks, at: (value) => ((value - from) / (to - from)) * 100 };
}

/** The items of one row of blocks, and the worst shape among them. */
const worstOf = (sizes, sum, side) => {
  const deep = sum / side;
  return max(...sizes.map((size) => max(size / deep / deep, (deep * deep) / size)));
};

/**
 * Blocks that fill a picture `aspect` times as wide as it is high, each as big as its size. `sizes` go from the largest
 * down and are all more than zero. Each block is `{ x, y, wide, high }` in parts of the picture.
 */
export function blocksOf(sizes, aspect = 1) {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const blocks = [];
  let [x, y, wide, high] = [0, 0, aspect, 1];
  const scaled = sizes.map((size) => (size / total) * aspect);
  for (let i = 0; i < scaled.length;) {
    const side = min(wide, high);
    const row = [scaled[i]];
    let sum = scaled[i];
    let worst = worstOf(row, sum, side);
    while (i + row.length < scaled.length) {
      const next = scaled[i + row.length];
      const shape = worstOf([...row, next], sum + next, side);
      if (shape > worst) break;
      row.push(next);
      sum += next;
      worst = shape;
    }
    const deep = sum / side;
    let along = 0;
    const isUpright = wide >= high;
    for (const size of row) {
      const long = size / deep;
      blocks.push(
        isUpright ? { x, y: y + along, wide: deep, high: long } : { x: x + along, y, wide: long, high: deep },
      );
      along += long;
    }
    if (isUpright) [x, wide] = [x + deep, max(0, wide - deep)];
    else [y, high] = [y + deep, max(0, high - deep)];
    i += row.length;
  }
  const part = (n, of) => (n / of) * 100;
  return blocks.map((b) => ({
    x: part(b.x, aspect),
    y: part(b.y, 1),
    wide: part(b.wide, aspect),
    high: part(b.high, 1),
  }));
}

/** How high a hill is so far along it. */
export const hillAt = (value) => 50 - 50 * cos((value / 50) * PI);

/** So far apart points on a hill stand at least, and so many stand on each other. */
const APART = 9;
export const MOST_ON = 3;

/** Points that would cover each other, on one place. `values` go from low to high. Each place is `{ at, nths }`. */
export function placesOn(values) {
  const places = [];
  for (const [nth, value] of values.entries()) {
    const at = min(100, max(0, value));
    const last = places.at(-1);
    if (last && at - last.at < APART) last.nths.push(nth);
    else places.push({ at, nths: [nth] });
  }
  return places;
}

/** The same for points that go two ways: those that are nearly on the same place are one. */
export function placesIn(points, { across = 3, up = 5 } = {}) {
  const places = [];
  for (const [nth, [x, y]] of points.entries()) {
    const near = places.find((one) => abs(one.x - x) < across && abs(one.y - y) < up);
    if (near) near.nths.push(nth);
    else places.push({ x, y, nths: [nth] });
  }
  return places;
}

/** What a place along the hill stands for: round steps of five. */
export const stepAt = (part) => min(100, max(0, round((part * 100) / 5) * 5));

/** More ends than these on one side of a flow are too thin to tell apart. */
export const MOST_ENDS = 12;
/** In lines of two words high: how high the bands of a flow are together, and the space between two ends. */
export const FLOW = Object.freeze({ bands: 5, gap: 1 });

/**
 * Where the bands of a flow are, in parts of the picture. `bands` are `{ from, to, size }`. A space as high as a name is
 * between two ends, so names never cover each other, however thin the bands are. `rows` is how high the picture is.
 */
export function flowPlaces(bands) {
  const all = bands.reduce((sum, { size }) => sum + size, 0) || 1;
  const count = (key) => max(...bands.map((band) => band[key])) + 1;
  const counts = { from: count('from'), to: count('to') };
  const rows = FLOW.bands + max(counts.from, counts.to) * FLOW.gap;
  const gap = (FLOW.gap / rows) * 100;
  const high = (size) => (size / all) * (FLOW.bands / rows) * 100;
  const side = (key) => {
    const sizes = Array.from({ length: counts[key] }, (_, i) =>
      bands.filter((band) => band[key] === i).reduce((sum, { size }) => sum + size, 0),
    );
    // The side with fewer ends stands in the middle.
    let at = (100 - high(all) - (sizes.length - 1) * gap) / 2;
    return sizes.map((size) => {
      const place = { at, high: high(size) };
      at += place.high + gap;
      return place;
    });
  };
  const [left, right] = [side('from'), side('to')];
  const next = { from: left.map(({ at }) => at), to: right.map(({ at }) => at) };
  const drawn = bands.map(({ from, to, size }) => {
    const band = { a: next.from[from], b: next.to[to], high: high(size) };
    next.from[from] += band.high;
    next.to[to] += band.high;
    return band;
  });
  return { rows, left, right, bands: drawn };
}

const isId = (x) => typeof x === 'string' && x !== '';
export const MOST_COMPARED = 4;
/**
 * What a note keeps for these layouts: the fields they go by, and which items stand side by side. In a chart of a data table,
 * `by` is what each bar stands for, and `how` is how its number is worked out. `style`, `source` and `target` are for a flow.
 */
export const readMeasures = (raw) => ({
  ...Object.fromEntries(
    ['across', 'up', 'size', 'hill', 'by', 'how', 'style', 'source', 'target'].map((key) => [
      key,
      isId(raw?.[key]) ? raw[key] : null,
    ]),
  ),
  ...(isId(raw?.stackBy) && { stackBy: raw.stackBy }),
  ...(isId(raw?.wfBy) && { wfBy: raw.wfBy }),
  items: Array.isArray(raw?.items) ? raw.items.filter(isId).slice(0, MOST_COMPARED) : null,
});
