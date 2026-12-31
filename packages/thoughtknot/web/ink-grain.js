// The grain of chalk, pencil and crayon (#3337): a small tile of the colour with gaps in it, that repeats along a line.
// It is worked out here, so nothing is downloaded, and it is the same each time.

const SVG_NS = 'http://www.w3.org/2000/svg';
const TILE = 256;
/** How wide the tile is on the screen. Half its size keeps it sharp on a fine screen. */
const SHOWN = TILE / 2;

const { floor, max, min } = Math;

/** The same number from 0 to 1 for the same place. */
function chance(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const ease = (t) => t * t * (3 - 2 * t);
const rise = (value, from, to) => ease(max(0, min(1, (value - from) / (to - from))));

/** Soft lumps, `across` by `down` of them in a tile. They join up at its edges, so no seam shows. */
function lumps(x, y, across, down, seed) {
  const [u, v] = [(x / TILE) * across, (y / TILE) * down];
  const [i, j] = [floor(u), floor(v)];
  const [a, b] = [ease(u - i), ease(v - j)];
  const at = (p, q) => chance(p % across, q % down, seed);
  const top = at(i, j) * (1 - a) + at(i + 1, j) * a;
  const foot = at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a;
  return top * (1 - b) + foot * b;
}

/** How much of the colour stays at a place in the tile, from 0 to 1. */
export const GRAINS = Object.freeze({
  chalk: (x, y) =>
    rise(lumps(x, y, 128, 128, 1) * 0.6 + lumps(x, y, 40, 40, 2) * 0.4, 0.3, 0.56) *
    (0.72 + 0.28 * lumps(x, y, 14, 14, 3)),
  pencil: (x, y) => {
    const along = lumps((x + y) % TILE, (y - x + TILE) % TILE, 128, 32, 4);
    return 0.25 + 0.7 * rise(along * 0.6 + lumps(x, y, 128, 128, 5) * 0.4, 0.25, 0.7);
  },
  crayon: (x, y) => 0.18 + 0.82 * rise(lumps(x, y, 64, 64, 6) * 0.65 + lumps(x, y, 20, 20, 7) * 0.35, 0.34, 0.46),
});

const tiles = new Map();

/** The gaps as a picture, or null where none can be made. It is white, and what it covers gives it its colour. */
function tileOf(doc, grain) {
  if (tiles.has(grain)) return tiles.get(grain);
  const canvas = Object.assign(doc.createElement('canvas'), { width: TILE, height: TILE });
  const pen = canvas.getContext?.('2d');
  if (!pen) return null;
  pen.fillStyle = 'white';
  pen.fillRect(0, 0, TILE, TILE);
  const all = pen.getImageData(0, 0, TILE, TILE);
  for (let i = 0; i < TILE * TILE; i += 1) all.data[i * 4 + 3] *= GRAINS[grain](i % TILE, floor(i / TILE));
  pen.putImageData(all, 0, 0);
  tiles.set(grain, canvas.toDataURL('image/png'));
  return tiles.get(grain);
}

let last = 0;

/**
 * What to draw a line of this colour with, inside `svg`: the address of a pattern in it, or the plain colour. The colour
 * can be the name of one of the theme, and then it changes with that. Each picture has patterns of its own, because one
 * that belongs to a hidden picture draws nothing.
 */
export function grainPaint(svg, { grain, color, doc = svg.ownerDocument }) {
  if (!Object.hasOwn(GRAINS, grain ?? '')) return color;
  const key = `${grain} ${color}`;
  const had = [...svg.children].find((one) => one.dataset?.grain === key);
  if (had) return `url(#${had.id})`;
  const url = tileOf(doc, grain);
  if (!url) return color;
  const make = (name, attributes) => {
    const el = doc.createElementNS(SVG_NS, name);
    for (const [one, value] of Object.entries(attributes)) el.setAttribute(one, String(value));
    return el;
  };
  last += 1;
  const id = `tk-grain-${last}`;
  const size = { width: SHOWN, height: SHOWN };
  const pattern = make('pattern', { id, patternUnits: 'userSpaceOnUse', ...size });
  const gaps = make('mask', { id: `${id}-gaps` });
  gaps.appendChild(make('image', { href: url, ...size }));
  pattern.append(gaps, make('rect', { ...size, fill: color, mask: `url(#${id}-gaps)` }));
  Object.assign(pattern, { id }).dataset.grain = key;
  svg.prepend(pattern);
  return `url(#${id})`;
}
