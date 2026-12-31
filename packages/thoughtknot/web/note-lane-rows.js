// The menu way of what a drag does on a board or a calendar: another lane, or another day (#3337). Every drag has one.

import { dayIn } from './date-fields.js';
import { dropOnDay } from './note-dates.js';
import { isFixed, lanesIn, placeAround } from './note-embed-line.js';
import { dropInLane, laneOf } from './note-group-drop.js';
import { groupedBy, groupsIn } from './note-options.js';
import { menuHeading, menuRow } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-lane-rows', { lane: 'Move to another group', day: 'Move to another day' });

/** One day and one week, both ways. What each row says comes from the drag, so it names the new date. */
const STEPS = Object.freeze([-7, -1, 1, 7]);

function dayRows(ctx, body, { node, from, run }) {
  const { start } = ctx.local.datesIn.get(from) ?? {};
  if (!start || dayIn(node, start) === null) return;
  const rows = STEPS.map((by) => [by, dropOnDay(ctx, { from, nodes: [node] }, { by })]).filter(([, to]) => to?.run);
  if (rows.length === 0) return;
  body.append(menuHeading(ctx.doc, say('day')));
  for (const [by, to] of rows)
    body.append(menuRow(ctx.doc, { key: `item-day-${by}`, label: to.say, run: () => run(to.run) }));
}

/** `el` is the item as it is shown in the note `from`. */
export function laneRows(ctx, body, { el, node, from, run }) {
  if (!el || !ctx.userApi() || isFixed(el)) return;
  if (el.closest('.tk-cal, .tk-sch')) return dayRows(ctx, body, { node, from, run });
  // A board that is shown inside the words has groups of its own.
  const box = placeAround(el, from) ?? null;
  const by = box ? lanesIn(box)?.by : groupedBy(ctx, from);
  const lane = laneOf(from, el);
  // Named boxes have a choice of their own.
  if (!by || by.layout || lane === null) return;
  const rows = ((box ? lanesIn(box)?.groups : groupsIn(ctx, from)) ?? [])
    .filter((group) => group.key !== lane)
    .map((group) => [group, dropInLane(ctx, { from, nodes: [node], lane, box }, { group }, false)])
    .filter(([, to]) => to?.run);
  if (rows.length === 0) return;
  body.append(menuHeading(ctx.doc, say('lane')));
  for (const [group, to] of rows)
    body.append(menuRow(ctx.doc, { key: `item-lane-${group.key || 'none'}`, label: to.say, run: () => run(to.run) }));
}
