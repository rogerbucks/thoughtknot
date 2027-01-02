// The one menu of a data table for which rows show, in what order and in which groups (#3840, #3990). Its button keeps its size
// and has a count, and the menu keeps its size too, so that nothing on the screen moves when a choice is made.

import { groupRules } from './note-rules-panel.js';
import { setOptions } from './note-options.js';
import { sortRules } from './note-options-panel.js';
import { menuRow, mk } from './note-screen-menus.js';
import { fillFilter, openPanel } from './data-table-filter.js';
import { region } from './region.js';
import { MOST_SORTS, nowOf, waysIn, waysOf } from './data-table-model.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataOrder', {
  filter: 'Filter',
  sort: 'Sort',
  group: 'Group',
  parts: 'What to change',
  counted: '{name}: {count}',
  none: 'Rows are in the order they were added.',
});

export const orderKey = ({ model, nth }) => `data-order-${model.id}|${nth}`;

const changeSort = ({ ctx, model }, fn) =>
  setOptions(ctx, model.id, (kept) => ({
    sort: fn(waysIn(model, kept).sort).map(({ field, part, down }) => ({
      ...{ field: field.id, part: part ?? null, down: down === true },
    })),
  }));

/** From a heading. A column that is sorted by already is turned round or let go, and any other takes over. */
export const sortByOne = (view, field, down) =>
  changeSort(view, (rules) => {
    const now = rules.find((rule) => rule.field.id === field.id);
    if (!now) return [{ field, down }];
    return (now.down === true) === down
      ? rules.filter((rule) => rule !== now)
      : rules.with(rules.indexOf(now), { ...now, down });
  });

const setGroup = ({ ctx, model }, group) =>
  setOptions(ctx, model.id, () => ({ group: group && { field: group.field.id, part: group.part ?? null } }));

const PARTS = {
  filter: {
    count: ({ filter }) => filter.rules.length,
    fill: fillFilter,
  },
  sort: {
    count: ({ sort }) => sort.length,
    fill(view, body) {
      const { ctx, model } = view;
      const change = (fn) => void changeSort(view, fn);
      const { sort: rules } = waysOf(ctx, model);
      body.append(...sortRules(ctx, { rules, fields: model.fields, change, none: say('none'), most: MOST_SORTS }));
    },
  },
  group: {
    count: ({ group }) => (group ? 1 : 0),
    fill(view, body) {
      const { ctx, model } = view;
      const { group: now } = waysOf(ctx, model);
      body.append(...groupRules(ctx, { now, fields: model.fields, set: (next) => void setGroup(view, next) }));
    },
  },
};
/** A board and the like has lanes or bars of its own, so there is nothing to group. */
const partsOf = (view) => Object.keys(PARTS).filter((key) => key !== 'group' || !view.as);

/** How many choices are on, for the button. */
export const countOn = (view) =>
  partsOf(view).reduce((sum, key) => sum + PARTS[key].count(waysOf(view.ctx, view.model)), 0);

/** `part` is the one to open with. Otherwise it is the last one that was used. */
export function openOrder(view, button, part = null) {
  const { ctx, model } = view;
  const { doc, local } = ctx;
  if (part) local.orderPart = part;
  const fill = (body) => {
    const parts = partsOf(view);
    const now = parts.includes(local.orderPart) ? local.orderPart : parts[0];
    const ways = waysOf(ctx, model);
    const tabs = mk(doc, 'div', 'tk-nm-seg tk-o-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', say('parts'));
    for (const key of parts) {
      const count = PARTS[key].count(ways);
      const run = () => openOrder(nowOf(view), button, key);
      const tab = menuRow(doc, { key: `data-part-${key}`, label: say(key), run });
      tab.classList.toggle('is-on', key === now);
      tab.setAttribute('aria-pressed', String(key === now));
      if (count > 0) {
        tab.setAttribute('aria-label', say('counted', { name: say(key), count }));
        tab.append(mk(doc, 'span', 'tk-nb-count', region().number(count)));
      }
      tabs.append(tab);
    }
    body.append(tabs);
    PARTS[now].fill(view, body);
  };
  openPanel(view, 'data-order', button, fill, { isFresh: part !== null });
}
