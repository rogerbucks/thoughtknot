// What a canvas keeps about the lines between its items (#3609), in the options of the note: whether they show, where the
// user led one past, and which linked items are not wanted here. Where a line goes otherwise is never kept.

const MOST = 500;
/** So many places at most that one line is led past. */
export const MOST_PLACES = 6;

const isPlace = (at) =>
  Array.isArray(at) && at.length === 2 && at.every((n) => Number.isFinite(n) && Math.abs(n) < 1e6);

/** What is stored, without anything that can't be read. */
export function readLinks(raw) {
  const past = Object.entries(raw?.past ?? {})
    .map(([key, places]) => [key, Array.isArray(places) ? places.filter(isPlace).slice(0, MOST_PLACES) : []])
    .filter(([, places]) => places.length > 0);
  return {
    isOff: raw?.isOff === true,
    past: Object.fromEntries(past.slice(0, MOST)),
    unwanted: Array.isArray(raw?.unwanted) ? raw.unwanted.filter((id) => typeof id === 'string').slice(0, MOST) : [],
  };
}

const keyFor = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * One line for each two items that are linked, however many links there are between them. `isFrom` and `isTo` say at
 * which ends it has an arrow, and it is checked when all of its links are.
 */
export function pairsOf(links, ids) {
  const pairs = new Map();
  for (const link of links) {
    const { from_id: a, to_id: b } = link;
    if (a === b || !ids.has(a) || !ids.has(b)) continue;
    const key = keyFor(a, b);
    // Always the same end first, so that the places it is led past stay in their order when a link is taken away.
    const [from, to] = a < b ? [a, b] : [b, a];
    if (!pairs.has(key)) pairs.set(key, { key, from, to, links: [], isFrom: false, isTo: false });
    const pair = pairs.get(key);
    pair.links.push(link);
    const isTurned = pair.from !== a;
    if (link.direction_mode === 'undirected') continue;
    if (isTurned || link.direction_mode === 'bidirectional') pair.isFrom = true;
    if (!isTurned || link.direction_mode === 'bidirectional') pair.isTo = true;
  }
  return [...pairs.values()].map((pair) => ({
    ...pair,
    isChecked: pair.links.every((link) => link.trust_status === 'official'),
  }));
}
