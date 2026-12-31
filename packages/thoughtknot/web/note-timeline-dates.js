// A timeline that runs on real dates (#3345). The playhead goes from day to day, and the note shows how things stand then:
// what comes later is faint, and what is on that day has a line around it. Each day on which something starts is a moment,
// so going from one to the next and presenting work as they do on seconds. Effects, moments and sounds of the user's own
// are kept, and come back when it runs on seconds or clicks again.

import { dateOf } from './field-values.js';
import { datedItems } from './note-dates.js';
import { mk } from './note-screen-menus.js';
import { LANE, percent } from './note-timeline-drag.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-timeline-dates', {
  first: 'See the plan as it stands on any day',
  how: 'Drag the playhead, or press Play. By {name}: what comes later is faint, and what is on that day has a line around it.',
  kept: 'Your effects, moments and sounds are kept for when it runs on seconds or clicks.',
  none: 'No item in this note has a date yet. Give one a date, and it shows here.',
  nothing: 'Nothing in this note has a date yet.',
  from: '{from} to {to}',
  item: '{name}: {when}',
  untitled: 'Untitled',
});

/** How long a day takes: two a second, and faster in a long plan so that it takes about half a minute. */
const [LONGEST, SHORTEST, WHOLE] = [500, 40, 30_000];
/** How much is left to see of what comes later. */
const LATER = 0.25;
const MOST_TICKS = 5;
const TICKS = [1, 2, 7, 14, 28, 91, 182, 365, 730, 1825, 3650, 18_250];

const words = (day) => region().day(dateOf(day));
const spoken = (from, to) => (from === to ? words(from) : say('from', { from: words(from), to: words(to) }));

/**
 * What a timeline plays on dates, in place of its effects, moments and sounds. Any other timeline stays as it is. `inner`
 * is what runs inside the note: the days of a note that keeps in step belong to the plan too.
 */
export function onDates(ctx, id, data, inner = []) {
  if (data?.unit !== 'date') return data;
  const { field, items: found } = datedItems(ctx, id);
  const items = found.sort((a, b) => a.start - b.start);
  const along = inner.flatMap((one) => (one.how === 'follow' && one.data.days) || []);
  const all = [...items, ...along.flatMap((days) => days.items)].sort((a, b) => a.start - b.start);
  const first = all[0]?.start ?? 0;
  const count = all.reduce((most, { start, days }) => Math.max(most, start + days - first), 0);
  const perDay = Math.round(Math.min(LONGEST, Math.max(SHORTEST, WHOLE / Math.max(1, count))));
  const starts = new Map();
  for (const { node, start } of all) if (!starts.has(start)) starts.set(start, node.id);
  const moments = [...starts].map(([day, see]) => ({
    id: `day-${day}`,
    at: (day - first) * perDay,
    name: words(day),
    see,
  }));
  const hasOwn = data.cues.length + data.sounds.length > 0 || data.moments.length > 1;
  return {
    ...data,
    cues: [],
    plays: [],
    clips: [],
    sounds: [],
    moments,
    days: { name: field?.name || along[0]?.name || '', items, first, count, perDay, hasOwn },
  };
}

/** The day at a time. At the very end it is still the last one. */
export const dayAt = ({ first, count, perDay }, ms) =>
  first + Math.min(Math.max(0, count - 1), Math.floor((ms + 1) / perDay));

export const dayWords = (days, ms) => (days.count === 0 ? '' : words(dayAt(days, ms)));
export const allDays = (days) => (days.count === 0 ? say('nothing') : spoken(days.first, days.first + days.count - 1));

/** How each item with a date looks on a day, kept as the looks of effects are. The others look as always. */
export function dayLooks(days, day) {
  return new Map(
    days.items.map(({ node, start, days: long }) => {
      const isLater = start > day;
      const isNow = !isLater && day < start + long;
      return [`node:${node.id}`, { target_node_id: node.id, opacity: isLater ? LATER : 1, highlight: isNow ? 1 : 0 }];
    }),
  );
}

/** The days that the ruler names. */
export function dayTicks({ first, count, perDay }) {
  const step = TICKS.find((n) => count / n <= MOST_TICKS) ?? TICKS.at(-1);
  return Array.from({ length: Math.ceil(count / step) }, (_, i) => ({
    at: i * step * perDay,
    text: words(first + i * step),
  }));
}

/** What the panel says in the place where effects are made. */
export function renderDays({ doc }, tl) {
  const { days } = tl.data;
  const strip = mk(doc, 'div', 'tk-tl-edit is-days');
  const part = mk(doc, 'div', 'tk-tl-part');
  part.append(mk(doc, 'b', '', say('first')));
  part.append(mk(doc, 'span', 'tk-tl-hint', days.count === 0 ? say('none') : say('how', { name: days.name })));
  if (days.hasOwn) part.append(mk(doc, 'span', 'tk-tl-hint', say('kept')));
  strip.append(part);
  return strip;
}

/** In Details, a row for each item with a date, with its days as a bar. A press goes to its first day. */
export function renderDayRows(ctx, tl) {
  const { doc, local } = ctx;
  const { items, first, count, perDay } = tl.data.days;
  return items.map(({ node, start, days }) => {
    const title = node.title || say('untitled');
    const when = spoken(start, start + days - 1);
    const go = () => {
      ctx.selectItem?.(node.id);
      tl.jump((start - first) * perDay, { see: { see: node.id } });
      tl.redraw();
    };
    const row = mk(doc, 'div', `tk-tl-item${local.selectedNodeId === node.id ? ' is-on' : ''}`);
    const name = mk(doc, 'button', 'tk-tl-name', title);
    const line = mk(doc, 'div', 'tk-tl-line');
    line.style.height = `${LANE}px`;
    const bar = mk(doc, 'button', 'tk-tl-effect is-day');
    for (const [el, key] of [
      [name, `tl-i-${node.id}`],
      [bar, `tl-d-${node.id}`],
    ]) {
      Object.assign(el, { type: 'button', title: say('item', { name: title, when }), onclick: go });
      el.dataset.k = key;
    }
    bar.setAttribute('aria-label', say('item', { name: title, when }));
    Object.assign(bar.style, { left: percent(start - first, count), width: percent(days, count), top: '3px' });
    line.append(bar);
    row.append(name, line);
    return row;
  });
}
