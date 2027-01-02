// Drawing the items of a note by their dates (#3488): a month of days, or a bar for each on a line of time. It takes
// plain data and knows nothing of the screen round it, so that a note can also be shown like this inside another one.

import { dateOf, dayOf } from './field-values.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('dates', {
  undated: 'No date yet',
  before: 'The month before',
  after: 'The next month',
  today: 'Today',
  toToday: 'Go to today',
  empty: 'Nothing this month.',
  goTo: 'Go to {day}',
  noField: 'Nothing here has a date. Add a date field, and then drop items on a day.',
  add: 'Add a date field',
  days: { one: '{start}, {count} day', other: '{start} to {end}, {count} days' },
  chart: 'Items on a line of time',
  onPlan: '{when}, as planned',
  late: { one: '{when}, {count} day later than planned', other: '{when}, {count} days later than planned' },
  early: { one: '{when}, {count} day earlier than planned', other: '{when}, {count} days earlier than planned' },
  untitled: 'Untitled',
});

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function button(doc, { key, text, label = text, run }) {
  const b = mk(doc, 'button', 'tk-dates-btn', text);
  b.type = 'button';
  b.dataset.k = key;
  b.setAttribute('aria-label', label);
  b.onclick = (ev) => {
    ev?.stopPropagation?.();
    run();
  };
  return b;
}

/** An item as only its name. It is an item as in any other layout: it can be selected, dragged and opened. */
export function renderMini(doc, { node, placement }, { callbacks }) {
  const slot = mk(doc, 'div', 'tk-slot');
  if (placement) slot.dataset.place = placement.id;
  const el = mk(doc, 'article', 'tk-element tk-mini');
  el.dataset.nodeId = node.id;
  el.tabIndex = 0;
  el.setAttribute('aria-label', node.title || say('untitled'));
  el.append(mk(doc, 'span', 'tk-element-title', node.title || say('untitled')));
  el.onclick = (ev) => {
    ev?.stopPropagation?.();
    callbacks.onPick?.(node.id);
  };
  el.ondblclick = (ev) => {
    ev?.stopPropagation?.();
    callbacks.onOpen?.(node.id);
  };
  slot.append(el);
  return { slot, el };
}

/** Where a day ends in a string such as `2026-12`. */
export const monthOf = (day) => dateOf(day).slice(0, 7);
const firstOf = (month) => dayOf(`${month}-01`);
export function monthAfter(month, by) {
  const [year, at] = month.split('-').map(Number);
  const next = year * 12 + at - 1 + by;
  return `${String(Math.floor(next / 12)).padStart(4, '0')}-${String((next % 12) + 1).padStart(2, '0')}`;
}

/** The month to open at: this one if it has something, or else the one with the next thing in it, or the last one. */
export function monthFor(items, today) {
  const days = items.map(({ start }) => start).filter((day) => day !== null);
  const now = monthOf(today);
  if (days.length === 0 || days.some((day) => monthOf(day) === now)) return now;
  const next = days.filter((day) => day > today);
  return monthOf(next.length > 0 ? Math.min(...next) : Math.max(...days));
}

/** The box that a day, or having no date, is. Its first line says which, and what is let go in it goes there. */
function dayBox(doc, key, cls) {
  const box = mk(doc, 'section', `tk-day ${cls}`);
  const head = mk(doc, 'h4', 'tk-day-head');
  head.dataset.group = key;
  box.append(head);
  return { box, head };
}

function tray(doc, items, how) {
  const { box, head } = dayBox(doc, '', 'tk-tray');
  head.textContent = say('undated');
  box.classList.toggle('is-empty', items.length === 0);
  const list = mk(doc, 'div', 'tk-tray-items');
  list.append(...items.map((item) => renderMini(doc, item, how).slot));
  box.append(list);
  return box;
}

/** What says that there is no date to go by, with the way to add one. */
export function noField(doc, { onAddField }) {
  const box = mk(doc, 'div', 'tk-dates-none');
  box.append(mk(doc, 'p', '', say('noField')));
  if (onAddField) box.append(button(doc, { key: 'dates-add', text: say('add'), run: onAddField }));
  return box;
}

/** The name of the month and the ways to the others. */
function monthBar(doc, { month, today, items }, { onMonth }) {
  const [year, at] = month.split('-').map(Number);
  const bar = mk(doc, 'div', 'tk-cal-bar');
  const to = (key, text, label, by) => button(doc, { key, text, label, run: () => onMonth?.(by) });
  const title = `${region().months()[at - 1]} ${region().number(year, { useGrouping: false })}`;
  // The two stay side by side where the name takes the whole row.
  const steps = mk(doc, 'span', 'tk-cal-steps');
  steps.append(
    to('month-before', '‹', say('before'), monthAfter(month, -1)),
    to('month-after', '›', say('after'), monthAfter(month, 1)),
  );
  bar.append(mk(doc, 'h4', 'tk-cal-title', title), steps);
  if (month !== monthOf(today)) bar.append(to('month-today', say('today'), say('toToday'), monthOf(today)));
  const days = items.map(({ start }) => start).filter((day) => day !== null);
  if (days.length > 0 && !days.some((day) => monthOf(day) === month)) {
    const from = firstOf(month);
    const nearest = days.reduce((a, b) => (Math.abs(b - from) < Math.abs(a - from) ? b : a));
    const text = say('goTo', { day: region().day(dateOf(nearest)) });
    bar.append(mk(doc, 'span', 'tk-cal-none', say('empty')), to('month-nearest', text, text, monthOf(nearest)));
  }
  return bar;
}

/**
 * A month. `items` are `{ node, placement, start }` with the day as a number, or null for none. `has` says whether there
 * is a date field at all. `callbacks` also has `onMonth(month)` and `onAddField()`.
 */
export function renderCalendarLayout(doc, data, { callbacks }) {
  const { month, today, items, has } = data;
  const how = { callbacks };
  const wrap = mk(doc, 'div', 'tk-cal');
  if (!has) wrap.append(noField(doc, callbacks));
  wrap.append(monthBar(doc, data, callbacks));
  const grid = mk(doc, 'div', 'tk-cal-grid');
  const names = region().weekdays('short');
  for (const name of names) {
    const el = mk(doc, 'span', 'tk-cal-weekday', name);
    el.setAttribute('aria-hidden', 'true');
    grid.append(el);
  }
  const from = firstOf(month);
  const until = firstOf(monthAfter(month, 1));
  // Day 0 was a Thursday, which is day 4 of a week from Monday.
  const before = (((from + 4 - region().firstDay) % 7) + 7) % 7;
  const on = Map.groupBy(items, ({ start }) => start);
  for (let day = from; day < until; day++) {
    const iso = dateOf(day);
    const { box, head } = dayBox(doc, iso, 'tk-cal-day');
    if (day === from) box.style.setProperty?.('--tk-from', String(before + 1));
    box.classList.toggle('is-today', day === today);
    const own = on.get(day) ?? [];
    box.classList.toggle('is-empty', own.length === 0);
    head.setAttribute('aria-label', region().day(iso, 'full'));
    if (day === today) head.setAttribute('aria-current', 'date');
    head.append(
      mk(doc, 'span', 'tk-day-name', names[(before + day - from) % 7]),
      mk(doc, 'span', 'tk-day-number', region().number(day - from + 1)),
    );
    box.append(...own.map((item) => renderMini(doc, item, how).slot));
    grid.append(box);
  }
  wrap.append(grid, tray(doc, on.get(null) ?? [], how));
  return wrap;
}

/** How wide a day is at least, and where a line is drawn, by how many days there are. */
function scaleFor(days) {
  if (days <= 70) return { least: 26, unit: 'week' };
  if (days <= 800) return { least: 5, unit: 'month' };
  return { least: Math.max(0.05, Math.min(1, 20_000 / days)), unit: 'year' };
}

/** The days that get a line, with what is written at it. */
function linesFor(from, until, unit) {
  const lines = [];
  if (unit === 'week') {
    for (let day = from; day < until; day++)
      if ((((day + 4 - region().firstDay) % 7) + 7) % 7 === 0) lines.push([day, region().day(dateOf(day))]);
    return lines;
  }
  const step = unit === 'month' ? 1 : 12;
  const names = region().months('short');
  for (let month = `${dateOf(from).slice(0, unit === 'month' ? 7 : 4)}${unit === 'month' ? '' : '-01'}`; ;) {
    const day = firstOf(month);
    if (day === null || day >= until) return lines;
    const [year, at] = month.split('-').map(Number);
    const written = region().number(year, { useGrouping: false });
    if (day >= from) lines.push([day, unit === 'year' ? written : `${names[at - 1]} ${written}`]);
    month = monthAfter(month, step);
  }
}

/** When an item is, and how that is against the day it was planned to end, where it has one. */
function whenOf({ start, days, planned = null }) {
  const last = start + days - 1;
  const [from, to] = [start, last].map((day) => region().day(dateOf(day)));
  const when = say('days', { start: from, end: to, count: days });
  if (planned === null) return when;
  if (last === planned) return say('onPlan', { when });
  return say(last > planned ? 'late' : 'early', { when, count: Math.abs(last - planned) });
}

/**
 * A bar for each item, from its start and as long as it takes. `items` are `{ node, placement, start, days }`, and
 * `planned` is the day that one was meant to end. What has no date stands under them.
 */
export function renderScheduleLayout(doc, { items, today, has }, { callbacks }) {
  const how = { callbacks };
  const wrap = mk(doc, 'div', 'tk-sch');
  if (!has) wrap.append(noField(doc, callbacks));
  const dated = items.filter(({ start }) => start !== null);
  // Without any date it is the time around today, so that there is a day to drop something on.
  const isBare = dated.length === 0;
  if (!isBare || has) {
    const first = isBare ? today : Math.min(...dated.map(({ start, planned }) => Math.min(start, planned ?? start)));
    const last = isBare
      ? today + 28
      : Math.max(...dated.map(({ start, days, planned }) => Math.max(start + days, (planned ?? start) + 1)));
    const more = Math.ceil((last - first) * 0.05);
    const [from, until] = [first - Math.min(2, more), last + Math.max(3, more)];
    const { least, unit } = scaleFor(until - from);
    const part = (day) => ((day - from) / (until - from)) * 100;
    const scroll = mk(doc, 'div', 'tk-sch-scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'group');
    scroll.setAttribute('aria-label', say('chart'));
    const time = mk(doc, 'div', `tk-sch-time${isBare ? ' is-empty' : ''}`);
    Object.assign(time.dataset, { from: String(from), until: String(until) });
    time.style.setProperty?.('--tk-least', `${Math.round((until - from) * least)}px`);
    const line = (day, text, cls = '') => {
      const el = mk(doc, 'span', `tk-sch-line ${cls}`, text);
      el.setAttribute('aria-hidden', 'true');
      el.style.setProperty?.('--tk-at', String(part(day)));
      return el;
    };
    time.append(...linesFor(from, until, unit).map(([day, text]) => line(day, text)));
    if (today >= from && today < until) time.append(line(today, say('today'), 'is-today'));
    for (const item of dated) {
      const { slot, el } = renderMini(doc, item, how);
      slot.style.setProperty?.('--tk-at', String(part(item.start)));
      slot.style.setProperty?.('--tk-len', String((item.days / (until - from)) * 100));
      const when = whenOf(item);
      el.setAttribute('aria-label', `${item.node.title || say('untitled')}, ${when}`);
      const bar = mk(doc, 'span', 'tk-sch-bar');
      bar.setAttribute('aria-hidden', 'true');
      el.insertBefore(bar, el.children[0]);
      el.append(mk(doc, 'span', 'tk-sch-when', when));
      if ((item.planned ?? null) !== null) {
        // The end of that day. It is a sign for the eye, and the words say the same.
        const mark = mk(doc, 'span', `tk-sch-plan${item.start + item.days - 1 > item.planned ? ' is-late' : ''}`);
        mark.setAttribute('aria-hidden', 'true');
        mark.style.setProperty?.('--tk-plan', String(part(item.planned + 1)));
        slot.append(mark);
      }
      time.append(slot);
    }
    scroll.append(time);
    wrap.append(scroll);
  }
  wrap.append(tray(doc, items.filter(({ start }) => start === null), how)); // prettier-ignore
  return wrap;
}
