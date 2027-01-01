// The later frames of a flip-book on the page (#3402). Each line of them is put in the same picture as the lines of the
// drawing, where no tool of the pen finds it, and shows only as what an effect draws for it.

import { carrier } from './ink-frames.js';
import { FLIP } from './ink-passes.js';
import { addLineTo, removeLine } from './ink-line.js';

const readPoints = (text) =>
  text
    .trim()
    .split(/\s+/)
    .map((at) => at.split(',').map(Number));

export function boxAround(points) {
  const [xs, ys] = [0, 1].map((n) => points.map((at) => at[n]));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The lines of the first frame in a picture, by their id. A ring on words that wrap is there more than once. */
function firstIn(svg, posed) {
  const all = [...svg.querySelectorAll('polyline')].filter((line) => line.dataset.drawing === posed.drawing);
  return new Map(posed.lines.map((id) => [id, all.find((line) => line.dataset.line === id)]).filter(([, el]) => el));
}

const stretchOf = (svg) => (svg.hasAttribute('viewBox') ? [svg.clientWidth || 1, svg.clientHeight || 1] : [1, 1]);

/** Puts the later frames of a part in a picture. */
function build(svg, posed, first) {
  const now = new Map([...first].map(([id, el]) => [id, readPoints(el.getAttribute('points'))]));
  const to = carrier(posed.stored, now);
  if (!to) return null;
  const stretch = stretchOf(svg);
  const wide = [...first].map(([id, el]) => Number(el.getAttribute('stroke-width')) / posed.widths.get(id));
  const last = [...first.values()].at(-1);
  const later = posed.frames.map(({ lines }) =>
    lines.map((one) => {
      const line = addLineTo(svg, {
        points: one.points.map((at) => to(at).slice(0, 2).join(',')).join(' '),
        ...{ color: one.color, width: one.width * (wide[0] || 1), pen: one.pen, stretch },
      });
      const { attributes = [] } = last;
      for (const { name, value } of attributes) {
        if (!line.hasAttribute(name) && !name.startsWith('data-') && !['class', 'style'].includes(name)) {
          line.setAttribute(name, value);
        }
      }
      line.classList.add('is-tl-undrawn');
      Object.assign(line.dataset, { frameLine: one.id, limb: one.limb });
      return line;
    }),
  );
  return { all: [[...first.values()], ...later], flips: [], joints: posed.joints };
}

export function clearPoses(state) {
  for (const { book } of state.books?.values() ?? []) for (const line of book.all.slice(1).flat()) removeLine(line);
  state.books = null;
}

/**
 * The later frames for the lines that effects are on. `sets` are lines that an effect is on too, with `nth` which effect,
 * `at` which frame, and `base` the lines it is on in the first frame, and `of` says which frame of which `book` a line is in. Only a part
 * that a flip plays has them.
 */
export function posesOf(state, strokes) {
  const none = { sets: [], of: new Map() };
  const flips = state.effects.filter(({ kind, part }) => kind === FLIP && state.posed?.has(part));
  if (flips.length === 0) return (clearPoses(state), none);
  const was = state.books ?? new Map();
  const books = new Map();
  const found = [];
  for (const id of new Set(flips.map(({ part }) => part))) {
    const posed = state.posed.get(id);
    const isIts = (line) => posed.lines.includes(line.dataset.line) && line.dataset.drawing === posed.drawing;
    const pictures = new Set(strokes.flat(2).filter(isIts).map((line) => line.closest('svg'))); // prettier-ignore
    for (const svg of pictures) {
      const first = firstIn(svg, posed);
      const key = JSON.stringify([
        ...[...first].map(([line, el]) => [line, el.getAttribute('points'), el.getAttribute('stroke-width')]),
        stretchOf(svg),
      ]);
      // One picture can have more than one flip-book.
      const at = `${id} ${idOf(svg)}`;
      const old = was.get(at);
      const isSame = old?.key === key && old.posed === posed && [...first.values()].every((el) => old.els.includes(el));
      const book = isSame ? old.book : build(svg, posed, first);
      if (!book) continue;
      book.flips = flips.filter(({ part }) => part === id);
      books.set(at, { key, posed, book, els: [...first.values()] });
      if (isSame) was.delete(at);
      found.push({ svg, book, isIts, posed });
    }
  }
  clearPoses({ books: was });
  state.books = books;

  const of = new Map(found.flatMap(({ book }) => book.all.flatMap((lines, at) => lines.map((line) => [line, { book, at }])))); // prettier-ignore
  const sets = strokes.flatMap((places, nth) =>
    places.flatMap((lines, place) =>
      found.flatMap(({ svg, book, isIts, posed }) => {
        const base = lines.filter((line) => isIts(line) && line.closest('svg') === svg);
        if (base.length === 0) return [];
        const limbs = new Set(base.map((line) => line.dataset.line));
        // An effect on some of the lines is on those same limbs. One on all of them is also on what a later frame adds.
        const isAll = posed.lines.every((id) => limbs.has(id) || !book.all[0].some((el) => el.dataset.line === id));
        const isOn = ({ dataset: { limb } }) => limbs.has(limb) || (isAll && !posed.lines.includes(limb));
        return book.all
          .slice(1)
          .map((all, k) => ({ nth, place, base, at: k + 1, lines: all.filter(isOn) }))
          .filter((one) => one.lines.length > 0);
      }),
    ),
  );
  return { sets, of };
}

const ids = new WeakMap();
let last = 0;
/** Tells pictures apart. */
function idOf(svg) {
  if (!ids.has(svg)) ids.set(svg, (last += 1));
  return ids.get(svg);
}
