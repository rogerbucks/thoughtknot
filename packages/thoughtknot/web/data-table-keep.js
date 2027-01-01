// What is typed in the cells of a data table and isn't saved yet is kept in the browser too (#3542), as with any other typing
// (`note-screen-keep.js`), so it is still there after the page was closed. It is kept until the server has it.

import { modelOf } from './data-table-model.js';
import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataKeep', {
  waiting: 'Waiting to be saved.',
  open: 'You were still typing "{words}" in {field}. Press Enter in its cell to use it.',
  noTable: 'The table "{title}" is no longer here. Copy the words if you still need them.',
});

const zoneOf = (model) => model.base.split('/').at(-1);
const signOf = (model, row, col) => `${model.base}/${model.id}/${row}/${col}`;
const nameOf = (model, { row, field }) => `cell/${signOf(model, row, field.id)}`;

/** Keeps a cell. `how` says what it is: still `isOpen`, in a row that is gone (`isLost`), or else on its way or refused. */
export function keepCell(ctx, model, cell, how = {}) {
  const { links: _shown, ...field } = cell.field;
  const data = { ...cell, field, ...how };
  void ctx.keep?.(zoneOf(model), nameOf(model, cell), {
    kind: 'cell',
    table: model.id,
    title: model.title,
    cell: data,
  });
}

/** It is saved, or the user let it go. What is typed or sent for the same cell since then is another one, and stays. */
export function unkeepCell(ctx, model, cell) {
  const { row, field } = cell;
  const isOpen = model.edit?.row === row && model.edit.col === field.id && model.edit.text !== null;
  const key = `${row}/${field.id}`;
  if (!isOpen && !model.pending.has(key) && !model.drafts.has(key))
    void ctx.unkeep?.(zoneOf(model), nameOf(model, cell));
}

/** A box was left with nothing new in it. What was refused before is still to be settled, and stays kept. */
export function leaveCell(ctx, model, row, field) {
  const key = `${row}/${field.id}`;
  if (model.pending.has(key)) return undefined;
  const draft = model.drafts.get(key);
  if (draft) return keepCell(ctx, model, draft);
  ctx.saving?.saved(signOf(model, row, field.id));
  return unkeepCell(ctx, model, { row, field });
}

/** Puts one back in its table, which may not have been read yet. `textOf` says a value in words. */
export function restoreCell(ctx, { table, title, cell }, textOf) {
  const model = modelOf(ctx, table);
  model.title ||= title;
  const { isOpen, isLost, ...rest } = cell;
  const { row } = rest;
  const field = { ...rest.field, links: model.links };
  const key = `${row}/${field.id}`;
  const sign = signOf(model, row, field.id);
  if (model.drafts.has(key) || model.pending.has(key)) return;
  if (isLost) {
    model.lost.push({ ...rest, field });
    return void ctx.saving.typed(sign, { isSlow: true });
  }
  const draft = { ...rest, field };
  if (isOpen) Object.assign(draft, { why: say('open', { words: textOf(field, rest.value), field: field.name }) });
  // One without a reason was on its way. It has its number, so it counts once if it arrived after all.
  else if (!draft.why) Object.assign(draft, { why: say('waiting'), isWaiting: true });
  model.drafts.set(key, draft);
  if (draft.isWaiting) ctx.saving.typed(sign, { isSlow: true });
  else ctx.saving.refused(sign, draft.why);
}

/** Sends what waits in the tables of this vault. Gives how many cells were saved, and how many were tried. */
export async function saveCells(ctx, base, send) {
  const done = { count: 0, tried: 0 };
  const seen = new Set();
  for (const [key, model] of [...ctx.local.dataTables]) {
    if (!key.startsWith(`${base}/`) || seen.has(model.drafts)) continue;
    seen.add(model.drafts);
    for (const [at, draft] of [...model.drafts]) {
      if (ctx.saving.state() === 'offline' || ctx.coreBase() !== base) return done;
      if (!draft.isWaiting || model.drafts.get(at) !== draft) continue;
      await send(ctx, model, draft);
      done.tried += 1;
      done.count += Number(!model.drafts.has(at));
    }
    for (const [at, draft] of [...model.drafts]) if (isGone(ctx, model, draft)) showGone(ctx, model, at, draft);
  }
  return done;
}

/** A table that isn't here has no cell to show the words in. */
const isGone = ({ local }, model, { why }) =>
  !local.isCut?.nodes && !isOffline({ message: why }) && !local.nodes.some((one) => one.id === model.id);

/** The words get a line of their own among what waits, to copy or to let go. */
function showGone(ctx, model, at, draft) {
  const { local, saving } = ctx;
  const sign = signOf(model, draft.row, draft.field.id);
  const why = say('noTable', { title: model.title });
  model.drafts.delete(at);
  const drop = () => {
    unkeepCell(ctx, model, draft);
    saving.saved(sign);
  };
  const again = async () => {
    await ctx.loadStage();
    if (!local.nodes.some((one) => one.id === model.id)) return ctx.setStatus(why);
    local.unsaved.delete(sign);
    model.drafts.set(at, draft);
    return ctx.renderStage();
  };
  const step = `${model.id}-${draft.row}-${draft.field.id}`;
  local.unsaved.set(sign, { id: model.id, step, title: String(draft.value ?? ''), why, again, drop });
  saving.refused(sign, why);
}
