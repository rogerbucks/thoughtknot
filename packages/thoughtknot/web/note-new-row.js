// The button under a table that makes a row, and typing on from the last row (#3450). A row is made by the server, so what
// is typed until its box is there waits here, and each Enter starts the next one. The table can be drawn again meanwhile.

import { whenReleased } from './note-fields-data.js';
import { NAME } from './note-rules.js';
import { barButton } from './note-screen-menus.js';
import { keyOf, saveNew, takesLetters } from './note-table-edit.js';
import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteNewRow', {
  addRow: 'Add a row',
  newRow: 'New row',
  waiting: 'Waiting to be saved.',
  noAnswer: 'It could not be saved.',
});

let count = 0;

/** Lines that could not be saved get a line of their own above the note, to try again, copy or let go. They stay in their vault. */
function keepLines(table, note, { base, col, lines, id, why }) {
  const { ctx } = table;
  const { local, saving } = ctx;
  const words = lines.filter((line) => line.trim());
  if (words.length === 0) return;
  const step = `rows-${(count += 1)}`;
  const key = `${base}/${step}`;
  const isWaiting = !why || isOffline({ message: why });
  const drop = () => saving?.saved(key);
  const again = async () => {
    if (local.newRow || ctx.coreBase() !== base) return false;
    local.unsaved.delete(key);
    drop();
    // What fails again gets a line again.
    const isDone = await makeRow(table, note, {
      col,
      lines: words,
      id: words[0] === lines[0] ? id : null,
      opens: false,
    });
    ctx.renderStage();
    return isDone;
  };
  local.unsaved.set(key, {
    id: note.id,
    step,
    title: words.join('\n'),
    why: why || say('waiting'),
    isWaiting,
    again,
    drop,
  });
  if (isWaiting) saving?.unsaved(key);
  else saving?.refused(key, why);
  if (ctx.coreBase() === base) ctx.renderStage();
}

/** Makes a row for each line. All of them are saved except the last, which opens in a box when the user is still there. */
async function makeRows(table, note, row, { base, col, id, opens }) {
  const { ctx, firstCopy } = table;
  const { doc, local } = ctx;
  const isHere = () => ctx.coreBase() === base;
  // The user can have gone on in another cell, and that one keeps its box.
  const cellWithFocus = () => doc.activeElement?.closest?.('.tk-t-cell')?.dataset.k;
  // A press on the button does not take the focus in every browser.
  const cellBefore = cellWithFocus();
  const isStillHere = () => !local.cellEdit && [undefined, cellBefore].includes(cellWithFocus());
  let made = id;
  let last = null;
  let why = '';
  const after = (one) => {
    [made, last] = [one, one];
    if (!opens || row.lines.length > 1 || !isHere() || !isStillHere()) return;
    const [text] = row.lines;
    const key = keyOf({ node: { id: one }, col, copy: firstCopy });
    row.edit = { key, text, isNew: true, isTyped: text !== '', made: one, col };
    Object.assign(local, { cellEdit: row.edit, wantCell: key });
    ctx.renderStage();
  };
  const make = async () => {
    try {
      await ctx.addThing('create_element', { kind: 'note', into: note.id }, after);
    } catch (err) {
      why = err.message;
      throw err;
    }
  };
  do {
    if (!made && isHere()) await ctx.screen.run(make);
    if (row.edit) return true;
    // A press that is going on ends first, and it can be the one that goes to the other vault.
    if (made && !why) await whenReleased(ctx);
    if (!made || why || !isHere()) {
      keepLines(table, note, { base, col, lines: row.lines, id: made, why: isHere() ? why || say('noAnswer') : '' });
      return false;
    }
    await saveNew(ctx, { node: { id: made }, col }, row.lines.shift());
    made = null;
  } while (row.lines.some((line) => line.trim()));
  // The last one was chosen when it was made, and the user has left it too.
  if (last && local.selectedNodeId === last) ctx.selectItem?.(null);
  return true;
}

/** Makes a row in its name, or in the column that the user was filling. `id` is a row that is made already. */
async function makeRow(table, note, { col = NAME, lines = [''], id = null, opens = true } = {}) {
  const { ctx } = table;
  const { local } = ctx;
  if (local.newRow) return false;
  const row = { lines: [...lines], edit: null };
  local.newRow = row;
  const making = makeRows(table, note, row, { base: ctx.coreBase(), col, id, opens });
  local.makingRows = making;
  try {
    return await making;
  } finally {
    if (local.newRow === row) local.newRow = null;
  }
}

/** One more key for a row that is being made, or whose box is not there yet. */
function typeAhead(table, note, edit, key) {
  const { ctx } = table;
  const { local } = ctx;
  const { newRow } = local;
  const now = edit ? edit.text : (newRow.lines.at(-1) ?? '');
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
export function newRowButton(table, note) {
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
