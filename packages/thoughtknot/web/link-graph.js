// The links between the items of a note as branches and as a ring (#3649). It takes ids and arrows, `{ from, to }`, and
// knows nothing of the screen.

import { readMeasures } from './amounts.js';

/** So many loops are named at most. */
export const MOST_LOOPS = 5;

const keyOf = ({ from, to }) => JSON.stringify([from, to]);
const listsOf = (arrows, a, b) => {
  const lists = new Map();
  for (const arrow of arrows) {
    if (!lists.has(arrow[a])) lists.set(arrow[a], []);
    lists.get(arrow[a]).push(arrow[b]);
  }
  return lists;
};

/** All that can be reached from an item along these lists, without the item itself unless a way leads back to it. */
function reached(lists, id) {
  const seen = new Set();
  const next = [id];
  while (next.length > 0) {
    for (const to of lists.get(next.pop()) ?? []) {
      if (seen.has(to)) continue;
      seen.add(to);
      next.push(to);
    }
  }
  return seen;
}

/** For each item that a loop goes through, a name for all the items that it can go round with. */
function knotsOf(ids, arrows) {
  const [out, into] = [listsOf(arrows, 'from', 'to'), listsOf(arrows, 'to', 'from')];
  const knots = new Map();
  for (const id of ids) {
    if (knots.has(id) || !out.has(id) || !into.has(id)) continue;
    const back = reached(into, id);
    if (!back.has(id)) continue;
    for (const other of reached(out, id)) if (back.has(other)) knots.set(other, id);
  }
  return knots;
}

/** The shortest way from one item to another, or null. */
function wayBetween(lists, from, to) {
  const before = new Map([[from, null]]);
  const next = [from];
  for (const at of next) {
    if (at === to) break;
    for (const one of lists.get(at) ?? []) {
      if (before.has(one)) continue;
      before.set(one, at);
      next.push(one);
    }
  }
  if (!before.has(to)) return null;
  const way = [];
  for (let at = to; at !== null; at = before.get(at)) way.unshift(at);
  return way;
}

/** The loops as lists of ids, each once, and whether there are more than these. */
function loopsOf(arrows, closing, centre) {
  const lists = listsOf(arrows, 'from', 'to');
  const loops = new Map();
  // Those through the middle come first.
  const first = ({ from, to }) => (from === centre || to === centre ? 0 : 1);
  for (const { from, to } of closing.toSorted((a, b) => first(a) - first(b))) {
    const way = wayBetween(lists, to, from);
    const key = JSON.stringify(way.toSorted());
    if (loops.has(key)) continue;
    if (loops.size === MOST_LOOPS) return { loops: [...loops.values()], hasMore: true };
    const at = Math.max(0, way.indexOf(centre));
    loops.set(key, [...way.slice(at), ...way.slice(0, at)]);
  }
  return { loops: [...loops.values()], hasMore: false };
}

const sizeOf = ({ under }) => under.reduce((sum, one) => sum + sizeOf(one), 1);

/** Puts branches on two sides, in their order, so that each side holds about as much. */
function halved(branches) {
  const all = branches.reduce((sum, one) => sum + sizeOf(one), 0);
  let had = 0;
  const end = branches.filter((one, i) => {
    const size = sizeOf(one);
    had += size;
    return i === 0 || had - size / 2 <= all / 2;
  });
  return { end, start: branches.filter((one) => !end.includes(one)) };
}

/**
 * The branches on both sides of the middle, each `{ id, also, under }` with in `also` the links that are not a branch.
 * Without a `centre` the note itself is in the middle, and what nothing links to is next to it. `far` is how many steps
 * to go from an item in the middle, or 0 for all. `apart` are the ones that have no way to the middle, and `farther` the ones that are too far.
 */
export function mindOf({ ids, arrows, centre = null, far = 0 }) {
  const [out, into] = [listsOf(arrows, 'from', 'to'), listsOf(arrows, 'to', 'from')];
  const knots = knotsOf(ids, arrows);
  const placed = new Map();
  const used = new Set();
  /** Goes on from these, step by step, along the lists that `along` gives. */
  const grow = (from, along) => {
    for (const id of from) {
      const at = placed.get(id);
      if (centre && far > 0 && at.deep >= far) continue;
      for (const { to, side, arrow } of along(id, at)) {
        if (placed.has(to)) continue;
        placed.set(to, { deep: at.deep + 1, up: id, side: side ?? at.side });
        used.add(keyOf(arrow));
        from.push(to);
      }
    }
  };
  const outward = (id, side) => (out.get(id) ?? []).map((to) => ({ to, side, arrow: { from: id, to } }));
  const inward = (id, side) => (into.get(id) ?? []).map((to) => ({ to, side, arrow: { from: to, to: id } }));
  if (centre) {
    placed.set(centre, { deep: 0, up: null, side: null });
    grow([centre], (id) => outward(id, 'end'));
    grow([centre], (id, { side }) => (side === 'end' ? [] : inward(id, 'start')));
    // What is linked some other way hangs from the item that it touches, so nothing that is linked goes missing.
    grow([...placed.keys()].slice(1), (id) => [...outward(id), ...inward(id)]);
  } else {
    const root = (id) => placed.set(id, { deep: 1, up: null, side: 'end' });
    const tops = ids.filter((id) => !into.has(id));
    tops.forEach(root);
    grow(tops, (id) => outward(id));
    // The rest go round or follow a round, so the first of each round that nothing else leads to starts it.
    const left = arrows.filter(({ from, to }) => !placed.has(from) && knots.get(from) !== knots.get(to));
    const isLed = new Set(left.map(({ to }) => knots.get(to)));
    const starts = ids.filter((id) => knots.has(id) && !isLed.has(knots.get(id)));
    for (const id of starts) if (!placed.has(id)) grow([(root(id), id)], (one) => outward(one));
  }
  const isRound = ({ from, to }) => knots.has(from) && knots.get(from) === knots.get(to);
  const also = new Map();
  const closing = [];
  for (const arrow of arrows) {
    const { from, to } = arrow;
    if (used.has(keyOf(arrow)) || !placed.has(from) || !placed.has(to)) continue;
    const isLoop = isRound(arrow);
    if (isLoop) closing.push(arrow);
    const [on, other] = (isLoop && from !== centre) || to === centre ? [from, to] : [to, from];
    also.set(on, [...(also.get(on) ?? []), { id: other, isLoop }]);
  }
  const under = Map.groupBy(ids.filter((id) => placed.get(id)?.deep > 0), (id) => placed.get(id).up); // prettier-ignore
  const branch = (id) => ({ id, also: also.get(id) ?? [], under: (under.get(id) ?? []).map(branch) });
  const tops = (under.get(centre) ?? []).map(branch);
  const isOn = (side) => tops.filter(({ id }) => placed.get(id).side === side);
  const away = ids.filter((id) => !placed.has(id));
  const near = centre
    ? reached(
        listsOf(
          arrows.flatMap(({ from, to }) => [
            { from, to },
            { from: to, to: from },
          ]),
          'from',
          'to',
        ),
        centre,
      )
    : new Set();
  return {
    ...(centre ? { end: isOn('end'), start: isOn('start') } : halved(tops)),
    ...loopsOf(arrows, closing, centre),
    farther: away.filter((id) => near.has(id)),
    apart: away.filter((id) => !near.has(id)),
  };
}

/** The items that have links, in an order that puts linked ones near each other, and the ones that have none. */
export function ringOf(ids, arrows) {
  const beside = new Map();
  for (const { from, to } of arrows)
    for (const [a, b] of [
      [from, to],
      [to, from],
    ])
      beside.set(a, (beside.get(a) ?? new Set()).add(b));
  const seen = new Set();
  const linked = ids.filter((id) => beside.has(id));
  const most = (a, b) => beside.get(b).size - beside.get(a).size;
  for (const start of linked.toSorted(most)) {
    const next = [start];
    while (next.length > 0) {
      const id = next.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      // The ones with the fewest links stay beside it, and the way goes on from the others.
      next.push(...[...beside.get(id)].filter((one) => !seen.has(one)).toSorted(most));
    }
  }
  return { ring: [...seen], apart: ids.filter((id) => !beside.has(id)) };
}

/** How a hierarchy stands: which way it goes, and what is under what where the user chose that. */
const tidyTree = (tree) => ({
  way: ['down', 'across', 'outline', 'bands'].includes(tree?.way) ? tree.way : 'down',
  under: Object.fromEntries(
    Object.entries(tree?.under ?? {}).filter(([, above]) => above === null || typeof above === 'string'),
  ),
});

/** What a note keeps for the layouts that draw links or amounts. */
export const readPictures = (raw) => ({
  tree: tidyTree(raw.tree),
  linked: readLinked(raw.linked),
  measures: readMeasures(raw.measures),
});

/** What a note keeps about them: the item in the middle, if any, how many steps to go, and whether the rest or the lines are hidden. */
export const readLinked = (raw) => ({
  centre: typeof raw?.centre === 'string' && raw.centre !== '' ? raw.centre : null,
  far: raw?.far === 1 || raw?.far === 2 ? raw.far : 0,
  isHidden: raw?.isHidden === true,
  ...(raw?.noLines === true ? { noLines: true } : {}),
});
