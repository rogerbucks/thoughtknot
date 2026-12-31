// Puts two changes of the same thing together (#3521). `base` is what both started from, `theirs` is what is saved now
// and `mine` is what comes in. Different parts are all kept. Where both changed the same part, what is saved stays, and
// the other version is handed back, so that nobody's words are lost and nothing is replaced without a word.
import { canonicalJson } from './core-repo-helpers.mjs';
import { isPlainObject } from './schema.mjs';

/** Two lists longer than this together are not compared piece by piece. */
const MOST_PAIRS = 4_000_000;
const GONE = Symbol('gone');
const same = (a, b) => a === b || (a !== GONE && b !== GONE && canonicalJson(a ?? null) === canonicalJson(b ?? null));

/** For each piece of `a`, where it still is in `b`, or -1. Null when there is too much to compare. */
function matches(a, b) {
  const out = new Array(a.length).fill(-1);
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) out[from] = from++;
  let [endA, endB] = [a.length, b.length];
  while (endA > from && endB > from && a[endA - 1] === b[endB - 1]) out[--endA] = --endB;
  const [rows, cols] = [endA - from, endB - from];
  if (rows * cols > MOST_PAIRS) return null;
  const long = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      const isSame = a[from + i] === b[from + j];
      long[i][j] = isSame ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1]);
    }
  }
  for (let i = 0, j = 0; i < rows && j < cols;) {
    if (a[from + i] === b[from + j]) out[from + i++] = from + j++;
    else if (long[i + 1][j] >= long[i][j + 1]) i += 1;
    else j += 1;
  }
  return out;
}

/** Cuts three lists into stretches: those that all three have, and those where at least one differs. */
function stretches(base, theirs, mine) {
  const [inTheirs, inMine] = [matches(base, theirs), matches(base, mine)];
  if (!inTheirs || !inMine) return null;
  const out = [];
  let [b, t, m] = [0, 0, 0];
  for (let i = 0; i <= base.length; i += 1) {
    const isEnd = i === base.length;
    if (!isEnd && (inTheirs[i] < 0 || inMine[i] < 0)) continue;
    const [endT, endM] = isEnd ? [theirs.length, mine.length] : [inTheirs[i], inMine[i]];
    if (i > b || endT > t || endM > m) out.push({ base: [b, i], theirs: [t, endT], mine: [m, endM] });
    if (!isEnd) out.push({ shared: endT });
    [b, t, m] = [i + 1, endT + 1, endM + 1];
  }
  return out;
}

/** Whether `long` has all of `short`, in the same order. */
function holds(long, short) {
  let at = 0;
  for (const one of long) if (at < short.length && one === short[at]) at += 1;
  return at === short.length;
}

/**
 * A piece that both moved to another place is not there twice. It was there once from the start, and still is in each
 * version. Any other piece stays, because two writers can each add the same words in places of their own.
 */
function onlyOnce(list, all, keyOf) {
  const [base, theirs, mine] = all.map((one) => Map.groupBy(one, keyOf));
  const isMoved = (key) => [base, theirs, mine].every((one) => one.get(key)?.length === 1);
  const seen = new Set();
  return list.filter((one) => !isMoved(keyOf(one)) || (!seen.has(keyOf(one)) && seen.add(keyOf(one))));
}

/** Merges two lists that are given with a key for each piece. `clash` says what stays when a stretch was changed twice. */
function mergeList(all, keysOf, clash) {
  const keys = Object.fromEntries(Object.entries(all).map(([who, list]) => [who, list.map(keysOf)]));
  const parts = stretches(keys.base, keys.theirs, keys.mine);
  if (!parts) return null;
  return parts.flatMap((part) => {
    if (part.shared !== undefined) return [all.theirs[part.shared]];
    const [base, theirs, mine] = ['base', 'theirs', 'mine'].map((who) => ({
      list: all[who].slice(...part[who]),
      text: canonicalJson(keys[who].slice(...part[who])),
    }));
    if (mine.text === base.text || mine.text === theirs.text) return theirs.list;
    if (theirs.text === base.text) return mine.list;
    // Both added something in the same place, so both are there. One that holds all of the other is the longer of the two.
    if (base.list.length === 0) {
      const [a, b] = ['theirs', 'mine'].map((who) => keys[who].slice(...part[who]));
      if (holds(b, a)) return mine.list;
      return holds(a, b) ? theirs.list : [...theirs.list, ...mine.list];
    }
    return clash({ base: base.list, theirs: theirs.list, mine: mine.list, at: part.theirs[0] });
  });
}

const paragraphs = (text) => text.split(/(?<=\n)/);
/** The last paragraph has no line end, and it is the same one when another comes after it. */
const asParagraph = (text) => text.replace(/\n$/, '');

function mergeText(base, theirs, mine, note) {
  const all = { base: paragraphs(base), theirs: paragraphs(theirs), mine: paragraphs(mine) };
  const list = mergeList(all, asParagraph, (part) => {
    note({
      stands: part.theirs.join(''),
      other: part.mine.join(''),
      base: part.base.join(''),
      at: part.at,
    });
    return part.theirs;
  });
  if (!list) return null;
  // An empty line can be there any number of times.
  const words = Object.values(all).map((one) => one.filter((text) => text.trim()));
  const kept = onlyOnce(list, words, asParagraph);
  // One that was last can now be in the middle.
  return kept.map((one, i) => (i < kept.length - 1 && !one.endsWith('\n') ? `${one}\n` : one)).join('');
}

const idOf = (one) => (isPlainObject(one) ? one.id : undefined);
const haveIds = (list) => {
  const ids = list.map(idOf);
  return ids.every((id) => typeof id === 'string' && id) && new Set(ids).size === ids.length;
};

/** Lists of things that each have an id. A thing is followed by it, also when it was moved. */
function mergeById(three, path, clashes) {
  const [base, theirs, mine] = three.map((list) => new Map(list.map((one) => [one.id, one])));
  const merged = new Map();
  for (const id of new Set([...theirs.keys(), ...mine.keys()])) {
    const at = (map) => (map.has(id) ? map.get(id) : GONE);
    const value = mergeValue(at(base), at(theirs), at(mine), [...path, id], clashes);
    if (value !== GONE) merged.set(id, value);
  }
  const ids = Object.fromEntries(['base', 'theirs', 'mine'].map((who, i) => [who, three[i].map(idOf)]));
  // Where both changed the order, the one that is saved stays. The order alone is nobody's words.
  const order =
    mergeList(
      ids,
      (id) => id,
      ({ theirs: list }) => list,
    ) ?? ids.theirs;
  const out = [...new Set(order)].filter((id) => merged.has(id));
  for (const list of [ids.theirs, ids.mine]) {
    list.forEach((id, i) => {
      if (merged.has(id) && !out.includes(id)) out.splice(i === 0 ? 0 : out.indexOf(list[i - 1]) + 1, 0, id);
    });
  }
  return out.map((id) => merged.get(id));
}

const COLUMNS = ['columns', 'cols', 'header', 'headers'];
/** The cells of a table only fit the columns that they were made for. */
function isOtherTable(base, theirs, mine) {
  if (![base, theirs, mine].every((one) => isPlainObject(one) && Array.isArray(one.rows))) return false;
  return COLUMNS.some((key) => !same(base[key], theirs[key]) || !same(base[key], mine[key]));
}

function mergeValue(base, theirs, mine, path, clashes) {
  if (same(mine, base) || same(mine, theirs)) return theirs;
  if (same(theirs, base)) return mine;
  const note = (more) => clashes.push({ path, ...more });
  const three = [base, theirs, mine];
  if (isPlainObject(theirs) && isPlainObject(mine) && !isOtherTable(base, theirs, mine)) {
    const was = isPlainObject(base) ? base : {};
    const out = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const at = (one) => (Object.hasOwn(one, key) ? one[key] : GONE);
      const value = mergeValue(at(was), at(theirs), at(mine), [...path, key], clashes);
      if (value !== GONE) out[key] = value;
    }
    return out;
  }
  if (three.every((one) => typeof one === 'string')) {
    const text = mergeText(base, theirs, mine, note);
    if (text !== null) return text;
  }
  if (three.every((one) => Array.isArray(one) && haveIds(one))) return mergeById(three, path, clashes);
  if (three.every(Array.isArray)) {
    const list = mergeList({ base, theirs, mine }, canonicalJson, (part) => {
      const isSameLength = part.base.length === part.theirs.length && part.base.length === part.mine.length;
      if (isSameLength) {
        const each = (one, i) => mergeValue(part.base[i], one, part.mine[i], [...path, part.at + i], clashes);
        return part.theirs.map(each);
      }
      note({ stands: part.theirs, other: part.mine, base: part.base, at: part.at });
      return part.theirs;
    });
    // A tag is on or off, also when both added it.
    if (list && path.at(-1) === 'tags') return [...new Set(list)];
    // In a row of cells the place of each one counts, so none is taken out while the row is as long as it was.
    const isAsLong = three.every((one) => one.length === list?.length);
    if (list) return isAsLong ? list : onlyOnce(list, three, canonicalJson);
  }
  const said = (one) => (one === GONE ? null : one);
  note({ stands: said(theirs), other: said(mine), base: said(base) });
  return theirs;
}

/**
 * The three put together, and each part where both changed the same thing: `path` says where it is, `stands` is what
 * stays, `other` is what came in and `base` what it was. In a text or a list, `at` is the place of the first piece.
 */
export function mergeChanges(base, theirs, mine) {
  const clashes = [];
  const merged = mergeValue(base, theirs, mine, [], clashes);
  return { merged, clashes };
}
