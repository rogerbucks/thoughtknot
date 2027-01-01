// The parts around the rows of a data table (#3542): the bar above, the headings, and the totals below.

import { announce, isNarrowed, nowOf, reload, rowWhenHere, waysOf } from './data-table-model.js';
import { openColumn, openColumns, openNewColumn } from './data-table-column.js';
import { clearFilter, filterKey, openFilter } from './data-table-filter.js';
import { openOrder, orderKey } from './data-table-order.js';
import { aboutWords, allRowsButton, lookFor } from './data-table-find.js';
import { startBox } from './data-table-edit.js';
import { isNumber, lostRows, lostWords, nameColumn, sayDone, send } from './data-table-save.js';
import { totalsFor } from './note-totals.js';
import { barButton, icon, keepFocus, mk } from './note-screen-menus.js';
import { keyIn } from './note-way.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataParts', {
  row: 'Row',
  addRow: 'Add a row',
  addColumn: 'Add a column',
  columns: 'Columns',
  allColumns: 'All columns',
  sortedBy: '{name} {how}',
  nth: '{how}, {n} of {count}',
  inGroups: { one: 'in {count} group', other: 'in {count} groups' },
  order: 'Sort, group',
  ordering: 'Sort, group: {count}',
  sort: 'Sort',
  sorting: 'Sort: {count}',
  filter: 'Filter',
  filtering: { one: 'Filter, {count} rule', other: 'Filter, {count} rules' },
  rows: { one: '{count} row', other: '{count} rows' },
  some: '{count} of {all} rows',
  hides: 'Added a row. The filter or the search hides it while it is empty.',
  clear: 'Show all rows',
  notAdded: 'The row was not added. {why}',
  head: '{name}: sort, filter, total and more',
  up: 'sorted up',
  down: 'sorted down',
  numbers: 'Row number',
  totalOf: '{total} of {name}: {text}',
  reading: 'Reading the rows.',
  again: 'Try again',
  none: 'There are no rows yet.',
  noMatch: 'No row matches the filter.',
  leftOut: { one: '{count} left out', other: '{count} left out' },
});

/** Widths until the user sets one. The first column, which names the row, takes the most. */
const WIDE = Object.freeze({ name: 220, amount: 130, other: 180, add: 48 });
/** Usual widths grow with the text size. One that the user has set stays as it is. */
const usual = (px) => `calc(${px}px * var(--tk-text-scale, 1))`;
/** As wide as the longest row number: on a wide screen, and on a narrow one. */
export const widthOfNumbers = ({ count }) => {
  const digits = region().number(Math.max(1, count)).length;
  return { wide: Math.max(64, digits * 8 + 14), narrow: Math.max(44, digits * 8 + 10) };
};
const usualWidth = (field, x) => (x === 0 ? WIDE.name : isNumber(field) ? WIDE.amount : WIDE.other);
const MOST_FOR_TOTAL = 320;
/** A total that is cut short would say another amount, so a column that has no width of its own makes room for it. */
const widthOfTotal = (text = '') => Math.min(MOST_FOR_TOTAL, Math.ceil(text.length * 9.5) + 26);
/** The totals that show, by column. */
export const totalTexts = ({ ctx, model }) => {
  const { totals } = waysOf(ctx, model);
  return Object.fromEntries(model.totals.filter(({ column }) => totals[column]).map((one) => [one.column, one.text]));
};

/** Draws a part only when what it says has changed, and leaves the focus where it was. */
function drawOnce(view, part, says, draw) {
  const key = JSON.stringify(says);
  if (part.dataset.says === key) return;
  part.dataset.says = key;
  keepFocus(view.ctx.doc, part, () => {
    part.textContent = '';
    draw();
  });
}

/** Why there are no rows, and what was typed in rows that are gone. */
export function drawState(view) {
  const { ctx, model, state } = view;
  const { doc } = ctx;
  const isReady = model.fields !== null;
  const why = model.why ?? (isReady ? null : say('reading'));
  const isEmpty = isReady && model.count === 0 && model.fresh === model.turn;
  const { words: wanted, count } = model;
  const found = model.fresh === model.turn ? aboutWords(model, isFiltered(view)) : null;
  const words = why ?? found ?? (isEmpty ? say(model.all > 0 ? 'noMatch' : 'none') : null);
  drawOnce(
    view,
    state,
    [words, wanted, model.why, model.lost.map(({ row, field, value }) => [row, field.id, value])],
    () => {
      if (words) {
        const line = mk(doc, 'div', 'tk-dt-state');
        line.append(mk(doc, 'p', 'tk-nm-note', words));
        const again = { key: `data-again-${model.id}`, label: say('again'), text: say('again') };
        if (model.why) line.append(barButton(doc, { ...again, run: () => reload(ctx, model) }));
        else if (wanted && found && !view.isFixed) line.append(allRowsButton(view));
        state.append(line);
      }
      state.append(...lostRows(ctx, model, view));
    },
  );
  state.hidden = !words && model.lost.length === 0;
  const told = [words, count > 0 || !isReady ? aboutRows(view) : null, ...lostWords(model)].filter(Boolean).join(' ');
  // What was there when the table was drawn is read with it. Only a change is news.
  if (!model.told || model.fresh !== model.turn) return void (model.told ??= isReady ? told : null);
  if (model.told !== told) announce(model, told);
  model.told = told;
}

const isFiltered = (view) => waysOf(view.ctx, view.model).filter.rules.length > 0;

/** Adds an empty row and goes into its first cell. */
export async function addRow(view) {
  const { ctx, model } = view;
  if (model.isAdding) return;
  model.isAdding = true;
  try {
    const request = { op: 'add_rows', table: model.id, columns: [nameColumn(model.fields[0])], rows: [[null]] };
    const { entry } = await ctx.asStep(() => send(ctx, model.base, [request]));
    reload(ctx, model);
    await ctx.readSteps(ctx);
    if (isNarrowed(ctx, model)) return void sayHidden(view, entry);
    await startLast(view);
  } catch (err) {
    ctx.setStatus(say('notAdded', { why: err.message }));
  } finally {
    model.isAdding = false;
  }
}

/** The new row doesn't show, so a message offers the way to it. Escape goes back to the table. */
function sayHidden(view, entry) {
  const { ctx, model } = view;
  const showAll = async () => {
    if (model.words) lookFor(view, null);
    if (isFiltered(view)) await clearFilter(view);
    await startLast(view);
  };
  const toast = sayDone(ctx, say('hides'), entry, [{ label: say('clear'), run: () => void showAll() }]);
  if (!toast) return;
  toast.onkeydown = (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    toast.remove();
    nowOf(view).wrap.focus({ preventScroll: true });
  };
  [...(toast.querySelectorAll?.('button') ?? [])].at(-1)?.focus?.();
}

/** Goes into the first cell of the last row. */
async function startLast(view) {
  const { ctx, model } = view;
  // An empty value sorts last, so a new row is at the end however the table is sorted.
  if (!(await rowWhenHere(ctx, model, ({ count }) => count - 1))) return;
  // The note may have been drawn again meanwhile.
  const now = nowOf(view);
  now.go(model.count - 1, 0);
  startBox(now, model.count - 1, model.fields[0]);
}

function dialogButton(doc, panel, props) {
  const button = barButton(doc, { ...props, menu: true });
  Object.assign(button.dataset, { panel, each: '1' });
  return button;
}

/** What a sort or a filter did, for who can't see it. */
function aboutRows({ ctx, model }) {
  const { sort, group } = waysOf(ctx, model);
  const sorts = sort.map(({ field, down }) => say('sortedBy', { name: field.name, how: say(down ? 'down' : 'up') }));
  return [countOf(model), ...(group ? [say('inGroups', { count: model.groups.length })] : []), ...sorts].join(', ');
}

const countOf = ({ count, all }) => (count === all ? say('rows', { count: all }) : say('some', { count, all }));

/** A board and the like have lanes or bars of their own, so there is nothing to group. */
const sortOnly = (count) => (count > 0 ? say('sorting', { count }) : say('sort'));

/** How many rows there are, the filter, the order, and a new row. */
export function drawBar(view) {
  const { ctx, model, bar, isFixed } = view;
  const { doc } = ctx;
  if (!model.fields) return void (bar.hidden = true);
  bar.hidden = false;
  const { filter: filters, sort, group } = waysOf(ctx, model);
  const rules = filters.rules.length;
  const orders = sort.length + (group ? 1 : 0);
  const { count, all } = model;
  drawOnce(view, bar, [rules, orders, count, all, model.fields.length > 0], () => {
    bar.append(mk(doc, 'span', 'tk-dt-count', countOf(model)));
    if (isFixed) return;
    const words = rules > 0 ? say('filtering', { count: rules }) : say('filter');
    const filter = { key: filterKey(view), label: words, text: words, iconName: 'options' };
    bar.append(dialogButton(doc, 'data-filter', { ...filter, run: (el) => openFilter(view, el) }));
    const ordered = view.as ? sortOnly(sort.length) : orders > 0 ? say('ordering', { count: orders }) : say('order');
    const order = { key: orderKey(view), label: ordered, text: ordered, iconName: 'group' };
    bar.append(dialogButton(doc, 'data-order', { ...order, run: (el) => openOrder(view, el) }));
    // A board and the like has no columns to change or cells to type in.
    if (view.as) return;
    const all = { key: `data-columns-${model.id}|${view.nth}`, label: say('allColumns'), text: say('columns') };
    const columns = dialogButton(doc, 'data-column', { ...all, run: (el) => openColumns(view, el) });
    columns.classList.add('tk-dt-narrow');
    bar.append(columns);
    const add = {
      key: `data-add-row-${model.id}|${view.nth}`,
      label: say('addRow'),
      text: say('row'),
      iconName: 'add',
    };
    if (model.fields.length > 0) bar.append(barButton(doc, { ...add, run: () => void addRow(view) }));
  });
}

const colKey = (view, id) => `data-col-${view.model.id}|${view.nth}|${id}`;

/** From a heading or a total: along the others with the arrows, and into the rows. */
function moveAlong(view, buttons, x, { isHead }) {
  return (ev) => {
    const { model } = view;
    const across = { ArrowLeft: -1, ArrowRight: 1 }[keyIn(ev.key, ev.target)];
    const take = () => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    if (across) return void (take(), buttons[x + across]?.focus());
    if (ev.key === 'Escape') return void (take(), view.wrap.focus({ preventScroll: true }));
    if (ev.key === (isHead ? 'ArrowDown' : 'ArrowUp')) return void (take(), view.go(isHead ? 0 : model.count - 1, x));
  };
}

export function drawHead(view) {
  const { ctx, model, thead, grid, isFixed } = view;
  const { doc } = ctx;
  const { sort, widths } = waysOf(ctx, model);
  const totals = totalTexts(view);
  const tr = mk(doc, 'tr');
  tr.setAttribute('aria-rowindex', '1');
  const first = mk(doc, 'th', 'tk-dt-n');
  first.setAttribute('scope', 'col');
  first.setAttribute('aria-label', say('numbers'));
  const numbers = widthOfNumbers(model);
  first.style.width = usual(numbers.wide);
  grid.style.setProperty?.('--tk-dt-n', usual(numbers.wide));
  grid.style.setProperty?.('--tk-dt-n-narrow', `calc(${numbers.narrow}px * (1 + var(--tk-text-scale, 1)) / 2)`);
  tr.append(first);
  let [scaled, set] = [numbers.wide, 0];
  view.heads = [];
  view.headButtons = [];
  for (const [x, field] of model.fields.entries()) {
    const th = mk(doc, 'th', `${isNumber(field) ? 'is-number' : ''}${x === 0 ? ' is-name' : ''}`);
    const own = widths[field.id];
    const width = own ?? Math.max(usualWidth(field, x), widthOfTotal(totals[field.id]));
    th.style.width = own ? `${own}px` : usual(width);
    if (own) set += own;
    else scaled += width;
    th.setAttribute('scope', 'col');
    th.setAttribute('aria-colindex', String(x + 2));
    const nth = sort.findIndex((one) => one.field.id === field.id);
    const rule = sort[nth];
    // Only one heading at a time can say it.
    if (nth === 0) th.setAttribute('aria-sort', rule.down ? 'descending' : 'ascending');
    if (isFixed) th.append(mk(doc, 'span', 'tk-t-title', field.name));
    else {
      const button = mk(doc, 'button', 'tk-t-head');
      button.type = 'button';
      Object.assign(button.dataset, { k: colKey(view, field.id), panel: 'data-column', each: '1' });
      button.tabIndex = -1;
      button.title = field.name;
      const how = rule && say(rule.down ? 'down' : 'up');
      const isOne = sort.length === 1;
      const sorted = rule ? `, ${isOne ? how : say('nth', { how, n: nth + 1, count: sort.length })}` : '';
      button.setAttribute('aria-label', say('head', { name: field.name }) + sorted);
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.append(mk(doc, 'span', 'tk-t-title', field.name));
      if (rule) button.append(icon(doc, rule.down ? 'down' : 'up'));
      if (rule && !isOne) button.append(mk(doc, 'span', 'tk-dt-nth', region().number(nth + 1)));
      button.onclick = (ev) => {
        ev.stopPropagation();
        openColumn(view, field.id, button);
      };
      button.onkeydown = moveAlong(view, view.headButtons, x, { isHead: true });
      view.headButtons.push(button);
      th.append(button);
    }
    view.heads.push(th);
    tr.append(th);
  }
  if (!isFixed) {
    const th = mk(doc, 'th', 'tk-dt-add');
    th.style.width = usual(WIDE.add);
    scaled += WIDE.add;
    const props = { key: `data-add-column-${model.id}|${view.nth}`, label: say('addColumn'), iconName: 'add' };
    const add = dialogButton(doc, 'data-column', { ...props, run: (el) => openNewColumn(view, el) });
    add.onkeydown = moveAlong(view, view.headButtons, model.fields.length, { isHead: true });
    add.tabIndex = -1;
    view.headButtons.push(add);
    th.append(add);
    tr.append(th);
  }
  grid.style.width = `calc(${set}px + ${usual(scaled)})`;
  keepFocus(doc, thead, () => {
    thead.textContent = '';
    thead.append(tr);
  });
}

/** The totals that the user has under the columns. Without any there is no row for them. */
export function drawFoot(view) {
  const { ctx, model, tfoot, isFixed } = view;
  const { doc } = ctx;
  const { totals: kinds } = waysOf(ctx, model);
  const shown = model.totals.filter(({ column }) => kinds[column]);
  drawOnce(view, tfoot, [shown, kinds, model.fields.map(({ id, name }) => [id, name])], () => {
    view.footButtons = [];
    if (shown.length === 0) return;
    const tr = mk(doc, 'tr');
    tr.append(mk(doc, 'td', 'tk-dt-n'));
    for (const [x, field] of model.fields.entries()) {
      const td = mk(doc, 'td', `${isNumber(field) ? 'is-number' : ''}${x === 0 ? ' is-name' : ''}`);
      const total = shown.find(({ column }) => column === field.id);
      if (total) {
        const name = totalsFor(field)[total.total];
        const left = total.left_out > 0 ? `, ${say('leftOut', { count: total.left_out })}` : '';
        const label = say('totalOf', { total: name, name: field.name, text: total.text }) + left;
        const words = [mk(doc, 'span', 'tk-dt-kind', name + left), mk(doc, 'span', 'tk-dt-sum', total.text)];
        if (isFixed) {
          const both = mk(doc, 'div', 'tk-dt-total');
          both.append(...words);
          td.append(both);
        } else {
          const key = `data-foot-${model.id}|${view.nth}|${field.id}`;
          const button = dialogButton(doc, 'data-column', { key, label, run: (el) => openColumn(view, field.id, el) });
          button.classList.add('tk-dt-total');
          button.tabIndex = -1;
          button.append(...words);
          button.onkeydown = moveAlong(view, [], x, { isHead: false });
          view.footButtons[x] = button;
          td.append(button);
        }
      }
      tr.append(td);
    }
    if (!isFixed) tr.append(mk(doc, 'td', 'tk-dt-add'));
    tfoot.append(tr);
  });
}
