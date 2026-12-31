// The button under a table that makes a row, and typing on from the last row (#3450). A row is made by the server, so what
// is typed until its box is there waits here, and each Enter starts the next one. What can't be saved goes on waiting in
// the same place: it is kept as any other typing (#3497), typing goes on in it, and it is saved later.

import { draftKey, noteOf, whenReleased } from './note-fields-data.js';
import { NAME } from './note-rules.js';
import { barButton, mk } from './note-screen-menus.js';
import { keyOf, saveNew, takesLetters } from './note-table-edit.js';
import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteNewRow', {
  addRow: 'Add a row',
  newRow: 'New row',
  waiting: 'Waiting to be saved.',
  noAnswer: 'It could not be saved.',
  gone: 'The table is no longer here. Copy the words if you still need them.',
});

/** Typing that goes on is not interrupted by the row that it is for. */
const PAUSE_MS = 300;
const pause = (ms) => new Promise((go) => setTimeout(go, ms));

/*
 * The rows of one note that are not saved yet: `lines`, one for each row, and the last one is the one that is typed in.
 * Each has its `text`, its column, and the `id` that its row has or will have, so that trying again never makes two.
 */
const nameOf = ({ noteId }) => `rows/${noteId}`;
const keyIn = (base, noteId) => `${base}/rows-${noteId}`;
const zoneOf = ({ base }) => base.split('/').at(-1);
const isBlank = ({ text }) => !text.trim();
const filled = (row) => row.lines.filter((line) => !isBlank(line));
const lineIn = (col, more = {}) => ({ text: '', col: col.id, id: null, isMade: false, ...more });
const newId = () =>
  `node-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (one) => one.toString(16).padStart(2, '0')).join('')}`;

/** Those of this note, on their way or waiting. */
function rowsOf(ctx, noteId) {
  const { local } = ctx;
  return local.newRows?.get(noteId) ?? local.unsaved.get(keyIn(ctx.coreBase(), noteId))?.row ?? null;
}

/** Its column can be deleted by now. Then the words go in the name, so they are not lost and hold up no other row. */
const colOf = ({ local }, id) => local.fields.find((field) => field.id === id) ?? NAME;

/** Closing the page asks first while anything waits here. */
function watchClosing(ctx) {
  const { local } = ctx;
  const isBusy = () =>
    [...(local.newRows?.values() ?? []), ...[...local.unsaved.values()].map((one) => one.row)].some(
      (row) => row && filled(row).length > 0,
    );
  local.asksForRows ??= (ev) => isBusy() && ev.preventDefault();
  globalThis.window?.[isBusy() ? 'addEventListener' : 'removeEventListener']?.('beforeunload', local.asksForRows);
}

/** Keeps the words on this device, from the first letter on. */
function keep(ctx, row) {
  const lines = filled(row);
  if (lines.length > 0) void ctx.keep(zoneOf(row), nameOf(row), { kind: 'rows', note: row.noteId, lines });
  else void ctx.unkeep(zoneOf(row), nameOf(row));
  watchClosing(ctx);
}

/** Nothing of it waits any more: it is saved, in a box of its own, or the user doesn't want it. */
function letGo(ctx, row) {
  const { local, saving } = ctx;
  row.lines = [];
  const key = keyIn(row.base, row.noteId);
  const hadLine = local.unsaved.get(key)?.row === row && local.unsaved.delete(key);
  // Others can have been typed for this note after a visit to the other vault.
  const other = local.unsaved.get(key)?.row;
  if (!other) saving?.saved(nameOf(row));
  keep(ctx, other ?? row);
  if (hadLine && ctx.coreBase() === row.base) ctx.renderStage();
}

/** What could not be saved gets a line above the note, to try again, copy or let go. It stays in its vault. */
function hold(ctx, row, { why = '', isWaiting = !why || isOffline({ message: why }) } = {}) {
  const { local, saving } = ctx;
  row.lines = [...filled(row), ...(row.lines.length > 0 && isBlank(row.lines.at(-1)) ? [row.lines.at(-1)] : [])];
  if (filled(row).length === 0) return letGo(ctx, row);
  const other = local.unsaved.get(keyIn(row.base, row.noteId))?.row;
  if (other && other !== row) row.lines = [...filled(row), ...other.lines];
  local.unsaved.set(keyIn(row.base, row.noteId), {
    id: row.noteId,
    step: `rows-${row.noteId}`,
    row,
    get title() {
      return filled(row)
        .map((line) => line.text)
        .join('\n');
    },
    why: why || say('waiting'),
    isWaiting,
    again: () => tryAgain(ctx, row),
    drop: () => letGo(ctx, row),
  });
  if (isWaiting) saving?.unsaved(nameOf(row));
  else saving?.refused(nameOf(row), why);
  keep(ctx, row);
  if (ctx.coreBase() === row.base) ctx.renderStage();
}

/** What was typed before the app closed. It is saved once the note screen catches up. */
export function restoreRows(ctx, base, { note, lines }) {
  const now = rowsOf(ctx, note);
  if (now) return void now.lines.unshift(...lines);
  hold(ctx, { base, noteId: note, lines, edit: null, isLeft: true });
}

async function tryAgain(ctx, row) {
  if (row.isGoing || ctx.coreBase() !== row.base) return false;
  // The table can be in the Bin by now, and a row can have arrived when only the answer got lost.
  try {
    await ctx.loadStage();
  } catch (err) {
    hold(ctx, row, { why: err.message });
    return false;
  }
  return send(ctx, row, { isAgain: true });
}

/** Saves a line in its row. From here on it is kept as what is typed in that cell. */
async function saveLine(ctx, row, line) {
  const node = noteOf(ctx, line.id) ?? { id: line.id };
  const col = colOf(ctx, line.col);
  const own = col === NAME ? null : draftKey(ctx, node, col);
  if (own) ctx.cellIsTyped(own, { text: line.text, from: '' });
  else ctx.titleIsTyped(line.id, node.title ?? '', line.text.trim());
  keep(ctx, row);
  await saveNew(ctx, { node, col }, line.text);
  if (own) ctx.cellIsLeft(own);
}

/**
 * Makes a row for each line. All of them are saved except the last, which opens in a box when the user is still there.
 * `isPressed` is a press on the button, and `isAgain` a later try, which leaves alone whatever the user does meanwhile.
 */
async function makeRows(ctx, row, { firstCopy = 0, isPressed = false, isAgain = false }) {
  const { doc, local } = ctx;
  const isHere = () => ctx.coreBase() === row.base;
  const isOnButton = () => Boolean(row.button) && doc.activeElement?.dataset?.k === row.button;
  const cellWithFocus = () => doc.activeElement?.closest?.('.tk-t-cell')?.dataset.k;
  // A press on the button does not take the focus in every browser.
  const cellBefore = cellWithFocus();
  // The user can have gone on in another cell, and that one keeps its box.
  const isStillHere = () =>
    !local.cellEdit && (isAgain ? isOnButton() : [undefined, cellBefore].includes(cellWithFocus()));
  let last = null;
  let failed = null;
  const make = async (line) => {
    try {
      if (!noteOf(ctx, row.noteId)) throw new Error(say('gone'));
      line.id ??= newId();
      keep(ctx, row);
      const isQuiet = isAgain && !isOnButton();
      await ctx.addThing('create_element', { kind: 'note', into: row.noteId, id: line.id, isQuiet }, (id) => {
        Object.assign(line, { id, isMade: true });
        last = id;
        if (row.lines.length !== 1 || !isHere() || !isStillHere()) return;
        const key = keyOf({ node: { id }, col: colOf(ctx, line.col), copy: firstCopy });
        row.edit = { key, text: line.text, isNew: true, isTyped: line.text !== '', made: id, line };
        Object.assign(local, { cellEdit: row.edit, wantCell: key });
        ctx.renderStage();
      });
    } catch (err) {
      failed = err;
      throw err;
    }
  };
  do {
    const [line] = row.lines;
    while (!isPressed && !isAgain && row.lines.length === 1 && Date.now() - row.typedAt < PAUSE_MS)
      await pause(PAUSE_MS - (Date.now() - row.typedAt));
    // Everything that was typed is taken off again.
    if (!isPressed && filled(row).length === 0) break;
    // It was made, and is in the Bin by now. What was typed for it still gets a row.
    if (isAgain && line.isMade && !noteOf(ctx, line.id)) Object.assign(line, { id: null, isMade: false });
    if (!line.isMade && isHere()) await ctx.screen.run(() => make(line), { stays: true });
    if (row.edit) break;
    // A press that is going on ends first, and it can be the one that goes to the other vault.
    if (line.isMade && !failed) await whenReleased(ctx);
    if (!line.isMade || failed || !isHere()) {
      const why = isHere() ? failed?.message || say('noAnswer') : '';
      // After signing in again it is saved without asking.
      hold(ctx, row, { why, ...(failed?.code === 'auth' ? { isWaiting: true } : {}) });
      return false;
    }
    // It can be let go of meanwhile.
    if (!row.lines.includes(line)) break;
    row.lines = row.lines.filter((one) => one !== line);
    if (!isBlank(line)) await saveLine(ctx, row, line);
  } while (filled(row).length > 0);
  letGo(ctx, row);
  // The last one was chosen when it was made, and the user has left it too.
  if (last && !row.edit && local.selectedNodeId === last) ctx.selectItem?.(null);
  return true;
}

async function send(ctx, row, how) {
  const { local } = ctx;
  if (row.isGoing) return false;
  Object.assign(row, { isGoing: true, edit: null });
  local.newRows ??= new Map();
  const { newRows } = local;
  newRows.set(row.noteId, row);
  watchClosing(ctx);
  if (filled(row).length > 0 && !local.unsaved.has(keyIn(row.base, row.noteId))) ctx.saving?.typed(nameOf(row));
  const making = makeRows(ctx, row, how);
  // Going to the other vault waits for all of them.
  local.makingRows = Promise.allSettled([local.makingRows, making]);
  try {
    return await making;
  } finally {
    row.isGoing = false;
    if (newRows.get(row.noteId) === row) newRows.delete(row.noteId);
    watchClosing(ctx);
  }
}

/** The next line, in its name or in the column that the user was filling. */
function nextLine(row, col) {
  const now = row.lines.at(-1);
  if (!now || !isBlank(now)) row.lines.push(lineIn(col));
  return row.lines.at(-1);
}

/** Starts a row, or goes on with those that wait. */
function startRow(table, note, { col = NAME, line = null, isPressed = false } = {}) {
  const { ctx, firstCopy } = table;
  const row = rowsOf(ctx, note.id) ?? { base: ctx.coreBase(), noteId: note.id, lines: [], edit: null };
  row.button = table.newRowKey;
  if (line) row.lines.push(line, lineIn(col));
  else nextLine(row, col);
  return send(ctx, row, { firstCopy, isPressed });
}

/** One more key for a row that is not saved yet, or whose box is not there yet. */
function typeAhead(table, note, { row, edit, col }, key) {
  const { ctx } = table;
  const { local } = ctx;
  const now = edit ? edit.text : (row.lines.at(-1)?.text ?? '');
  if (key === 'Enter') {
    if (now.trim() === '') {
      // Nothing to save, so the row that is on its way still gets its box. Those that wait are tried again.
      if (row && !row.isGoing) void startRow(table, note, { col, isPressed: true });
      return;
    }
    if (!edit) nextLine(row, col);
    else {
      // Its box would come too late, because the user is in the next row already.
      Object.assign(local, { cellEdit: null, wantCell: null });
      const line = lineIn(edit.line ? { id: edit.line.col } : NAME, { text: now, id: edit.made, isMade: true });
      if (row?.isGoing)
        Object.assign(row, { edit: null, lines: [Object.assign(row.lines[0] ?? line, line), lineIn(col)] });
      else void startRow(table, note, { col, line });
      ctx.renderStage();
    }
    return;
  }
  const change = (text) => (key === 'Backspace' ? text.slice(0, -1) : key === 'Delete' ? text : text + key);
  if (edit) return void Object.assign(edit, { text: change(now), isTyped: change(now) !== '' });
  // The user was somewhere else since the last letter.
  const line = row.isLeft || row.lines.length === 0 ? nextLine(row, col) : row.lines.at(-1);
  Object.assign(row, { isLeft: false, typedAt: Date.now(), button: table.newRowKey });
  line.text = change(line.text);
  keep(ctx, row);
}

/** Keys on the button for a new row. After Enter in the last row, typing goes on in a row that is made for it. */
function onNewRowKey(table, note, ev) {
  const { ctx } = table;
  const { local } = ctx;
  if (ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const row = rowsOf(ctx, note.id);
  // On a slow computer the row can be there for a moment before its box is.
  const edit = row?.edit ?? (local.cellEdit?.isNew ? local.cellEdit : null);
  const isWaiting = Boolean(row || edit);
  const isPress = ['Enter', ' '].includes(ev.key);
  if (isPress && !isWaiting && !ev.repeat) return;
  // Backspace and Delete are about what is typed here. Further on they would delete an item that is chosen.
  if (ev.key.length !== 1 && !['Enter', 'Backspace', 'Delete'].includes(ev.key)) return;
  ev.preventDefault();
  ev.stopPropagation();
  // The Enter that led here can still be held down.
  if (ev.key === 'Enter' && ev.repeat) return;
  const chosen = table.cols.find((one) => one.id === local.newRowCol);
  const col = chosen && takesLetters(chosen) ? chosen : NAME;
  if (isWaiting) typeAhead(table, note, { row, edit, col }, ev.key);
  else if (!isPress && ev.key.length === 1) {
    const made = { base: ctx.coreBase(), noteId: note.id, lines: [lineIn(col, { text: ev.key })], edit: null };
    Object.assign(made, { typedAt: Date.now(), button: table.newRowKey });
    keep(ctx, made);
    void send(ctx, made, { firstCopy: table.firstCopy });
  }
  table.showTyped();
}

/** The button under the table, and beside it what is typed for a row that is not there yet. */
export function newRowButton(table, note) {
  const { ctx, firstCopy } = table;
  const { doc, local } = ctx;
  const isOpen = note.id === local.activeContainerId;
  table.newRowKey = isOpen ? 'new-row' : `new-row-${note.id}|${firstCopy}`;
  const button = barButton(doc, {
    key: table.newRowKey,
    label: say('addRow'),
    text: say('newRow'),
    iconName: 'add',
    cls: 'tk-t-new-row',
    run: () => startRow(table, note, { isPressed: true }),
  });
  const typed = mk(doc, 'span', 'tk-t-typed');
  table.showTyped = () => {
    const row = rowsOf(ctx, note.id);
    typed.textContent =
      row && !row.edit
        ? filled(row)
            .map((line) => line.text)
            .join(' · ')
        : '';
  };
  table.showTyped();
  button.onkeydown = (ev) => onNewRowKey(table, note, ev);
  // Being drawn again is not leaving, and neither is going to another window.
  button.onblur = () =>
    setTimeout(() => {
      const row = rowsOf(ctx, note.id);
      if (row && button.isConnected && doc.activeElement !== button) row.isLeft = true;
    }, 0);
  table.toNewRow = (col) => {
    local.newRowCol = col?.id ?? null;
    button.focus();
    button.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  return [button, typed];
}
