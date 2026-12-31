// The table of a note (#3346). Each row is an item and each column a field, read and changed where it stands. The table is
// one stop for Tab. Enter or an arrow goes in, Tab and the arrows go from cell to cell, and Escape comes back out.

import { NOT_A, canHaveFields, isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { draftKey, fieldsFor, inWords, rawOf } from './note-fields-data.js';
import { barButton, mk } from './note-screen-menus.js';
import { clearCell, keyOf, openCell, pasteCells, startCell } from './note-table-edit.js';

const DOUBLE_MS = 250;
const NAME = Object.freeze({ id: 'name', name: 'Name' });
const CHECKED = Object.freeze({ id: 'checked', name: 'Checked', isFixed: true });

/** What a cell shows, and why when that doesn't fit its field. */
function readCell(ctx, node, col) {
  if (col === NAME) return { text: node.title || 'Untitled' };
  if (col === CHECKED) return { text: node.trust_status === 'official' ? 'Yes' : '' };
  if (!canHaveFields(node)) return { text: '' };
  const draft = ctx.local.fieldDrafts.get(draftKey(ctx, node, col));
  if (draft?.why) return { text: draft.text, why: draft.why };
  const raw = rawOf(node, col);
  const text = isEmptyValue(raw) ? '' : inWords(col, raw);
  return { text, why: readValue(col, raw).fits ? '' : `This ${NOT_A[col.kind] ?? NOT_A.text}.` };
}

/** Fills a cell with its value, or with a box when it is being changed. */
function fillCell(table, cell) {
  const { ctx, isFixed } = table;
  const { doc, local } = ctx;
  const { td, node, col } = cell;
  // Taking the box away would count as leaving it.
  const box = td.querySelector('.tk-t-box');
  if (box) box.onblur = null;
  td.textContent = '';
  td.classList.remove('is-editing');
  td.removeAttribute('aria-invalid');
  const { text, why } = readCell(ctx, node, col);
  if (!isFixed && local.cellEdit?.key === keyOf(cell)) return void openCell(table, cell);
  td.append(mk(doc, 'span', 'tk-t-text', text));
  if (!why) return;
  td.setAttribute('aria-invalid', 'true');
  td.append(mk(doc, 'span', 'tk-t-why', why));
}

function choose(table, cell) {
  const { ctx } = table;
  const { local } = ctx;
  cell.td.focus({ preventScroll: true });
  cell.td.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  local.pressed = cell.td;
  if (local.selectedNodeId !== cell.node.id) ctx.selectItem?.(cell.node.id);
}

/** The cell so many columns and rows away. Tab goes on to the next row, and nothing goes past the ends. */
function cellAt({ rows }, cell, dx, dy, { wraps = false } = {}) {
  let y = rows.findIndex((row) => row.includes(cell)) + dy;
  let x = rows[y - dy].indexOf(cell) + dx;
  if (wraps && x >= rows[0].length) [x, y] = [0, y + 1];
  if (wraps && x < 0) [x, y] = [rows[0].length - 1, y - 1];
  return rows[y]?.[x] ?? null;
}

const STEPS = Object.freeze({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] });

function goTo(table, ev, cell) {
  const { key } = ev;
  const row = table.rows.find((one) => one.includes(cell));
  if (key === 'Home') return row[0];
  if (key === 'End') return row.at(-1);
  if (key === 'Tab') return cellAt(table, cell, ev.shiftKey ? -1 : 1, 0, { wraps: true });
  return cellAt(table, cell, ...STEPS[key]);
}

/** Keys on a chosen cell. Letters and numbers go into it, as in a spreadsheet. */
function onCellKey(table, cell, ev) {
  const { ctx, wrap } = table;
  if (ev.isComposing || ev.target !== cell.td) return;
  const take = () => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  const isPlain = !ev.ctrlKey && !ev.metaKey && !ev.altKey;
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) return void (take(), ctx.openNote(cell.node.id));
  if (!isPlain) return;
  if (ev.key === 'Escape') return void (take(), wrap.focus({ preventScroll: true }));
  if (STEPS[ev.key] || ['Home', 'End', 'Tab'].includes(ev.key)) {
    const next = goTo(table, ev, cell);
    // Past the last cell, Tab leaves the table.
    if (!next && ev.key === 'Tab') return;
    take();
    if (next) choose(table, next);
    return;
  }
  if (ev.key === ' ') return void (take(), ctx.openNote(cell.node.id));
  if (table.isFixed) return;
  if (ev.key === 'Enter' || ev.key === 'F2') return void (take(), startCell(table, cell));
  if (ev.key === 'Delete' || ev.key === 'Backspace') return void (take(), clearCell(table, cell));
  if (ev.key.length === 1) return void (take(), startCell(table, cell, ev.key));
}

/** One press chooses a cell, a second changes it, and a double press opens the item. */
function bindCell(table, cell) {
  const { ctx } = table;
  const { td, node } = cell;
  let waiting = null;
  let wasHere = false;
  // The browser moves the focus to a cell before it tells of the click.
  td.onmousedown = () => (wasHere = ctx.doc.activeElement === td);
  td.onclick = (ev) => {
    ev.stopPropagation();
    if (ctx.local.cellEdit?.key === keyOf(cell)) return;
    if (!wasHere) choose(table, cell);
    clearTimeout(waiting);
    if (!wasHere || table.isFixed || ev.detail > 1) return;
    const start = () => ctx.doc.activeElement === td && startCell(table, cell);
    waiting = setTimeout(start, DOUBLE_MS);
  };
  td.ondblclick = (ev) => {
    ev.stopPropagation();
    clearTimeout(waiting);
    if (ctx.local.cellEdit?.key !== keyOf(cell)) ctx.openNote(node.id);
  };
  td.onkeydown = (ev) => {
    clearTimeout(waiting);
    onCellKey(table, cell, ev);
  };
}

function drawRow(table, node) {
  const { ctx, cols } = table;
  const { doc } = ctx;
  const tr = mk(doc, 'tr');
  tr.dataset.nodeId = node.id;
  const cells = cols.map((col) => {
    const isNumber = isNumberKind(col.kind);
    const looks = { 'is-number': isNumber, 'is-name': col === NAME, 'is-short': isNumber || col.kind === 'date' };
    const td = mk(doc, 'td', ['tk-t-cell', ...Object.keys(looks).filter((one) => looks[one])].join(' '));
    const cell = { td, node, col };
    td.tabIndex = -1;
    td.setAttribute('role', 'gridcell');
    td.dataset.k = keyOf(cell);
    bindCell(table, cell);
    fillCell(table, cell);
    tr.append(td);
    return cell;
  });
  table.rows.push(cells);
  return tr;
}

/** The button under the table. The new item gets the cursor in its name. */
function newRowButton(table) {
  const { ctx } = table;
  const { local } = ctx;
  const after = (id) => {
    const key = `cell-${id}|name`;
    Object.assign(local, { cellEdit: { key, text: '', isNew: true }, wantCell: key });
    ctx.renderStage();
  };
  const run = () => ctx.screen.run(() => ctx.addThing('create_element', { kind: 'note' }, after));
  return barButton(ctx.doc, { key: 'new-row', label: 'Add a row', text: 'New row', iconName: 'add', run });
}

export function renderNoteTable(ctx, note, { rows }, { readOnly = false } = {}) {
  const { doc, local } = ctx;
  const nodes = rows.map((row) => row.node).filter(Boolean);
  const cols = [NAME, ...fieldsFor(ctx, nodes.filter(canHaveFields)), CHECKED];
  const wrap = mk(doc, 'div', 'tk-table');
  const table = { ctx, wrap, cols, rows: [], isFixed: readOnly };
  table.fill = (cell) => fillCell(table, cell);
  table.choose = (cell) => choose(table, cell);
  table.next = (cell, dx, dy, how) => cellAt(table, cell, dx, dy, how);
  const grid = mk(doc, 'table', 'tk-t');
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', note.title || 'Table');
  const head = mk(doc, 'tr');
  for (const col of cols) {
    const th = mk(doc, 'th', isNumberKind(col.kind) ? 'is-number' : '', col.name);
    th.setAttribute('scope', 'col');
    head.append(th);
  }
  const thead = mk(doc, 'thead');
  thead.append(head);
  const tbody = mk(doc, 'tbody');
  tbody.append(...nodes.map((node) => drawRow(table, node)));
  grid.append(thead, tbody);
  const scroll = mk(doc, 'div', 'tk-t-scroll');
  scroll.append(grid);
  wrap.append(scroll);
  wrap.tabIndex = 0;
  wrap.dataset.k = `table-${note.id}`;
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', 'Table. Press Enter or an arrow to go in, and Escape to come out.');
  wrap.onkeydown = (ev) => {
    if (ev.target !== wrap || !['Enter', 'ArrowDown', 'ArrowRight'].includes(ev.key) || !table.rows[0]) return;
    ev.preventDefault();
    ev.stopPropagation();
    const last = table.rows.find((row) => row[0].node.id === local.selectedNodeId);
    choose(table, (last || table.rows[0])[0]);
  };
  wrap.onpaste = (ev) => {
    const cell = table.rows.flat().find((one) => one.td === ev.target);
    if (cell && !readOnly) pasteCells(table, cell, ev);
  };
  // From the bar of a chosen row, Edit changes the cell that was used last there, or else its name.
  ctx.editRow = (id) => {
    const row = table.rows.find((one) => one[0].node.id === id);
    const last = row?.find((cell) => cell.td === local.pressed && !cell.col.isFixed);
    if (row) startCell(table, last ?? row[0]);
  };
  const canAdd = !readOnly && !note._virtual && note.id === local.activeContainerId;
  if (canAdd) wrap.append(newRowButton(table));
  return wrap;
}
