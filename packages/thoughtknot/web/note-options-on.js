// What is on in the view: how the items are sorted, filtered, grouped and coloured (#3990). It is a count on the Options button
// and a list at the foot of Options, and no line above the items, so that turning something on or off moves nothing.

import { boxesText } from './note-box-sets.js';
import { COLOURS } from './note-colours.js';
import { datesText, goesByDates } from './note-dates.js';
import { GROUPED_LAYOUTS } from './note-groups.js';
import { changeSort, clearFilterOf, coloursOf, filterOf, groupedBy, leftIn, setGroup, sortOf } from './note-options.js';
import { ruleWords, testOf } from './note-rules.js';
import { directionInside } from './note-sort.js';
import { barButton, menuHeading, mk, showCount } from './note-screen-menus.js';
import { showsRows } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteOptionsOn', {
  title: 'On in this view',
  none: 'No filter, sort, group or colours.',
  counted: '{name}. On: {what}',
  change: '{label}: {text}. Change',
  sorted: 'Sorted by',
  sortedBy: 'Sorted by {name}, {way}',
  sortedAndMore: 'Sorted by {name}, {way}, and {count} more',
  stopSorting: 'Stop sorting',
  filters: { one: '{count} filter', other: '{count} filters' },
  filterChip: '{words} · {left} of {all}',
  filterAll: '{words} · all {all}',
  filter: 'Filter',
  clearFilters: 'Clear the filters',
  lanes: 'Lanes',
  lanesBy: 'Lanes by {name}',
  groupedBy: 'Grouped by {name}',
  stopGrouping: 'Stop grouping',
  groups: 'Groups',
  dates: 'Dates',
  colourRules: { one: '{count} colour rule', other: '{count} colour rules' },
  colours: 'Colours',
});

/** One thing that is on. Pressing it goes to where it is set, and the cross turns it off. */
function chip(ctx, { tab, text, label, clear, panel = 'options', isOwn = true }) {
  const { doc, ui, screen } = ctx;
  const box = mk(doc, 'div', 'tk-o-chip');
  if (isOwn) box.dataset.own = text;
  const open = (el) => {
    if (panel === 'options') return void ui.showOptions(tab);
    screen.panels.open(panel, el.closest?.('.tk-note-screen')?.querySelector?.(`[data-k="${panel}"]`) ?? el);
  };
  box.append(barButton(doc, { key: `chip-${tab}`, label: say('change', { label, text }), text, run: open }));
  if (clear)
    box.append(barButton(doc, { key: `chip-${tab}-off`, label: clear.label, iconName: 'close', run: clear.run }));
  return box;
}

/** How the items are sorted, filtered, grouped and coloured, for the foot of Options. */
function whatIsOn(ctx, { activeNode, eff }) {
  // A table says it at its rows, and its columns are no fields of notes.
  if (showsRows(ctx, activeNode)) return [];
  const { id } = activeNode;
  const chips = [];
  const [first, ...more] = sortOf(ctx, id);
  if (first && eff.layout_mode !== 'spatial') {
    const by = { name: first.field.name, way: directionInside(first), count: more.length };
    const text = say(more.length > 0 ? 'sortedAndMore' : 'sortedBy', by);
    const run = () => void changeSort(ctx, id, () => []);
    chips.push(chip(ctx, { tab: 'sort', label: say('sorted'), text, clear: { label: say('stopSorting'), run } }));
  }
  const count = leftIn(ctx, id);
  if (count) {
    const { rules } = filterOf(ctx, id);
    const on = rules.filter((rule) => testOf(rule, []));
    const words = on.length === 1 ? ruleWords(on[0]) : say('filters', { count: on.length });
    const isAll = count.left === count.all;
    const text = say(isAll ? 'filterAll' : 'filterChip', { words, left: count.left, all: count.all });
    const run = () => void clearFilterOf(ctx, id);
    chips.push(chip(ctx, { tab: 'filter', label: say('filter'), text, clear: { label: say('clearFilters'), run } }));
  }
  const group = groupedBy(ctx, id);
  if (group && GROUPED_LAYOUTS.includes(eff.layout_mode)) {
    const isBoard = eff.layout_mode === 'board';
    const text = say(isBoard ? 'lanesBy' : 'groupedBy', { name: group.field.name });
    const run = () => void setGroup(ctx, id, null);
    // A board always has lanes.
    const clear = isBoard ? null : { label: say('stopGrouping'), run };
    chips.push(
      chip(ctx, { tab: 'group', label: isBoard ? say('lanes') : say('groups'), text, clear, isOwn: !isBoard }),
    );
  }
  // Which boxes there are is chosen with the layout.
  if (group?.layout && group.layout === eff.layout_mode)
    chips.push(chip(ctx, { tab: 'boxes', panel: 'layout', ...boxesText(group), isOwn: false }));
  const dates = goesByDates(eff.layout_mode) ? datesText(ctx, id, eff.layout_mode) : null;
  if (dates) chips.push(chip(ctx, { tab: 'group', label: say('dates'), text: dates, isOwn: false }));
  const colours = coloursOf(ctx, id).filter((rule) => testOf(rule, []) && COLOURS[rule.colour]);
  if (colours.length > 0) {
    const signs = colours.map((rule) => COLOURS[rule.colour]).join(' ');
    const words = colours.length === 1 ? ruleWords(colours[0]) : say('colourRules', { count: colours.length });
    chips.push(chip(ctx, { tab: 'colours', label: say('colours'), text: `${signs} ${words}` }));
  }
  return chips;
}

/** Draws the list, and puts the count on Options, and on Tools where a phone has Options. */
export function drawWhatIsOn(ctx, view) {
  const { doc, ui } = ctx;
  const chips = whatIsOn(ctx, view);
  ui.onPart.textContent = '';
  ui.onPart.append(
    menuHeading(doc, say('title')),
    ...(chips.length > 0 ? chips : [mk(doc, 'p', 'tk-nm-note', say('none'))]),
  );
  const own = chips.map((el) => el.dataset.own).filter(Boolean);
  const buttons = [ui.toolbar.querySelector?.('[data-k="options"]'), ui.phoneBar?.querySelector?.('[data-k="p-more"]')];
  for (const button of buttons.filter(Boolean))
    showCount(doc, button, own.length, (name) => say('counted', { name, what: own.join(', ') }));
}
