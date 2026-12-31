// The dates of the items of a note, for a calendar and a schedule (#3488): which fields they come from, what month
// shows, and what letting go on a day does.

import { canHaveFields, dateOf, dayOf, formulaOf, readValue } from './field-values.js';
import { boxOf } from './item-size.js';
import { monthFor, monthOf, renderCalendarLayout, renderScheduleLayout } from './layout-dates.js';
import { makeField } from './note-field-add.js';
import { fieldsFor, hasFormula, rawOf } from './note-fields-data.js';
import { counted, setAllOnMany } from './note-many.js';
import { itemsIn, optionsOf, saveOptions, setOptions, sortOf } from './note-options.js';
import { menuHeading, menuRow } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-dates', {
  field: 'Date',
  start: 'Starts on',
  end: 'Ends on, or takes',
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
});

export const isDated = (mode) => mode === 'calendar' || mode === 'schedule';
const today = () => dayOf(region().today());
const isLength = ({ kind }) => kind === 'duration';
const canEnd = ({ kind }) => kind === 'date' || kind === 'duration';

/** The dates that a duration links: start, end and how long. */
const linksOf = (fields) =>
  fields.flatMap((length) => {
    if (!isLength(length)) return [];
    const [start, end] = [length.settings?.start, length.settings?.end].map((id) => fields.find((f) => f.id === id));
    return start?.kind === 'date' && end?.kind === 'date' ? [{ start, end, length }] : [];
  });

const dayIn = (node, field) => (field && canHaveFields(node) ? dayOf(rawOf(node, field)) : null);

/**
 * The fields that say when: `start`, and `end` for a schedule, which is a date or how many days it takes. Without a
 * choice it is the date that most of the items have, or the start that belongs to it. `start` is null where there is none.
 */
export function datesOf(ctx, id, nodes) {
  const { fields } = ctx.local;
  const kept = optionsOf(ctx, id).dates;
  const dates = fields.filter((f) => f.kind === 'date');
  const links = linksOf(fields);
  const usual = () => {
    const own = nodes.filter(canHaveFields);
    const count = (field) => own.filter((node) => dayIn(node, field) !== null).length;
    const used = fieldsFor(ctx, own).filter((f) => f.kind === 'date');
    used.sort((a, b) => count(b) - count(a));
    // One that a formula works out can't be changed by dragging, so it is only taken where there is no other.
    const isTyped = (f) => !formulaOf(f);
    const first = used.find(isTyped) ?? used[0] ?? dates.find(isTyped) ?? dates[0];
    return links.find((link) => link.end === first)?.start ?? first ?? null;
  };
  const start = dates.find((f) => f.id === kept.start) ?? usual();
  const link = links.find((one) => one.start === start) ?? null;
  const own = fields.find((f) => f.id === kept.end && canEnd(f) && f !== start);
  return { start, end: own ?? link?.end ?? null, link };
}

/** What is no number of days is kept as it is, and counts as one. */
const lengthOf = ({ fits, value }) => (fits && value !== null ? Number(value) : 1);

/** How many days an item takes. One without an end, or with an end before its start, takes one. */
function daysOf(node, { end }, start) {
  if (!end || start === null || !canHaveFields(node)) return 1;
  const days = isLength(end) ? lengthOf(readValue(end, rawOf(node, end))) : (dayIn(node, end) ?? start) - start + 1;
  return Number.isFinite(days) && days >= 1 ? Math.ceil(days) : 1;
}

const itemsWith = (dates, places, nodesById) =>
  places.flatMap((placement) => {
    const node = nodesById.get(placement.child_id);
    if (!node) return [];
    const start = dayIn(node, dates.start);
    return [{ node, placement, start, days: daysOf(node, dates, start) }];
  });

/** All items of a note, also those that its filter leaves out, so that filtering never changes which date it goes by. */
const nodesIn = (ctx, id) => {
  const { local } = ctx;
  const all = itemsIn(ctx, id);
  if (all.length > 0) return all;
  const ids = new Set(local.placements.filter((p) => p.parent_id === id && !p.deleted_at).map((p) => p.child_id));
  return local.nodes.filter((node) => ids.has(node.id));
};

/** The items of a note that have a date, each with its first day and how many days it takes, and the field that says so. */
export function datedItems(ctx, id) {
  const nodes = nodesIn(ctx, id);
  const dates = datesOf(ctx, id, nodes);
  const items = nodes.map((node) => ({ node, start: dayIn(node, dates.start) })).filter(({ start }) => start !== null);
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
  // One step of Undo, so that a field that was not meant goes with one press.
  const add = () =>
    ctx.screen.run(async () => {
      const field = await makeField(ctx, { name: freeName(local.fields), kind: 'date' });
      await saveOptions(ctx, note.id, () => ({ dates: { start: field.id, end: null } }));
    });
  const callbacks = {
    onPick: (id) => {
      if (!ctx.inkController?.getState().drawMode) ctx.selectItem(id);
    },
    onOpen: (id) => {
      if (!ctx.inkController?.getState().drawMode) ctx.openNote(id);
    },
    onMonth: show,
    onAddField: add,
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
function startAt(node, dates, day) {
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
  if (dates.start !== start.id) await saveOptions(ctx, id, () => ({ dates: { ...dates, start: start.id } }));
}

/** What letting go on a day does, in words. `run` is null when it can't go there, and then `say` tells why. */
export function dropOnDay(ctx, what, { day, by }) {
  const { from } = what;
  const dates = ctx.local.datesIn.get(from);
  if (!dates?.start) return null;
  const { start, link } = dates;
  // Those without a date can't be some days later. They stay as they are.
  const nodes = by === undefined ? what.nodes : what.nodes.filter((node) => dayIn(node, start) !== null);
  const why = whyNot(start, nodes);
  if (why) return { say: why, run: null };
  const items = counted(nodes.length);
  const isBoth = day === null && nodes.some((node) => clearsBoth(node, dates));
  const name = isBoth ? say('both', { start: start.name, end: link.end.name }) : start.name;
  const save = async (setFor, message) => {
    await keepDates(ctx, from, start);
    return setAllOnMany(ctx, nodes, setFor, message);
  };
  if (by !== undefined) {
    const how = say(by > 0 ? 'moveOne' : 'moveBack', { count: Math.abs(by) });
    const one = nodes.length === 1 ? dayIn(nodes[0], start) : null;
    const label = one === null ? how : say('set', { name, day: region().day(dateOf(one + by)) });
    // One that has lost its date since stays without.
    const setFor = (node) => (dayIn(node, start) === null ? [] : startAt(node, dates, dayIn(node, start) + by));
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
    const used = now[part];
    const hint = used ? say('autoIs', used) : part === 'end' ? say('oneDay') : null;
    box.append(
      menuHeading(doc, heading),
      menuRow(doc, { key: `dates-${part}-auto`, label: say('auto'), hint: isAuto ? hint : null, checked: isAuto, run: set(null) }), // prettier-ignore
      ...fields.map((f) =>
        menuRow(doc, { key: `dates-${part}-${f.id}`, label: f.name, checked: kept[part] === f.id, run: set(f.id) }),
      ),
    );
  };
  list('start', isSchedule ? say('start') : say('field'), local.fields.filter((f) => f.kind === 'date')); // prettier-ignore
  if (isSchedule) list('end', say('end'), local.fields.filter((f) => canEnd(f) && f !== now.start)); // prettier-ignore
}

/** What the chip above the items says, or null while there is no date field. */
export function datesText(ctx, note, layout) {
  const { start, end } = datesOf(ctx, note, nodesIn(ctx, note));
  if (!start) return null;
  return layout === 'schedule' && end
    ? say('chipTo', { start: start.name, end: end.name })
    : say('chip', { name: start.name });
}
