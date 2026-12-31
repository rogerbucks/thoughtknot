// The ways to tidy up a canvas (#3430): where boxes of any size go, so that none is on another one and the lines between
// linked ones cross as little as possible. A box is `{ l, t, r, b }`, and a link is `[above, under]`, by their numbers.
// Each way starts at the origin, and gives the top left corner of each box.

const { ceil, max, min, sqrt } = Math;
const wide = ({ l, r }) => r - l;
const high = ({ t, b }) => b - t;
const sum = (list) => list.reduce((a, b) => a + b, 0);
/** More looks than this hardly ever find an order with fewer crossings. */
const LOOKS = 12;

/** In rows, with a column as wide as the widest in it. */
function inGrid(boxes, gap, columns = min(6, ceil(sqrt(boxes.length * 1.5)))) {
  const widths = Array.from({ length: columns }, (_, c) =>
    max(0, ...boxes.filter((_box, i) => i % columns === c).map(wide)),
  );
  const at = [];
  let top = 0;
  for (let i = 0; i < boxes.length; i += columns) {
    const row = boxes.slice(i, i + columns);
    row.forEach((_box, c) => at.push([sum(widths.slice(0, c)) + c * gap, top]));
    top += max(...row.map(high)) + gap;
  }
  return at;
}

/** The boxes that are linked to each other, also by way of others, each list in the order that they came in. */
function linkedParts(count, links) {
  const part = Array.from({ length: count }, (_, i) => i);
  const find = (i) => (part[i] === i ? i : (part[i] = find(part[i])));
  for (const [a, b] of links) part[max(find(a), find(b))] = min(find(a), find(b));
  return [...Map.groupBy(part.keys(), find).values()];
}

/** How far down each box is: one below the lowest that it is under. A link that goes round counts for nothing. */
function levelsOf(ids, links) {
  const under = Map.groupBy(links, ([a]) => a);
  const level = new Map(ids.map((id) => [id, 0]));
  const [open, done, order] = [new Set(), new Set(), []];
  const kept = [];
  const visit = (start) => {
    const stack = [[start, 0]];
    open.add(start);
    while (stack.length > 0) {
      const top = stack.at(-1);
      const next = (under.get(top[0]) ?? [])[top[1]++];
      if (!next) {
        stack.pop();
        open.delete(top[0]);
        done.add(top[0]);
        order.push(top[0]);
      } else if (!open.has(next[1])) {
        kept.push(next);
        if (!done.has(next[1])) {
          open.add(next[1]);
          stack.push([next[1], 0]);
        }
      }
    }
  };
  const isUnder = new Set(links.map(([, b]) => b));
  for (const id of [...ids.filter((one) => !isUnder.has(one)), ...ids]) if (!done.has(id)) visit(id);
  const out = Map.groupBy(kept, ([a]) => a);
  for (const id of order.reverse())
    for (const [, b] of out.get(id) ?? []) level.set(b, max(level.get(b), level.get(id) + 1));
  return { level, kept };
}

/** How many lines between two rows cross. */
export function crossings(upper, lower, links) {
  const [above, below] = [upper, lower].map((row) => new Map(row.map((id, i) => [id, i])));
  const lines = links.flatMap(([a, b]) => (above.has(a) && below.has(b) ? [[above.get(a), below.get(b)]] : []));
  let count = 0;
  for (const [i, [a, b]] of lines.entries())
    for (const [c, d] of lines.slice(i + 1)) if ((a - c) * (b - d) < 0) count += 1;
  return count;
}

/** Puts each row in the order that crosses the fewest lines: each box near the middle of what it is linked to. */
function untangle(rows, links) {
  const count = (all) => sum(all.slice(1).map((row, i) => crossings(all[i], row, links)));
  let best = rows;
  let least = count(rows);
  let now = rows;
  for (let look = 0; look < LOOKS && least > 0; look += 1) {
    const isDown = look % 2 === 0;
    now = [...now];
    const order = now.map((_, i) => (isDown ? i : now.length - 1 - i)).slice(1);
    for (const i of order) {
      const beside = new Map(now[isDown ? i - 1 : i + 1].map((id, n) => [id, n]));
      const middle = (id, n) => {
        const to = links.flatMap(([a, b]) => (a === id && beside.has(b) ? [b] : b === id && beside.has(a) ? [a] : []));
        return to.length > 0 ? sum(to.map((one) => beside.get(one))) / to.length : n;
      };
      now[i] = now[i]
        .map((id, n) => ({ id, n, at: middle(id, n) }))
        .sort((a, b) => a.at - b.at || a.n - b.n)
        .map(({ id }) => id);
    }
    const found = count(now);
    if (found < least) [best, least] = [now, found];
  }
  return best;
}

/** Linked boxes from the top down, each row in the middle. Gives their corners by number, and how large it all is. */
function fromTheTop(ids, boxes, links, gap) {
  const { level, kept } = levelsOf(ids, links);
  const byLevel = Map.groupBy(ids, (id) => level.get(id));
  const rows = untangle(
    [...byLevel.keys()].sort((a, b) => a - b).map((n) => byLevel.get(n)),
    kept,
  );
  const widths = rows.map((row) => sum(row.map((id) => wide(boxes[id]))) + gap * (row.length - 1));
  const width = max(...widths);
  const at = new Map();
  let top = 0;
  rows.forEach((row, n) => {
    let left = (width - widths[n]) / 2;
    for (const id of row) {
      at.set(id, [left, top]);
      left += wide(boxes[id]) + gap;
    }
    // The lines between two rows need some room.
    top += max(...row.map((id) => high(boxes[id]))) + gap * 2;
  });
  return { at, width, height: top - gap * 2 };
}

/** The one with the most links in the middle of a square, and what is linked to it round that. */
function roundTheMost(ids, boxes, links, gap) {
  const near = new Map(ids.map((id) => [id, new Set()]));
  for (const [a, b] of links) if (near.has(a)) (near.get(a).add(b), near.get(b).add(a));
  const most = ids.reduce((best, id) => (near.get(id).size > near.get(best).size ? id : best));
  const order = [most];
  for (const id of order) for (const one of near.get(id)) if (!order.includes(one)) order.push(one);
  const columns = ceil(sqrt(ids.length));
  const spots = ids.map((_, i) => i);
  const [midX, midY] = [(columns - 1) / 2, (ceil(ids.length / columns) - 1) / 2];
  const far = (i) => Math.hypot((i % columns) - midX, Math.floor(i / columns) - midY);
  spots.sort((a, b) => far(a) - far(b) || a - b);
  const inSpot = [];
  order.forEach((id, n) => (inSpot[spots[n]] = id));
  const corners = inGrid(
    inSpot.map((id) => boxes[id]),
    gap,
    columns,
  );
  const at = new Map(inSpot.map((id, i) => [id, corners[i]]));
  const far2 = (n, size) => max(...inSpot.map((id, i) => corners[i][n] + size(boxes[id])));
  return { at, width: far2(0, wide), height: far2(1, high) };
}

/** Parts beside each other, in rows about as wide as all of it is high, and what has no links in a grid below. */
function inParts(boxes, links, gap, draw) {
  const parts = linkedParts(boxes.length, links);
  const drawn = parts.filter((ids) => ids.length > 1).map((ids) => draw(ids, boxes, links, gap));
  const loose = parts.filter((ids) => ids.length === 1).flat();
  const at = [];
  const room = max(0, ...drawn.map(({ width }) => width), sqrt(sum(drawn.map((o) => o.width * o.height))) * 1.4);
  let [left, top, low] = [0, 0, 0];
  for (const part of drawn) {
    if (left > 0 && left + part.width > room) [left, top] = [0, low + gap * 2];
    for (const [id, [x, y]] of part.at) at[id] = [left + x, top + y];
    left += part.width + gap * 2;
    low = max(low, top + part.height);
  }
  const start = drawn.length > 0 ? low + gap * 2 : 0;
  const own = inGrid(
    loose.map((id) => boxes[id]),
    gap,
  );
  loose.forEach((id, i) => (at[id] = [own[i][0], start + own[i][1]]));
  return at;
}

/** Keeps about where the boxes are: those beside each other get level, with the same room between them. */
function linedUp(boxes, _links, gap) {
  const rest = boxes.map((box, i) => ({ box, i })).sort((a, b) => a.box.t - b.box.t || a.box.l - b.box.l);
  const start = min(...boxes.map(({ l }) => l));
  const at = [];
  let top = 0;
  while (rest.length > 0) {
    const [{ box: first }] = rest;
    const middle = (first.t + first.b) / 2;
    const end = rest.findIndex(({ box }) => box.t >= middle);
    const row = rest.splice(0, end < 0 ? rest.length : max(1, end)).sort((a, b) => a.box.l - b.box.l);
    let left = max(0, row[0].box.l - start);
    for (const { box, i } of row) {
      at[i] = [left, top];
      left += wide(box) + gap;
    }
    top += max(...row.map(({ box }) => high(box))) + gap;
  }
  return at;
}

const WAYS = Object.freeze({
  hierarchy: (boxes, links, gap) => inParts(boxes, links, gap, fromTheTop),
  cluster: (boxes, links, gap) => inParts(boxes, links, gap, roundTheMost),
  tidy_grid: (boxes, _links, gap) => inGrid(boxes, gap),
  align_distribute: linedUp,
});

/** Where boxes go, starting at the top left corner of what they take up now. They keep their sizes. */
export function tidyBoxes(kind, boxes, links = [], gap = 32) {
  if (!Object.hasOwn(WAYS, kind)) throw new Error(`Unknown way to tidy up: ${String(kind)}`);
  if (boxes.length === 0) return [];
  const [left, top] = [min(...boxes.map(({ l }) => l)), min(...boxes.map(({ t }) => t))];
  const own = links.filter(([a, b]) => a !== b);
  return WAYS[kind](boxes, own, gap).map(([x, y], i) => {
    const [l, t] = [Math.round(left + x), Math.round(top + y)];
    return { l, t, r: l + wide(boxes[i]), b: t + high(boxes[i]) };
  });
}
