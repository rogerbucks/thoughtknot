// Keeps the views of a note (#3851). What changes how a note looks goes in a draft of the open view, until the user saves it.
// What a note keeps for all its views goes beside the note at once, as it always did.

import { isScreen } from './app-screens.js';
import {
  FIRST,
  IN_NOTE,
  draftRow,
  isBlank,
  isOf,
  lookIn,
  openView,
  openViewId,
  parse,
  setOpenView,
  itemsHome,
  sourceOf,
  viewAt,
} from './note-views.js';

const VERSION = 1;
const LISTS = {
  'app:options': 'noteOptions',
  'app:view': 'views',
  'app:draft': 'viewDrafts',
  'app:first': 'firstTabs',
  'app:pin': 'pins',
  'app:pointer': 'savedHere',
};
const at = (ctx, row) => `${ctx.coreBase()}/view-overrides/${encodeURIComponent(row.id)}`;

/** Puts what the server kept in place of what was read, so that the next change starts from it. */
function hold({ local }, row) {
  const key = LISTS[row.owner_id];
  const others = local[key].filter((one) => one.id !== row.id);
  local[key] = row.deleted_at ? others : [...others, row];
}

export async function make(ctx, id, owner, deltas, more = {}) {
  const body = { ...more, target_container_id: id, owner_id: owner, persistence: 'saved', deltas_json: deltas };
  const url = `${ctx.coreBase()}/view-overrides`;
  const { view_override: row } = await ctx.userApi()(url, { method: 'POST', body });
  hold(ctx, row);
  return row;
}

export async function change(ctx, row, patch) {
  const body = { expected_rev: row.rev, patch };
  const { view_override: next } = await ctx.userApi()(at(ctx, row), { method: 'PATCH', body });
  hold(ctx, next);
  return next;
}

/** With `isAsSeen`, it is refused when another window changed the row since it was read here. */
export async function remove(ctx, row, { isAsSeen = false } = {}) {
  const body = isAsSeen ? { expected_rev: row.rev } : {};
  await ctx.userApi()(at(ctx, row), { method: 'DELETE', body });
  if (LISTS[row.owner_id]) hold(ctx, { ...row, deleted_at: 'now' });
}

/** The options of one note, straight from the server. */
async function storedRows(ctx, id) {
  const of = `target_container_id=${encodeURIComponent(id)}&owner_id=app:options`;
  const out = await ctx.api(`${ctx.coreBase()}/view-overrides?${of}&limit=1`);
  return (out?.view_overrides || []).filter((row) => row.owner_id === 'app:options' && isOf(id)(row));
}

/** Another window may have saved the first options of this note since, and a very long list is cut. */
export async function readOwnRow(ctx, id) {
  const { local } = ctx;
  if (!local.noteOptions.some(isOf(id))) local.noteOptions = [...local.noteOptions, ...(await storedRows(ctx, id))];
}

/** Changes what is kept beside the note. What a newer app keeps in there stays. */
export async function keepBeside(ctx, id, patch) {
  if (Object.keys(patch).length === 0) return;
  const row = ctx.local.noteOptions.find(isOf(id));
  const deltas = { v: VERSION, ...parse(row?.deltas_json), ...patch };
  await (row ? change(ctx, row, { deltas_json: deltas }) : make(ctx, id, 'app:options', deltas));
}

/** Remembers which view is open, so that the note opens with it on every device. */
export function keepLast(ctx, id) {
  const user = ctx.userApi();
  if (!user || isScreen(id)) return;
  const { id: view } = openView(ctx, id);
  const body = { note: id, view: view === FIRST ? null : view };
  // It is no change of the note, so a failure says nothing. The next one that is opened is told again.
  void user(`${ctx.coreBase()}/last-views`, { method: 'POST', body }).catch(() => {});
}

/** A view from before there were tabs becomes one like the others. */
async function renew(ctx, id, view) {
  const row = await make(ctx, id, 'app:view', { v: VERSION, at: view.at, ...view.look }, { name: view.name });
  const isOpen = openViewId(ctx, id) === view.id;
  await remove(ctx, view.row);
  ctx.local.viewOverrides = ctx.local.viewOverrides.filter((one) => one.id !== view.row.id);
  // What was pressed before this was done still names the old one.
  (ctx.local.renewed ??= new Map()).set(view.id, row.id);
  if (isOpen) {
    setOpenView(ctx, id, row.id);
    keepLast(ctx, id);
  }
  return { ...view, id: row.id, row, isOld: false };
}
/** The view as it can be changed. */
export const asNew = async (ctx, id, view) => (view.isOld ? renew(ctx, id, view) : view);

/** Keeps a look in the view itself. The first one is the note as it is kept. */
export async function keepInView(ctx, id, given, look) {
  const view = await asNew(ctx, id, given);
  if (!view.isFirst) {
    const was = ctx.local.views.find((row) => row.id === view.id) ?? view.row;
    return void (await change(ctx, was, { deltas_json: { ...parse(was.deltas_json), ...look } }));
  }
  const note = ctx.local.nodes.find((n) => n.id === id);
  const inNote = {};
  const beside = {};
  for (const [key, value] of Object.entries(look)) {
    if (!IN_NOTE[key]) beside[key] = value;
    else if (value !== view.look[key]) inNote[IN_NOTE[key][0]] = value;
  }
  if (beside.treeWay) {
    beside.tree = { ...parse(ctx.local.noteOptions.find(isOf(id))?.deltas_json).tree, way: beside.treeWay };
    delete beside.treeWay;
  }
  if (Object.keys(inNote).length > 0) {
    const body = { expected_rev: note.rev, patch: inNote };
    const url = `${ctx.coreBase()}/nodes/${encodeURIComponent(id)}`;
    const out = await ctx.userApi()(url, { method: 'PATCH', body });
    const now = { ...note, ...inNote, rev: out?.node?.rev ?? note.rev };
    ctx.local.nodes = ctx.local.nodes.map((n) => (n.id === id ? now : n));
  }
  await keepBeside(ctx, id, beside);
}

/**
 * Keeps a change of how the note looks. It goes in the draft of the view that it was made in. What is set as it was saved leaves the
 * draft again, and an empty one goes. `isSame` says whether two looks have the same for one setting.
 * `isFound` is for what the layout chose by itself and keeps from the first use on: nobody changed how that looks.
 */
export async function keepLook(ctx, id, viewId, look, { isSame, isFound = false }) {
  const given = viewAt(ctx, id, viewId);
  const source = sourceOf(ctx, id, given);
  if (
    !given.draft &&
    (isFound || ((!source?.isHere || itemsHome(source, id) !== id) && isBlank(ctx, itemsHome(source, id))))
  )
    return keepInView(ctx, id, given, look);
  const view = await asNew(ctx, id, given);
  const next = { ...view.draft, ...look };
  for (const key of Object.keys(next)) if (isSame(key, next, view.look)) delete next[key];
  const row = draftRow(ctx, id, view.id);
  if (Object.keys(next).length === 0) return row ? void (await remove(ctx, row, { isAsSeen: true })) : undefined;
  // What a newer app keeps in it stays.
  const kept = row ? parse(row.deltas_json) : {};
  for (const key of Object.keys(lookIn(kept))) delete kept[key];
  const deltas = { v: VERSION, ...kept, of: view.id, ...next };
  await (row ? change(ctx, row, { deltas_json: deltas }) : make(ctx, id, 'app:draft', deltas));
}
