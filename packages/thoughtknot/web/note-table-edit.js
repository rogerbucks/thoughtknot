// Changing the cells of a table (#3346): one in place, or several that are pasted from a spreadsheet.

import { canHaveFields, formulaOf, readValue, takesFormula } from './field-values.js';
import { fieldForItem } from './money-groups.js';
import { openScore } from './note-score-panel.js';
import { SCORE, canKeep } from './record-facts.js';
import { makeBox } from './note-fields.js';
import { formulaButton, openFieldFormula } from './note-formula-jobs.js';
import {
  draftKey,
  hasFormula,
  isHalfDate,
  noteOf,
  rawOf,
  readTyped,
  saveField,
  startTyping,
  stopAsking,
  textOf,
  whenReleased,
} from './note-fields-data.js';
import { CHECKED } from './note-rules.js';
import { howRead, readLocal, readingLine } from './note-typed.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTableEdit', {
  halfDate: '{name} was not changed, because the date was not complete.',
  noFields: "This item can't have fields.",
  noFact: 'This kind of record has no {name}.',
  workedOut: '{name} is worked out by a formula.',
  keepsName: 'An item keeps its name. Type a new one over it.',
  otherOrder: '“{date}” is not in your date order, so dates such as “{left}” were left out.',
  pasted: { one: 'Pasted {count} cell.', other: 'Pasted {count} cells.' },
  refused: {
    one: "{count} cell left as before, because the value doesn't fit there.",
    other: "{count} cells left as before, because the value doesn't fit there.",
  },
  repeated: {
    one: '{count} cell skipped, because the item is in the table twice.',
    other: '{count} cells skipped, because the item is in the table twice.',
  },
  outside: {
    one: '{count} cell fell outside the table. Add rows or fields first.',
    other: '{count} cells fell outside the table. Add rows or fields first.',
  },
  somePasted: 'Only some of that was pasted. Undo takes it back.',
  nothingPasted: 'Nothing was pasted.',
});

const SHOWN_MS = 10_000;

/** An item can stand in two groups, and then `copy` tells its rows apart. */
export const keyOf = ({ node, col, copy = 0 }) => `cell-${node.id}|${col.id}${copy > 0 ? `|${copy}` : ''}`;
const isName = (col) => col.id === 'name';
const canChange = ({ node, col }) =>
  !col.isFixed && !formulaOf(col) && (isName(col) || (canHaveFields(node) && canKeep(node, col)));

/** Which visit has the words that are kept for a value. An earlier one, also in another row of the item, can still be saving. */
const visits = new WeakMap();
const visitsOf = (local) => visits.get(local) ?? visits.set(local, new Map()).get(local);

/** Event bindings for an active table cell editor box. */
function bindCellBox({ box, edit, isPick, isLong, table, cell, reading, keep, finish }) {
  const { col } = cell;
  box.oninput = () => {
    edit.text = box.value;
    keep();
    reading?.show();
  };
  // Some browsers tell of a change at every arrow key, so a choice made with keys waits for Enter, Tab or leaving.
  let isByKey = false;
  box.onchange = () => {
    edit.text = box.value;
    if (isPick && !isByKey) finish(cell);
  };
  box.onpointerdown = () => void (isByKey = false);
  box.onblur = () => finish();
  for (const type of ['onclick', 'ondblclick']) box[type] = (ev) => ev.stopPropagation();
  box.onkeydown = (ev) => {
    ev.stopPropagation();
    isByKey = true;
    if (ev.isComposing || !['Escape', 'Enter', 'Tab'].includes(ev.key)) return;
    // In a text of several lines, Shift and Enter makes another one.
    if (isLong && ev.key === 'Enter' && ev.shiftKey) return;
    ev.preventDefault();
    // Escape saves too, so typing is never lost.
    if (ev.key === 'Escape') return void finish(cell);
    const step = ev.shiftKey ? -1 : 1;
    const isEnter = ev.key === 'Enter';
    const next = isEnter ? table.next(cell, 0, step) : table.next(cell, step, 0, { wraps: true });
    // Staying on a cell that is filled now would let the next word replace it.
    finish(next ?? (() => (ev.shiftKey ? table.goBefore(col) : table.goAfter(isEnter ? col : null))), {
      again: isEnter,
    });
  };
}

/** The box in a cell. What is typed is kept beside it, so it is still there after the note is drawn again. */
export function openCell(table, cell) {
  const { ctx } = table;
  const { doc, local } = ctx;
  const { td, node, col } = cell;
  const edit = local.cellEdit;
  const value = isName(col) ? node.title || '' : textOf(ctx, node, col);
  const draft = isName(col) ? null : local.fieldDrafts.get(draftKey(ctx, node, col));
  const ownCol = isName(col) ? col : fieldForItem(col, node);
  const fits = isName(col) || readValue(ownCol, rawOf(node, col)).fits;
  // A formula is text. So is a date that was typed over, or that can't be read as one.
  const isWorked = !isName(col) && (hasFormula(node, col) || (takesFormula(col) && edit.text?.startsWith('=')));
  const isText = isName(col) || isWorked || (col.kind === 'date' && (edit.isTyped || draft?.why));
  const { box, isPick, isDate, isLong } = makeBox(doc, isText ? { kind: 'text' } : col, value, fits);
  // What the box makes of the value, so that only what is typed counts as a change.
  const stored = box.value;
  box.value = edit.text ?? draft?.text ?? stored;
  // Until something is typed, the box follows what is stored. From then on, it is known what stood there.
  if (edit.text === null || !edit.from) {
    edit.from = { text: value, box: stored };
    if (!isName(col)) startTyping(ctx, draftKey(ctx, node, col));
  }
  const shown = box.value;
  box.classList.add('tk-t-box');
  box.setAttribute('aria-label', `${col.name}, ${node.title || untitled()}`);
  box.dataset.k = `box-${keyOf(cell)}`;
  td.classList.add('is-editing');
  td.append(box);
  const reading = isName(col) || isPick ? null : readingLine(doc, ownCol, box);
  const own = isName(col) ? null : draftKey(ctx, node, col);
  // For what was typed before the app closed, it counts what stood there at that time.
  const from = (draft?.isUnfinished ? draft.from : null) ?? edit.from.text;
  /** Kept from the first letter on, in case the app closes before the cell is left. */
  const keep = (text = box.value) => {
    edit.isKept = true;
    visitsOf(local).set(own ?? node.id, edit);
    if (own) ctx.cellIsTyped(own, { text, from, isHalf: isHalfDate(box) });
    else if (!text.trim()) ctx.titleIsLeft(node.id);
    else ctx.titleIsTyped(node.id, from, text.trim());
  };
  const letGo = () => {
    // The user may have typed in the same cell again by the time that it is saved.
    if (!edit.isKept || visitsOf(local).get(own ?? node.id) !== edit) return;
    if (own) ctx.cellIsLeft(own);
    else ctx.titleIsLeft(node.id);
  };
  if (edit.text && !edit.isKept) keep();
  let isDone = false;
  /** `next` is a cell, or what takes the focus where there is no cell to go to. */
  const finish = (next = null, { again = false } = {}) => {
    if (isDone) return;
    isDone = true;
    box.onblur = null;
    local.cellEdit = null;
    // A date that is only half typed says nothing, and must not clear the one that is stored.
    const isHalf = isDate && box.validity?.badInput;
    if (isHalf) ctx.setStatus(say('halfDate', { name: col.name }));
    const typed = isHalf ? stored : box.value;
    const isUntouched = edit.text === null && typed === shown;
    // What was refused before stays as it is until something else is typed, or Enter says to use it after all.
    const isSame = !isHalf && draft?.text === typed && !(again && draft.isClash);
    if (!isSame && !isName(col)) local.fieldDrafts.delete(draftKey(ctx, node, col));
    table.fill(cell);
    if (typeof next === 'function') next();
    else if (next) table.choose(next);
    const isBack = typed === edit.from.box;
    if (isSame || (isUntouched && !draft) || isBack) return letGo();
    if (!own && [stored, ''].includes(typed.trim())) letGo();
    else if (edit.isKept) keep(typed);
    // A name says by itself how it went.
    void save(ctx, cell, typed, stored, from).finally(() => own && letGo());
  };
  if (!isName(col) && takesFormula(col)) {
    const leave = () => {
      isDone = true;
      box.onblur = null;
      local.cellEdit = null;
      table.fill(cell);
      table.choose(cell);
      letGo();
      return box.value === stored ? null : box.value;
    };
    td.append(formulaButton(ctx, { node, field: col, leave, anchor: td }));
  }
  // After the button, so that the button stays beside the box.
  if (reading) td.append(reading.line);
  bindCellBox({ box, edit, isPick, isLong, table, cell, reading, keep, finish });
  return box;
}

/** Whether the first letter of a word can go into a new cell of this column. */
export const takesLetters = (col) => !col.isFixed && !formulaOf(col) && !['choice', 'yesno'].includes(col.kind);

/** Starts changing a cell, with what is in it or with the first letter that was typed over it. */
export function startCell(table, cell, letter = null) {
  const { ctx } = table;
  const { local } = ctx;
  // A letter doesn't say yes or no, so only a press, Enter or Space changes the tick.
  if (cell.col === CHECKED) return void (letter === null && ctx.toggleRow(cell.node));
  if (cell.col.id === SCORE) return void openScore(ctx, cell.node.id, cell.td);
  if (formulaOf(cell.col)) {
    // Every row has the same formula, so it is changed for all of them.
    return void openFieldFormula(ctx, { nodes: [cell.node], fieldId: cell.col.id, button: cell.td });
  }
  if (!canChange(cell))
    return void ctx.setStatus(canKeep(cell.node, cell.col) ? say('noFields') : say('noFact', { name: cell.col.name }));
  const isPick = ['choice', 'yesno'].includes(cell.col.kind);
  // A letter doesn't say which choice is meant, so it only opens the list.
  const isTyped = letter !== null && (!isPick || (letter === '=' && takesFormula(cell.col)));
  local.cellEdit = { key: keyOf(cell), text: isTyped ? letter : null, isTyped };
  table.fill(cell);
  const box = cell.td.querySelector('.tk-t-box');
  box.focus();
  if (box.tagName !== 'SELECT' && box.type !== 'date')
    box.setSelectionRange?.(isTyped ? box.value.length : 0, box.value.length);
}

async function save(ctx, { node, col }, typed, stored, from = null) {
  // The row stays in sight while the user goes on in it, also when a filter would hide it now.
  ctx.local.changedRow = node.id;
  if (!isName(col)) {
    if (typed !== stored) await saveField(ctx, node.id, col, typed, from);
    return;
  }
  const title = typed.trim();
  if (!title || title === stored) return;
  await whenReleased(ctx);
  await ctx.saveTitle(node.id, title, from);
}

/** Saves what was typed for a row that has just been made and has no box. */
export const saveNew = (ctx, cell, typed) => save(ctx, cell, typed, '');

export function clearCell(table, cell) {
  const { ctx } = table;
  if (cell.col.isFixed || !canHaveFields(cell.node) || !canKeep(cell.node, cell.col)) return;
  if (formulaOf(cell.col)) return void ctx.setStatus(say('workedOut', { name: cell.col.name }));
  if (isName(cell.col)) return void ctx.setStatus(say('keepsName'));
  const key = draftKey(ctx, cell.node, cell.col);
  const draft = ctx.local.fieldDrafts.get(key);
  ctx.local.fieldDrafts.delete(key);
  if (draft) table.fill(cell);
  // What was typed goes first, and not the newer value under it, which the user may not have seen.
  stopAsking(ctx, key);
  if (draft?.isClash) return;
  void save(ctx, cell, '', textOf(ctx, cell.node, cell.col));
}

/** The rows and cells of copied text. A cell in quotes can hold a new line, a tab, or two quotes for one. */
export function readCells(text) {
  const rows = [[]];
  const pattern = /(?:"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*))(\t|\n|$)/gy;
  const all = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  while (pattern.lastIndex <= all.length) {
    const [, quoted, plain, end] = pattern.exec(all);
    rows.at(-1).push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (!end) break;
    if (end === '\n') rows.push([]);
  }
  return rows;
}

/** What a pasted value means. A choice goes by the name it has now, and not by one it had before. */
function readPasted(col, text) {
  const name = text.trim().toLowerCase();
  return (col.kind === 'choice' && col.choices.find((c) => c.name.toLowerCase() === name)?.id) || text;
}

/** The first date in a copied column that can only be the other way round, such as 5/13/2027 where the day comes first. */
const otherWay = (table, start, copied, x) =>
  copied
    .map((line) => line[x] ?? '')
    .find((text, y) => {
      const col = table.next(start, x, y)?.col;
      return col?.kind === 'date' && readLocal(col, text).isOtherWay;
    });

/** Sorts what was copied into what to save, and how many cells can't take their value. */
function planPaste(table, start, copied) {
  const plan = { titles: [], values: new Map(), count: 0, refused: 0, repeated: 0, outside: 0, unsure: '' };
  const done = new Set();
  const others = Array.from({ length: Math.max(...copied.map((line) => line.length)) }, (_, x) =>
    otherWay(table, start, copied, x),
  );
  for (const [y, line] of copied.entries()) {
    for (const [x, text] of line.entries()) {
      const cell = table.next(start, x, y);
      const one = cell && keyOf({ ...cell, copy: 0 });
      if (!cell) plan.outside += 1;
      else if (!canChange(cell)) plan.refused += 1;
      // An item in two groups has two rows, and the first one that is pasted over counts.
      else if (done.has(one)) plan.repeated += 1;
      else if (isName(cell.col)) {
        done.add(one);
        if (!text.trim()) plan.refused += 1;
        else plan.titles.push([cell.node.id, text.trim()]);
      } else {
        done.add(one);
        const ownCol = fieldForItem(cell.col, cell.node);
        const value = readPasted(ownCol, text);
        const read = readTyped(table.ctx, cell.col, value, cell.node);
        const local = readLocal(ownCol, value);
        if (read.why) plan.refused += 1;
        else if (others[x] && local.isUnsure && !local.isOtherWay) {
          plan.refused += 1;
          plan.mixed ||= say('otherOrder', { date: others[x].trim(), left: value.trim() });
        } else {
          const set = plan.values.get(cell.node.id) ?? {};
          set[cell.col.id] = read.value;
          plan.values.set(cell.node.id, set);
          plan.count += 1;
          plan.unsure ||= howRead(ownCol, value);
        }
      }
    }
  }
  plan.unsure = plan.mixed || plan.unsure;
  plan.count += plan.titles.length;
  return plan;
}

/** What was pasted, or that nothing was, and why the rest was not. */
function pasteMessage({ count, refused, repeated, outside, unsure }) {
  const words = [count > 0 ? say('pasted', { count }) : say('nothingPasted')];
  if (refused > 0) words.push(say('refused', { count: refused }));
  if (repeated > 0) words.push(say('repeated', { count: repeated }));
  if (outside > 0) words.push(say('outside', { count: outside }));
  if (unsure) words.push(unsure);
  return words.join(' ');
}

/** Pastes from the chosen cell to the right and down, as one step of Undo. */
export function pasteCells(table, start, ev) {
  const { ctx } = table;
  const { doc, hostEl, local } = ctx;
  const text = ev.clipboardData?.getData('text/plain') ?? '';
  ev.preventDefault();
  ev.stopPropagation();
  if (!text) return;
  const plan = planPaste(table, start, readCells(text));
  if (plan.count === 0) return void ctx.setStatus(pasteMessage(plan));
  let isPart = false;
  return ctx
    .asStep(async () => {
      // The values go first. They are saved all or none, so a refusal leaves the names alone too.
      const changes = [...plan.values].map(([id, set]) => ({ node_id: id, expected_rev: noteOf(ctx, id).rev, set }));
      const out =
        changes.length > 0
          ? await ctx.api(`${ctx.coreBase()}/fields/values`, { method: 'POST', body: { changes } })
          : { nodes: [] };
      isPart = true;
      const revs = new Map(out.nodes.map((node) => [node.id, node.rev]));
      for (const [id, title] of plan.titles) {
        const url = `${ctx.coreBase()}/nodes/${encodeURIComponent(id)}`;
        const body = { expected_rev: revs.get(id) ?? noteOf(ctx, id).rev, patch: { title } };
        await ctx.api(url, { method: 'PATCH', body });
      }
      for (const [id, set] of plan.values) {
        for (const field of Object.keys(set)) local.fieldDrafts.delete(draftKey(ctx, { id }, { id: field }));
      }
      await ctx.loadStage();
      showUndoToast({ doc, hostEl, message: pasteMessage(plan), onUndo: undoThis(ctx), durationMs: SHOWN_MS });
    })
    .catch(async (err) => {
      await ctx.loadStage();
      const what = isPart ? say('somePasted') : say('nothingPasted');
      ctx.setStatus(`${what} ${err.message}`);
    });
}
