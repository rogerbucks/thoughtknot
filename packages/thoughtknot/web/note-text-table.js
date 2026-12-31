// Changing a table that is typed in the words of a note (#3456): press it, and it opens large enough to type in. Cells can
// be joined across and down, and split again. It is saved while the user works, and all of it is one step of Undo.

import { barButton, icon, mk } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { undoThis } from './note-screen-undo.js';
import { firstWords, partIn, readWords, withWords } from './note-words.js';
import { add, cellAt, emptyTable, findTable, isEmptyTable, join, split, takeOut, writeTable } from './text-table.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const PAUSE_MS = 900;
const SHOWN_MS = 10_000;

const say = wordsFor('textTable', {
  title: 'Table',
  done: 'Done',
  heading: 'Heading {column}',
  cell: 'Row {row}, column {column}',
  tools: 'Change the table',
  across: 'Join across',
  acrossLabel: 'Join with the cell beside it',
  down: 'Join down',
  downLabel: 'Join with the cell below it',
  split: 'Split',
  splitLabel: 'Split into single cells',
  addRow: 'Add row',
  addRowLabel: 'Add a row below',
  addColumn: 'Add column',
  addColumnLabel: 'Add a column after this one',
  outRow: 'Remove row',
  outRowLabel: 'Remove this row',
  outColumn: 'Remove column',
  outColumnLabel: 'Remove this column',
  undo: 'Undo',
  undoLabel: 'Undo the last change to the table',
  saved: 'Saved.',
  recheck: 'Saved. It needs checking again.',
  notSaved: 'Not saved: {why}',
  again: 'Try again',
  atEnd: 'Put it after the last words',
  leave: 'Close without saving',
  moved: 'These words were changed somewhere else.',
});

/** What each button does to the table, from the cell that has the cursor. Null means that it can't be done there. */
const ACTS = [
  ['across', (table, cell) => join(table, cell, 'across')],
  ['down', (table, cell) => join(table, cell, 'down')],
  ['split', (table, cell) => (cell.h * cell.w > 1 ? split(table, cell) : null)],
  ['addRow', (table, cell) => add(table, 'row', cell.r + cell.h)],
  ['addColumn', (table, cell) => add(table, 'column', cell.c + cell.w)],
  ['outRow', (table, cell) => takeOut(table, 'row', cell.r)],
  ['outColumn', (table, cell) => takeOut(table, 'column', cell.c)],
];

/** Where the table is in the words now. It is known by its text, because words above it can be changed meanwhile. */
function placeNow(words, { from, was }) {
  // Nothing is in the words of a new table that was taken out again.
  if (!was) return null;
  const isAt = (at) => {
    const found = findTable(words, at);
    return Boolean(found) && words.slice(at, found.to) === was;
  };
  if (isAt(from)) return from;
  const all = [];
  for (let at = words.indexOf(was); at > -1; at = words.indexOf(was, at + 1)) if (isAt(at)) all.push(at);
  return all.length === 1 ? all[0] : null;
}

/** The words with the table as it is now. A new one that stayed empty goes, with the empty line that was made for it. */
function withTable(words, at, was, next) {
  const [before, after] = [words.slice(0, at), words.slice(at + was.length)];
  if (next) return before + next + after;
  if (!after.trim()) return before.trimEnd();
  return before.trim() ? `${before.trimEnd()}\n\n${after.replace(/^\n+/, '')}` : after.replace(/^\n+/, '');
}

/** Saves the table in its note, one save at a time. */
function createSaver(ctx, { noteId, part, node, from, was }) {
  const step = ctx.newStep();
  const door = ctx.inOwnStep(step);
  const at = `${ctx.coreBase()}/nodes/${encodeURIComponent(noteId)}`;
  const wasChecked = node.trust_status === 'official';
  // `node` is the note as it was last read or saved here, to follow the part when the parts of the note move.
  const state = { node, part, from, was, isChanged: false, needsCheck: false, step };
  let last = Promise.resolve();
  const write = async (next, isAtEnd, tries = 1) => {
    if (next === state.was) return;
    const { node: now } = await ctx.userApi()(at);
    let key = partIn(state.node, now, state.part, readWords(state.node, state.part));
    let words = key ? readWords(now, key) : '';
    let place = placeNow(words, state);
    let was = state.was;
    // The answer to a save can get lost on the way back, and then the table is there already.
    if (place === null && placeNow(words, { from: state.from, was: next }) !== null) {
      return void Object.assign(state, { node: now, part: key, was: next, isChanged: true });
    }
    // An empty new table that is gone already has nothing to take out.
    if (place === null && !next) return;
    if (place === null && !isAtEnd) throw Object.assign(new Error(say('moved')), { isMoved: true });
    let base = words;
    if (place === null) {
      // Its own part can be gone, or be something else now. The first words are always there to read.
      if (!key) [key, words] = [firstWords(now), readWords(now, firstWords(now))];
      base = words.trim() ? `${words.trimEnd()}\n\n` : '';
      [place, was] = [base.length, ''];
    }
    const content = withWords(now, key, withTable(base, place, was, next));
    try {
      const body = { expected_rev: now.rev, patch: { content_json: content } };
      const out = await door(at, { method: 'PATCH', body });
      const needsCheck = wasChecked && out.node.trust_status !== 'official';
      Object.assign(state, { node: out.node, part: key, from: place, was: next, isChanged: true, needsCheck });
    } catch (err) {
      // Something else in the note can have been saved between the two.
      if (tries < 1) throw err;
      await write(next, isAtEnd, tries - 1);
    }
  };
  return {
    state,
    save: (next, isAtEnd = false) => (last = last.catch(() => {}).then(() => write(next, isAtEnd))),
  };
}

/** Draws the cells, and tells of what is typed in them and where the cursor is. */
function drawGrid(doc, table, { onType, onCell, onKey }) {
  const grid = mk(doc, 'table', 'tk-tt-table');
  const body = mk(doc, 'tbody');
  const rows = Array.from({ length: table.height }, () => mk(doc, 'tr'));
  for (const { r, c, h, w, text } of table.cells) {
    const td = mk(doc, r === 0 ? 'th' : 'td');
    if (r === 0) td.setAttribute('scope', w > 1 ? 'colgroup' : 'col');
    if (w > 1) td.setAttribute('colspan', String(w));
    if (h > 1) td.setAttribute('rowspan', String(h));
    const box = mk(doc, 'div', 'tk-tt-cell', text);
    box.contentEditable = 'plaintext-only';
    box.spellcheck = true;
    box.setAttribute('role', 'textbox');
    box.setAttribute('dir', 'auto');
    box.setAttribute(
      'aria-label',
      r === 0 ? say('heading', { column: c + 1 }) : say('cell', { row: r, column: c + 1 }),
    );
    box.dataset.k = `tt-${r}|${c}`;
    box.oninput = () => onType({ r, c }, String(box.textContent));
    box.onfocus = () => onCell({ r, c });
    box.onkeydown = (ev) => onKey(ev, { r, c });
    // The whole of the cell can be pressed, and not only its words.
    td.onclick = (ev) => ev.target === td && box.focus();
    td.append(box);
    rows[r].append(td);
  }
  body.append(...rows);
  grid.append(body);
  return grid;
}

/** The window with the table. `finish` saves and closes it, and gives false while it can't be saved. */
function openWindow(ctx, { table: first, cell, saver, isNew, onDone }) {
  const { doc, hostEl } = ctx;
  let table = first;
  let at = cell;
  let typed = null;
  let timer = null;
  let isClosed = false;
  const before = [];
  const asStored = writeTable(first);

  const dialog = mk(doc, 'dialog', 'tk-palette tk-tt');
  dialog.setAttribute('aria-label', say('title'));
  const head = mk(doc, 'div', 'tk-tt-head');
  const holder = mk(doc, 'div', 'tk-tt-scroll');
  const bar = mk(doc, 'div', 'tk-tt-bar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', say('tools'));
  const line = mk(doc, 'div', 'tk-edit-line');
  line.setAttribute('role', 'status');

  const textNow = () => {
    if (isNew && isEmptyTable(table)) return '';
    const next = writeTable(table);
    // A table that was only looked at stays as it was typed.
    return next === asStored && !saver.state.isChanged ? saver.state.was : next;
  };
  const tell = (err) => {
    line.textContent = '';
    if (!err) return;
    const button = (key, run) => barButton(doc, { key: `tt-${key}`, label: say(key), text: say(key), run });
    line.append(mk(doc, 'span', 'tk-edit-say', say('notSaved', { why: err.message })));
    if (err.isMoved) line.append(button('atEnd', () => void keep(true)));
    else line.append(button('again', () => void keep()));
    line.append(button('leave', () => close()));
  };
  const keep = async (isAtEnd = false) => {
    clearTimeout(timer);
    try {
      await saver.save(textNow(), isAtEnd);
      tell(null);
      return true;
    } catch (err) {
      tell(err);
      return false;
    }
  };
  const soon = () => {
    clearTimeout(timer);
    // An empty new table is not taken out while the user is still in it.
    if (textNow()) timer = setTimeout(() => void keep(), PAUSE_MS);
  };
  const close = () => {
    if (isClosed) return;
    isClosed = true;
    clearTimeout(timer);
    doc.removeEventListener?.('visibilitychange', onHide);
    seen?.removeEventListener('resize', fit);
    dialog.close?.();
    dialog.remove();
    void onDone(saver.state);
  };
  const finish = async () => {
    if (!isClosed && (await keep())) close();
  };
  /** How much of the window the keyboard of a phone covers. */
  const seen = doc.defaultView?.visualViewport;
  const fit = () => {
    const covered = Math.max(0, doc.defaultView.innerHeight - seen.height - seen.offsetTop);
    dialog.style.setProperty('--tk-tt-keys', `${Math.round(covered)}px`);
  };
  const onHide = () => doc.hidden && textNow() && void keep();

  const show = () => {
    const now = cellAt(table, at.r, at.c);
    for (const [key, act] of ACTS) buttons[key].disabled = !act(table, now);
    buttons.undo.disabled = before.length === 0;
    for (const el of holder.querySelectorAll('.tk-tt-cell'))
      el.classList.toggle('is-now', el.dataset.k === `tt-${now.r}|${now.c}`);
  };
  const draw = () => {
    typed = null;
    holder.textContent = '';
    holder.append(drawGrid(doc, table, { onType, onCell, onKey }));
    at = { r: Math.min(at.r, table.height - 1), c: Math.min(at.c, table.width - 1) };
    goTo(at);
    show();
  };
  const goTo = ({ r, c }) => {
    const now = cellAt(table, r, c);
    const key = `tt-${now.r}|${now.c}`;
    [...holder.querySelectorAll('.tk-tt-cell')].find((el) => el.dataset.k === key)?.focus();
  };
  const onCell = (next) => {
    if (next.r !== at.r || next.c !== at.c) typed = null;
    at = next;
    show();
  };
  const onType = ({ r, c }, text) => {
    // The words of one cell are one step back.
    if (typed !== `${r}|${c}`) before.push({ table, at: { r, c } });
    typed = `${r}|${c}`;
    table = { ...table, cells: table.cells.map((one) => (one.r === r && one.c === c ? { ...one, text } : one)) };
    buttons.undo.disabled = false;
    soon();
  };
  const back = () => {
    const last = before.pop();
    if (!last) return;
    ({ table, at } = last);
    draw();
    soon();
  };
  const onKey = (ev, { r, c }) => {
    if (ev.isComposing) return;
    const isUndo = (ev.ctrlKey || ev.metaKey) && !ev.shiftKey && String(ev.key).toLowerCase() === 'z';
    // While a cell is being typed in, Undo of the browser goes back letter by letter.
    if (isUndo && !typed) {
      ev.preventDefault();
      back();
    }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const { h } = cellAt(table, r, c);
    if (r + h < table.height) goTo({ r: r + h, c });
  };

  const buttons = {};
  for (const [key, act] of ACTS) {
    const run = () => {
      const next = act(table, cellAt(table, at.r, at.c));
      if (!next) return;
      before.push({ table, at });
      table = next;
      if (key === 'addRow') at = { r: at.r + cellAt(before.at(-1).table, at.r, at.c).h, c: at.c };
      if (key === 'addColumn') at = { r: at.r, c: at.c + cellAt(before.at(-1).table, at.r, at.c).w };
      draw();
      soon();
    };
    buttons[key] = barButton(doc, { key: `tt-${key}`, label: say(`${key}Label`), text: say(key), run });
  }
  buttons.undo = barButton(doc, { key: 'tt-undo', label: say('undoLabel'), text: say('undo'), run: back });
  bar.append(...ACTS.map(([key]) => buttons[key]), buttons.undo);
  // Pressing a button leaves the cursor in its cell.
  bar.onmousedown = (ev) => ev.preventDefault();

  const title = mk(doc, 'h2', 'tk-tt-title', say('title'));
  title.prepend?.(icon(doc, 'table'));
  head.append(
    title,
    barButton(doc, { key: 'tt-done', label: say('done'), text: say('done'), run: () => void finish() }),
  );
  dialog.append(head, holder, bar, line);
  // The screen under it has keys of its own, and they may not hear these.
  dialog.addEventListener('keydown', (ev) => ev.stopPropagation());
  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    void finish();
  });
  dialog.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (ev.target === dialog) void finish();
  });
  doc.addEventListener?.('visibilitychange', onHide);
  seen?.addEventListener('resize', fit);
  hostEl.append(dialog);
  dialog.showModal?.();
  draw();
}

/** Reads the note again after the window closed, says what was saved, and goes back to the table. */
async function afterwards(ctx, noteId, { part, isChanged, needsCheck, step, from }) {
  if (isChanged) {
    await ctx.loadStage();
    await ctx.onChecked().catch(() => {});
    showUndoToast({
      doc: ctx.doc,
      hostEl: ctx.hostEl,
      message: say(needsCheck ? 'recheck' : 'saved'),
      onUndo: undoThis(ctx, { entry: `step/${step}` }),
      durationMs: SHOWN_MS,
    });
  }
  const drawn = [...(ctx.hostEl.querySelectorAll?.('[data-table-at]') ?? [])].find((el) => {
    const words = el.closest('[data-words]');
    return (
      Number(el.dataset.tableAt) === from &&
      words?.dataset.words === part &&
      words.closest(ITEM)?.dataset.nodeId === noteId
    );
  });
  drawn?.focus?.({ preventScroll: true });
}

/**
 * Opens the table that starts at `at` in the words `part` of a note. `cell` is where the cursor goes, as "row|column".
 * A new one is taken out again when it stays empty.
 */
export async function openTextTable(ctx, { noteId, part, at, cell = '0|0', isNew = false }) {
  if (ctx.local.editing) await ctx.stopEditing();
  const { node } = await ctx.userApi()(`${ctx.coreBase()}/nodes/${encodeURIComponent(noteId)}`);
  const words = readWords(node, part);
  const found = findTable(words, at);
  if (!found) {
    await ctx.loadStage();
    return void ctx.setStatus(say('moved'));
  }
  const { from, to, table } = found;
  const [r, c] = cell.split('|').map(Number);
  const saver = createSaver(ctx, { noteId, part, node, from, was: words.slice(from, to) });
  openWindow(ctx, { table, cell: { r, c }, saver, isNew, onDone: (state) => afterwards(ctx, noteId, state) });
}

/** The words of a table that is still to be filled in. */
export const newTextTable = () => writeTable(emptyTable());

/** Opens a drawn table that was pressed. Returns whether it was one that can be changed. */
export function pressTable(ctx, { target, noteId, part }) {
  const drawn = target.closest?.('[data-table-at]');
  if (!drawn) return false;
  const cell = target.closest('[data-cell]')?.dataset.cell;
  openTextTable(ctx, { noteId, part, at: Number(drawn.dataset.tableAt), cell }).catch((err) =>
    ctx.setStatus(err.message),
  );
  return true;
}
