// Groups on a timeline (#3402): drawings and items that move and change as one. A group is a list of ids beside the note,
// with its moments, and an effect names the group that it is about in `ink.group`. An older app does nothing with such an
// effect. A group of only items can also be a titled group, which is an item of its own (#3366).

/** The most drawings and items in one group. */
export const MOST_MEMBERS = 200;

const isGroup = (one) =>
  typeof one?.id === 'string' && Array.isArray(one.of) && one.of.every((id) => typeof id === 'string');
const listOf = (raw) => (Array.isArray(raw) ? raw : []);

/** The groups that can be read, by id. One that is `apart` only says what its effects are about. */
export const readGroups = (raw) =>
  new Map(
    listOf(raw)
      .filter(isGroup)
      .map((one) => [one.id, one]),
  );

/** The group that a drawing or an item is in, or null. */
export const groupOf = (groups, id) =>
  [...(groups?.values() ?? [])].find((one) => !one.apart && one.of.includes(id)) ?? null;

/** What to save to put `add` in the group of `id`, or in a new one. Something is in one group at most. */
export function withMember(raw, { id, add, newId }) {
  const all = listOf(raw);
  const groups = readGroups(all);
  const own = groupOf(groups, id);
  if (add === id || groupOf(groups, add) || own?.of.length >= MOST_MEMBERS) return null;
  if (!own) return [...all, { id: newId('group'), of: [id, add] }];
  return all.map((one) => (one.id === own.id ? { ...one, of: [...one.of, add] } : one));
}

/** The groups without one that is taken apart. While effects are about it, it stays for those. `used` has their ids. */
export const takenApart = (raw, id, used) =>
  listOf(raw).flatMap((one) => (one?.id !== id ? [one] : used.has(id) ? [{ ...one, apart: true }] : []));

/** The groups without `gone`. A group of one is none. */
export function withoutMember(raw, gone, used) {
  const own = groupOf(readGroups(raw), gone);
  if (!own) return null;
  const of = own.of.filter((id) => id !== gone);
  const without = raw.map((one) => (one.id === own.id ? { ...one, of } : one));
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
