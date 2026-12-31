// The parts of a drawing on a timeline (#3402). A part is a list of lines, in the order the user picked them. It is kept
// beside the note, with its moments, and an effect says which part it is about. An older app does nothing with such an
// effect, so it never plays on the whole drawing there.

/** The most lines in one part, as in one change of a drawing. */
export const MOST_LINES = 2000;

const isPart = (one) =>
  typeof one?.id === 'string' && Array.isArray(one.lines) && one.lines.every((id) => typeof id === 'string');

/** The parts that can be read, by id. */
export const readParts = (raw) => new Map((Array.isArray(raw) ? raw : []).filter(isPart).map((one) => [one.id, one]));

const isSame = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

/** The name that the user gave a part, or nothing. */
export const nameOf = (part) => (typeof part?.name === 'string' ? part.name.trim() : '');

const liveOf = (part, live) => part.lines.filter((id) => live.includes(id));

/** The parts with a name that have lines among these, each with its `id`, `name` and the `lines` that are there. */
export const namedParts = (parts, live) =>
  [...parts.values()]
    .map((one) => ({ id: one.id, name: nameOf(one), lines: liveOf(one, live) }))
    .filter(({ name, lines }) => name && lines.length > 0);

/** The parts with another name for one of them. An empty one takes its name off. */
export const withName = (parts, id, name) =>
  parts.map((one) => {
    if (one?.id !== id) return one;
    const { name: _name, ...rest } = one;
    return name ? { ...rest, name } : rest;
  });

/**
 * The part with just these lines in this order: one that is there, or a new one. `kept` is what is stored, and what is
 * in it that can't be read stays. A part with a name is also found when the rest of its lines are gone: `live` has the
 * lines that are still in the drawing.
 */
export function partFor(kept, lines, newId, live = null) {
  const all = Array.isArray(kept) ? kept : [];
  const there =
    all.find((one) => isPart(one) && isSame(one.lines, lines)) ??
    (live && all.find((one) => isPart(one) && nameOf(one) && isSame(liveOf(one, live), lines)));
  if (there) return { id: there.id, parts: null };
  const id = newId('part');
  return { id, parts: [...all, { id, lines: [...lines] }] };
}

/** The ids of the parts that some effects name. `inks` has what is stored of each. */
export const partsNamed = (inks) => new Set(inks.flatMap((ink) => [ink?.part, ink?.to]).filter(Boolean));

/** The same without the parts that no effect is about any more, unless they are a flip-book or have a name. `used` has their ids. */
export const partsInUse = (parts, used) =>
  parts.filter((one) => !isPart(one) || used.has(one.id) || one.frames?.length > 0 || nameOf(one));

/** The parts after lines were cut. `made` has the new pieces of each, and they come right after it. Null for no change. */
export function withPieces(raw, made) {
  if (!Array.isArray(raw)) return null;
  let isChanged = false;
  const parts = raw.map((one) => {
    if (!isPart(one) || !one.lines.some((id) => made[id]?.length > 0)) return one;
    isChanged = true;
    return { ...one, lines: one.lines.flatMap((id) => [id, ...(made[id] ?? [])]) };
  });
  return isChanged ? parts : null;
}
