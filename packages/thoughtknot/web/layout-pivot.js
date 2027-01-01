// Drawing a pivot (#3488): one field down, one across, a total where they meet and totals at the edges. Pressing a number
// lists the items behind it. It takes plain data and works nothing out.

import { renderMini } from './layout-dates.js';
import { wordsFor } from './words.js';

const say = wordsFor('pivot', {
  total: 'Total',
  behind: { one: '{count} item in this number: {name}', other: '{count} items in this number: {name}' },
  cell: { one: '{name}: {text}, {count} item', other: '{name}: {text}, {count} items' },
  noValue: 'no value',
  none: 'nothing',
  swap: 'Swap down and across',
  close: 'Close the list',
  pickers: 'What the pivot shows',
});

const STEPS = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] };

/** The arrows go from number to number, over the empty places, and Tab goes past the table. */
function moveBetween(grid, ev, isTurned) {
  const step = STEPS[ev.key];
  const row = grid.findIndex((cells) => cells.includes(ev.target));
  if (!step || row < 0) return;
  ev.preventDefault();
  ev.stopPropagation();
  const [down, across] = [step[0], isTurned ? -step[1] : step[1]];
  let at = [row + down, grid[row].indexOf(ev.target) + across];
  while (grid[at[0]] && at[1] >= 0 && at[1] < grid[at[0]].length) {
    const next = grid[at[0]][at[1]];
    if (next) {
      ev.target.tabIndex = -1;
      next.tabIndex = 0;
      return void next.focus?.();
    }
    at = [at[0] + down, at[1] + across];
  }
}

/** Lists to choose from, above what is drawn. `make` makes an element with a class and words. */
export function drawPickers(make, pickers, { onSet, onSwap }) {
  const bar = make('div', 'tk-pv-bar');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', say('pickers'));
  for (const { key, label, value, options } of pickers) {
    const box = make('label', 'tk-pv-pick');
    const pick = make('select', 'tk-pv-select');
    pick.dataset.k = `pivot-${key}`;
    for (const [id, name] of options) {
      const option = make('option', '', name);
      Object.assign(option, { value: id, selected: id === value });
      pick.append(option);
    }
    pick.value = value;
    pick.onchange = () => onSet(key, pick.value);
    box.append(make('span', '', label), pick);
    bar.append(box);
  }
  if (onSwap) {
    const swap = make('button', 'tk-dates-btn', say('swap'));
    Object.assign(swap, { type: 'button', onclick: onSwap }).dataset.k = 'pivot-swap';
    bar.append(swap);
  }
  return bar;
}

/**
 * `rows` are `{ name, cells }`, with a cell for each of `columns`. A cell is null, or
 * `{ key, name, text, count, shade }`, where `shade` goes from 0 to 1. The last row and column are the totals when
 * `hasTotals` says so. `open` is the number that is pressed: `{ key, name, items }`, with `items` as `{ node, placement }`.
 */
export function renderPivotLayout(doc, data, { callbacks }) {
  const { label, corner, columns, rows, hasTotals, pickers = [], notes = [], open = null } = data;
  const make = (tag, cls = '', text) => {
    const el = doc.createElement(tag);
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const head = (text, scope, cls = '') => {
    const th = make('th', cls, text);
    th.setAttribute('scope', scope);
    return th;
  };
  const grid = [];
  const table = make('table', 'tk-pv');
  table.setAttribute('aria-label', label);
  const isEnd = (i, list) => hasTotals && i === list.length - 1;
  const top = make('tr');
  top.append(head(corner, 'col'), ...columns.map((name, i) => head(name, 'col', isEnd(i, columns) ? 'is-total' : '')));
  const [thead, tbody] = [make('thead'), make('tbody')];
  thead.append(top);
  for (const [y, row] of rows.entries()) {
    const tr = make('tr', isEnd(y, rows) ? 'is-total' : '');
    tr.append(head(row.name, 'row'));
    grid.push(
      row.cells.map((cell, x) => {
        const td = make('td', isEnd(x, row.cells) ? 'is-total' : '');
        tr.append(td);
        if (!cell) {
          td.append(make('span', 'tk-pv-none', '·'));
          td.setAttribute('aria-label', say('none'));
          return null;
        }
        const b = make('button', 'tk-pv-number', cell.text || '–');
        const text = cell.text || say('noValue');
        Object.assign(b, { type: 'button', tabIndex: -1, onclick: () => callbacks.onNumber?.(cell.key) });
        b.dataset.k = `pivot-at-${cell.key}`;
        b.title = say('cell', { name: cell.name, text, count: cell.count });
        b.setAttribute('aria-label', b.title);
        b.setAttribute('aria-expanded', String(open?.key === cell.key));
        if (cell.shade > 0) b.style.setProperty?.('--tk-shade', `${Math.round(cell.shade * 28)}%`);
        td.append(b);
        return b;
      }),
    );
    tbody.append(tr);
  }
  const all = grid.flat().filter(Boolean);
  const first = all.find((b) => b.getAttribute('aria-expanded') === 'true') ?? all[0];
  if (first) first.tabIndex = 0;
  table.append(thead, tbody);
  table.onkeydown = (ev) => moveBetween(grid, ev, globalThis.getComputedStyle?.(table).direction === 'rtl');
  const scroll = make('div', 'tk-pv-scroll');
  scroll.append(table);
  const wrap = make('div', 'tk-pivot');
  if (pickers.length > 0 && callbacks.onSet) wrap.append(drawPickers(make, pickers, callbacks));
  else wrap.append(make('p', 'tk-pv-note', label));
  wrap.append(scroll, ...notes.map((text) => make('p', 'tk-pv-note', text)));
  if (open) {
    const box = make('section', 'tk-pv-open');
    const line = make('div', 'tk-pv-open-head');
    const close = make('button', 'tk-dates-btn', '×');
    Object.assign(close, { type: 'button', title: say('close'), onclick: () => callbacks.onNumber?.(null) });
    close.setAttribute('aria-label', say('close'));
    close.dataset.k = 'pivot-close';
    line.append(make('h4', '', say('behind', { count: open.items.length, name: open.name })), close);
    const list = make('div', 'tk-pv-items');
    list.append(...open.items.map((item) => renderMini(doc, item, { callbacks }).slot));
    box.append(line, list);
    wrap.append(box);
  }
  return wrap;
}

/** The name of the totals at the edges. */
export const totalName = () => say('total');
