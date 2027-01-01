// What the user does with the views of a note (#3851): add, save, save as new, put back, rename, move and remove. Each is one
// step of Undo, and none of them asks first.

import { layoutName } from './layout-picker.js';
import { filterOf, groupOf } from './note-options.js';
import { ruleWords, testOf } from './note-rules.js';
import { undoThis } from './note-screen-undo.js';
import { FIRST, draftRow, openView, parse, setOpenView, viewsOf } from './note-views.js';
import { takeAll } from './note-views-held.js';
import { asNew, change, keepInView, make, remove } from './note-views-save.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteViewJobs', {
  saved: '“{name}” is saved.',
  made: '“{name}” is a new view.',
  isBack: '“{name}” is back as it was saved.',
  removed: '“{name}” was removed.',
  failed: 'That view was not changed. {why}',
  by: '{what}, by {name}',
  more: '{name} {nth}',
});
const SHOWN_MS = 8000;
const MOST_NAME = 80;

/** What a tab says. The first one goes by its layout until the user gives it a name. */
export const nameOf = (view) => view.name || layoutName(view.look.layout);
const noteOf = (ctx) => ctx.local.activeContainerId;
const find = (ctx, id, viewId) => viewsOf(ctx, id).find((view) => view.id === viewId);

/** Does one job after what is still being saved, and then draws what there is now. */
function job(ctx, fn) {
  const { local } = ctx;
  const id = noteOf(ctx);
  const run = async () => {
    let done = null;
    try {
      await ctx.asStep(async () => {
        done = await fn(id);
        await ctx.loadStage();
      });
    } catch (err) {
      takeAll(ctx);
      await ctx.loadStage();
      return void ctx.setStatus(say('failed', { why: err.message }));
    }
    if (!done) return;
    const { doc, hostEl } = ctx;
    showUndoToast({ doc, hostEl, message: done, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
  };
  local.optionsSaved = local.optionsSaved.then(run);
  return local.optionsSaved;
}

/** Remembers which view is open, so that the note opens with it on every device. */
function keepLast(ctx, id) {
  const user = ctx.userApi();
  if (!user) return;
  const { id: view } = openView(ctx, id);
  const body = { note: id, view: view === FIRST ? null : view };
  // It is no change of the note, so a failure says nothing. The next one that is opened is told again.
  void user(`${ctx.coreBase()}/last-views`, { method: 'POST', body }).catch(() => {});
}

function opens(ctx, id, viewId = null) {
  const { local } = ctx;
  if (viewId) setOpenView(ctx, id, viewId);
  local.newItems.clear();
  Object.assign(local, { changedRow: null, activeOverride: null });
  keepLast(ctx, id);
}

/** Opens another view of the note. What was changed in the one before stays on its tab. */
export function showView(ctx, viewId) {
  const id = noteOf(ctx);
  if (openView(ctx, id).id === viewId) return;
  void ctx.stopEditing?.();
  opens(ctx, id, viewId);
  ctx.setOverride(null);
  if (!ctx.local.isHeld) return;
  takeAll(ctx);
  void ctx.loadStage();
}

/** What is free of the names that the other views of the note have. */
function freeName(ctx, id, name) {
  const taken = new Set(viewsOf(ctx, id).map((view) => nameOf(view).toLowerCase()));
  let free = name;
  for (let nth = 2; taken.has(free.toLowerCase()); nth += 1) free = say('more', { name, nth });
  return free;
}

/** A name by what the view shows now: what it is filtered by, or else its layout, and what it is grouped by. */
function nameNow(ctx, id, look) {
  const rules = filterOf(ctx, id).rules.filter((rule) => testOf(rule, []));
  const what = rules.length === 1 ? ruleWords(rules[0]) : layoutName(look.layout);
  const group = groupOf(ctx, id);
  return (group ? say('by', { what, name: group.field.name }) : what).slice(0, MOST_NAME);
}

/** A number between this view and the one after it, for the place of a new tab. */
function after(views, view) {
  const next = views[views.indexOf(view) + 1];
  return next && !next.isOld ? (view.at + next.at) / 2 : Math.max(...views.filter((one) => !one.isOld).map((one) => one.at)) + 1; // prettier-ignore
}

const putOff = async (ctx, id, viewId) => {
  const row = draftRow(ctx, id, viewId);
  if (row) await remove(ctx, row);
};

/** Makes a view with this layout and all items in it. Its name can be typed over at once. */
export const addView = (ctx, layout) =>
  job(ctx, async (id) => {
    const views = viewsOf(ctx, id);
    const name = freeName(ctx, id, layoutName(layout));
    const row = await make(ctx, id, 'app:view', { v: 1, layout, at: after(views, views.at(-1)) }, { name });
    opens(ctx, id, row.id);
    ctx.local.namingView = row.id;
  });

export const saveView = (ctx) =>
  job(ctx, async (id) => {
    const view = await asNew(ctx, id, openView(ctx, id));
    if (!view.draft) return null;
    await keepInView(ctx, id, view, view.draft);
    await putOff(ctx, id, view.id);
    return say('saved', { name: nameOf(openView(ctx, id)) });
  });

/** Makes a view of what shows now, beside the one it was tried in. That one goes back to what was saved. */
export const saveAsNew = (ctx) =>
  job(ctx, async (id) => {
    const view = openView(ctx, id);
    const look = { ...view.look, ...view.draft };
    const name = freeName(ctx, id, nameNow(ctx, id, look));
    const icon = view.icon ? { icon: view.icon } : {};
    const row = await make(
      ctx,
      id,
      'app:view',
      { v: 1, ...look, ...icon, at: after(viewsOf(ctx, id), view) },
      { name },
    );
    await putOff(ctx, id, view.id);
    opens(ctx, id, row.id);
    ctx.local.namingView = row.id;
    return say('made', { name });
  });

export const putBack = (ctx) =>
  job(ctx, async (id) => {
    const view = openView(ctx, id);
    if (!view.draft) return null;
    await putOff(ctx, id, view.id);
    return say('isBack', { name: nameOf(view) });
  });

/** Changes what the tab itself has: its name, its sign or its place. The first one has a row for that once it is needed. */
async function changeTab(ctx, id, given, { name, ...deltas }) {
  const view = await asNew(ctx, id, given);
  const named = name === undefined ? {} : { name };
  if (view.row) {
    const was = parse(view.row.deltas_json);
    await change(ctx, view.row, { ...named, deltas_json: { ...was, ...deltas } });
  } else await make(ctx, id, 'app:first', { v: 1, ...deltas }, named);
}

export const renameView = (ctx, viewId, text) =>
  job(ctx, async (id) => {
    const view = find(ctx, id, viewId);
    const name = text.trim().slice(0, MOST_NAME);
    if (view && name && name !== nameOf(view)) await changeTab(ctx, id, view, { name });
  });

/** `icon` is an emoji, or null for the picture of the layout. */
export const setIcon = (ctx, icon) => job(ctx, (id) => changeTab(ctx, id, openView(ctx, id), { icon }));

/** Puts a tab at a place among the others, counted from 0. */
export const moveView = (ctx, viewId, to) =>
  job(ctx, async (id) => {
    const view = find(ctx, id, viewId);
    const others = viewsOf(ctx, id).filter((one) => one.id !== viewId);
    const [before, next] = [others[to - 1], others[to]];
    if (!view || viewsOf(ctx, id).indexOf(view) === to) return;
    const at = before && next ? (before.at + next.at) / 2 : before ? before.at + 1 : next.at - 1;
    await changeTab(ctx, id, view, { at });
  });

export const removeView = (ctx) =>
  job(ctx, async (id) => {
    const view = openView(ctx, id);
    if (view.isFirst) return null;
    const views = viewsOf(ctx, id);
    const beside = views[views.indexOf(view) - 1] ?? views[1];
    // The one beside it shows while this one is gone, so Undo opens this one again.
    setOpenView(ctx, id, beside.id);
    setOpenView(ctx, id, view.id);
    await remove(ctx, view.row);
    opens(ctx, id);
    return say('removed', { name: nameOf(view) });
  });
