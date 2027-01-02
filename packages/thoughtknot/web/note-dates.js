// The dates of the items of a note, for a calendar and a schedule (#3488): which fields they come from, what month
// shows, and what letting go on a day does.

import { canEnd, dayIn, isLength, pickDates } from './date-fields.js';
import { canHaveFields, dateOf, dayOf, formulaOf, readValue } from './field-values.js';
import { boxOf } from './item-size.js';
import { monthFor, monthOf, noField, renderCalendarLayout, renderScheduleLayout } from './layout-dates.js';
import { isShownInWords } from './note-embed-line.js';
import { ownBody } from './note-lanes.js';
import { idIn } from './note-screen-map.js';
import { makeField } from './note-field-add.js';
import { hasFormula, rawOf } from './note-fields-data.js';
import { counted, setAllOnMany } from './note-many.js';
import { itemsIn, optionsOf, saveOptions, setOptions, sortOf } from './note-options.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { canKeep, isFact } from './record-facts.js';
import { region } from './region.js';
import { placesShown } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-dates', {
  field: 'Date',
  start: 'Starts on',
  end: 'Ends on, or takes',
  plan: 'Compare with the planned end',
  noPlan: 'Nothing',
  auto: 'Automatic',
  autoIs: 'now {name}',
  oneDay: 'one day each',
  chip: 'By {name}',
  chipTo: 'From {start}, with {end}',
  set: 'Set {name} to {day}',
  moveOne: { one: '{count} day later', other: '{count} days later' },
  moveBack: { one: '{count} day earlier', other: '{count} days earlier' },
  clear: 'Clear {name}',
  didSet: 'Set {name} to {day} on {items}.',
  didMove: 'Moved {items}: {how}.',
  didClear: 'Cleared {name} on {items}.',
  both: '{start} and {end}',
  formula: '{name} is worked out by a formula',
  formulaHere: '{name} is worked out by a formula here',
  noFields: 'This has no fields',
  noFact: 'This kind of record has no {name}',
});

export const isDated = (mode) => mode === 'calendar' || mode === 'schedule';
/** By date is a list under months, so it is not drawn as a whole, and its date is chosen in the same place. */
export const goesByDates = (mode) => isDated(mode) || mode === 'bydate';
const today = () => dayOf(region().today());
/** The dates that a note goes by. */
export const datesOf = (ctx, id, nodes) => pickDates(ctx, optionsOf(ctx, id).dates, nodes);

/**
 * The dates that one item goes by. A goal has a day to be ready by and none to start on, so on a line of time that is its day
 * (#3930). So is the end of a record that has no start yet.
 */
function datesFor(node, dates) {
  const { start, end } = dates;
  if (!isFact(start) || end?.kind !== 'date' || !canKeep(node, end)) return dates;
  const isByEnd = !canKeep(node, start) || (dayIn(node, start) === null && dayIn(node, end) !== null);
  return isByEnd ? { ...dates, start: end, end: null, link: null } : dates;
}
const firstDay = (node, dates) => dayIn(node, datesFor(node, dates).start);

/** What is no number of days is kept as it is, and counts as one. */
const lengthOf = ({ fits, value }) => (fits && value !== null ? Number(value) : 1);

/** How many days an item takes. One without an end, or with an end before its start, takes one. */
function daysOf(node, dates, start) {
  const { end } = datesFor(node, dates);
  if (!end || start === null || !canHaveFields(node)) return 1;
  const days = isLength(end) ? lengthOf(readValue(end, rawOf(node, end))) : (dayIn(node, end) ?? start) - start + 1;
  return Number.isFinite(days) && days >= 1 ? Math.ceil(days) : 1;
}

const itemsWith = (dates, places, nodesById) =>
  places.flatMap((placement) => {
    const node = nodesById.get(placement.child_id);
    if (!node) return [];
    const start = firstDay(node, dates);
    return [{ node, placement, start, days: daysOf(node, dates, start), planned: dayIn(node, dates.plan) }];
  });

/** All items of a note, also those that its filter leaves out, so that filtering never changes which date it goes by. */
const nodesIn = (ctx, id) => {
  const { local } = ctx;
  const all = itemsIn(ctx, id);
  if (all.length > 0) return all;
  const ids = new Set(placesShown(local, id).map((p) => p.child_id));
  return local.nodes.filter((node) => ids.has(node.id));
};

/** The items of a note that have a date, each with its first day and how many days it takes, and the field that says so. */
export function datedItems(ctx, id) {
  const nodes = nodesIn(ctx, id);
  const dates = datesOf(ctx, id, nodes);
  const items = nodes.map((node) => ({ node, start: firstDay(node, dates) })).filter(({ start }) => start !== null);
  return { field: dates.start, items: items.map((one) => ({ ...one, days: daysOf(one.node, dates, one.start) })) };
}

const keyOf = (ctx, id) => `${ctx.coreBase()}/${id}`;

/** A name for a new date that no other field has. */
function freeName(fields) {
  const taken = new Set(fields.map((f) => f.name.trim().toLowerCase()));
  let name = say('field');
  for (let i = 2; taken.has(name.toLowerCase()); i += 1) name = `${say('field')} ${i}`;
  return name;
}

/** Makes a date for a note to go by. One step of Undo, so that a field that was not meant goes with one press. */
const addDate = (ctx, id) =>
  ctx.screen.run(async () => {
    const field = await makeField(ctx, { name: freeName(ctx.local.fields), kind: 'date' });
    await saveOptions(ctx, id, () => ({ dates: { start: field.id, end: null } }));
  });

/** Says the day beside each item of the notes that go By date, or that they have no date to go by. */
export function showDays(ctx) {
  const { doc, local, ui } = ctx;
  for (const frame of ui.treeHost.querySelectorAll?.('.layout-bydate') ?? []) {
    const body = ownBody(frame);
    if (!body || isShownInWords(frame) || frame.classList.contains('is-folded')) continue;
    const { nodeId: id } = frame.dataset;
    const { start } = datesOf(ctx, id, nodesIn(ctx, id));
    if (!start) {
      frame.insertBefore(noField(doc, { onAddField: ctx.userApi() ? () => addDate(ctx, id) : null }), body);
      continue;
    }
    for (const slot of body.children) {
      const node = slot.classList.contains('tk-slot') && local.nodes.find((one) => one.id === idIn(slot));
      const day = node ? dayIn(node, start) : null;
      if (day === null) continue;
      const said = mk(doc, 'time', 'tk-day-said', region().day(dateOf(day)));
      said.dateTime = dateOf(day);
      slot.classList.add('has-day');
      slot.insertBefore(said, slot.firstChild);
    }
  }
}

/** Draws the items of a note by their dates. */
export function renderDates(ctx, note, { mode, items: places }, nodesById) {
  const { doc, local } = ctx;
  const nodes = places.map((p) => nodesById.get(p.child_id)).filter(Boolean);
  const all = nodesIn(ctx, note.id);
  const dates = datesOf(ctx, note.id, all.length > 0 ? all : nodes);
  // Letting go changes the dates that are on the screen.
  local.datesIn.set(note.id, dates);
  const items = itemsWith(dates, places, nodesById);
  const months = local.monthIn;
  const show = (month) => {
    months.set(keyOf(ctx, note.id), month);
    ctx.renderStage();
  };
  const callbacks = {
    onPick: (id) => {
      if (!ctx.inkController?.getState().drawMode) ctx.selectItem(id);
    },
    onOpen: (id) => {
      if (!ctx.inkController?.getState().drawMode) ctx.openNote(id);
    },
    onMonth: show,
    onAddField: () => addDate(ctx, note.id),
  };
  const data = { items, today: today(), has: dates.start !== null };
  if (mode === 'schedule') {
    // By their dates, unless the note is sorted. Those on one day keep the order of the note.
    const isSorted = sortOf(ctx, note.id).length > 0;
    if (!isSorted) data.items = [...items].sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || 0);
    return renderScheduleLayout(doc, data, { callbacks });
  }
  // One that is looked for is in the month that shows.
  const sought = items.find(({ node, start }) => start !== null && node.id === local.lookFor.get(note.id));
  local.lookFor.delete(note.id);
  if (sought) months.set(keyOf(ctx, note.id), monthOf(sought.start));
  const month = months.get(keyOf(ctx, note.id)) ?? monthFor(items, data.today);
  // It stays there when the only item of this month goes to another one.
  if (items.some(({ start }) => start !== null)) months.set(keyOf(ctx, note.id), month);
  return renderCalendarLayout(doc, { ...data, month }, { callbacks });
}

/** The day of a line of time that is at `x` on the screen. */
function dayAt(time, x) {
  const { left, right, width } = time.getBoundingClientRect();
  const [from, until] = [Number(time.dataset.from), Number(time.dataset.until)];
  const isTurned = globalThis.getComputedStyle?.(time).direction === 'rtl';
  const part = (isTurned ? right - x : x - left) / (width || 1);
  return Math.max(from, Math.min(until - 1, Math.floor(from + part * (until - from))));
}

const boxAt = (from, under) => {
  const box = under?.closest('.tk-day, .tk-sch-time');
  return box?.closest('[data-node-id]')?.dataset.nodeId === from ? box : null;
};

/** The day that an item is taken hold of at, or '' for one without a date. Null where it does not go by dates. */
export function dayGrabbed(from, el, x) {
  const box = boxAt(from, el);
  if (!box) return null;
  return box.classList.contains('tk-day') ? box.children[0].dataset.group : dayAt(box, x);
}

/** The day under the pointer, when letting go there would change something. */
export function dayUnder(what, under, x) {
  if (what.day === null || what.day === undefined) return null;
  const box = boxAt(what.from, under);
  if (!box) return null;
  const spot = { isWide: false, isAfter: true, isDeeper: false };
  if (box.classList.contains('tk-day')) {
    const { group } = box.children[0].dataset;
    return group === what.day ? null : { ...spot, lit: box, box: boxOf(box), day: dayOf(group) };
  }
  const day = dayAt(box, x);
  if (typeof what.day !== 'number') return { ...spot, lit: box, box: boxOf(box), day };
  return day === what.day ? null : { ...spot, lit: box, box: boxOf(box), by: day - what.day };
}

function whyNot(field, nodes) {
  if (formulaOf(field)) return say('formula', field);
  if (nodes.some((node) => !canHaveFields(node))) return say('noFields');
  if (nodes.some((node) => !canKeep(node, field))) return say('noFact', field);
  return nodes.some((node) => hasFormula(node, field)) ? say('formulaHere', field) : null;
}

const isWorkedOut = (field, node) => Boolean(formulaOf(field)) || hasFormula(node, field);

/** Whether clearing the start of an item clears the end that a duration links to it. */
const clearsBoth = (node, { start, link }) =>
  Boolean(link) && dayIn(node, start) !== null && dayIn(node, link.end) !== null;

/**
 * What an item gets for another start. Its end goes along, unless a formula works that out. Where a duration links the
 * two, the server does that, and how long it takes is no date and stays: also without a date, for when it gets one again.
 */
function startAt(node, given, day) {
  const dates = datesFor(node, given);
  const { start, end, link } = dates;
  const set = [[start, day === null ? null : dateOf(day)]];
  const was = dayIn(node, start);
  if (day === null) {
    if (!clearsBoth(node, dates)) return set;
    const days = dayIn(node, link.end) - was + 1;
    return [...set, [link.end, null], ...(days >= 1 ? [[link.length, days]] : [])];
  }
  const until = end?.kind === 'date' ? dayIn(node, end) : null;
  if (link?.end === end || was === null || until === null || isWorkedOut(end, node)) return set;
  return [...set, [end, dateOf(until + day - was)]];
}

/** A note that chose its date by itself keeps it once it is used, or a move could make it go by another one. */
async function keepDates(ctx, id, start) {
  const { dates } = optionsOf(ctx, id);
  if (dates.start !== start.id)
    await saveOptions(ctx, id, () => ({ dates: { ...dates, start: start.id } }), { isFound: true });
}

/** What letting go on a day does, in words. `run` is null when it can't go there, and then `say` tells why. */
export function dropOnDay(ctx, what, { day, by }) {
  const { from } = what;
  const dates = ctx.local.datesIn.get(from);
  if (!dates?.start) return null;
  const { start, link } = dates;
  // Those without a date can't be some days later. They stay as they are.
  const nodes = by === undefined ? what.nodes : what.nodes.filter((node) => firstDay(node, dates) !== null);
  const used = [...new Set(nodes.map((node) => datesFor(node, dates).start))];
  const why = used
    .map((field) =>
      whyNot(
        field,
        nodes.filter((node) => datesFor(node, dates).start === field),
      ),
    )
    .find(Boolean);
  if (why) return { say: why, run: null };
  const items = counted(nodes.length);
  const isBoth = day === null && nodes.some((node) => clearsBoth(node, dates));
  const name = isBoth
    ? say('both', { start: start.name, end: link.end.name })
    : used.map((field) => field.name).join(', ');
  // A row of a data table is saved in its own way.
  const byNote = async (setFor, message) => {
    await keepDates(ctx, from, start);
    return setAllOnMany(ctx, nodes, setFor, message);
  };
  const { save = byNote } = what;
  if (by !== undefined) {
    const how = say(by > 0 ? 'moveOne' : 'moveBack', { count: Math.abs(by) });
    const one = nodes.length === 1 ? firstDay(nodes[0], dates) : null;
    const label = one === null ? how : say('set', { name, day: region().day(dateOf(one + by)) });
    // One that has lost its date since stays without.
    const setFor = (node) => (firstDay(node, dates) === null ? [] : startAt(node, dates, firstDay(node, dates) + by));
    return { say: label, run: () => save(setFor, say('didMove', { items, how })) };
  }
  const setFor = (node) => startAt(node, dates, day);
  const text = day === null ? null : region().day(dateOf(day));
  const said = day === null ? say('didClear', { name, items }) : say('didSet', { name, day: text, items });
  const run = () => save(setFor, said);
  return { say: day === null ? say('clear', { name }) : say('set', { name, day: text }), run };
}

/** The fields to choose from, in the options of the note. */
export function fillDates(ctx, note, layout, box) {
  const { doc, local } = ctx;
  const now = datesOf(ctx, note.id, nodesIn(ctx, note.id));
  const kept = optionsOf(ctx, note.id).dates;
  const isSchedule = layout === 'schedule';
  const list = (part, heading, fields) => {
    const set = (id) => () => {
      // Another date can be in quite another month.
      if (part === 'start') local.monthIn.delete(keyOf(ctx, note.id));
      void setOptions(ctx, note.id, ({ dates }) => ({ dates: { ...dates, [part]: id } }));
    };
    const isAuto = !fields.some((f) => f.id === kept[part]);
    const automatic = part === 'plan' ? say('noPlan') : say('auto');
    const used = now[part];
    const hint = used ? say('autoIs', used) : part === 'end' ? say('oneDay') : null;
    box.append(
      menuHeading(doc, heading),
      menuRow(doc, { key: `dates-${part}-auto`, label: automatic, hint: isAuto && part !== 'plan' ? hint : null, checked: isAuto, run: set(null) }), // prettier-ignore
      ...fields.map((f) =>
        menuRow(doc, { key: `dates-${part}-${f.id}`, label: f.name, checked: kept[part] === f.id, run: set(f.id) }),
      ),
    );
  };
  list('start', isSchedule ? say('start') : say('field'), local.fields.filter((f) => f.kind === 'date')); // prettier-ignore
  if (isSchedule) list('end', say('end'), local.fields.filter((f) => canEnd(f) && f !== now.start)); // prettier-ignore
  const plans = local.fields.filter((f) => f.kind === 'date' && f !== now.start && f !== now.end);
  if (isSchedule && plans.length > 0) list('plan', say('plan'), plans);
}

/** What the chip above the items says, or null while there is no date field. */
export function datesText(ctx, note, layout) {
  const { start, end } = datesOf(ctx, note, nodesIn(ctx, note));
  if (!start) return null;
  return layout === 'schedule' && end
    ? say('chipTo', { start: start.name, end: end.name })
    : say('chip', { name: start.name });
}
