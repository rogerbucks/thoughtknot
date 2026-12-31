// How a note becomes slides (#3337, section 12). The layout decides: a titled group, a tab or a column is a slide, a map is
// shown whole and then part by part, and a list or a grid fills each slide and starts the next. What the user chose is
// kept with the place of an item: whether a slide starts there, stays with the item before, or skips it. An item that is
// new goes with the item it is next to.

const KEY = 'slide';
/** Layouts that show items one after the other. Any other is a picture, and shows whole. */
const FLOWS = new Set([
  'flow',
  'grid',
  'columns',
  'board',
  'list',
  'gallery',
  'main',
  'document',
  'fold',
  'checklist',
  'flashcards',
  'steps',
  'pyramid',
  'boxes',
  'matrix',
  'cycle',
  'fishbone',
  'overlap',
  'bydate',
]);

const parse = (raw) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
  } catch {
    return {};
  }
};

/** What the user chose for an item. `starts` is 1 where a slide starts, and -1 where it stays with the item before. */
export function choiceOf(place) {
  const { [KEY]: kept } = parse(place?.properties_json);
  const { starts, skip } = kept && typeof kept === 'object' ? kept : {};
  return { starts: [1, -1].includes(starts) ? starts : 0, skip: skip === true };
}

/** What to save for a choice. Whatever else is kept with the place stays. */
export function choicePatch(place, change) {
  const { [KEY]: kept, ...rest } = parse(place.properties_json);
  const next = { ...(kept && typeof kept === 'object' ? kept : {}), ...change };
  for (const [key, value] of Object.entries(next)) if (!value) delete next[key];
  return { properties_json: Object.keys(next).length > 0 ? { ...rest, [KEY]: next } : rest };
}

const heightOf = (units) => Math.max(...units.map((u) => u.bottom)) - Math.min(...units.map((u) => u.top));
/** Whether the user leaves an item out of the slides. */
export const isSkipped = (unit) => choiceOf(unit.place).skip;
/** Whether the user starts a slide somewhere inside a note, which then can't stay whole. */
const isParted = (note) =>
  FLOWS.has(note.mode) &&
  note.units.some((u) => !isSkipped(u) && (choiceOf(u.place).starts === 1 || (u.note && isParted(u.note))));

/** Parts of a map that hang together by their lines. One part, or none with a line, is only the whole. */
export function partsOf(units, edges) {
  const partFor = new Map(units.map((u) => [u.id, new Set([u.id])]));
  for (const { from_id: a, to_id: b } of edges) {
    const [one, two] = [partFor.get(a), partFor.get(b)];
    if (!one || !two || one === two) continue;
    for (const id of two) partFor.set(id, one.add(id));
  }
  const parts = [...new Set(partFor.values())].filter((part) => part.size > 1);
  return parts.length > 1 || (parts.length === 1 && units.length > parts[0].size)
    ? parts.map((part) => units.filter((u) => part.has(u.id)))
    : [];
}

/**
 * The slides of a note as it is on the page. `note` has its `title`, its `mode`, what comes before its items as `lead`, and
 * its `units`: each with an `id`, where its `top` and `bottom` are, its `place`, a `heading` or `lane` it is under, whether
 * it `isOwn` slide, and with `note` what it holds. `most` is how high a slide can be.
 */
export function planSlides(note, { most, edges = [] }) {
  const { title, mode, lead = null } = note;
  const units = note.units.filter((u) => !isSkipped(u));
  if (!FLOWS.has(mode)) {
    const whole = (more) => ({ title, units, isWhole: true, ...more });
    return [
      ...(lead ? [whole({ units: [lead] })] : []),
      ...(units.length > 0 ? [whole()] : []),
      ...partsOf(units, edges).map((focus) => whole({ title: focus[0].title, focus })),
    ];
  }
  const slides = [];
  let now = [];
  let under = title;
  const push = () => {
    if (now.length > 0) slides.push({ title: under, units: now });
    now = [];
  };
  const add = (unit) => {
    const { starts } = choiceOf(unit.place);
    // It can stay with what is before it in the same note, also when that is more than fits.
    if (starts === -1 && now.length > 0) return void now.push(unit);
    const kids = unit.note?.units.length > 0 ? unit.note : null;
    if (kids && (unit.isOwn || unit.bottom - unit.top > most || isParted(kids))) {
      push();
      const inside = planSlides(kids, { most, edges });
      const isOne = inside.length === 1 && !inside[0].isWhole;
      return void slides.push(
        ...inside.map((s) => ({ ...s, around: s.around ?? unit, of: s.of ?? (isOne ? unit : null) })),
      );
    }
    const isNew = now.length > 0 && (now.at(-1).heading !== unit.heading || now.at(-1).lane !== unit.lane);
    if (starts === 1 || isNew || unit.isOwn || now.at(-1)?.isOwn || (now.length > 0 && heightOf([...now, unit]) > most))
      push();
    if (now.length === 0) under = unit.isOwn ? unit.title : (unit.heading ?? title);
    now.push(unit);
  };
  if (lead) add(lead);
  for (const unit of units) add(unit);
  push();
  return slides;
}

/** A slide that is higher than the screen goes on in the next one. A little of it shows in both. */
export function pagesOf(high, most, both = 48) {
  if (high <= most * 1.25) return 1;
  return Math.ceil((high - both) / (most - both));
}

/** What the choices of a slide are kept with: the group it shows, or else its items. */
export const keptWith = (slide) => (slide?.of ? [slide.of] : (slide?.units ?? [])).filter((u) => u.place);

/** Whether a slide can go elsewhere. A column, a heading or a tab has its place in the note, which is not changed from here. */
export const canMove = (slide) =>
  !slide.isWhole &&
  keptWith(slide).length > 0 &&
  keptWith(slide).every((u) => u.lane === undefined && u.heading === undefined && !u.isTab);
