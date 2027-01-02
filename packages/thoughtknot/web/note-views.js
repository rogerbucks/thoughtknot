// The views of a note (#3851): each is a way to look at the same items, with a tab of its own. What the user changes in one is
// a draft on its tab, until it is saved. This file reads them. `note-views-save.js` writes them.
//
// The first view is how the note itself is kept: its layout, and the options beside it. A note that has no other view reads
// as it did before there were any.

import { isScreen, screenViews } from './app-screens.js';
import { isCalc, readCalc } from './calc-source.js';
import { TABLE_LAYOUTS } from './layout-list.js';
import { isLive, livePlaces, readLive } from './live-search.js';

export const FIRST = 'first';
const OWNER = { view: 'app:view', draft: 'app:draft', first: 'app:first', pin: 'app:pin', pointer: 'app:pointer' };

/** What belongs to a view. Everything else, such as the theme, the boxes and the lines, is the same in all of them. */
const LOOK = new Set([
  ...['layout', 'chrome', 'nesting_style', 'calm_mode'],
  ...['columns', 'widths', 'looks', 'sort', 'filter', 'colours', 'totals', 'group', 'space'],
  ...['lanes', 'dates', 'pivot', 'matrix', 'isFunnel', 'overlap', 'linked', 'measures', 'hasNumbers', 'treeWay'],
  // The note whose items it shows, where that is another one (#3841).
  'from',
]);
/** What of it names fields, or the columns of a data table. */
const OF_FIELDS = ['columns', 'widths', 'looks', 'sort', 'filter', 'colours', 'totals', 'group', 'lanes', 'dates', 'pivot', 'matrix', 'measures']; // prettier-ignore
/** What a note keeps that is about its items, and so goes with them. */
const OF_ITEMS = ['tree', 'links', 'known', 'space', 'boxes'];
/** What a note keeps in itself and not beside it, each under the name it has there. */
export const IN_NOTE = Object.freeze({
  layout: ['default_layout', 'flow'],
  chrome: ['default_chrome', 'whisper'],
  nesting_style: ['nesting_style', 'indented'],
});

export const parse = (raw) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) || {};
  } catch {
    return {};
  }
};

const pick = (all, test) => Object.fromEntries(Object.entries(all).filter(([key]) => test(key)));
export const lookIn = (deltas) => {
  const look = pick(deltas, (key) => LOOK.has(key));
  // Which way a tree goes is how it looks. What is under what in it is not.
  if (deltas.tree?.way && !look.treeWay) look.treeWay = deltas.tree.way;
  return look;
};
const withoutKeys = (all, keys) => pick(all, (key) => !keys.includes(key));
export const withoutLook = (deltas) => pick(deltas, (key) => !LOOK.has(key));

const MOST = 1000;
async function readRows(read, url) {
  const byId = new Map();
  for (let offset = 0; ; offset += MOST) {
    const rows = (await read(`${url}&limit=${MOST}&offset=${offset}`))?.view_overrides ?? [];
    for (const row of rows) byId.set(row.id, row);
    if (rows.length < MOST) return [...byId.values()];
  }
}

/** Reads them all, in parts. An assistant's window gets the saved ones, and a server that is older has none. */
export async function readViews(ctx) {
  const user = ctx.userApi();
  const { local } = ctx;
  const base = ctx.coreBase();
  const owners = Object.values(OWNER).join(',');
  const rows = readRows(user ?? ctx.api, `${base}/view-overrides?owner_id=${owners}`);
  const last = local.lastViews ?? (user ? user(`${base}/last-views`).then((out) => out?.last_views) : null);
  const [found, lastViews] = await Promise.all([user ? rows : rows.catch(() => null), last]);
  const of = (owner) => (found ?? []).filter((row) => row.owner_id === owner);
  return {
    views: of(OWNER.view),
    viewDrafts: of(OWNER.draft),
    firstTabs: of(OWNER.first),
    pins: of(OWNER.pin),
    savedHere: of(OWNER.pointer),
    lastViews: lastViews ?? {},
  };
}

export const isTable = (note) => note?.kind === 'dataset';

/** Whether a note can have more than one view: it is kept, and it holds items, or it is a data table with its rows. */
export function canHaveViews({ local }, id) {
  if (isScreen(id)) return true;
  const note = local.nodes.find((n) => n.id === id);
  return Boolean(note) && !note._virtual && (note.role !== 'element' || isTable(note));
}

/** Whether the user can add views to a note and change the ones that it has. Those of the app itself stay as they are. */
export const canChangeViews = (ctx, id) => Boolean(ctx.userApi()) && canHaveViews(ctx, id) && !isScreen(id);

/** A topic lists what belongs to it, and that has no place in it. */
const isTopic = (note) => note?.kind === 'topics' || Boolean(parse(note?.properties_json)._legacy_collection);

/** Whether a view of `id` can show what is in this note: it is here, and holds items of its own, or rows. */
export const canShowFrom = (ctx, from, id) =>
  from !== id && !isScreen(from) && canHaveViews(ctx, from) && !ctx.local.nodes.some((n) => n.id === from && (isTopic(n) || n.deleted_at || n.kind === 'grouping')); // prettier-ignore

/** Whether a live search can be shown: it can be read, and the topic that it looks in is here. */
const canShowLive = ({ local }, from) => {
  const live = readLive(from);
  return Boolean(live) && (live.topic === null || local.nodes.some((n) => n.id === live.topic && !n.deleted_at));
};

/** The live search that the open note shows, or null (#3930). */
export const liveHere = (local, id) => (showsOthers(local, id) && isLive(local.dataFrom.id) ? local.dataFrom.id : null);

/** The live finance calculation view that the open note shows, or null. */
export const calcHere = (local, id) => (showsOthers(local, id) && isCalc(local.dataFrom.id) ? local.dataFrom.id : null);

/** Whether the open note shows the items of another one. They have no place here, so none can be given one here. */
export const showsOthers = ({ dataFrom }, id) => Boolean(dataFrom?.isHere) && dataFrom.note === id;

/** Whether the open note shows the rows of a data table: it is one, or its view shows one (#3841). */
export const showsRows = ({ local }, note) =>
  isTable(note) || (showsOthers(local, note?.id) && isTable(local.nodes.find((n) => n.id === local.dataFrom.id)));

/** Whose options a data table shows with: its own, or those of the open note where a view of that shows the table. */
export const optionsHome = ({ local }, id) =>
  local.dataFrom && local.dataFrom.id === id && showsRows({ local }, { id: local.dataFrom.note })
    ? local.dataFrom.note
    : id;

/** The live places of the items that a note shows, which are those of another one where its view says so. */
export const placesShown = (local, id) => {
  const holder = showsOthers(local, id) ? local.dataFrom.id : id;
  if (isCalc(holder)) return [];
  if (isLive(holder)) return livePlaces(local, holder, id);
  return local.placements.filter((p) => p.parent_id === holder && !p.deleted_at);
};

/** The options of all notes, with this look for one of them: a place or a dated copy shows that note so. */
export const lookingLike = ({ local }, id, look) => [
  ...local.noteOptions.filter((row) => row.target_container_id !== id),
  { target_container_id: id, owner_id: 'app:options', deltas_json: look },
];

export const isOf = (id) => (row) => row.target_container_id === id;
export const draftRow = ({ local }, id, of) =>
  (local.viewDrafts ?? []).find((row) => row.target_container_id === id && parse(row.deltas_json).of === of);

/** A view from before there were tabs. It held a layout and borders, and becomes one like the others once it is used. */
const oldViews = ({ local }, id) =>
  local.viewOverrides.filter((row) => isOf(id)(row) && row.persistence === 'saved' && !/^app:/.test(row.owner_id));
/** The note itself always shows its own items, whatever was written beside it. */
const ownLook = (look) => pick(look, (key) => LOOK.has(key) && key !== 'from');
const oldLook = ({ layout_mode: layout, chrome, nesting_style, deltas_json: deltas }) =>
  ownLook({ ...lookIn(parse(deltas)), ...pick({ layout, chrome, nesting_style }, Boolean) });

/** How a note is kept: what its first tab shows. */
function firstLook({ local }, id) {
  const note = local.nodes.find((n) => n.id === id);
  const inNote = Object.entries(IN_NOTE).flatMap(([key, [field]]) => (note?.[field] ? [[key, note[field]]] : []));
  const look = {
    layout: 'flow',
    ...ownLook(lookIn(parse(local.noteOptions.find(isOf(id))?.deltas_json))),
    ...Object.fromEntries(inNote),
  };
  // A table from before it had views can have the layout of a list, which it never showed.
  return isTable(note) && !TABLE_LAYOUTS.includes(look.layout) ? { ...look, layout: TABLE_LAYOUTS[0] } : look;
}

const byPlace = (a, b) => a.at - b.at || a.nth - b.nth;
/**
 * The views of a note, in the order of their tabs. `look` is what is saved, and `draft` what was changed since, or null.
 * `name` is null for a first tab that goes by its layout.
 */
/** What was tried in a tab of one of the app's own screens, while the app is open. */
const triedKey = (ctx, id, view) => `${keyOf(ctx, id)}|${view}`;

export function trySo(ctx, id, view, look) {
  const { local } = ctx;
  const next = new Map(local.screenTried);
  const key = triedKey(ctx, id, view);
  if (look && Object.keys(look).length > 0) next.set(key, look);
  else next.delete(key);
  local.screenTried = next;
}

export function viewsOf(ctx, id) {
  const { local } = ctx;
  if (isScreen(id))
    return screenViews(id, FIRST).map((view) => ({
      ...view,
      draft: local.screenTried?.get(triedKey(ctx, id, view.id)) ?? null,
    }));
  const first = (local.firstTabs ?? []).find(isOf(id)) ?? null;
  const told = parse(first?.deltas_json);
  const look = firstLook(ctx, id);
  const draftFor = (of) => {
    const row = draftRow(ctx, id, of);
    return row ? lookIn(parse(row.deltas_json)) : null;
  };
  const saved = (local.views ?? [])
    .filter(isOf(id))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || (a.id < b.id ? -1 : 1))
    .map((row, nth) => {
      const { at = nth + 1, icon = null, ...deltas } = parse(row.deltas_json);
      const own = { layout: look.layout, ...lookIn(deltas) };
      return { id: row.id, row, name: row.name, icon, at, nth, look: own, draft: draftFor(row.id) };
    });
  const old = oldViews(ctx, id).map((row, nth) => ({
    ...{ id: row.id, row, isOld: true, name: row.name, icon: null, at: 1e6 + nth, nth },
    ...{ look: { layout: look.layout, ...oldLook(row) }, draft: null },
  }));
  const own = {
    ...{ id: FIRST, row: first, isFirst: true, name: first?.name || null, icon: told.icon ?? null },
    ...{ at: told.at ?? 0, nth: -1, look, draft: draftFor(FIRST) },
  };
  return [own, ...saved, ...old].sort(byPlace);
}

const keyOf = (ctx, id) => `${ctx.coreBase()}/${id}`;
/** Opens a view of a note here. The one before it opens again when this one is gone, such as by Undo. */
export function setOpenView(ctx, id, view) {
  const was = openViewId(ctx, id);
  if (was !== view) ctx.local.openViews = new Map(ctx.local.openViews).set(keyOf(ctx, id), [view, was]);
}

/** Which view of a note is open: the one chosen here, or else the one that was open last on any device. */
export function openViewId(ctx, id) {
  const { local } = ctx;
  const isThere = (view) =>
    view === FIRST || (isScreen(id) && screenViews(id, FIRST).some((one) => one.id === view)) || [local.views ?? [], oldViews(ctx, id)].some((all) => all.some((row) => row.id === view && isOf(id)(row))); // prettier-ignore
  const tried = local.openViews?.get(keyOf(ctx, id)) ?? [local.lastViews?.[id] ?? FIRST];
  return tried.find(isThere) ?? FIRST;
}

/** The view that a change was made in, also when another one is open by now. Null when it is gone. */
export function viewAt(ctx, id, viewId) {
  const now = ctx.local.renewed?.get(viewId) ?? viewId;
  return viewsOf(ctx, id).find((view) => view.id === now) ?? null;
}

export function openView(ctx, id) {
  const open = openViewId(ctx, id);
  return viewsOf(ctx, id).find((view) => view.id === open);
}

const isPlain = ({ local }, id) =>
  !isScreen(id) &&
  ![local.views, local.viewDrafts].some((rows) => rows?.some(isOf(id))) &&
  !local.viewOverrides?.some((row) => isOf(id)(row) && row.persistence === 'saved');

const NONE = Object.freeze({});
const read = new WeakMap();
const readRow = (row) => {
  if (!row) return NONE;
  if (!read.has(row)) read.set(row, parse(row.deltas_json));
  return read.get(row);
};
const composed = new WeakMap();
const PARTS = [
  'activeContainerId',
  'nodes',
  'noteOptions',
  'views',
  'viewDrafts',
  'viewOverrides',
  'openViews',
  'lastViews',
  'screenTried',
];
/**
 * The options a note shows with. Only the open note shows a view or a draft. One that is inside it shows as it is kept.
 * The same answer comes back until something in it changes, because a note asks for it for every item.
 */
export function deltasNow(ctx, id, row) {
  const { local } = ctx;
  if (id !== local.activeContainerId || !local.views) return readRow(row);
  const was = composed.get(local);
  if (was && PARTS.every((key) => local[key] === was.from[key])) return was.deltas;
  const deltas = isPlain(ctx, id) ? readRow(row) : compose(ctx, id, openView(ctx, id), readRow(row));
  composed.set(local, { from: Object.fromEntries(PARTS.map((key) => [key, local[key]])), deltas });
  return deltas;
}

/** What a view shows with, over what the note keeps for all of them. */
export const deltasOf = (ctx, id, view) => compose(ctx, id, view, readRow(ctx.local.noteOptions.find(isOf(id))));

/** The note that a view shows the items of, or null for its own. `isHere` is false when that one can't be shown now. */
export function sourceOf(ctx, id, view = openView(ctx, id)) {
  const from = { ...view?.look, ...view?.draft }.from ?? null;
  return from === null
    ? null
    : {
        note: id,
        id: from,
        isHere: isCalc(from)
          ? Boolean(readCalc(from))
          : isLive(from)
            ? canShowLive(ctx, from)
            : canShowFrom(ctx, from, id),
      };
}

/** The note that what is about its items is kept in. What a live search shows is in no note, so that stays in the open one. */
export const itemsHome = (source, id) => (source?.isHere && !isLive(source.id) && !isCalc(source.id) ? source.id : id);

/**
 * What changes when a view goes to another source. Each data table has columns of its own, under the same ids as the next one,
 * so what was set for those of one says nothing about the other. Back at the source that was saved, what was saved is there.
 */
export function withFrom(ctx, id, view, from) {
  const was = { ...view.look, ...view.draft }.from ?? null;
  const isNote = (one) => one === null || ctx.local.nodes.some((n) => n.id === one && !isTable(n));
  // Another topic has the same kinds of records, and those have the same fields.
  const kindsOf = (one) => readLive(one)?.kinds.join();
  const isSameKinds = isLive(was) && kindsOf(was) === kindsOf(from);
  if (was === from || isSameKinds || (isNote(was) && isNote(from))) return { from };
  const isSaved = (view.look.from ?? null) === from;
  return { from, ...Object.fromEntries(OF_FIELDS.map((key) => [key, (isSaved && view.look[key]) || null])) };
}

function compose(ctx, id, view, own) {
  const now = { ...view.look, ...view.draft };
  const source = sourceOf(ctx, id, view);
  const home = itemsHome(source, id);
  const theirs = home === id ? null : readRow(ctx.local.noteOptions.find(isOf(home)));
  const kept = theirs ? { ...withoutKeys(own, OF_ITEMS), ...pick(theirs, (key) => OF_ITEMS.includes(key)) } : own; // prettier-ignore
  const deltas = { ...withoutLook(kept), ...now };
  // Rows can't be a list or a canvas.
  const isOfRows = source?.isHere && isTable(ctx.local.nodes.find((n) => n.id === source.id));
  if (isOfRows && !TABLE_LAYOUTS.includes(deltas.layout)) deltas.layout = TABLE_LAYOUTS[0];
  // A view that says nothing about it goes down, also when the first one goes another way.
  if (now.treeWay || kept.tree) deltas.tree = { ...kept.tree, way: now.treeWay ?? 'down' };
  // On a canvas the space is where the items are, and that is the same in every view.
  if (now.layout === 'spatial') deltas.space = kept.space;
  return deltas;
}

/** The note as its open view shows it, for whatever goes by the layout of a note. */
export function shownNote(ctx, note) {
  const { local } = ctx;
  if (!note || (note._virtual && !isScreen(note.id)) || note.id !== local.activeContainerId || !local.views)
    return note;
  if (isPlain(ctx, note.id)) return isTable(note) ? { ...note, default_layout: firstLook(ctx, note.id).layout } : note;
  const now = deltasNow(ctx, note.id, local.noteOptions.find(isOf(note.id)));
  const shown = Object.entries(IN_NOTE).map(([key, [field]]) => [field, now[key] ?? note[field]]);
  return { ...note, ...Object.fromEntries(shown) };
}

/** Nothing is in it yet, so there is nothing that a draft would keep as it was. */
export function isBlank({ local }, id) {
  if (isScreen(id)) return false;
  const note = local.nodes.find((n) => n.id === id);
  return !isTopic(note) && !isTable(note) && !local.placements.some((p) => p.parent_id === id && !p.deleted_at);
}

/** Parts a change in what goes with the view and what goes with the note. `now` is how the note shows. */
export function splitChange(change, now, layout) {
  const look = pick(change, (key) => LOOK.has(key));
  const own = withoutLook(change);
  if (own.tree && own.tree.way !== now.tree.way) look.treeWay = own.tree.way;
  if (own.tree && JSON.stringify(own.tree.under) === JSON.stringify(now.tree.under)) delete own.tree;
  if (layout === 'spatial' && 'space' in look) {
    own.space = look.space;
    delete look.space;
  }
  // What is about the items goes with the note that they are in.
  return { look, own: withoutKeys(own, OF_ITEMS), ofItems: pick(own, (key) => OF_ITEMS.includes(key)) };
}
