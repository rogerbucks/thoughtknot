// The table of a note (#3346). Each row is an item and each column a field, read and changed where it stands. The table is
// one stop for Tab. Enter or an arrow goes in, Tab and the arrows go from cell to cell, and Escape comes back out.

import { Mistake, NOT_A, canHaveFields, isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { colourCell, colourRow, hitsFor } from './note-colours.js';
import { drawFoot, groupRow } from './note-groups-view.js';
import { drawerFor } from './note-looks.js';
import { drawHeads, sizeCell, widthsOf } from './note-column.js';
import { formulaSign } from './note-formula-panel.js';
import { draftKey, inWords, hasFormula, rawOf, typedWords, waitingFormula } from './note-fields-data.js';
import { columnsOf, groupsIn, itemsIn } from './note-options.js';
import { CHECKED, NAME } from './note-rules.js';
import { barButton, icon, mk } from './note-screen-menus.js';
import { keyIn } from './note-way.js';
import { canTakeItems } from './note-screen-used.js';
import { clearCell, keyOf, openCell, pasteCells, saveNew, startCell, takesLetters } from './note-table-edit.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTable', {
  yes: 'Yes',
  no: 'No',
  this: 'This {why}.',
  addRow: 'Add a row',
  newRow: 'New row',
  table: 'Table',
  tablePressEnter: 'Table. Press Enter or an arrow to go in, and Escape to come out.',
});

const DOUBLE_MS = 250;
const edits = new WeakMap();

/** From the bar of a chosen row: changes the cell that was used last there, or else its name. */
export const editRow = (tr) => edits.get(tr)?.();

const isChecked = (node) => node.trust_status === 'official';

/** What a cell shows, and why when that doesn't fit its field. */
function readCell(ctx, node, col) {
  if (col === NAME) return { text: node.title || untitled() };
  if (col === CHECKED) return { text: say(isChecked(node) ? 'yes' : 'no') };
  if (!canHaveFields(node)) return { text: '' };
  const draft = ctx.local.fieldDrafts.get(draftKey(ctx, node, col));
  if (draft?.why) return { text: typedWords(col, draft.text), why: draft.why };
  const raw = rawOf(node, col);
  if (raw instanceof Mistake) return { text: '', why: raw.why };
  const text = isEmptyValue(raw) ? '' : inWords(col, raw);
  return {
    text,
    isWorked: text !== '' && hasFormula(node, col),
    isWaiting: Boolean(waitingFormula(node, col)),
    why: readValue(col, raw).fits ? '' : say('this', { why: NOT_A[col.kind] ?? NOT_A.text }),
  };
}

/** A tick box beside the word, which only a screen reader still gets. */
function drawTick(doc, node, words) {
  const box = mk(doc, 'span', `tk-t-tick${isChecked(node) ? ' is-on' : ''}`);
  box.setAttribute('aria-hidden', 'true');
  if (isChecked(node)) box.append(icon(doc, 'check'));
  words.classList.add('is-unseen');
  return box;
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
  const { text, why, isWorked, isWaiting } = readCell(ctx, node, col);
  if (!isFixed && local.cellEdit?.key === keyOf(cell)) return void openCell(table, cell);
  const words = mk(doc, 'span', 'tk-t-text', text);
  // The sign says that this is worked out. What it is worked out from shows when the cell is changed.
  if (isWorked || isWaiting) td.append(formulaSign(doc, { isWaiting }));
  const draw = why ? null : table.drawers.get(col);
  if (col === CHECKED && !draw) td.append(drawTick(doc, node, words));
  td.append(words);
  if (cell.hits.length > 0) colourCell(doc, cell, words);
  // After the mark of a colour rule, so that the mark never moves or shortens what is drawn.
  draw?.(node, words);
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
  local.newRowCol = null;
  local.lastCell = keyOf(cell);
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
  const key = keyIn(ev.key, cell.td);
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
    if (ev.key === 'ArrowUp' && table.rows[0]?.includes(cell))
      return void (take(), table.toHead(table.cols.indexOf(cell.col)));
    if (ev.key === 'ArrowDown' && table.rows.at(-1).includes(cell)) {
      return void (take(), table.toFoot(table.cols.indexOf(cell.col)));
    }
    const next = goTo(table, ev, cell);
    // Past the last cell, Tab leaves the table.
    if (!next && ev.key === 'Tab') return;
    take();
    if (next) choose(table, next);
    return;
  }
  const isTick = cell.col === CHECKED;
  if (ev.key === ' ' && !isTick) return void (take(), ctx.openNote(cell.node.id));
  // A key that is held down would turn the tick on and off again.
  if (isTick && [' ', 'Enter'].includes(ev.key) && (take(), table.isFixed || ev.repeat)) return;
  if (table.isFixed) return;
  if (ev.key === ' ') return void startCell(table, cell);
  if (ev.key === 'Enter' || ev.key === 'F2') return void (take(), startCell(table, cell));
  if (ev.key === 'Delete' || ev.key === 'Backspace') return void (take(), clearCell(table, cell));
  if (ev.key.length === 1) return void (take(), startCell(table, cell, ev.key));
}

/** One press chooses a cell, a second changes it, and a double press opens the item, or changes its tick. */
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
    if (cell.col === CHECKED && !table.isFixed) return void startCell(table, cell);
    if (ctx.local.cellEdit?.key !== keyOf(cell)) ctx.openNote(node.id);
  };
  td.onkeydown = (ev) => {
    clearTimeout(waiting);
    onCellKey(table, cell, ev);
  };
}

/** One cell, ready to be read and changed. */
export function drawCell(table, { node, col, copy, hits, isLost }) {
  const isNumber = isNumberKind(col.kind);
  const looks = { 'is-number': isNumber, 'is-name': col === NAME, 'is-short': isNumber || col.kind === 'date' };
  const td = mk(table.ctx.doc, 'td', ['tk-t-cell', ...Object.keys(looks).filter((one) => looks[one])].join(' '));
  const cell = { td, node, col, copy, hits, isFirst: col === NAME, isLost };
  sizeCell(td, table.widths[col.id]);
  td.tabIndex = -1;
  td.setAttribute('role', 'gridcell');
  td.dataset.k = keyOf(cell);
  bindCell(table, cell);
  fillCell(table, cell);
  return cell;
}

/** Lets go of the row that was changed, or a key pressed next, such as Backspace or C, would still be about it. */
function leaveRows({ ctx, wrap }, go) {
  if (ctx.local.selectedNodeId) ctx.selectItem?.(null);
  if (go) go();
  else wrap.focus({ preventScroll: true });
}

/** What the cells of a table do with each other, wherever they stand. */
export const cellMoves = (table) => ({
  fill: (cell) => fillCell(table, cell),
  choose: (cell) => choose(table, cell),
  next: (cell, dx, dy, how) => cellAt(table, cell, dx, dy, how),
  /** Out of the first row, to the heading of the column. */
  goBefore: (col) => leaveRows(table, table.toHead && (() => table.toHead(table.cols.indexOf(col)))),
  /** Past the last cell. A table that can take a row has a button for it, and any other table is left as with Escape. */
  goAfter: (col) => leaveRows(table, table.toNewRow && (() => table.toNewRow(col))),
});

function drawRow(table, node) {
  const { ctx, cols } = table;
  const { doc } = ctx;
  const tr = mk(doc, 'tr');
  tr.dataset.nodeId = node.id;
  const hits = table.hitsOf?.(node) ?? [];
  colourRow(tr, hits);
  const isLost = (field) => !cols.includes(field);
  const copy = table.copies.get(node.id) ?? table.firstCopy;
  table.copies.set(node.id, copy + 1);
  const cells = cols.map((col) => drawCell(table, { node, col, copy, hits, isLost }));
  tr.append(...cells.map(({ td }) => td));
  edits.set(tr, () => {
    const last = cells.find((cell) => keyOf(cell) === ctx.local.lastCell && !cell.col.isFixed);
    startCell(table, last ?? cells[0]);
  });
  table.rows.push(cells);
  return tr;
}

/**
 * Makes a row, with the cursor in its name, or in the column that the user was filling. What is typed until its box is
 * there goes into it, and each Enter starts the next one. The table can be drawn again in the meantime, so all of this
 * is kept beside it. `id` is a row that is made already.
 */
async function makeRow(table, note, { col = NAME, lines = [''], id = null } = {}) {
  const { ctx, firstCopy } = table;
  const { local } = ctx;
  if (local.newRow) return;
  const row = { lines, edit: null };
  local.newRow = row;
  const open = (made) => {
    const key = keyOf({ node: { id: made }, col, copy: firstCopy });
    const [text] = row.lines;
    row.edit = { key, text, isNew: true, isTyped: text !== '', made, col };
    Object.assign(local, { cellEdit: row.edit, wantCell: key });
    ctx.renderStage();
  };
  let made = id;
  const after = (one) => {
    made = one;
    // Typing went on past this row, so it is saved without a box.
    if (row.lines.length === 1) open(one);
  };
  try {
    do {
      if (!made) await ctx.screen.run(() => ctx.addThing('create_element', { kind: 'note', into: note.id }, after));
      if (!made || row.edit) return;
      await saveNew(ctx, { node: { id: made }, col }, row.lines.shift());
      made = null;
    } while (row.lines.length > 1 || row.lines[0] !== '');
    // The last one was chosen when it was made, and the user has left it too.
    ctx.selectItem?.(null);
  } finally {
    local.newRow = null;
  }
}

/** One more key for a row that is being made, or whose box is not there yet. */
function typeAhead(table, note, edit, key) {
  const { ctx } = table;
  const { local } = ctx;
  const { newRow } = local;
  const now = edit ? edit.text : newRow.lines.at(-1);
  if (key === 'Enter') {
    // Nothing to save, so the row that is on its way still gets its box.
    if (now.trim() === '') return;
    if (!edit) return void newRow.lines.push('');
    if (!edit.made) return;
    // Its box would come too late, because the user is in the next row already.
    Object.assign(local, { cellEdit: null, wantCell: null });
    if (newRow) Object.assign(newRow, { edit: null, lines: [now, ''] });
    else void makeRow(table, note, { col: edit.col, lines: [now, ''], id: edit.made });
    return void ctx.renderStage();
  }
  const next = key === 'Backspace' ? now.slice(0, -1) : key === 'Delete' ? now : now + key;
  if (edit) Object.assign(edit, { text: next, isTyped: next !== '' });
  else newRow.lines.splice(-1, 1, next);
}

/** Keys on the button for a new row. After Enter in the last row, typing goes on in a row that is made for it. */
function onNewRowKey(table, note, ev) {
  const { local } = table.ctx;
  if (ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  // On a slow computer the row can be there for a moment before its box is.
  const edit = local.newRow?.edit ?? (local.cellEdit?.isNew ? local.cellEdit : null);
  const isWaiting = Boolean(local.newRow || edit);
  const isPress = ['Enter', ' '].includes(ev.key);
  if (isPress && !isWaiting && !ev.repeat) return;
  // Backspace and Delete are about what is typed here. Further on they would delete an item that is chosen.
  if (ev.key.length !== 1 && !['Enter', 'Backspace', 'Delete'].includes(ev.key)) return;
  ev.preventDefault();
  ev.stopPropagation();
  // The Enter that led here can still be held down.
  if (ev.key === 'Enter' && ev.repeat) return;
  if (isWaiting) return void typeAhead(table, note, edit, ev.key);
  if (isPress || ev.key.length !== 1) return;
  const col = table.cols.find((one) => one.id === local.newRowCol);
  void makeRow(table, note, { col: col && takesLetters(col) ? col : NAME, lines: [ev.key] });
}

/** The button under the table. */
function newRowButton(table, note) {
  const { ctx, firstCopy } = table;
  const { local } = ctx;
  const isOpen = note.id === local.activeContainerId;
  const button = barButton(ctx.doc, {
    key: isOpen ? 'new-row' : `new-row-${note.id}|${firstCopy}`,
    label: say('addRow'),
    text: say('newRow'),
    iconName: 'add',
    cls: 'tk-t-new-row',
    run: () => makeRow(table, note),
  });
  button.onkeydown = (ev) => onNewRowKey(table, note, ev);
  table.toNewRow = (col) => {
    local.newRowCol = col?.id ?? null;
    button.focus();
    button.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  return button;
}

/** `firstCopy` keeps the cells apart from those of the same items in another table on the screen. */
export function renderNoteTable(ctx, note, { rows }, { readOnly = false, firstCopy = 0 } = {}) {
  const { doc, local } = ctx;
  const nodes = rows.map((row) => row.node).filter(Boolean);
  // A folded group keeps its columns.
  const own = (groupsIn(ctx, note.id)?.flatMap((group) => group.nodes) ?? nodes).filter(canHaveFields);
  const cols = [NAME, ...columnsOf(ctx, note, own)];
  const wrap = mk(doc, 'div', 'tk-table');
  const table = { ctx, wrap, cols, rows: [], copies: new Map(), firstCopy, isFixed: readOnly };
  table.widths = widthsOf(ctx, note);
  // The scale of a bar goes by all the items, so a filter doesn't change how long a bar is.
  const whole = itemsIn(ctx, note.id);
  table.drawers = new Map(cols.map((col) => [col, drawerFor(ctx, note.id, col, whole.length > 0 ? whole : own)]));
  table.hitsOf = hitsFor(ctx, note.id);
  table.isNumber = (col) => isNumberKind(col.kind);
  Object.assign(table, cellMoves(table));
  const grid = mk(doc, 'table', 'tk-t');
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', note.title || say('table'));
  // When every column has a width of its own, none is left to take up the rest of the room.
  if (cols.every((col) => table.widths[col.id])) grid.className += ' is-sized';
  const canAdd = !readOnly && !note._virtual && note.id === local.activeContainerId;
  table.canAdd = canAdd;
  const thead = mk(doc, 'thead');
  thead.append(drawHeads(table, note, own, { canAdd }));
  const tbody = mk(doc, 'tbody');
  const groups = groupsIn(ctx, note.id);
  if (!groups) tbody.append(...nodes.map((node) => drawRow(table, node)));
  for (const group of groups ?? []) {
    tbody.append(groupRow(table, note.id, group));
    if (!group.isFolded) tbody.append(...group.nodes.map((node) => drawRow(table, node)));
  }
  const all = [...new Set(groups ? groups.flatMap((group) => group.nodes) : nodes)];
  if (note.id === local.activeContainerId) local.shownTable = { note, cols, nodes: all, own };
  grid.append(thead, tbody, drawFoot(table, note, all));
  const scroll = mk(doc, 'div', 'tk-t-scroll');
  scroll.append(grid);
  wrap.append(scroll);
  wrap.tabIndex = 0;
  wrap.dataset.k = `table-${note.id}${firstCopy > 0 ? `|${firstCopy}` : ''}`;
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', say('tablePressEnter'));
  wrap.onkeydown = (ev) => {
    if (ev.target !== wrap || !['Enter', 'ArrowDown', 'ArrowRight'].includes(ev.key)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!table.rows[0]) return void table.toHead(0);
    const last = table.rows.find((row) => row[0].node.id === local.selectedNodeId);
    choose(table, (last || table.rows[0])[0]);
  };
  wrap.onpaste = (ev) => {
    const cell = table.rows.flat().find((one) => one.td === ev.target);
    if (cell && !readOnly) pasteCells(table, cell, ev);
  };
  if (!readOnly && canTakeItems(ctx, note)) wrap.append(newRowButton(table, note));
  return wrap;
}
