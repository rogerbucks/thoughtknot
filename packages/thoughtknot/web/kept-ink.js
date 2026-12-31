// Pictures drawn on an item or over a whole note: arrows, sketches and big rings (#3382). They only make sense on what
// they were drawn on, so that keeps its shape. It is laid out as wide as it was then, and made smaller where there is
// less room. `kept` says how, and is stored with the drawing: `as` is 'card' for an item among others and 'page' for the
// open note, `w` is how wide that was, and `layout` is the layout that a page had. When `free` is set it can change shape.

const SVG = 'http://www.w3.org/2000/svg';
const { min, max, hypot } = Math;
/** Words smaller than this, in pixels, can't be read. What would make them smaller scrolls sideways instead. */
const READABLE = 12;
const WORDS = '.tk-md';
/** How far a stroke has to go over an item to be on it, in pixels. A slip over an edge is not. */
const SLIP = 20;

/** What is stored with a drawing about the shape of what it is on, or null for one from before that was kept. */
export function keptOf(node) {
  const raw = node?.properties_json;
  try {
    const { kept } = (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
    return ['card', 'page'].includes(kept?.as) && kept.w > 0 ? kept : null;
  } catch {
    return null;
  }
}

const around = (points) => {
  const [xs, ys] = [0, 1].map((n) => points.map((at) => at[n]));
  const [least, most] = [min, max].map((fn) => (all) => all.reduce((a, b) => fn(a, b)));
  return { left: least(xs), right: most(xs), top: least(ys), bottom: most(ys) };
};

/** How much of a stroke is inside a box, in pixels. */
function lengthIn(points, { left, right, top, bottom }) {
  let long = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
    if (x > left && x < right && y > top && y < bottom) long += hypot(bx - ax, by - ay);
  }
  return long;
}

/** The items that a line goes over or round, and for how long it is on each. */
function under(points, items) {
  const size = around(points);
  const isRound = ({ left, right, top, bottom }) => {
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    return x > size.left && x < size.right && y > size.top && y < size.bottom;
  };
  return items
    .map((item) => ({ item, long: lengthIn(points, item.at), isRound: isRound(item.at) }))
    .filter(({ long, isRound: is }) => is || long >= SLIP);
}

/** The items that a drawing of one or more lines is on. */
export const onItems = (lines, items) => {
  const on = new Set(lines.flatMap((points) => under(points, items).map(({ item }) => item)));
  return items.filter((item) => on.has(item));
};

/**
 * The one item that a picture is on, or null when it is on the whole note: over two items or more, or on none. `items`
 * have their box in `at`, and what is inside another one comes after it.
 */
export function pictureItem(points, items) {
  const size = around(points);
  const isIn = ({ left, right, top, bottom }) =>
    size.left >= left && size.right <= right && size.top >= top && size.bottom <= bottom;
  const inside = items.filter(({ at }) => isIn(at)).at(-1);
  if (inside) return inside;
  const on = under(points, items);
  // A short one can be on an edge, with less than that on any item.
  if (on.length === 0 && max(size.right - size.left, size.bottom - size.top) < SLIP * 2) return mostlyOn(points, items);
  const outer = on.filter(({ item }) => !on.some((other) => other.item !== item && other.item.el?.contains(item.el)));
  if (outer.length !== 1) return null;
  // One that comes from outside it, such as from the words of the note, goes over the whole note.
  const [{ item, long, isRound: isIt }] = outer;
  return isIt || long * 2 >= lengthOf(points) ? item : null;
}

const lengthOf = (points) => lengthIn(points, { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity });

/** The item that most of a stroke is on, for where nothing can be drawn on the whole. */
export function mostlyOn(points, items) {
  const all = items.map((item) => ({ item, long: lengthIn(points, item.at) }));
  // What is inside another one is as long there, and comes after it.
  return all.reduce((best, one) => (one.long > 0 && one.long >= (best?.long ?? 0) ? one : best), null)?.item ?? null;
}

/** Whether a stroke is close to the lines before it, all of them in the same measure. */
export function isBeside(points, box, gap) {
  const at = around(points);
  return (
    at.left < box.right + gap && at.right > box.left - gap && at.top < box.bottom + gap && at.bottom > box.top - gap
  );
}

/** The box round the points of a stroke, and of what was there before it. */
export function boxRound(points, box = null) {
  const at = around(points);
  if (!box) return at;
  return {
    left: min(at.left, box.left),
    right: max(at.right, box.right),
    top: min(at.top, box.top),
    bottom: max(at.bottom, box.bottom),
  };
}

/** What `el` has room in, in its own pixels. */
const roomOf = (el) => {
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
};

/** How small something can be made with its words still readable. */
function leastOf(el) {
  const words = el.querySelector?.(WORDS) ?? el;
  const size = parseFloat(el.ownerDocument.defaultView.getComputedStyle(words).fontSize) || READABLE;
  return min(1, READABLE / size);
}

const held = new WeakMap();
let watcher = null;

const pointsOf = (points, by, left, top) =>
  points.map(([x, y]) => `${(x * by.width - left).toFixed(1)},${(y * by.height - top).toFixed(1)}`).join(' ');

/** The lines of all drawings on `el`, in its own pixels. */
function picture(el, drawings, { left, top, size: now }) {
  const doc = el.ownerDocument;
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'tk-kept-ink');
  svg.setAttribute('aria-hidden', 'true');
  for (const { id, isFree, lines } of drawings) {
    for (const { id: part, points, color, width, size } of lines) {
      const line = doc.createElementNS(SVG, 'polyline');
      line.setAttribute('points', pointsOf(points, isFree ? now : size, left, top));
      line.setAttribute('stroke', color);
      line.setAttribute('stroke-width', String(width));
      Object.assign(line.dataset, { drawing: id, line: part });
      svg.append(line);
    }
  }
  return svg;
}

/** What is wider than its room scrolls, which cuts off what is below it. So it is as high as its lowest line. */
function showWhole({ el, w, room, least, drawings }) {
  const slot = el.parentElement;
  const isWide = room / w < least;
  slot.classList.toggle('is-wide', isWide);
  if (!isWide) return;
  const lows = drawings.flatMap(({ isFree, lines }) =>
    lines.map(({ points, size, width }) => around(points).bottom * (isFree ? el.offsetHeight : size.height) + width),
  );
  const style = el.ownerDocument.defaultView.getComputedStyle(slot);
  const more = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  slot.style.setProperty?.('--tk-ink-foot', `${Math.ceil(max(0, ...lows) * least + more)}px`);
}

/**
 * Draws what is held for these. Everything is measured before anything is changed, and changed before it is measured
 * again, so that the page is laid out twice and not twice for each item.
 */
function draw(all) {
  // One that is not on the screen any more, or that has the room it had, is left as it is.
  const seen = all
    .filter(({ el }) => el.parentElement)
    .map((one) => ({ one, room: one.w && roomOf(one.el.parentElement), least: one.w && leastOf(one.el) }));
  const moved = seen.filter(({ one, room }) => one.w && room !== one.room);
  for (const { one, room, least } of moved) {
    const { el, w } = one;
    Object.assign(one, { room, least });
    const fits = min(1, room / w);
    el.style.width = `${w}px`;
    el.style.zoom = String(max(least, fits));
  }
  for (const { one } of moved) showWhole(one);
  const measured = seen.map(({ one }) => {
    const { el } = one;
    return { one, left: el.clientLeft, top: el.clientTop, size: { width: el.offsetWidth, height: el.offsetHeight } };
  });
  for (const { one, ...at } of measured) {
    const key = JSON.stringify(one.drawings.some(({ isFree }) => isFree) ? at : [at.left, at.top]);
    if (key === one.key) continue;
    const next = picture(one.el, one.drawings, at);
    one.svg?.remove();
    one.el.append(next);
    Object.assign(one, { key, svg: next });
  }
}

/**
 * Draws pictures on items and on a note, in place, and again when those get another size. Each of `all` has its `el`,
 * its `drawings`, and `w`: the width it keeps, or null when it can change shape.
 */
export function drawKeptInk(all) {
  const its = all.filter(({ el }) => el.parentElement);
  if (its.length === 0) return;
  watcher ??=
    globalThis.ResizeObserver &&
    new ResizeObserver((seen) => draw(seen.map(({ target }) => held.get(target)).filter(Boolean)));
  for (const one of its) {
    const slot = one.el.parentElement;
    one.el.classList.add('has-kept-ink');
    if (one.w) slot.classList.add('holds-shape');
  }
  draw(its);
  for (const one of its) {
    // What it is in says how much room there is, and the item itself how high it is.
    const watched = one.w ? one.el.parentElement : one.el;
    held.set(watched, one);
    watcher?.observe(watched);
  }
}

/** Takes away what the last note left on the element that every note is drawn in. */
export function letGo(slot) {
  slot.classList?.remove('holds-shape', 'is-wide');
  slot.style?.removeProperty?.('--tk-ink-foot');
  held.delete(slot);
}
