// How a note shows its items: which columns, how wide, and in what order (#3346). It is the note's own setting, the same
// for everyone who opens it, and it is kept beside the note, so changing it takes no check off. Fields go by their id, so
// renaming one changes nothing here.

import { canHaveFields, formulaOf } from './field-values.js';
import { fieldsFor, openNotes, whenReleased } from './note-fields-data.js';
import { GROUPED_LAYOUTS, TAGS, groupsOf, partsFor } from './note-groups.js';
import { readPictures } from './link-graph.js';
import { byDay, pickDates } from './date-fields.js';
import { readLinks } from './canvas-links.js';
import { ownGroups, readOwnBoxes } from './note-box-sets.js';
import { asStored, doneLast, readKnown } from './note-done.js';
import { readGround, readRoles, readTheme, readTones } from './note-theme-values.js';
import { CHECKED, NAME, partsOf, testOf } from './note-rules.js';
import { factFields, ownFields } from './record-facts.js';
import { scoresIn } from './record-scores.js';
import { liveNodes, livePlaces, readLive } from './live-search.js';
import { isScreen } from './app-screens.js';
import { holdLeftOut } from './item-place.js';
import { PLACE, compareKeys, keysFor } from './note-sort.js';
import {
  IN_NOTE,
  calcHere,
  canHaveViews,
  deltasNow,
  deltasOf,
  viewAt,
  openViewId,
  parse,
  optionsHome,
  shownNote,
  itemsHome,
  liveHere,
  showsRows,
  sourceOf,
  splitChange,
  trySo,
} from './note-views.js';
import { takeAll } from './note-views-held.js';
import { keepBeside, keepLook, readOwnRow } from './note-views-save.js';
import { resolveEffectiveView } from './view-overrides.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteOptions', {
  notChanged: 'That was not changed. {message}',
});

const OWNER = 'app:options';
const VERSION = 1;
export const WIDTH = Object.freeze({ least: 64, most: 800, usual: 160, step: 40 });

/** How much space there is between items, as a part of the usual. */
export const SPACE = Object.freeze({ least: 0.5, most: 3 });

export async function readOptions(ctx) {
  const out = await ctx.api(`${ctx.coreBase()}/view-overrides?owner_id=${encodeURIComponent(OWNER)}&limit=1000`);
  return (out?.view_overrides || []).filter((row) => row.owner_id === OWNER);
}

const isId = (x) => typeof x === 'string' && x !== '';
const tidied = new WeakMap();

/** The zoom that a note opens at, for each kind of screen: a number, or 'fit' to show all of it. */
/** As small as a canvas gets, in `note-screen-zoom.js`. */
const tidyZoom = (zoom) =>
  Object.fromEntries(
    Object.entries(zoom).filter(([, by]) => by === 'fit' || (Number.isFinite(by) && by >= 0.05 && by <= 3)),
  );

/** The fields of a pivot, each as text: down, across, what is added up, and how. */
const tidyPivot = (pivot) =>
  Object.fromEntries(['down', 'across', 'of', 'how'].map((key) => [key, isId(pivot?.[key]) ? pivot[key] : null]));

/** What is stored, without anything that can't be read. */
function tidy(raw) {
  const { columns, widths, looks, sort, filter, colours, totals, group, dates, pivot, space, magnets, zoom } = raw;
  const rules = (list) =>
    Array.isArray(list) ? list.filter((one) => isId(one?.field)).map((one, i) => ({ id: `rule-${i}`, ...one })) : [];
  const wide = Object.entries(widths ?? {}).filter(([, w]) => Number.isFinite(w));
  return {
    columns: Array.isArray(columns) ? columns.filter(isId) : null,
    widths: Object.fromEntries(wide.map(([id, w]) => [id, Math.min(WIDTH.most, Math.max(WIDTH.least, w))])),
    looks: looks && typeof looks === 'object' ? looks : {},
    sort: rules(sort),
    filter: { any: filter?.any === true, rules: rules(filter?.rules) },
    colours: rules(colours),
    totals: totals && typeof totals === 'object' ? totals : {},
    space: Number.isFinite(space) ? Math.min(SPACE.most, Math.max(SPACE.least, space)) : 1,
    magnets: magnets !== false,
    way: ['ltr', 'rtl'].includes(raw.way) ? raw.way : null,
    theme: readTheme(raw.theme),
    roles: readRoles(raw.roles),
    ground: readGround(raw.ground),
    tones: readTones(raw.tones),
    // With what a newer app keeps in it, for saving it again.
    allRoles: raw.roles && typeof raw.roles === 'object' ? raw.roles : {},
    zoom: zoom && typeof zoom === 'object' ? tidyZoom(zoom) : {},
    lanes: isId(raw.lanes) ? raw.lanes : null,
    dates: {
      ...{ start: isId(dates?.start) ? dates.start : null, end: isId(dates?.end) ? dates.end : null },
      ...(isId(dates?.plan) && { plan: dates.plan }),
    },
    pivot: tidyPivot(pivot),
    links: readLinks(raw.links),
    known: readKnown(raw.known),
    ...readOwnBoxes(raw),
    ...readPictures(raw),
    hasNumbers: raw.hasNumbers === true,
    group: isId(group?.field) ? { field: group.field, part: group.part ?? null } : null,
  };
}

const rowOf = ({ local }, id) => local.noteOptions.find((row) => row.target_container_id === id);
/** What tells the server which options sort a note, for ending the sort in the same change as a new order. */
export const sortedBy = (ctx, id) => {
  const row = rowOf(ctx, id);
  return row && { id: row.id, rev: row.rev };
};
/** What to send to save the space between the items of a note, in the same change as where they go. */
export const spaceRow = (ctx, id, space) => ({ ...sortedBy(ctx, id), v: VERSION, space });
const triedKey = (ctx, id) => `${ctx.coreBase()}/${id}`;
/** What is tried on a view in a window that can't save it stays with that view. */
const triedIn = (ctx, id) =>
  ctx.local.views && id === ctx.local.activeContainerId
    ? `${triedKey(ctx, id)}|${openViewId(ctx, id)}`
    : triedKey(ctx, id);

/** Settings that were kept with something, such as a frozen table. */
export const readKeptOptions = (raw) => tidy(parse(raw));

/** The settings of a note, as its open view has them. `columns` is null while it shows every field its items have. */
export function optionsOf(ctx, of) {
  const id = optionsHome(ctx, of);
  const { triedOptions: tried } = ctx.local;
  const from = (tried.size > 0 && tried.get(triedIn(ctx, id))?.deltas_json) || deltasNow(ctx, id, rowOf(ctx, id));
  if (!tidied.has(from)) tidied.set(from, tidy(from));
  return tidied.get(from);
}

/** Whether two looks say the same for one setting, also where one of them leaves it out. */
function isSame(key, one, other) {
  if (IN_NOTE[key]) return (one[key] ?? IN_NOTE[key][1]) === (other[key] ?? IN_NOTE[key][1]);
  if (key === 'from') return (one[key] ?? null) === (other[key] ?? null);
  if (key === 'treeWay') return (one[key] ?? 'down') === (other[key] ?? 'down');
  const [a, b] = [one, other].map((look) => JSON.stringify(tidy(look)[key] ?? look[key] ?? null));
  return a === b;
}

/**
 * The view that a change is made in, or null for a note that shows as it is kept. It is asked for before anything is waited
 * for, because the user can open another view or another note before the change is saved.
 */
const madeIn = (ctx, id) =>
  id === ctx.local.activeContainerId && ctx.local.views && canHaveViews(ctx, id) ? openViewId(ctx, id) : null;

/**
 * Changes the settings of a note. How it looks is a draft of the open view, and the rest is kept at once. An assistant's
 * window can only try them, because the note is the user's. `isFound` is for what a layout chose by itself (keepLook).
 */
/** A screen of the app's own is not changed. What is tried in it stays with its tab while the app is open. */
function tryOnScreen(ctx, id, at, change) {
  const view = viewAt(ctx, id, at);
  const now = view && tidy(deltasOf(ctx, id, view));
  const patch = view && change(now);
  if (!patch) return;
  // What a note would keep beside it is tried too. What is under what goes by the links here.
  const { look, own, ofItems } = splitChange(patch, now, { ...view.look, ...view.draft }.layout);
  const next = { ...view.draft, ...look, ...own, ...ofItems };
  delete next.tree;
  for (const key of Object.keys(next)) if (isSame(key, next, view.look)) delete next[key];
  trySo(ctx, id, at, next);
  ctx.renderStage();
}

export async function saveOptions(ctx, id, change, { isFound = false, at = madeIn(ctx, id) } = {}) {
  const { local } = ctx;
  const user = ctx.userApi();
  if (isScreen(id)) return at && tryOnScreen(ctx, id, at, change);
  if (user) await readOwnRow(ctx, id);
  const view = user && at ? viewAt(ctx, id, at) : null;
  // It was removed meanwhile, and the change with it.
  if (user && at && !view) return;
  const now = view ? tidy(deltasOf(ctx, id, view)) : optionsOf(ctx, id);
  const patch = change(now);
  if (!patch) return;
  if (!user || local.nodes.every((n) => n.id !== id)) {
    const was = local.triedOptions.get(triedIn(ctx, id))?.deltas_json ?? deltasNow(ctx, id, rowOf(ctx, id));
    local.triedOptions.set(triedIn(ctx, id), { deltas_json: { ...was, ...patch } });
    return void ctx.renderStage();
  }
  if (view) {
    const { look, own, ofItems } = splitChange(patch, now, deltasOf(ctx, id, view).layout);
    const holder = itemsHome(sourceOf(ctx, id, view), id);
    if (holder !== id) await readOwnRow(ctx, holder);
    await keepBeside(ctx, id, holder === id ? { ...own, ...ofItems } : own);
    if (holder !== id) await keepBeside(ctx, holder, ofItems);
    if (Object.keys(look).length > 0) await keepLook(ctx, id, view.id, look, { isSame, isFound });
  } else await keepBeside(ctx, id, patch);
  await ctx.loadStage();
}

/** Makes one change as one step of Undo, and leaves an open panel open. `isFound` is as above. */
export function setOptions(ctx, of, change, { isFound = false } = {}) {
  const id = optionsHome(ctx, of);
  const { local } = ctx;
  const at = madeIn(ctx, id);
  const save = async (isAgain = false) => {
    try {
      await ctx.asStep(() => saveOptions(ctx, id, change, { at, isFound }));
    } catch (err) {
      takeAll(ctx);
      await ctx.loadStage();
      // Another window changed them since, or saved the draft. This change is made again on what is there now, once.
      const isOld = err.status === 409 || ['conflict', 'not_found'].includes(err.code);
      if (isOld && !isAgain) return save(true);
      ctx.setStatus(say('notChanged', { message: err.message }));
    }
  };
  // One after the other, so each change starts from what the one before it saved.
  local.optionsSaved = local.optionsSaved.then(() => save());
  return local.optionsSaved;
}

/** The columns of a table, without its name, which always comes first. */
export function columnsOf(ctx, note, nodes, { columns } = optionsOf(ctx, note.id)) {
  if (!columns) return [...fieldsFor(ctx, nodes), CHECKED];
  const byId = new Map([...ctx.local.fields, CHECKED].map((f) => [f.id, f]));
  return [...new Set(columns)].map((id) => byId.get(id)).filter(Boolean);
}

/** The rules of one list whose field is still there, with that field in place of its id. */
function withFields(ctx, rules, more = []) {
  const byId = new Map([NAME, CHECKED, ...more, ...ctx.local.fields].map((f) => [f.id, f]));
  return rules
    .map((rule) => ({ ...rule, field: byId.get(rule.field) }))
    .filter((rule) => rule.field)
    .map((rule) => {
      const has = partsOf(rule.field.kind).some(([part]) => part === rule.part);
      return { ...rule, part: has ? rule.part : null };
    });
}

// A change reads the settings that it is made in, which are no longer those of the open view when the user went on.
export const sortOf = (ctx, id, { sort } = optionsOf(ctx, id)) =>
  withFields(ctx, sort, [PLACE]).map(({ field, part, down }) => ({
    field,
    part,
    down: down === true,
  }));

export function filterOf(ctx, id, { filter } = optionsOf(ctx, id)) {
  const { any, rules } = filter;
  return { any, rules: withFields(ctx, rules) };
}

export const coloursOf = (ctx, id, { colours } = optionsOf(ctx, id)) => withFields(ctx, colours);

/** What the items are grouped by, or null. */
export function groupOf(ctx, id) {
  const { group } = optionsOf(ctx, id);
  const field = [NAME, CHECKED, TAGS, ...ctx.local.fields].find((f) => f.id === group?.field);
  if (!field) return null;
  return { field, part: partsFor(field).some(([part]) => part === group.part) ? group.part : null };
}

/**
 * The lanes of a board that has none chosen: the field that it had when something was put in another lane, or else the
 * first one with set choices that its items have, or else their tags.
 */
function usualLanes(ctx, id, nodes) {
  const isLanes = (f) => f.kind === 'choice' && !formulaOf(f);
  const field =
    ctx.local.fields.find((f) => f.id === optionsOf(ctx, id).lanes && isLanes(f)) ??
    fieldsFor(ctx, nodes.filter(canHaveFields)).find(isLanes);
  return { field: field ?? TAGS, part: null };
}

/** What the items on the screen are grouped by now, also where a board chose that by itself. */
export const groupedBy = (ctx, id) => ctx.local.itemsIn.get(id)?.by ?? groupOf(ctx, id);

/** Items that were just made or added stay in sight until another one is chosen, also when a filter would hide them. */
const isNew = ({ local }, id) => local.newItems.has(id);

/** So does a row that was just changed in a table, or what is typed next in it would go with it. */
const isInHand = (ctx, id) => isNew(ctx, id) || (id === ctx.local.changedRow && id === ctx.local.selectedNodeId);

/** A filter or a sort that is set now goes for every item there is. */
function holdNone({ local }) {
  local.newItems.clear();
  local.changedRow = null;
}

/** Once another item is chosen, a new one goes where the filter and the sort put it. */
export async function leaveNew(ctx, chosen) {
  const { local } = ctx;
  const isLeft = local.changedRow !== null && local.changedRow !== chosen;
  if (isLeft) local.changedRow = null;
  // What the chosen one is in stays too, or the chosen one would go with it.
  const kept = new Set([chosen]);
  for (const one of kept)
    for (const p of local.placements) if (p.child_id === one && !p.deleted_at) kept.add(p.parent_id);
  const others = [...local.newItems].filter((id) => !kept.has(id));
  const isNewLeft = others.length > 0;
  for (const id of others) local.newItems.delete(id);
  if (!isLeft && !isNewLeft) return;
  const { sort, filter } = optionsOf(ctx, local.activeContainerId);
  if (sort.length === 0 && filter.rules.length === 0) return;
  await whenReleased(ctx);
  ctx.renderStage();
}

/** The items that a note's own filter lets through, or null when it has none that is filled in. */
export function matching(ctx, id, nodes) {
  const { any, rules } = filterOf(ctx, id);
  const tests = rules.map((rule) => testOf(rule, nodes)).filter(Boolean);
  if (tests.length === 0) return null;
  const fits = (node) => (any ? tests.some((test) => test(node)) : tests.every((test) => test(node)));
  return new Set(nodes.filter(fits).map((node) => node.id));
}

/**
 * The places in a note, in the order it asks for. The stored order is not touched, so turning the sort off brings it back.
 * The last place keeps the highest number there is, because a tab that is added goes on from that.
 */
export function inOrder(ctx, id, places, nodesById) {
  const rules = sortOf(ctx, id);
  if (rules.length === 0) return places;
  const own = [...places].sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0) || (a.id < b.id ? -1 : 1));
  const keysOf = keysFor(rules, own, nodesById.get(id)?.title);
  const keyed = own.map((place) => {
    const { child_id: item } = place;
    return { place, keys: keysOf(place, nodesById.get(item)), isNew: isNew(ctx, item) };
  });
  keyed.sort((a, b) => {
    if (a.isNew !== b.isNew) return a.isNew - b.isNew;
    for (const [i, { down }] of rules.entries()) {
      const by = compareKeys(a.keys[i], b.keys[i], down);
      if (by !== 0) return by;
    }
    return 0;
  });
  const most = Math.max(...own.map((p) => p.tab_order ?? p.order_idx ?? 0));
  return keyed.map(({ place }, i) => {
    const at = most - own.length + 1 + i;
    return { ...place, order_idx: at, tab_order: (place.tab_order ?? null) === null ? null : at };
  });
}

/** The places under their headings. What is in a folded group is not drawn, so it doesn't count as showing either. */
function inGroups(ctx, id, by, places, nodesById, hasEmpty) {
  const placeOf = new Map(places.map((p) => [p.child_id, p]));
  const own = [...places].sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0) || (a.id < b.id ? -1 : 1));
  const nodes = own.map((p) => nodesById.get(p.child_id)).filter(Boolean);
  const [first] = sortOf(ctx, id);
  const isDown = Boolean(first?.down) && first.field === by.field;
  const drawn = [];
  const groups = groupsOf(by, nodes, { isDown, hasEmpty }).map((group) => {
    const key = `${triedKey(ctx, id)}|${by.field.id}|${by.part}|${group.key}`;
    const isFolded = ctx.local.foldedGroups.has(key) && !group.nodes.some((node) => isInHand(ctx, node.id));
    const from = drawn.length;
    if (!isFolded) drawn.push(...group.nodes.map((node) => placeOf.get(node.id)));
    return { ...group, id: key, isFolded, from };
  });
  return { groups, places: drawn.map((place, i) => ({ ...place, order_idx: i })) };
}

/** Every note from this one down. The notes above it are only used to find the way back, so nothing is left out there. */
function insideOf(id, placementsByParent) {
  const found = new Set([id]);
  for (const one of found) for (const p of placementsByParent.get(one) ?? []) found.add(p.child_id);
  return found;
}

/**
 * The items of another note, where the open view shows those (#3841). They are only shown here: the places are not stored, and
 * so nothing that moves an item can take one of them along.
 */
function withSource(ctx, placementsByParent) {
  const { local } = ctx;
  const id = local.activeContainerId;
  local.dataFrom = local.views && canHaveViews(ctx, id) ? sourceOf(ctx, id) : null;
  // What records say of themselves are fields only where a live search shows them.
  const live = liveHere(local, id);
  const own = ownFields(local.fields);
  if (live) {
    scoresIn(local);
    local.fields = [...own, ...factFields(readLive(live).kinds, liveNodes(local, live))];
  } else if (own.length !== local.fields?.length) local.fields = own;
  if (!local.dataFrom?.isHere) return placementsByParent;
  const { id: from } = local.dataFrom;
  if (live) return new Map(placementsByParent).set(id, livePlaces(local, live, id));
  if (calcHere(local, id)) return new Map(placementsByParent).set(id, []);
  if (showsRows(ctx, { id })) {
    // A data table is there as a whole, in the one place that the note has then. Its rows are no items.
    const whole = {
      id: `virtual-root-from-${from}`,
      parent_id: id,
      child_id: from,
      order_idx: 0,
      rev: 0,
      _virtual: true,
    };
    return new Map(placementsByParent).set(id, [whole]);
  }
  const places = (placementsByParent.get(from) ?? [])
    .filter((p) => p.child_id !== id)
    .map((p) => ({ ...p, id: `virtual-root-from-${p.id}`, parent_id: id, rev: 0, _virtual: true }));
  return new Map(placementsByParent).set(id, places);
}

/** What is drawn: each note filtered and sorted as it asks. A map keeps its items where they were put. */
export function arranged(ctx, { placementsByParent: stored, nodesById }) {
  const { local } = ctx;
  const placementsByParent = withSource(ctx, stored);
  openNotes(ctx);
  local.itemsIn = new Map();
  // Opening another note leaves them too.
  if (local.arrangedIn !== local.activeContainerId) {
    holdNone(ctx);
  }
  local.arrangedIn = local.activeContainerId;
  const next = new Map(placementsByParent);
  for (const id of insideOf(local.activeContainerId, placementsByParent)) {
    const places = placementsByParent.get(id);
    // What is set for the rows of a table is not for the table.
    if (!places || (id === local.activeContainerId && showsRows(ctx, { id }))) continue;
    const override = id === local.activeContainerId ? local.activeOverride : null;
    const layout = resolveEffectiveView(shownNote(ctx, nodesById.get(id)), override).layout_mode;
    const shown = arrangeNote(ctx, id, { places, nodesById, layout });
    next.set(id, shown);
    const isShown = new Set((layout === 'spatial' ? shown : places).map((p) => p.id));
    holdLeftOut(
      id,
      places.filter((p) => !isShown.has(p.id)),
    );
  }
  return next;
}

/** The places of one note as it asks for them, in one layout. What it leaves out is kept in `itemsIn`. */
export function arrangeNote(ctx, id, { places, nodesById, layout }) {
  const isBoard = layout === 'board';
  const hasDone = layout === 'checklist';
  const { sort, filter, colours, group } = optionsOf(ctx, id);
  const nodes = places.map((p) => nodesById.get(p.child_id)).filter(Boolean);
  const days = layout === 'bydate' ? pickDates(ctx, optionsOf(ctx, id).dates, nodes).start : null;
  const fixed = days ? { field: days, part: null } : ownGroups(layout, optionsOf(ctx, id), ctx.local.fields, nodes);
  const isPlain = sort.length + filter.rules.length + colours.length === 0 && !group;
  if (isPlain && !isBoard && !hasDone && !fixed) return places;
  // By date, a sort says the order within each month.
  const own = sort.length > 0 ? inOrder(ctx, id, places, nodesById) : days ? byDay(places, nodesById, days) : places;
  const sorted = hasDone ? doneLast(ctx, own, nodesById) : own;
  // A canvas draws its items in no other order than by their places. It can still say which one they are read in.
  const ordered = layout === 'spatial' && sort[0]?.field !== PLACE.id ? places : sorted;
  // Moving an item goes by the order without what is done put last, because that is not stored.
  const order = (hasDone ? asStored(own) : sorted).map((p) => p.child_id);
  const fits = filter.rules.length > 0 ? matching(ctx, id, nodes) : null;
  const left = fits ? ordered.filter((p) => fits.has(p.child_id) || isInHand(ctx, p.child_id)) : ordered;
  const chosen = GROUPED_LAYOUTS.includes(layout) ? groupOf(ctx, id) : null;
  const by = fixed ?? chosen ?? (isBoard ? usualLanes(ctx, id, nodes) : null);
  const grouped = by && inGroups(ctx, id, by, left, nodesById, isBoard || Boolean(fixed && !days));
  ctx.local.itemsIn.set(id, { nodes, fits, left: fits?.size, groups: grouped?.groups, by, order });
  return grouped?.places ?? left;
}

/** The items of a note before its own filter, for the rules that compare them. */
export const itemsIn = ({ local }, id) => local.itemsIn.get(id)?.nodes ?? [];

/** How many of the items of a note its own filter leaves, or null while it has none. */
export function leftIn({ local }, id) {
  const { left, nodes } = local.itemsIn.get(id) ?? {};
  return left === undefined ? null : { left, all: nodes.length };
}

/** The items that a total goes over: one that only stays in sight while it is filled in is not counted, as above. */
export function countedIn({ local }, id, nodes) {
  const { fits } = local.itemsIn.get(id) ?? {};
  return fits ? nodes.filter((node) => fits.has(node.id)) : nodes;
}

/** The groups of a note as they are drawn, or null when it has none. */
export const groupsIn = ({ local }, id) => local.itemsIn.get(id)?.groups ?? null;

const only = (rules) => rules.map(({ field, part, down }) => ({ field: field.id, part, down }));

/** Changes the list of rules. What is no longer there goes at the same time. */
export function changeSort(ctx, id, change) {
  holdNone(ctx);
  return setOptions(ctx, id, (kept) => ({ sort: only(change(sortOf(ctx, id, kept))) }));
}

/** From a heading. A field that is sorted by already is turned round or let go, and any other takes over. */
export const sortBy = (ctx, id, field, down) =>
  changeSort(ctx, id, (rules) => {
    const now = rules.find((rule) => rule.field.id === field.id);
    if (!now) return [{ field, part: null, down }];
    return now.down === down ? rules.filter((rule) => rule !== now) : rules.with(rules.indexOf(now), { ...now, down });
  });

/** Changes which columns there are and their order. The first change settles the ones that are there now. */
export const changeColumns = (ctx, note, nodes, change) =>
  setOptions(ctx, note.id, (kept) => ({ columns: change(columnsOf(ctx, note, nodes, kept).map((f) => f.id)) }));

export const setWidth = (ctx, id, column, width) =>
  setOptions(ctx, id, ({ widths }) => {
    const { [column]: _was, ...rest } = widths;
    return { widths: width === null ? rest : { ...rest, [column]: Math.round(width) } };
  });

/** How a column is drawn, or null for plain words. */
export const lookIn = (ctx, id, column) => {
  const { looks } = optionsOf(ctx, id);
  return Object.hasOwn(looks, column) ? looks[column] : null;
};

export const setLook = (ctx, id, column, look) =>
  setOptions(ctx, id, ({ looks }) => {
    const { [column]: _was, ...rest } = looks;
    return { looks: look === null ? rest : { ...rest, [column]: look } };
  });

/** Moves one of a list up or down by one. */
export function moved(list, id, by) {
  const at = list.indexOf(id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= list.length) return list;
  return list.with(at, list[to]).with(to, id);
}

/** What is stored of a rule. */
export const bare = ({ field, ...rest }) => ({ ...rest, field: field.id });

export function changeFilter(ctx, id, change) {
  holdNone(ctx);
  return setOptions(ctx, id, (kept) => {
    const next = change(filterOf(ctx, id, kept));
    return next && { filter: { any: next.any, rules: next.rules.map(bare) } };
  });
}

export const clearFilterOf = (ctx, id) => changeFilter(ctx, id, () => ({ any: false, rules: [] }));

export const changeColours = (ctx, id, change) =>
  setOptions(ctx, id, (kept) => {
    const next = change(coloursOf(ctx, id, kept));
    return next && { colours: next.map(bare) };
  });

/** Changes one rule as it is by now, or takes it out. Null when it is gone, and then nothing is saved. */
export function changeRule(rules, id, patch) {
  const at = rules.findIndex((rule) => rule.id === id);
  if (at < 0) return null;
  return patch ? rules.with(at, { ...rules[at], ...patch }) : rules.toSpliced(at, 1);
}

export const setTotal = (ctx, id, field, kind) =>
  setOptions(ctx, id, ({ totals }) => ({ totals: { ...totals, [field]: kind } }));

export const setGroup = (ctx, id, group) =>
  setOptions(ctx, id, () => ({ lanes: null, group: group && { field: group.field.id, part: group.part ?? null } }));
