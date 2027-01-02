// The list of everything (#3902). It starts as topics that are closed, each with how many items it holds. One that is
// opened shows titles, and a title opens its words. What is closed is not drawn, so a large vault opens as fast as a
// small one. The same list in full is one press away, and there the browser draws a note when it comes in sight.

import { FOLDED, SIZED } from './item-size.js';
import { hasLayout } from './layout-registry.js';
import { isOthers } from './other-records.js';
import { ALL_AREAS, isAllAreas } from './research-scope.js';
import { wordsFor } from './words.js';

const say = wordsFor('allNotes', {
  noTopic: 'Everything else',
  fullText: 'Show all the text',
  fullTextHint: 'Shows every note in full, one after the other',
});

/** The row for what no topic lists. It is not stored. */
export const NO_TOPIC = '*no-topic';
const FIRST_LAYOUT = 'fold';
const virtualPlace = (id) => `virtual-root-${id}`;
const placeIdIn = (path) => path.slice(path.lastIndexOf('/') + 1);

const layoutOfAll = (local) => local.activeOverride?.layout_mode || FIRST_LAYOUT;
/** Whether the list of everything is open, as titles. */
export const isTitlesOnly = (local) => isAllAreas(local.activeContainerId) && layoutOfAll(local) === FIRST_LAYOUT;

/** A row of the list that is no note, so there is nothing to select or to open. */
export const isOnlyRow = (id) => id === NO_TOPIC || isOthers(id);

/** The layout that the user chose for the list stays until the app is opened again, also after a look in a note. */
export const viewKeptFor = (local, id) => {
  // Zooming out came here (`note-overview-zoom.js`). That shows so only for now.
  if (local.zoomed?.id === id)
    return { target_container_id: id, owner_id: 'reader', name: '', layout_mode: 'overview' };
  return isAllAreas(id) ? (local.viewOfAll ?? null) : null;
};
export const keepView = (local, view) => {
  if (isAllAreas(local.activeContainerId)) local.viewOfAll = view;
};

/** The top of the list. What no topic lists goes in a row of its own, unless there are no topics. */
export function placeAll(local, { nodes, placements, areas, strays, link }) {
  const title = { role: 'container', kind: 'all_areas', default_layout: FIRST_LAYOUT, _virtual: true };
  const isSplit = (isTitlesOnly(local) || layoutOfAll(local) === 'overview') && areas.length > 0 && strays.length > 0;
  if (!isSplit) return void placements.set(ALL_AREAS, [...areas, ...strays].map(link));
  const rest = { ...title, id: NO_TOPIC, title: say('noTopic') };
  nodes.set(NO_TOPIC, rest);
  placements.set(ALL_AREAS, [...areas, rest].map(link));
  placements.set(
    NO_TOPIC,
    strays.map((node, i) => ({ ...link(node, i), parent_id: NO_TOPIC })),
  );
}

const LISTS = new Set(['tabs', 'gallery', 'flashcards', ...SIZED, ...FOLDED]);
LISTS.delete('spatial');
/** An old or unknown layout shows as a list. */
const isList = (mode) => LISTS.has(mode) || !hasLayout(mode);

/** In the list of titles, a note that holds others lists their titles too. A table or a map shows as it is. */
export function titleLayouts(nodesById) {
  const now = new Map();
  for (const node of nodesById.values()) {
    if (node.role === 'container' && isList(node.default_layout || 'flow'))
      now.set(node.id, { layout_mode: FIRST_LAYOUT });
  }
  return now;
}

/** What is new or was asked for has to be in sight, so what it is in opens. It stays open until the user closes it. */
function openWays(local) {
  // Once is enough: after that the arrow closes it, also while the item is still new.
  const wanted = [...local.newItems].filter((id) => !local.openedForNew?.has(id));
  local.openedForNew = new Set(local.newItems);
  if (local.bringIntoView) wanted.push(local.bringIntoView);
  // The notes that hold a match of a search, which the user asked to see.
  const found = local.openFound ?? [];
  local.openFound = null;
  if (wanted.length + found.length === 0) return;
  const ways = new Set([...wanted, ...found]);
  for (const id of ways) {
    for (const p of local.placements) if (p.child_id === id && !p.deleted_at) ways.add(p.parent_id);
    const from = local.placedIn?.get(id);
    if (from) ways.add(from);
  }
  // Only the title of what was looked for has to show. A new note is open, to be typed in.
  if (!local.newItems.has(local.bringIntoView) && !found.includes(local.bringIntoView))
    ways.delete(local.bringIntoView);
  for (const path of local.setInAll?.keys() ?? [])
    if (ways.has(local.childAt.get(placeIdIn(path)))) local.setInAll.delete(path);
  local.openInAll = new Set([...(local.openInAll ?? []), ...ways]);
}

/**
 * Which items of the list are closed: all of them, except what the arrow opened. With a filter on, the notes that hold
 * a match are open, so that the match is in sight.
 */
export function shutInAll(local, { nodesById, placementsByParent, isFiltered }) {
  local.childAt = new Map();
  local.placedIn = new Map();
  for (const [parent, places] of placementsByParent) {
    for (const { id, child_id } of places) {
      local.childAt.set(id, child_id);
      if (id === virtualPlace(child_id)) local.placedIn.set(child_id, parent);
    }
  }
  openWays(local);
  const startsShut = (path) => {
    if (!path.includes('/')) return false;
    const id = local.childAt.get(placeIdIn(path));
    if (local.openInAll?.has(id)) return false;
    return !(isFiltered && nodesById.get(id)?.role === 'container');
  };
  local.isShutInAll = (path) => (local.setInAll?.has(path) ? !local.setInAll.get(path) : startsShut(path));
  return { has: local.isShutInAll };
}

/**
 * Opens or closes items of the list of titles for now. This is kept apart from `collapsedIds`, which says what differs
 * from how the other layouts start, so that a topic that is opened here is not closed in them.
 */
export function setOpenInAll(local, paths, isOpen) {
  local.setInAll ??= new Map();
  for (const path of paths) local.setInAll.set(path, isOpen);
}
export const toggleInAll = (local, path) => setOpenInAll(local, [path], local.isShutInAll(path));

/** What a note holds, at any depth. An item that is in two places inside is there once. */
export function insideIn(placementsByParent, id) {
  const seen = new Set([id]);
  for (const one of seen) for (const p of placementsByParent.get(one) ?? []) if (!p.deleted_at) seen.add(p.child_id);
  seen.delete(id);
  return seen;
}
export const countInside = (placementsByParent, id) =>
  [...insideIn(placementsByParent, id)].filter((one) => !isOthers(one)).length;

/** The button that was pressed is drawn again, so the keyboard goes on from the new one, or from `next` in its place. */
export function keepFocus({ doc, local }, key, next = key) {
  if (doc.activeElement?.dataset?.k === key) local.focusNext = next;
}
/** Once everything is drawn. */
export function focusKept({ hostEl, local }) {
  const key = local.focusNext;
  local.focusNext = null;
  if (!key) return;
  const all = [...(hostEl.querySelectorAll?.('[data-k]') ?? [])];
  all.find((el) => el.dataset.k === key)?.focus?.({ preventScroll: true });
}

/** The button above the titles that shows everything in full. Reset, or the layout button, goes back. */
export const fullTextButton = (ctx) => ({
  key: 'all-full-text',
  label: say('fullTextHint'),
  text: say('fullText'),
  run: () => {
    keepFocus(ctx, 'all-full-text', 'reset-view');
    ctx.applyTemporaryOverride({ layout_mode: 'flow' });
  },
});
