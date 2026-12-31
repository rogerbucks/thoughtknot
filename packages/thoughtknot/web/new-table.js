// A new table in one step (#3541): name it and start typing, or paste one from a spreadsheet. A table with a name like it
// is offered first, so that the same facts don't end up in two places.

import { isAlike, readColumn, readFor } from './new-table-data.js';
import { usualCurrency } from './note-field-add.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { tellApart } from './note-screen-used.js';
import { readCells } from './note-table-edit.js';
import { region } from './region.js';
import { whereToAdd } from './stage2-slash-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const MOST_ALIKE = 5;
const MOST_ROWS = 1000;
const MOST_COLUMNS = 40;
const LONGEST_NAME = 80;
const SHOWN_MS = 10_000;

const say = wordsFor('newTable', {
  name: 'Name the table',
  hint: 'You can also paste a table here from a spreadsheet.',
  make: 'Make the table',
  makeNamed: 'New table: {name}',
  makeAnother: 'Make another',
  alike: 'You already have a table like this',
  open: 'Open it',
  untitled: 'New table',
  untitledNote: 'Untitled',
  details: 'Details',
  date: 'Date',
  row: 'New row',
  column: 'Column {n}',
  copied: '{columns} and {rows} to put in it.',
  columns: { one: '{count} column', other: '{count} columns' },
  rows: { one: '{count} row', other: '{count} rows' },
  tooBig: 'That is too much to paste at once. A new table takes up to {rows} rows and {columns} columns.',
  made: 'Made "{title}".',
});

/** The tables with a name like this one, among the notes that are on this screen. */
export const tablesLike = ({ local }, name) =>
  local.nodes
    .filter((n) => !n.deleted_at && n.role === 'container' && n.default_layout === 'table' && isAlike(n.title, name))
    .slice(0, MOST_ALIKE);

/** Which of the day, the month and the year comes first where the user is. */
function dateOrder() {
  const shown = region().day('2033-11-22', 'figures');
  const parts = { day: '22', month: '11', year: '33' };
  const order = Object.keys(parts).sort((a, b) => shown.indexOf(parts[a]) - shown.indexOf(parts[b]));
  return order.every((part) => shown.includes(parts[part])) ? order : ['day', 'month', 'year'];
}

/** A name that no other column has. Square brackets hold the names of fields in a formula. */
function freeName(raw, i, taken) {
  const name =
    (raw ?? '').replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s+/g, ' ').trim() || say('column', { n: i });
  let free = name.slice(0, LONGEST_NAME);
  for (let n = 2; taken.has(free.toLowerCase()); n += 1) free = `${name.slice(0, LONGEST_NAME - 5)} ${n}`;
  taken.add(free.toLowerCase());
  return free;
}

/** Copied cells with their headings in the first row, or null when it is ordinary text. */
export function readCopied(text) {
  const [heads, ...rows] = readCells(text);
  const wide = Math.max(heads.length, ...rows.map((row) => row.length));
  if (wide < 2 || rows.length === 0) return null;
  const filled = rows.filter((row) => row.some((cell) => cell.trim()));
  return { heads: Array.from({ length: wide }, (_, i) => heads[i] ?? ''), rows: filled };
}

/** The columns and rows to make from copied cells. A field that is there already is used when every cell fits it. */
export function planCopied(ctx, { heads, rows }) {
  const how = { currency: usualCurrency(ctx.local.fields), order: dateOrder() };
  const named = (name) => ctx.local.fields.find((f) => f.name.toLowerCase() === name.toLowerCase());
  const taken = new Set();
  const columns = [];
  const cells = [];
  for (const [i, head] of heads.slice(1).entries()) {
    const texts = rows.map((row) => row[i + 1] ?? '');
    const name = freeName(head, i + 2, taken);
    const had = named(name);
    const fitting = had && readFor(had, texts, how);
    if (fitting) {
      columns.push({ name });
      cells.push(fitting);
      continue;
    }
    // What was pasted is kept as it is, beside a field of the same name that can't hold it.
    const others = new Set([...taken, ...ctx.local.fields.map((f) => f.name.toLowerCase())]);
    const { kind, values } = readColumn(texts, how);
    const free = had ? freeName(name, i + 2, others) : name;
    taken.add(free.toLowerCase());
    columns.push({ name: free, kind, ...(kind === 'money' && { currency: how.currency }) });
    cells.push(values);
  }
  // A row without a name gets the first of its cells that has anything in it.
  const nameOf = (row) => row.find((cell) => cell.trim()).trim();
  return { columns, rows: rows.map((row, y) => [nameOf(row), ...cells.map((column) => column[y])]) };
}

/** The columns that an empty table starts with, besides the name. */
function firstColumns({ local }) {
  const start = [
    { name: say('details'), kind: 'text' },
    { name: say('date'), kind: 'date' },
  ];
  // A field by that name is used as it is.
  const has = ({ name }) => local.fields.some((f) => f.name.toLowerCase() === name.toLowerCase());
  return start.map((one) => (has(one) ? { name: one.name } : one));
}

/**
 * Makes a table and gives its note. It goes in the note `into`, or in none when it is for the words of one, and then
 * `topic` is its area. An empty table starts with one row, ready to be typed in.
 */
export async function makeTable(ctx, { title, copied = null, into = null, topic }) {
  const { columns, rows } = copied ? planCopied(ctx, copied) : { columns: firstColumns(ctx), rows: [[say('row')]] };
  const body = {
    title: title || say('untitled'),
    columns,
    rows,
    parent_id: into,
    topic,
    tags: ctx.local.focusFilter?.tags ?? [],
  };
  const { table, rows: ids } = await ctx.api(`${ctx.coreBase()}/tables`, { method: 'POST', body });
  return { table, firstRow: copied ? null : ids[0] };
}

/** Puts the cursor in the name of the first row, wherever on the screen that table is. */
export function startTable(ctx, rowId) {
  const { local, hostEl } = ctx;
  const cells = rowId ? [...(hostEl.querySelectorAll?.('.tk-t-cell') ?? [])] : [];
  const cell = cells.find((td) => td.dataset.k.startsWith(`cell-${rowId}|name`));
  if (!cell) return;
  const key = cell.dataset.k;
  Object.assign(local, { cellEdit: { key, text: '', isNew: true }, wantCell: key });
  ctx.renderStage();
}

async function addTable(ctx, { title, copied }) {
  const { doc, hostEl, local } = ctx;
  const { table, firstRow } = await makeTable(ctx, { title, copied, into: whereToAdd(local)?.id ?? null });
  local.newItems?.clear();
  local.newItems?.add(table.id);
  Object.assign(local, { selectedNodeId: table.id, bringIntoView: table.id });
  await ctx.loadStage();
  startTable(ctx, firstRow);
  const message = say('made', { title: table.title });
  showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
}

/**
 * The panel: a name, tables like it, and one press. `make` is for a table that goes somewhere else than in the note, `use`
 * for what choosing one that is there does, and `not` is the note that can't be chosen.
 */
export function renderNewTable(ctx, body, run, { make = addTable, use = null, not = null } = {}) {
  const { doc } = ctx;
  body.textContent = '';
  const input = mk(doc, 'input', 'tk-nm-input');
  Object.assign(input, { type: 'text', placeholder: say('name'), autocomplete: 'off', maxLength: 300 });
  Object.assign(input.dataset, { k: 'table-name', first: '1' });
  input.setAttribute('aria-label', say('name'));
  const told = mk(doc, 'p', 'tk-nm-note', say('hint'));
  told.setAttribute('aria-live', 'polite');
  const list = mk(doc, 'div', 'tk-nm-list');
  let copied = null;
  let isAnyAlike = false;
  const go = () => run(() => make(ctx, { title: input.value.trim(), copied }));
  const draw = () => {
    list.textContent = '';
    const name = input.value.trim();
    const alike = name ? tablesLike(ctx, name).filter((node) => node.id !== not) : [];
    isAnyAlike = alike.length > 0;
    if (isAnyAlike) list.append(menuHeading(doc, say('alike')));
    for (const node of alike) {
      const hint = [use ? null : say('open'), tellApart(ctx.local, node)].filter(Boolean).join(', ');
      const label = node.title || say('untitledNote');
      const open = () => (use ? run(() => use(node)) : run(() => ctx.openNote(node.id)));
      list.append(menuRow(doc, { key: `table-had-${node.id}`, label, hint, run: open }));
    }
    const label = alike.length > 0 ? say('makeAnother') : name ? say('makeNamed', { name }) : say('make');
    list.append(menuRow(doc, { key: 'table-make', label, iconName: 'table', run: go }));
  };
  input.oninput = draw;
  // Enter makes it when the name is new. When it isn't, the choice is the user's.
  input.onkeydown = (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    ev.preventDefault();
    if (isAnyAlike) list.querySelector?.('button')?.focus?.();
    else void go();
  };
  input.onpaste = (ev) => {
    const found = readCopied(ev.clipboardData?.getData('text/plain') ?? '');
    if (!found) return;
    ev.preventDefault();
    if (found.rows.length > MOST_ROWS || found.heads.length > MOST_COLUMNS + 1) {
      told.textContent = say('tooBig', { rows: MOST_ROWS, columns: MOST_COLUMNS + 1 });
      return;
    }
    copied = found;
    const sizes = { columns: found.heads.length, rows: found.rows.length };
    told.textContent = say('copied', {
      columns: say('columns', { count: sizes.columns }),
      rows: say('rows', { count: sizes.rows }),
    });
  };
  draw();
  body.append(input, told, list);
  input.focus?.();
}
