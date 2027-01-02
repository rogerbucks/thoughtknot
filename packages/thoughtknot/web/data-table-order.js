// What a data table is sorted and grouped by (#3840), in one panel: the same choices as for the items of a note.

import { groupRules } from './note-rules-panel.js';
import { setOptions } from './note-options.js';
import { sortRules } from './note-options-panel.js';
import { menuHeading } from './note-screen-menus.js';
import { openPanel } from './data-table-filter.js';
import { MOST_SORTS, waysIn, waysOf } from './data-table-model.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataOrder', {
  group: 'Group by',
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

export function openOrder(view, button) {
  const { ctx, model } = view;
  const fill = (body) => {
    const { sort, group } = waysOf(ctx, model);
    const { fields } = model;
    const change = (fn) => void changeSort(view, fn);
    body.append(
      ...sortRules(ctx, { rules: sort, fields, change, none: say('none'), most: MOST_SORTS }),
      // A board has its lanes in place of these.
      ...(view.as
        ? []
        : [
            menuHeading(ctx.doc, say('group')),
            ...groupRules(ctx, { now: group, fields, set: (next) => void setGroup(view, next) }),
          ]),
    );
  };
  openPanel(view, 'data-order', button, fill);
}
