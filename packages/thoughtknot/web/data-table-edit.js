// Changing cells of a data table where they stand (#3542): one at a time, or several that are pasted from a spreadsheet.

import { NOT_A, readValue } from './field-values.js';
import { makeBox } from './note-fields.js';
import { isHalfDate } from './note-fields-data.js';
import { readingLine } from './note-typed.js';
import { readCells } from './note-table-edit.js';
import { isNarrowed, isOrdered, rowAt, rowsSeen, tell } from './data-table-model.js';
import { keepCell, leaveCell } from './data-table-keep.js';
import {
  change,
  draftOf,
  dropDraft,
  inBox,
  isPick,
  nameColumn,
  readCell,
  saveCell,
  signKey,
  toStore,
} from './data-table-save.js';
import { readerOf } from './data-table-kinds.js';
import { fromPick, linkBox, noteNames, stays } from './data-table-pick.js';
import { asText, withoutMark } from './table-text.js';
import { hasRef, isRef } from './row-links.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataEdit', {
  end: 'The table ends here, so nothing was changed. Press Enter to change this cell, or add a row.',
  half: '{name} was not changed, because the date was not complete.',
  notUsed: '"{typed}" {why}, so {name} was not changed.',
  pasted: { one: 'Pasted {count} cell.', other: 'Pasted {count} cells.' },
  added: { one: '{count} row was added for it.', other: '{count} rows were added for it.' },
  misfits: { one: '{count} value does not fit, and is marked.', other: '{count} values do not fit, and are marked.' },
  outside: {
    one: '{count} cell fell outside the table. Add columns first.',
    other: '{count} cells fell outside the table. Add columns first.',
  },
  below: {
    one: '{count} row was left out, because a sorted, grouped or filtered table takes no rows this way.',
    other: '{count} rows were left out, because a sorted, grouped or filtered table takes no rows this way.',
  },
  clashed: {
    one: '{count} cell was changed on another device, and stays as it is there.',
    other: '{count} cells were changed on another device, and stay as they are there.',
  },
  gone: {
    one: '{count} cell was not saved, because its row was removed meanwhile.',
    other: '{count} cells were not saved, because their rows were removed meanwhile.',
  },
  tooMuch: 'That is too much for one paste. It can be {rows} rows and 2 MB. Add a new table for more.',
  tooLong: 'A cell can hold {most} characters, and one of these has {count}.',
  notAll: 'Copied {count} of the {all} rows. The others were not on the screen. Mark fewer rows at a time.',
  cleared: { one: 'Emptied {count} cell.', other: 'Emptied {count} cells.' },
});

const MOST_ROWS = 5000;
const MOST_BYTES = 2 * 1024 * 1024 - 4096;
export const LONGEST = 10_000;

/** Starts changing a cell, with what is in it or with the first letter that was typed over it. */
export function startBox(view, i, field, letter = null) {
  const { model } = view;
  const row = rowAt(model, i);
  if (!row) return;
  if (letter !== null && model.at?.isEnd) return void view.ctx.setStatus(say('end'));
  // What was being typed in another cell is saved first, also when that cell isn't on the screen now.
  model.edit?.finish?.();
  // A letter doesn't say which choice is meant, so it only opens the list.
  const isTyped = letter !== null && !isPick(field);
  model.edit = { view: view.nth, row: row.row, col: field.id, text: isTyped ? letter : null, isTyped };
  const box = view.fill(i, field)?.querySelector('.tk-t-box');
  box?.focus();
  if (box && box.tagName !== 'SELECT' && box.type !== 'date')
    box.setSelectionRange?.(isTyped ? box.value.length : 0, box.value.length);
}

/** The box in a cell. What is typed is kept beside it, so it is still there after the table is drawn again. */
export function openBox(view, td, { i, row, field }) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const { edit } = model;
  const draft = draftOf(model, row.row, field);
  const now = row[field.id];
  const raw = draft ? draft.value : now;
  const value = inBox(field, raw);
  const { fits, empty } = readValue(field, raw);
  // A date that was typed over, or that can't be read as one, is text.
  const isText = field.kind === 'date' && (edit.isTyped || (!fits && !empty));
  // It is used once the box is there, and it can only be pressed then.
  const onPick = (next) => finish(next ?? [i, model.fields.indexOf(field)]);
  const pick = field.kind === 'link' ? linkBox(ctx, field, raw, { onPick }) : null;
  if (pick?.chosen) {
    if (edit.chosen) Object.assign(pick, { chosen: edit.chosen, picked: { isMany: true } });
    edit.pick = pick;
    pick.onChange = () => {
      Object.assign(edit, { chosen: pick.chosen, text: pick.box.value });
      // The cell can have been drawn again while a row was looked up.
      if (edit.pick !== pick) Object.assign(edit.pick, { chosen: pick.chosen, picked: pick.picked });
      isTyping();
    };
  }
  // Half a date can't be read from its box, so that box goes on where the table is drawn again.
  const half = edit.made?.isDate && isHalfDate(edit.made.box) ? edit.made : null;
  const made = pick ?? half ?? makeBox(doc, isText ? { kind: 'text' } : field, value, fits || empty);
  const { box, isDate, isLong } = made;
  const stored = half?.stored ?? box.value;
  edit.made = { box, isDate, isLong, stored };
  // What stood there when typing began, also when somebody changes it meanwhile.
  edit.was ??= { raw: draft?.isClash ? draft.now : draft ? draft.was : now };
  if (!half) box.value = edit.text ?? stored;
  box.classList.add('tk-t-box');
  box.maxLength = LONGEST;
  box.dataset.k = `box-${td.dataset.k}`;
  box.setAttribute('aria-label', field.name);
  td.classList.add('is-editing');
  td.append(box, ...(pick ? [pick.list, pick.told] : []));
  if (pick) setTimeout(() => (box.isConnected && !isDone ? pick.open() : null));
  const reading = pick || isPick(field) || field.kind === 'text' ? null : readingLine(doc, field, box);
  if (reading) td.append(reading.line);
  let isDone = false;
  const isTyping = () => {
    ctx.saving?.typed(signKey(model, row.row, field));
    // Half a date is no date yet.
    const typed = isDate && isHalfDate(box) ? null : pick ? fromPick(pick) : toStore(field, box.value);
    if (!typed) return;
    const { value: to, before, added } = typed;
    keepCell(
      ctx,
      model,
      { row: row.row, field, was: edit.was.raw ?? null, value: to, before, added },
      { isOpen: true },
    );
  };
  // With no row to go on to it stays here, and typing must not take the place of what was just saved.
  const move = (to, x) => {
    if (to >= 0 && to < model.count) return view.go(to, x);
    view.go(i, model.fields.indexOf(field));
    return model.at && (model.at.isEnd = true);
  };
  const finish = (next = null, { again = false, isEscape = false } = {}) => {
    if (isDone) return;
    isDone = true;
    box.onblur = null;
    pick?.close();
    // Those that were picked stay, and what was only typed to find one goes.
    if (isEscape && pick?.chosen) box.value = '';
    model.edit = null;
    const wait = pick?.leave?.();
    if (!wait) return void use(next, { again, isEscape });
    view.fill(i, field);
    if (next) move(...next);
    void wait.then(() => use(null, { again, isEscape }));
  };
  const use = (next, { again, isEscape }) => {
    const isHalf = isDate && isHalfDate(box);
    if (isHalf) ctx.setStatus(say('half', { name: field.name }));
    const isUntouched = isHalf || (box.value === stored && !pick?.picked);
    // What was refused before stays as it is until something else is typed, or Enter says to use it after all.
    const isKept = isUntouched && !(draft && again);
    const out = pick ? (fromPick(pick) ?? { value: raw }) : toStore(field, box.value);
    noteNames(model, out);
    view.fill(i, field);
    if (next) move(...next);
    const leave = () => void leaveCell(ctx, model, row.row, field);
    if (isKept) return leave();
    // Typing in a link is looking for a row, so Escape leaves all as it was.
    const isBack = isEscape && isRef(raw) && !pick?.picked;
    const useRow = ({ value, names }) => {
      noteNames(model, { names });
      if (value !== raw) void saveCell(ctx, model, { row: row.row, field, was: edit.was.raw ?? null, value });
    };
    if (pick && (isBack || stays(ctx, field, raw, pick, useRow))) return leave();
    // What can't be right is not worth losing what was there for. Enter, Tab and leaving still keep it, and mark it.
    if (isEscape && out.isMisfit) {
      ctx.setStatus(say('notUsed', { typed: out.value, why: NOT_A[field.kind] ?? NOT_A.text, name: field.name }));
      return leave();
    }
    if (out.unsure) ctx.setStatus(out.unsure);
    const { raw: was } = edit.was;
    if (out.value === (was ?? null) && !out.before) {
      model.drafts.delete(`${row.row}/${field.id}`);
      leave();
      return void view.fill(i, field);
    }
    void saveCell(ctx, model, {
      row: row.row,
      field,
      was: was ?? null,
      value: out.value,
      before: out.before,
      added: out.added,
    });
  };
  edit.finish = finish;
  box.oninput = () => {
    edit.text = box.value;
    isTyping();
    reading?.show();
    pick?.typed();
  };
  /** Where a key goes on to. */
  const nextOf = (ev) => {
    const x = model.fields.indexOf(field);
    if (ev.key === 'Escape') return [i, x];
    if (ev.key === 'Enter') return [i + (ev.shiftKey ? -1 : 1), x];
    const wide = view.wide();
    const at = i * wide + x + (ev.shiftKey ? -1 : 1);
    return [Math.floor(at / wide), (at + wide) % wide];
  };
  // Some browsers tell of a change at every arrow key, so a choice made with keys waits for Enter, Tab or leaving.
  let isByKey = false;
  box.onchange = () => {
    edit.text = box.value;
    if (isPick(field) && !isByKey) finish([i, model.fields.indexOf(field)]);
  };
  box.onpointerdown = () => void (isByKey = false);
  box.onblur = () => finish();
  for (const type of ['onclick', 'ondblclick', 'onmousedown']) box[type] = (ev) => ev.stopPropagation();
  box.onkeydown = (ev) => {
    ev.stopPropagation();
    isByKey = true;
    if (ev.isComposing || pick?.key(ev, nextOf(ev)) || !['Escape', 'Enter', 'Tab'].includes(ev.key)) return;
    // In a text of several lines, Shift and Enter makes another one.
    if (isLong && ev.key === 'Enter' && ev.shiftKey) return;
    ev.preventDefault();
    // Escape saves too, so typing is never lost. Only what doesn't fit the column goes, and a message says what it was.
    finish(nextOf(ev), { again: ev.key === 'Enter', isEscape: ev.key === 'Escape' });
  };
}

const rangeOf = (model, i) => {
  const [a, b] = model.range ?? [i, i];
  return [Math.min(a, b), Math.max(a, b)];
};

/** What was typed and could not be saved goes, where something else is put in its place. */
function letGo(ctx, model, cells) {
  for (const [row, field] of cells) dropDraft(ctx, model, row, field);
  tell(model);
}

/** Empties a cell, or the same column of all rows that are marked. */
export async function clearCells(view, i, field) {
  const { ctx, model } = view;
  const [from, to] = rangeOf(model, i);
  const row = rowAt(model, i);
  if (from === to) {
    if (!row) return;
    const isClash = draftOf(model, row.row, field)?.isClash;
    // What was typed goes first, and not the newer value under it, which the user may not have seen.
    if (draftOf(model, row.row, field)) dropDraft(ctx, model, row.row, field);
    view.fill(i, field);
    if (isClash || (row[field.id] ?? null) === null) return;
    return void saveCell(ctx, model, { row: row.row, field, was: row[field.id], value: null });
  }
  if (to - from >= MOST_ROWS) return void ctx.setStatus(say('tooMuch', { rows: MOST_ROWS }));
  const all = await rowsSeen(ctx, model, from, to);
  if (!all) return;
  const cells = all.map(({ row }) => [row, field]);
  const rows = all
    .filter((one) => (one[field.id] ?? null) !== null)
    .map((one) => ({ row: one.row, set: [null], was: [one[field.id]] }));
  if (rows.length === 0) return void letGo(ctx, model, cells);
  const request = { op: 'change_rows', table: model.id, columns: [nameColumn(field)], rows };
  const out = await change(ctx, model, [request], ([one]) => say('cleared', { count: one.changed }));
  if (out) letGo(ctx, model, cells);
}

const quoted = (text) => (/["\t\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
/** The words as they are, for pasting in this app. Other programs get those that look like a formula with a mark. */
const OWN = 'application/x-thoughtknot-cells';

/** Copies the cell in use, or all of the rows that are marked, as a spreadsheet takes them. */
export function copyCells({ ctx, model }, ev) {
  const { i, x } = model.at;
  const [from, to] = rangeOf(model, i);
  const fields = from === to ? [model.fields[x]] : model.fields;
  const rows = Array.from({ length: to - from + 1 }, (_, n) => rowAt(model, from + n)).filter(Boolean);
  const textIn = (row, field, mark, isOwn) => {
    const draft = draftOf(model, row.row, field);
    const raw = draft ? draft.value : row[field.id];
    // In this app a link stays a link to that very row.
    if (isOwn && hasRef(raw)) return quoted(raw);
    const { text, why } = readCell(field, raw);
    // What doesn't fit its column can be any words.
    return quoted(mark(text, Boolean(why) || ['text', 'choice', 'link'].includes(field.kind)));
  };
  const textOf = (mark, isOwn = false) =>
    rows.map((row) => fields.map((field) => textIn(row, field, mark, isOwn)).join('\t')).join('\n');
  ev.preventDefault();
  ev.stopPropagation();
  ev.clipboardData?.setData(
    'text/plain',
    textOf((text, isWords) => (isWords ? asText(text) : text)),
  );
  ev.clipboardData?.setData(
    OWN,
    textOf((text) => text, true),
  );
  // Rows that are not here can't be waited for while the browser copies.
  const wanted = to - from + 1;
  if (rows.length < wanted) ctx.setStatus(say('notAll', { count: rows.length, all: wanted }));
}

/** Sorts what was copied into cells to change and rows to add. */
function planPaste(model, copied, { rows, x, canAdd }) {
  const plan = { changes: [], more: [], cells: 0, misfits: 0, outside: 0, below: 0, unsure: '', over: [] };
  const wide = Math.max(...copied.map((line) => line.length));
  const fields = model.fields.slice(x, x + wide);
  const readers = fields.map((field, n) => readerOf(field, { texts: copied.map((line) => line[n] ?? '') }));
  const said = [...new Set(readers.map((one) => one.said))].filter(Boolean);
  for (const [y, line] of copied.entries()) {
    plan.outside += Math.max(0, line.length - fields.length);
    const read = fields.map((_, n) => (n < line.length ? readers[n].read(line[n]) : null));
    const row = rows[y];
    if (!row && !canAdd) {
      plan.below += 1;
      continue;
    }
    for (const one of read) {
      if (!one) continue;
      plan.cells += 1;
      if (one.isMisfit) plan.misfits += 1;
      plan.unsure ||= one.unsure ?? '';
    }
    if (!row) plan.more.push(read.map((one) => one?.value ?? null));
    else {
      const was = fields.map((field) => row[field.id] ?? null);
      plan.over.push(...fields.slice(0, line.length).map((field) => [row.row, field]));
      plan.changes.push({ row: row.row, set: read.map((one, n) => (one ? one.value : was[n])), was });
    }
  }
  return { ...plan, fields, unsure: [...said, plan.unsure].filter(Boolean).join(' ') };
}

/** Pastes from the cell in use to the right and down, as one step of Undo. Rows past the end are added. */
export async function pasteOver(view, ev) {
  const { ctx, model } = view;
  const own = ev.clipboardData?.getData(OWN) ?? '';
  const text = own || (ev.clipboardData?.getData('text/plain') ?? '');
  ev.preventDefault();
  ev.stopPropagation();
  if (!text) return;
  if (model.at.isEnd) return void ctx.setStatus(say('end'));
  const copied = readCells(text).map((line) => (own ? line : line.map(withoutMark)));
  const long = copied.flat().find((one) => one.length > LONGEST);
  if (long) return void ctx.setStatus(say('tooLong', { most: LONGEST, count: long.length }));
  if (copied.length > MOST_ROWS) return void ctx.setStatus(say('tooMuch', { rows: MOST_ROWS }));
  const { i, x } = model.at;
  const last = Math.min(model.count, i + copied.length) - 1;
  const rows = await rowsSeen(ctx, model, i, last);
  if (!rows) return;
  const plan = planPaste(model, copied, {
    rows,
    x,
    canAdd: !isOrdered(ctx, model) && !isNarrowed(ctx, model),
  });
  const columns = plan.fields.map(nameColumn);
  const requests = [
    ...(plan.changes.length > 0 ? [{ op: 'change_rows', table: model.id, columns, rows: plan.changes }] : []),
    ...(plan.more.length > 0 ? [{ op: 'add_rows', table: model.id, columns, rows: plan.more }] : []),
  ];
  if (requests.length === 0) return void ctx.setStatus(say('below', { count: plan.below }));
  if (new Blob([JSON.stringify(requests)]).size > MOST_BYTES)
    return void ctx.setStatus(say('tooMuch', { rows: MOST_ROWS }));
  let gone = [];
  const out = await change(ctx, model, requests, (answers) => {
    const rowsGone = new Set(answers.flatMap((one) => [...(one.removed ?? []), ...(one.missing ?? [])]));
    gone = plan.over.filter(([row]) => rowsGone.has(row));
    const clashed = answers.reduce((sum, one) => sum + (one.clashes?.filter((c) => c.result === 'ask').length ?? 0), 0);
    const words = [say('pasted', { count: plan.cells - clashed - gone.length })];
    if (plan.more.length > 0) words.push(say('added', { count: plan.more.length }));
    // Only the server knows which words are the name of a row.
    const misfits = answers.reduce((sum, one) => sum + (one.no_row ?? 0), plan.misfits);
    if (misfits > 0) words.push(say('misfits', { count: misfits }));
    if (plan.outside > 0) words.push(say('outside', { count: plan.outside }));
    if (plan.below > 0) words.push(say('below', { count: plan.below }));
    if (clashed > 0) words.push(say('clashed', { count: clashed }));
    if (gone.length > 0) words.push(say('gone', { count: gone.length }));
    return [...words, plan.unsure].filter(Boolean).join(' ');
  });
  if (!out) return;
  // Words that were typed in a row that is gone now stay above the table, as when they are saved by themselves.
  const typed = gone.map(([row, field]) => draftOf(model, row, field)).filter(Boolean);
  model.lost.push(...typed.map(({ row, field, was, value }) => ({ row, field, was, value })));
  for (const { row, field, was, value } of typed) {
    model.drafts.delete(`${row}/${field.id}`);
    keepCell(ctx, model, { row, field, was, value }, { isLost: true });
  }
  letGo(ctx, model, plan.over);
}
