// What the user does with the views of a note (#3851): add, save, save as new, put back, rename, move and remove. Each is one
// step of Undo, and none of them asks first.

import { isCalc } from './calc-source.js';
import { layoutName } from './layout-picker.js';
import { isLive } from './live-search.js';
import { filterOf, groupOf, setOptions } from './note-options.js';
import { ruleWords, testOf } from './note-rules.js';
import { undoThis } from './note-screen-undo.js';
import { draftRow, openView, openViewId, parse, setOpenView, viewAt, viewsOf, withFrom } from './note-views.js';
import { takeAll } from './note-views-held.js';
import { asNew, change, keepInView, keepLast, make, remove } from './note-views-save.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteViewJobs', {
  saved: '“{name}” is saved.',
  savedOther: '“{name}” is saved as you saw it. Another window changed it too, and that change is still on its tab.',
  madeOther: '“{name}” is a new view. Another window changed the first one too, and that change is still on its tab.',
  notBack: 'Another window changed “{name}” too. This is how it is now. Press Put it back again to drop that as well.',
  made: '“{name}” is a new view.',
  isBack: '“{name}” is back as it was saved.',
  removed: '“{name}” was removed.',
  removedAll: {
    one: '“{name}” was removed, also from {count} other place.',
    other: '“{name}” was removed, also from {count} other places.',
  },
  failed: 'That view was not changed. {why}',
  by: '{what}, by {name}',
  more: '{name} {nth}',
});
const SHOWN_MS = 8000;
const MOST_NAME = 80;

/** What a tab says. The first one goes by its layout until the user gives it a name. */
export const nameOf = (view) => view.name || layoutName(view.look.layout);
const noteOf = (ctx) => ctx.local.activeContainerId;

/**
 * Does one job after what is still being saved, and then draws what there is now. It is done to the view that was open when
 * the user asked for it, or to the one that is named, because another one can be open once it is its turn.
 */
export function job(ctx, fn, viewId = null) {
  const { local } = ctx;
  const id = noteOf(ctx);
  const at = viewId ?? openViewId(ctx, id);
  const run = async () => {
    let done = null;
    try {
      await ctx.asStep(async () => {
        const view = viewAt(ctx, id, at);
        done = view && (await fn(id, view));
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

export function opens(ctx, id, viewId = null) {
  const { local } = ctx;
  if (viewId) setOpenView(ctx, id, viewId);
  local.newItems.clear();
  Object.assign(local, { changedRow: null, activeOverride: null });
  keepLast(ctx, id);
}

/** A new view opens with its name ready to type over. */
function opensNew(ctx, id, row) {
  opens(ctx, id, row.id);
  ctx.local.namingView = row.id;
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
function nameNow(ctx, id, view, look) {
  if (id !== noteOf(ctx) || openViewId(ctx, id) !== view.id) return layoutName(look.layout);
  const rules = filterOf(ctx, id).rules.filter((rule) => testOf(rule, []));
  const what = rules.length === 1 ? ruleWords(rules[0]) : layoutName(look.layout);
  const group = groupOf(ctx, id);
  return (group ? say('by', { what, name: group.field.name }) : what).slice(0, MOST_NAME);
}

/** A number between this view and the one after it, for the place of a new tab. */
function after(views, view) {
  const next = views[views.findIndex((one) => one.id === view.id) + 1];
  return next && !next.isOld ? (view.at + next.at) / 2 : Math.max(...views.filter((one) => !one.isOld).map((one) => one.at)) + 1; // prettier-ignore
}

/**
 * Takes what was tried off a view, and says whether it is gone. What another window changed since was never seen here, so that
 * stays on the tab.
 */
async function putOff(ctx, id, viewId) {
  const row = draftRow(ctx, id, viewId);
  if (!row) return true;
  try {
    await remove(ctx, row, { isAsSeen: true });
    return true;
  } catch (err) {
    if (err.status !== 409 && err.code !== 'conflict') throw err;
    takeAll(ctx);
    return false;
  }
}

/** Makes a view with this layout and all items in it. Its name can be typed over at once. */
export const addView = (ctx, layout) =>
  job(ctx, async (id) => {
    const views = viewsOf(ctx, id);
    const name = freeName(ctx, id, layoutName(layout));
    const row = await make(ctx, id, 'app:view', { v: 1, layout, at: after(views, views.at(-1)) }, { name });
    opensNew(ctx, id, row);
  });

/**
 * Shows the items of another note in the open view, or its own again with null. With `isNew`, and on the first tab, which
 * always shows the note itself, it is a new view, which starts out as that note is kept.
 */
export function showFrom(ctx, from, { name = '', isNew = false } = {}) {
  const id = noteOf(ctx);
  const now = openView(ctx, id);
  if (!isNew && !now.isFirst) return setOptions(ctx, id, () => withFrom(ctx, id, viewAt(ctx, id, now.id) ?? now, from));
  if (from === null) return Promise.resolve();
  return job(ctx, async () => {
    const views = viewsOf(ctx, id);
    // Records have no layout of their own to start with.
    const look = isCalc(from)
      ? { layout: 'flow' }
      : isLive(from)
        ? { layout: 'table' }
        : viewsOf(ctx, from).find((view) => view.isFirst).look;
    const deltas = { v: 1, ...look, from, at: after(views, views.at(-1)) };
    const row = await make(ctx, id, 'app:view', deltas, { name: freeName(ctx, id, name.slice(0, MOST_NAME)) });
    opensNew(ctx, id, row);
  });
}

export const saveView = (ctx) =>
  job(ctx, async (id, given) => {
    const view = await asNew(ctx, id, given);
    if (!view.draft) return null;
    await keepInView(ctx, id, view, view.draft);
    const isGone = await putOff(ctx, id, view.id);
    return say(isGone ? 'saved' : 'savedOther', { name: nameOf(viewAt(ctx, id, view.id)) });
  });

/** The name that is filled in for what a view shows now. */
export const nameToKeep = (ctx, id, view) => freeName(ctx, id, nameNow(ctx, id, view, { ...view.look, ...view.draft }));

/** Makes a view of what shows now, and gives its row. The one it was tried in goes back to what was saved. */
export async function keepAsNew(ctx, id, view, wanted) {
  const name = freeName(ctx, id, wanted);
  const icon = view.icon ? { icon: view.icon } : {};
  const look = { ...view.look, ...view.draft, ...icon };
  const row = await make(ctx, id, 'app:view', { v: 1, ...look, at: after(viewsOf(ctx, id), view) }, { name });
  const isGone = await putOff(ctx, id, view.id);
  return { row, isGone };
}

/** What is said about a new view. */
export const madeWords = (name, isGone) => say(isGone ? 'made' : 'madeOther', { name });

/** Makes a view of what shows now, beside the one it was tried in. That one goes back to what was saved. */
export const saveAsNew = (ctx) =>
  job(ctx, async (id, view) => {
    const { row, isGone } = await keepAsNew(ctx, id, view, nameToKeep(ctx, id, view));
    opensNew(ctx, id, row);
    return madeWords(row.name, isGone);
  });

export const putBack = (ctx) =>
  job(ctx, async (id, view) => {
    if (!view.draft) return null;
    const isGone = await putOff(ctx, id, view.id);
    return say(isGone ? 'isBack' : 'notBack', { name: nameOf(view) });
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
  job(
    ctx,
    async (id, view) => {
      const name = text.trim().slice(0, MOST_NAME);
      if (name && name !== nameOf(view)) await changeTab(ctx, id, view, { name });
    },
    viewId,
  );

/** `icon` is an emoji, or null for the picture of the layout. */
export const setIcon = (ctx, icon) => job(ctx, (id, view) => changeTab(ctx, id, view, { icon }));

/** Puts a tab at a place among the others, counted from 0. */
export const moveView = (ctx, viewId, to) =>
  job(
    ctx,
    async (id, view) => {
      const views = viewsOf(ctx, id);
      const others = views.filter((one) => one.id !== view.id);
      const [before, next] = [others[to - 1], others[to]];
      if (views.findIndex((one) => one.id === view.id) === to) return;
      const at = before && next ? (before.at + next.at) / 2 : before ? before.at + 1 : next.at - 1;
      await changeTab(ctx, id, view, { at });
    },
    viewId,
  );

/** Puts a tab right after another one, or before all of them. For dragging, where some tabs can be out of sight. */
export function moveAfter(ctx, viewId, afterId) {
  const others = viewsOf(ctx, noteOf(ctx)).filter((one) => one.id !== viewId);
  return moveView(ctx, viewId, others.findIndex((one) => one.id === afterId) + 1);
}

/** In how many levels a view is saved as well. It goes from them with the view. */
export const savedCount = ({ local }, { id }) =>
  (local.savedHere ?? []).filter(
    (row) =>
      parse(row.deltas_json).of === id && local.nodes.some((n) => n.id === row.target_container_id && !n.deleted_at),
  ).length;

export const removeView = (ctx) =>
  job(ctx, async (id, view) => {
    if (view.isFirst) return null;
    const views = viewsOf(ctx, id);
    const count = savedCount(ctx, view);
    const done = say(count > 0 ? 'removedAll' : 'removed', { name: nameOf(view), count });
    const beside = views[views.findIndex((one) => one.id === view.id) - 1] ?? views[1];
    if (openViewId(ctx, id) !== view.id) {
      await remove(ctx, view.row);
      return done;
    }
    // The one beside it shows while this one is gone, so Undo opens this one again.
    setOpenView(ctx, id, beside.id);
    setOpenView(ctx, id, view.id);
    await remove(ctx, view.row);
    opens(ctx, id);
    return done;
  });
