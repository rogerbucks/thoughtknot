// A new table in one step (#3541): name it and start typing, or paste one from a spreadsheet. A table with a name like it
// is offered first, so that the same facts don't end up in two places.

import { isAlike } from './new-table-data.js';
import {
  NOTE_COLUMNS,
  NOTE_ROWS,
  bigRows,
  fileRows,
  readFile,
  readPaste,
  readingNow,
  sayMade,
  saysOf,
  sendBig,
} from './new-table-big.js';
import { readColumn, readFor } from './new-table-paste.js';
import { usualCurrency } from './note-field-add.js';
import { keepFocus, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { tellApart } from './note-screen-used.js';
import { readCells } from './note-table-edit.js';
import { ownFields } from './record-facts.js';
import { whereToAdd } from './stage2-slash-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const MOST_ALIKE = 5;
const LONGEST_NAME = 80;
const SHOWN_MS = 10_000;

const say = wordsFor('newTable', {
  name: 'Name the table',
  hint: 'You can also paste a table here from a spreadsheet.',
  make: 'Make the table',
  makeNamed: 'Make the table {name}',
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
  made: 'Made "{title}".',
});

/** The tables with a name like this one, among the notes that are on this screen. */
export const tablesLike = ({ local }, name) =>
  local.nodes
    .filter((n) => !n.deleted_at && n.role === 'container' && n.default_layout === 'table' && isAlike(n.title, name))
    .slice(0, MOST_ALIKE);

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

/** The columns and rows to make from copied cells, and how the first unclear one was read. A field that is there already is used when every cell fits it. */
export function planCopied(ctx, { heads, rows }) {
  const how = { currency: usualCurrency(ctx.local.fields) };
  const named = (name) => ownFields(ctx.local.fields).find((f) => f.name.toLowerCase() === name.toLowerCase());
  const taken = new Set();
  const columns = [];
  const cells = [];
  let unsure = '';
  for (const [i, head] of heads.slice(1).entries()) {
    const texts = rows.map((row) => row[i + 1] ?? '');
    const name = freeName(head, i + 2, taken);
    const had = named(name);
    const fitting = had && readFor(had, texts);
    if (fitting) {
      columns.push({ name });
      cells.push(fitting.values);
      unsure ||= fitting.unsure;
      continue;
    }
    // What was pasted is kept as it is, beside a field of the same name that can't hold it.
    const others = new Set([...taken, ...ctx.local.fields.map((f) => f.name.toLowerCase())]);
    const read = readColumn(texts, how);
    const { kind } = read;
    const free = had ? freeName(name, i + 2, others) : name;
    taken.add(free.toLowerCase());
    columns.push({ name: free, kind, ...(kind === 'money' && { currency: how.currency }) });
    cells.push(read.values);
    unsure ||= read.unsure;
  }
  // A row without a name gets the first of its cells that has anything in it.
  const nameOf = (row) => row.find((cell) => cell.trim()).trim();
  return { columns, rows: rows.map((row, y) => [nameOf(row), ...cells.map((column) => column[y])]), unsure };
}

/** The columns that an empty table starts with, besides the name. */
function firstColumns({ local }) {
  const start = [
    { name: say('details'), kind: 'text' },
    { name: say('date'), kind: 'date' },
  ];
  // A field by that name is used as it is.
  const has = ({ name }) => ownFields(local.fields).some((f) => f.name.toLowerCase() === name.toLowerCase());
  return start.map((one) => (has(one) ? { name: one.name } : one));
}

/**
 * Makes a table and gives its note. It goes in the note `into`, or in none when it is for the words of one, and then
 * `topic` is its area. An empty table starts with one row, ready to be typed in.
 */
export async function makeTable(ctx, { title, copied = null, big = null, into = null, topic }) {
  if (big) return { firstRow: null, ...(await big.job.make({ into, topic })) };
  const plan = copied ? planCopied(ctx, copied) : { columns: firstColumns(ctx), rows: [[say('row')]] };
  const { columns, rows, unsure = '' } = plan;
  const body = {
    title: title || say('untitled'),
    columns,
    rows,
    parent_id: into,
    topic,
    tags: ctx.local.focusFilter?.tags ?? [],
  };
  const { table, rows: ids } = await ctx.api(`${ctx.coreBase()}/tables`, { method: 'POST', body });
  return { table, firstRow: copied ? null : ids[0], unsure };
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

/** The panel again, with what was read before, so that it can be read another way. */
function openAgain(ctx, given) {
  const { screen, hostEl } = ctx;
  screen.panels.open('add', hostEl.querySelector?.('[data-k="add"]'));
  renderNewTable(ctx, screen.body.add, screen.run, { given });
}

async function addTable(ctx, { title, copied, big }) {
  const { doc, hostEl, local } = ctx;
  const into = whereToAdd(local)?.id ?? null;
  const made = await makeTable(ctx, { title, copied, big, into });
  const { table, firstRow, unsure } = made;
  local.newItems?.clear();
  local.newItems?.add(table.id);
  Object.assign(local, { selectedNodeId: table.id, bringIntoView: table.id });
  await ctx.loadStage();
  startTable(ctx, firstRow);
  const isNew = (el) => el.dataset.k?.startsWith(`data-${table.id}|`);
  if (big) [...(hostEl.querySelectorAll?.('.tk-dt') ?? [])].find(isNew)?.focus({ preventScroll: true });
  if (big) return void (await sayMade(ctx, made, big, (given) => openAgain(ctx, given)));
  const message = [say('made', { title: table.title }), unsure].filter(Boolean).join(' ');
  showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
}

/**
 * The panel: a name, tables like it, and one press. `make` is for a table that goes somewhere else than in the note, `use`
 * for what choosing one that is there does, and `not` is the note that can't be chosen.
 */
export function renderNewTable(ctx, body, run, { make = addTable, use = null, not = null, given = null } = {}) {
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
  // One thing at a time: reading what was pasted, or making a table from it. Enter would else make a second one.
  const state = { big: null, why: null, sent: null, isIn: false, isBusy: false };
  let isAnyAlike = false;
  const goBig = async () => {
    const { big } = state;
    state.isBusy = true;
    big.onPart = (part, parts) => {
      state.sent = parts > 1 && part < parts ? [part + 1, parts] : null;
      if (state.sent) told.textContent = saysOf(state);
    };
    Object.assign(state, { why: null, isIn: false });
    list.textContent = '';
    told.textContent = readingNow();
    try {
      const title = input.value.trim();
      await sendBig(ctx, big, title);
      state.isIn = true;
      await ctx.asStep(() => make(ctx, { title, big }));
      // The focus is in the new table by now.
      if (body.contains(told)) ctx.screen.panels.close({ refocus: false });
    } catch (err) {
      Object.assign(state, { why: err.message, sent: null, isBusy: false });
      draw();
    }
  };
  const go = () => {
    if (state.isBusy) return;
    if (state.big) return goBig();
    const title = input.value.trim();
    // Where it goes in the words of a note, its own panel sees to that.
    const again = make === addTable && (title || copied) ? () => openAgain(ctx, { title, copied }) : null;
    return run(() => make(ctx, { title, copied }), { again });
  };
  const draw = () => keepFocus(doc, list, fill);
  const fill = () => {
    list.textContent = '';
    files.hidden = Boolean(state.big || copied);
    if (state.big) {
      told.textContent = saysOf(state);
      list.append(...bigRows(ctx, state, { go, draw }));
      if (state.why) return;
    }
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
  input.oninput = () => state.isBusy || draw();
  // Enter makes it when the name is new. When it isn't, the choice is the user's.
  input.onkeydown = (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    ev.preventDefault();
    if (isAnyAlike) list.querySelector?.('button')?.focus?.();
    else void go();
  };
  /** What was read: rows for a note table, or for a data table when there are more. */
  const take = async (read) => {
    if (state.isBusy) return;
    state.isBusy = true;
    told.textContent = readingNow();
    try {
      const out = await read();
      state.isBusy = false;
      if (out.name && !input.value) input.value = out.name;
      if (out.copied) takeSmall(out.copied);
      else {
        copied = null;
        Object.assign(state, { big: { found: out.found }, why: null });
        if (out.found.name && !input.value) input.value = out.found.name;
      }
      draw();
      // The button for a file is gone now, and what comes next is making the table.
      if (doc.activeElement !== input) list.querySelector?.('[data-k="table-make"]')?.focus?.();
    } catch (err) {
      state.isBusy = false;
      draw();
      told.textContent = err.message;
    }
  };
  const files = fileRows(ctx, { onFile: (file) => take(() => readFile(file)) });
  input.onpaste = (ev) => {
    const text = ev.clipboardData?.getData('text/plain') ?? '';
    const found = readCopied(text);
    if (!found) return;
    ev.preventDefault();
    if (state.isBusy) return;
    if (found.rows.length > NOTE_ROWS || found.heads.length > NOTE_COLUMNS) return void take(() => readPaste(text));
    takeSmall(found);
    draw();
  };
  const takeSmall = (found) => {
    copied = found;
    state.big = null;
    const sizes = { columns: found.heads.length, rows: found.rows.length };
    told.textContent = say('copied', {
      columns: say('columns', { count: sizes.columns }),
      rows: say('rows', { count: sizes.rows }),
    });
  };
  if (given) {
    input.value = given.title;
    if (given.found) state.big = { found: given.found };
    if (given.copied) takeSmall(given.copied);
  }
  draw();
  body.append(input, told, list, files);
  input.focus?.();
}
