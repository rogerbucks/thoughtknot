// Groups on a timeline (#3402): drawings and items that move and change as one. A group is a list of ids beside the note,
// with its moments, where a group can be in another one, and an effect names the group that it is about in `ink.group`. An older app does nothing with such an
// effect. A group of only items can also be a titled group, which is an item of its own (#3366).

/** The most drawings and items in one group. */
export const MOST_MEMBERS = 200;

const isGroup = (one) =>
  typeof one?.id === 'string' && Array.isArray(one.of) && one.of.every((id) => typeof id === 'string');
const listOf = (raw) => (Array.isArray(raw) ? raw : []);

/**
 * The groups that can be read, by id. `has` is what was put in one, which can be other groups, and `of` is all the drawings
 * and items that come to. One that is `apart` only says what its effects are about.
 */
export function readGroups(raw) {
  const own = new Map(
    listOf(raw)
      .filter(isGroup)
      .map((one) => [one.id, one]),
  );
  // One that would hold itself can only come from somewhere else. It is read once.
  const all = (id, seen) => {
    if (!own.has(id)) return [id];
    return seen.has(id) ? [] : own.get(id).of.flatMap((each) => all(each, new Set([...seen, id])));
  };
  return new Map([...own].map(([id, one]) => [id, { ...one, has: one.of, of: [...new Set(all(id, new Set()))] }]));
}

/** The group that a drawing, an item or another group is in, or null. */
export const groupOf = (groups, id) =>
  [...(groups?.values() ?? [])].find((one) => !one.apart && one.has.includes(id)) ?? null;

/** All groups that something is in, from the nearest one to the one round all of them. */
export function groupsRound(groups, id) {
  const round = [];
  for (let at = groupOf(groups, id); at && !round.includes(at); at = groupOf(groups, at.id)) round.push(at);
  return round;
}

/** The ids of all that is in a group, with the groups in it. */
export const insideGroup = (groups, id) => [
  ...groups.get(id).of,
  ...[...groups.keys()].filter((one) => groupsRound(groups, one).some((each) => each.id === id)),
];

/** What to save to put `add` in the group of `id`, or in a new one. Something is in one group at most. */
export function withMember(raw, { id, add, newId }) {
  const all = listOf(raw);
  const groups = readGroups(all);
  const own = groupOf(groups, id);
  const isRound = [id, ...groupsRound(groups, id).map((one) => one.id)].includes(add);
  if (isRound || groupOf(groups, add) || own?.has.length >= MOST_MEMBERS) return null;
  // What is in it already can't go round it.
  if (groups.has(add) && insideGroup(groups, add).includes(id)) return null;
  if (!own) return [...all, { id: newId('group'), of: [id, add] }];
  return all.map((one) => (one.id === own.id ? { ...one, of: [...one.of, add] } : one));
}

/**
 * The groups without one that is taken apart. What was in it stays in the group round it. While effects are about it, it
 * stays for those. `used` has their ids.
 */
export function takenApart(raw, id, used) {
  const all = listOf(raw);
  const its = all.find((one) => one?.id === id)?.of ?? [];
  return all.flatMap((one) => {
    if (one?.id === id) return used.has(id) ? [{ ...one, apart: true }] : [];
    if (!isGroup(one) || !one.of.includes(id)) return [one];
    // One that only says what its effects are about still has to know that.
    if (one.apart && used.has(id)) return [one];
    return [{ ...one, of: one.of.flatMap((each) => (each === id ? its : [each])) }];
  });
}

/** The groups without `gone`. A group of one is none. */
export function withoutMember(raw, gone, used) {
  const own = groupOf(readGroups(raw), gone);
  if (!own) return null;
  const of = own.has.filter((id) => id !== gone);
  const without = raw.map((one) => (one?.id === own.id ? { ...one, of } : one));
  // The effects stay on what is left, and not on what was taken out.
  return of.length < 2 ? takenApart(without, own.id, used) : without;
}

/** The groups after lines went from one drawing to another: a new one joins its group, and one that is gone leaves it. */
export function followLines(raw, { from, to, isGone }) {
  let isChanged = false;
  // The other drawing stays in the group it has.
  const its = groupOf(readGroups(raw), to);
  const all = listOf(raw).map((one) => {
    if (!isGroup(one) || !one.of.includes(from)) return one;
    isChanged = true;
    const into = its && its.id !== one.id && !one.apart ? [] : [to];
    const of = isGone ? one.of.flatMap((id) => (id === from ? into : [id])) : [...one.of, to];
    return { ...one, of: [...new Set(of)] };
  });
  return isChanged ? all : null;
}
