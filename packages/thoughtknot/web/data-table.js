// A data table on the screen (#3542), in a note, in a container or opened by itself. Only the rows in sight are drawn, with
// room above and below for the others, so a table of 200,000 rows scrolls like a short one. The keys are those of any other
// table: one stop for Tab, Enter or an arrow goes in, and Escape comes back out.

import { announce, ensure, lookAgain, markRange, modelOf, rowAt, waysOf } from './data-table-model.js';
import { groupAt, groupLine, groupWords, lineOf, linesIn, onLine } from './data-table-groups.js';
import { clearCells, copyCells, openBox, pasteOver, startBox } from './data-table-edit.js';
import { drawBar, drawFoot, drawHead, drawState, totalTexts, widthOfNumbers } from './data-table-parts.js';
import { openRow } from './data-table-row.js';
import { draftOf, isNumber, readCell, settle } from './data-table-save.js';
import { barButton, mk } from './note-screen-menus.js';
import { keyIn } from './note-way.js';
import { region } from './region.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataView', {
  table: '{title}, a table. Press Enter or an arrow to go in, and Escape to come out.',
  openRow: 'Row {n}: open it',
  openNoted: 'Row {n}, which has a note: open it',
});

/** Rows drawn above and below what is in sight, so that a small move shows no gap. */
const SPARE = 10;
const USUAL_ROW = 36;
const USUAL_ROOM = 480;
const SOON_MS = 5000;

const cellKey = (view, i, field) => `data-${view.model.id}|${view.nth}|${i}|${field.id}`;

function fillCell(view, td, i, row, field) {
  const { ctx, model } = view;
  const { edit } = model;
  const box = td.querySelector('.tk-t-box');
  if (box) box.onblur = null;
  td.textContent = '';
  td.classList.remove('is-editing');
  td.removeAttribute('aria-invalid');
  if (row && edit?.view === view.nth && edit.row === row.row && edit.col === field.id) {
    return void openBox(view, td, { i, row, field });
  }
  const draft = row && draftOf(model, row.row, field);
  const shown = row ? readCell(field, draft ? draft.value : row[field.id], view.isFixed) : { text: '…' };
  const why = draft?.why ?? shown.why;
  td.append(mk(ctx.doc, 'span', 'tk-t-text', shown.text));
  td.title = [shown.text, why].filter(Boolean).join('\n');
  if (!why) return;
  td.setAttribute('aria-invalid', 'true');
  td.append(mk(ctx.doc, 'span', 'tk-dt-why', why));
}

function drawRow(view, i) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const row = rowAt(model, i);
  const tr = mk(doc, 'tr', 'tk-dt-row');
  // The headings are the first row.
  tr.setAttribute('aria-rowindex', String(lineOf(model, i) + 2));
  const first = mk(doc, 'td', 'tk-dt-n');
  const open = barButton(doc, {
    key: `data-row-${model.id}|${view.nth}|${i}`,
    label: say(row?.note ? 'openNoted' : 'openRow', { n: i + 1 }),
    text: region().number(i + 1),
    run: () => {},
  });
  if (row?.note) open.classList.add('has-note');
  open.tabIndex = -1;
  open.dataset.panel = 'data-row';
  open.dataset.each = '1';
  open.setAttribute('aria-haspopup', 'dialog');
  open.onclick = (ev) => {
    ev.stopPropagation();
    markRange(model, ev.shiftKey && model.range ? model.range[0] : i, i);
    view.draw();
    openRow(view, open);
  };
  open.onkeydown = (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    view.wrap.focus({ preventScroll: true });
  };
  first.append(open);
  tr.append(first);
  for (const [x, field] of model.fields.entries()) {
    const td = mk(doc, 'td', `tk-t-cell${isNumber(field) ? ' is-number' : ''}${x === 0 ? ' is-name' : ''}`);
    td.setAttribute('role', 'gridcell');
    td.setAttribute('aria-colindex', String(x + 2));
    td.dataset.k = cellKey(view, i, field);
    td.tabIndex = -1;
    td.onmousedown = (ev) => {
      view.wasHere = doc.activeElement === td;
      // With Shift it marks rows, and the browser would mark their words too.
      if (ev?.shiftKey && !ev.target.closest('.tk-dt-box, input, textarea')) ev.preventDefault();
    };
    td.onclick = (ev) => {
      ev.stopPropagation();
      if (isEdited(model, i, field)) return;
      if (ev.shiftKey && model.at) return void extend(view, i);
      const { wasHere } = view;
      go(view, i, x);
      if (wasHere && !view.isFixed) startBox(view, i, field);
    };
    td.ondblclick = (ev) => ev.stopPropagation();
    td.onkeydown = (ev) => onKey(view, ev, i, x);
    fillCell(view, td, i, row, field);
    tr.append(td);
  }
  return tr;
}

const isEdited = (model, i, field) => model.edit?.row === rowAt(model, i)?.row && model.edit?.col === field.id;

/** Marks rows from the cell in use to this one, for copying or removing several. */
function extend(view, i) {
  const { model } = view;
  markRange(model, model.range?.[0] ?? model.at.i, i);
  go(view, i, model.at.x, { keepRange: true });
}

/** How many columns show. On a narrow screen the last ones are only in the panel of the row. */
const wideOf = ({ model, heads }) => heads?.filter((head) => head.offsetWidth !== 0).length || model.fields.length;

/** Goes to a cell, and brings its row in sight first when it isn't drawn. */
export function go(view, i, x, { keepRange = false } = {}) {
  const { model, scroll } = view;
  if (model.count === 0 || !model.fields?.length) return false;
  const row = Math.max(0, Math.min(model.count - 1, i));
  const col = Math.max(0, Math.min(wideOf(view) - 1, x));
  model.at = { i: row, x: col };
  if (!keepRange) model.range = null;
  const [headRoom, footRoom] = [view.thead.offsetHeight || 0, view.tfoot.offsetHeight || 0];
  const line = lineOf(model, row);
  // The first row of a group brings the heading above it along.
  const group = groupAt(model, row);
  const top = (group?.from === row ? line - 1 : line) * view.high;
  const end = (line + 1) * view.high;
  const room = (scroll.clientHeight || USUAL_ROOM) - headRoom - footRoom;
  const now = scroll.scrollTop || 0;
  if (top < now) scroll.scrollTop = top;
  else if (end > now + room) scroll.scrollTop = end - room;
  model.top = scroll.scrollTop || 0;
  if (group && group.key !== view.groupIn) announce(model, groupWords(group));
  view.groupIn = group?.key;
  view.draw();
  const td = view.rowEls.get(row)?.el.children[col + 1];
  td?.focus({ preventScroll: true });
  td?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  return true;
}

const STEPS = Object.freeze({ ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] });

function onKey(view, ev, i, x) {
  const { model, wrap, scroll } = view;
  const field = model.fields[x];
  const wide = wideOf(view);
  if (ev.isComposing || isEdited(model, i, field)) return;
  const take = () => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  const key = keyIn(ev.key, ev.target);
  const isFar = ev.ctrlKey || ev.metaKey;
  if (isFar && ['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(key)) {
    const isUp = key === 'Home' || key === 'ArrowUp';
    return void (take(), go(view, isUp ? 0 : model.count - 1, x));
  }
  if (isFar || ev.altKey) return;
  if (key === 'Escape') return void (take(), wrap.focus({ preventScroll: true }));
  if (STEPS[key]) {
    take();
    const [down, across] = STEPS[key];
    if (ev.shiftKey && down) return extend(view, Math.max(0, Math.min(model.count - 1, i + down)));
    if (down && i + down < 0) return void view.headButtons?.[x]?.focus();
    if (down && i + down >= model.count) return void view.footButtons?.[x]?.focus();
    return void go(view, i + down, x + across);
  }
  if (key === 'Home' || key === 'End') return void (take(), go(view, i, key === 'Home' ? 0 : wide - 1));
  if (key === 'PageDown' || key === 'PageUp') {
    const page = Math.max(1, Math.floor((scroll.clientHeight || USUAL_ROOM) / view.high) - 2);
    return void (take(), go(view, i + (key === 'PageDown' ? page : -page), x));
  }
  if (key === 'Tab') {
    const at = i * wide + x + (ev.shiftKey ? -1 : 1);
    // Past the last cell, Tab leaves the table.
    if (at < 0 || at >= model.count * wide) return;
    take();
    return void go(view, Math.floor(at / wide), at % wide);
  }
  if (key === ' ') {
    take();
    if (!model.range) markRange(model, i, i);
    return void openRow(view, view.rowEls.get(i)?.el.querySelector('button'));
  }
  if (view.isFixed) return;
  if (key === 'Enter' || key === 'F2') return void (take(), startBox(view, i, field));
  if (key === 'Delete' || key === 'Backspace') return void (take(), clearCells(view, i, field));
  if (ev.key.length === 1) return void (take(), startBox(view, i, field, ev.key));
}

const spacer = (doc, high) => {
  const tr = mk(doc, 'tr', 'tk-dt-gap');
  tr.setAttribute('aria-hidden', 'true');
  const td = mk(doc, 'td');
  td.style.height = `${high}px`;
  tr.append(td);
  return tr;
};

/** Whether the row that the user types in is no longer among the ones to draw, by scrolling or because it moved. */
function isLeft({ model, nth }, first, last) {
  if (!model.edit?.finish || model.edit.view !== nth) return false;
  for (let i = first; i <= last; i += 1) if ((rowAt(model, i)?.row ?? model.edit.row) === model.edit.row) return false;
  return true;
}

/** Draws the rows in sight. One that is there already stays, unless something in the table changed. */
function drawRows(view) {
  const { ctx, model, scroll, tbody } = view;
  const { doc } = ctx;
  const seen = Math.ceil((scroll.clientHeight || USUAL_ROOM) / view.high);
  const lines = linesIn(model);
  const from = Math.max(0, Math.min(Math.floor(model.top / view.high), Math.max(0, lines - seen)) - SPARE);
  const to = Math.min(lines - 1, from + seen + 2 * SPARE);
  const [first, last] = [onLine(model, from).i, onLine(model, to).i];
  ensure(ctx, model, first, Math.max(first, last));
  if (isLeft(view, first, last)) model.edit.finish();
  const isSame = view.drawn?.from === from && view.drawn.to === to && view.drawn.version === model.version;
  if (isSame) return void markRows(view);
  view.drawn = { from, to, version: model.version };
  const active = doc.activeElement;
  const hadFocus = active && tbody.contains(active);
  const { k } = active?.dataset ?? {};
  const kept = new Map();
  const drawn = [];
  for (let line = from; line <= to; line += 1) {
    const { i, group } = onLine(model, line);
    if (group) drawn.push(groupLine(view, group, line));
    else {
      const had = view.rowEls.get(i);
      kept.set(i, had?.version === model.version ? had : { version: model.version, el: drawRow(view, i) });
      drawn.push(kept.get(i).el);
    }
  }
  // Its box would count being taken away as leaving it.
  if (hadFocus && active.onblur) active.onblur = null;
  const caret = active?.classList?.contains('tk-t-box') ? [active.selectionStart, active.selectionEnd] : null;
  tbody.textContent = '';
  if (from > 0) tbody.append(spacer(doc, from * view.high));
  tbody.append(...drawn);
  if (to < lines - 1) tbody.append(spacer(doc, (lines - 1 - to) * view.high));
  view.rowEls = kept;
  markRows(view);
  if (!hadFocus) return;
  const again = [...tbody.querySelectorAll('[data-k]')].find((el) => el.dataset.k === k);
  if (again) {
    again.focus({ preventScroll: true });
    if (caret && caret[0] !== null) again.setSelectionRange?.(...caret);
  } else view.wrap.focus({ preventScroll: true });
}

function markRows({ model, rowEls }) {
  const [a, b] = model.range ?? [1, 0];
  for (const [i, { el }] of rowEls) {
    const isOn = i >= Math.min(a, b) && i <= Math.max(a, b) && model.range !== null;
    el.classList.toggle('is-picked', isOn);
    el.setAttribute('aria-selected', String(isOn));
  }
}

function drawAll(view) {
  const { ctx, model } = view;
  const isReady = model.fields !== null;
  view.scroll.hidden = !isReady;
  drawState(view);
  drawBar(view);
  if (!isReady) return void ensure(ctx, model, ...model.want);
  const ways = JSON.stringify([
    model.fields,
    waysOf(ctx, model).sort,
    waysOf(ctx, model).widths,
    totalTexts(view),
    widthOfNumbers(model),
  ]);
  if (view.ways !== ways) {
    view.ways = ways;
    view.rowEls = new Map();
    view.drawn = null;
    drawHead(view);
  }
  view.grid.setAttribute('aria-rowcount', String(linesIn(model) + 2));
  view.grid.setAttribute('aria-colcount', String(model.fields.length + 1));
  drawRows(view);
  drawFoot(view);
}

/** Once the table is on the page, its rows can be measured, and it goes back to where it was scrolled to. */
function watchSize(view) {
  const { scroll, model } = view;
  const Watcher = globalThis.ResizeObserver;
  if (!Watcher) return void (view.isPlaced = true);
  const watcher = new Watcher(() => {
    if (!view.wrap.isConnected) return void watcher.disconnect();
    const high = [...view.rowEls.values()][0]?.el.getBoundingClientRect().height / (scroll.currentCSSZoom ?? 1);
    if (high > 0 && Math.abs(high - view.high) > 0.2) {
      if (view.isPlaced) model.top = (model.top / view.high) * high;
      Object.assign(view, { high, drawn: null });
      view.draw();
    }
    if (!view.isPlaced && view.rowEls.size > 0) {
      const { top, side } = model;
      Object.assign(scroll, { scrollTop: top, scrollLeft: side });
      view.isPlaced = true;
    }
    drawRows(view);
  });
  watcher.observe(scroll);
  watcher.observe(view.tbody);
}

/** `nth` tells several places of one table on a screen apart. */
export function renderDataTable(ctx, node, { readOnly = false, nth = 0, kept = null } = {}) {
  const { doc } = ctx;
  const model = modelOf(ctx, node.id, kept);
  const wrap = mk(doc, 'div', 'tk-table tk-dt');
  const parts = ['tk-dt-bar', 'tk-dt-states', 'tk-dt-why', 'tk-t-scroll tk-dt-scroll'];
  const [bar, state, live, scroll] = parts.map((cls) => mk(doc, 'div', cls));
  const [thead, tbody, tfoot] = ['thead', 'tbody', 'tfoot'].map((tag) => mk(doc, tag));
  const grid = mk(doc, 'table', 'tk-t tk-dt-t');
  grid.append(thead, tbody, tfoot);
  scroll.append(grid);
  wrap.append(bar, state, live, scroll);
  const view = {
    ...{ ctx, node, model, wrap, bar, state, live, scroll, grid, thead, tbody, tfoot, nth, isFixed: readOnly },
    ...{ rowEls: new Map(), high: model.high ?? USUAL_ROW, drawn: null, ways: null, isPlaced: false },
  };
  view.draw = () => {
    model.high = view.high;
    drawAll(view);
  };
  view.go = (...to) => go(view, ...to);
  view.wide = () => wideOf(view);
  view.fill = (i, field) => {
    const td = view.rowEls.get(i)?.el.children[model.fields.indexOf(field) + 1];
    if (td) fillCell(view, td, i, rowAt(model, i), field);
    return td;
  };
  // It is not on the page yet when it is drawn for the first time.
  const born = Date.now();
  let wasThere = false;
  view.isGone = () => {
    wasThere ||= wrap.isConnected;
    return !wrap.isConnected && (wasThere || Date.now() - born > SOON_MS);
  };
  model.views.add(view);
  const title = node.title || untitled();
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', title);
  grid.setAttribute('aria-multiselectable', 'true');
  live.setAttribute('role', 'status');
  wrap.tabIndex = 0;
  wrap.dataset.k = `data-${model.id}|${nth}`;
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', say('table', { title }));
  wrap.onkeydown = (ev) => {
    if (ev.target !== wrap || !['Enter', 'ArrowDown', 'ArrowRight'].includes(ev.key)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!go(view, model.at?.i ?? 0, model.at?.x ?? 0)) view.headButtons?.[0]?.focus();
  };
  // Words in a cell can be marked with the mouse, and the note around it stays where it is.
  wrap.ondragstart = (ev) => ev.preventDefault();
  scroll.onclick = (ev) => ev.stopPropagation();
  scroll.ondblclick = (ev) => ev.stopPropagation();
  scroll.onscroll = () => {
    if (!view.isPlaced || !wrap.isConnected) return;
    Object.assign(model, { top: scroll.scrollTop, side: scroll.scrollLeft });
    drawRows(view);
  };
  wrap.addEventListener('focusout', (ev) => {
    if (!wrap.contains(ev.relatedTarget)) settle(ctx, model);
  });
  wrap.onpaste = (ev) => {
    if (model.at && !model.edit && !readOnly && tbody.contains(ev.target)) void pasteOver(view, ev);
  };
  wrap.oncopy = (ev) => {
    if (model.at && !model.edit && tbody.contains(ev.target)) copyCells(view, ev);
  };
  lookAgain(ctx, model);
  view.draw();
  watchSize(view);
  return wrap;
}
