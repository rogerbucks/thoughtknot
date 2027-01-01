// Items that show as only their title (#3398). It is kept with the place of an item, so it can be small in one note and
// show in full in another. The arrow on an item opens and closes it for now, without a change to what is kept.

import { isTitlesOnly, shutInAll, titleLayouts } from './all-notes.js';
import { FOLDED, SIZED, lookOf } from './item-size.js';
import { menuRow } from './note-screen-menus.js';
import { OVERVIEW, boxLayouts } from './note-overview.js';
import { itemsOf, placeIn } from './note-screen-order.js';
import { canPick } from './note-screen-pick.js';
import { saveSize, sizable } from './note-screen-size.js';
import { shownNote, showsRows } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenMini', {
  onlyTitle: 'only the title',
  minimise: 'Minimise',
  showFull: 'Show in full',
  minimiseEverything: 'Minimise everything',
  showEverythingFull: 'Show everything in full',
});

const placeIdIn = (path) => path.slice(path.lastIndexOf('/') + 1);

/** The notes that show in another layout than their own for now. Tabs show one at a time, and slides need them all. */
export function layoutsNow(ctx, activeNode, nodesById = new Map()) {
  const { local, show } = ctx;
  const tabs = show?.how === 'slides' ? local.nodes.filter((node) => node.default_layout === 'tabs') : [];
  const isTitles = show?.how !== 'slides' && isTitlesOnly(local);
  const now = isTitles ? titleLayouts(nodesById) : new Map(tabs.map(({ id }) => [id, { layout_mode: 'flow' }]));
  // The open note shows as its open view says. What is set only for now lies over it.
  const shown = shownNote(ctx, activeNode);
  const { default_layout: layout_mode, default_chrome: chrome, nesting_style } = shown;
  const own = Object.fromEntries(Object.entries(local.activeOverride ?? {}).filter(([, value]) => value !== null));
  // The layout is that of the rows, and the table that they are in is the one thing in the note.
  if (showsRows(ctx, activeNode)) return now.set(activeNode.id, { chrome, nesting_style, ...own, layout_mode: 'flow' });
  if (shown !== activeNode) now.set(activeNode.id, { layout_mode, chrome, nesting_style, ...own });
  else if (local.activeOverride) now.set(activeNode.id, local.activeOverride);
  return (now.get(activeNode.id)?.layout_mode ?? layout_mode) === OVERVIEW ? boxLayouts(nodesById, now) : now;
}

/** Which items show as only their title: those that are kept so, except where the arrow says otherwise for now. */
export function shutIn({ local, show }, activeNode, eff, drawn = null) {
  if (drawn && show?.how !== 'slides' && isTitlesOnly(local)) return shutInAll(local, drawn);
  const byId = new Map(local.nodes.map((node) => [node.id, node]));
  const layoutOf = (id) => (id === activeNode.id ? eff.layout_mode : (byId.get(id)?.default_layout ?? 'flow'));
  // Other layouts, such as tabs, show one item at a time or have their own way to be brief.
  /** Why an item starts as only its title, or null. A note in a gallery is a tile like the others until it is opened. */
  const whyKept = (place) => {
    const layout = layoutOf(place.parent_id);
    const isShut = FOLDED.includes(layout) || (layout === 'gallery' && byId.get(place.child_id)?.role === 'container');
    return isShut ? layout : lookOf(place).mini && SIZED.includes(layout) ? 'mini' : null;
  };
  const kept = new Map(
    local.placements.flatMap((place) => {
      const why = place.deleted_at ? null : whyKept(place);
      return why ? [[place.id, why]] : [];
    }),
  );
  // The arrow says otherwise than what was kept. When that has changed, such as by Undo or another layout, it is over.
  const was = local.keptSmall ?? kept;
  for (const path of local.collapsedIds) {
    const id = placeIdIn(path);
    if (was.get(id) !== kept.get(id)) local.collapsedIds.delete(path);
  }
  local.keptSmall = kept;
  // What an area only lists has no place that is kept, so all of it starts closed in these layouts.
  const mode = FOLDED.includes(eff.layout_mode) ? eff.layout_mode : null;
  const [isPlaced, before] = [new Set(local.placements.map(({ id }) => id)), local.listedIn];
  if (before && before.id === activeNode.id && before.mode !== mode)
    for (const path of local.collapsedIds)
      if (path.startsWith(`${activeNode.id}/`) && !isPlaced.has(placeIdIn(path))) local.collapsedIds.delete(path);
  local.listedIn = { id: activeNode.id, mode };
  // Slides show everything in full.
  if (show?.how === 'slides') return { has: () => false };
  const isListed = (path) => mode !== null && path.split('/').length === 2;
  return { has: (path) => local.collapsedIds.has(path) !== (kept.has(placeIdIn(path)) || isListed(path)) };
}

async function setMini(ctx, it, isMini) {
  const { local } = ctx;
  const ids = new Set(it.what.nodes.map(({ id }) => placeIn(local, it.what.from, id)?.id));
  // From now on they show as they are kept, also those that the arrow had opened or closed.
  for (const path of local.collapsedIds) if (ids.has(placeIdIn(path))) local.collapsedIds.delete(path);
  await saveSize(ctx, it, { mini: isMini || null });
}

function rowsFor(ctx, body, it, { key, run, words }) {
  const looks = it.what.nodes.map(({ id }) => lookOf(placeIn(ctx.local, it.what.from, id)));
  const row = (name, label, hint, isMini) =>
    body.append(
      menuRow(ctx.doc, { key: `${key}-${name}`, label, hint, run: () => run(() => setMini(ctx, it, isMini)) }),
    );
  if (looks.some(({ mini }) => !mini)) row('mini', words[0], say('onlyTitle'), true);
  if (looks.some(({ mini }) => mini)) row('full', words[1], null, false);
}

/** In the menu of an item, or of several that are selected. */
export function miniRows(ctx, body, { el, what = null, key, run }) {
  const it = sizable(ctx, el);
  if (it) rowsFor(ctx, body, what ? { ...it, what } : it, { key, run, words: [say('minimise'), say('showFull')] });
}

/** In the menu of the open note, for all of its items that show. */
export function allMiniRows(ctx, body, { note, run }) {
  const { local, ui } = ctx;
  if (!canPick(ctx)) return;
  const frame = ui.treeHost.querySelector?.('.is-root');
  const els = frame ? itemsOf(frame).filter((el) => sizable(ctx, el)) : [];
  if (els.length === 0) return;
  const byId = new Map(local.nodes.map((node) => [node.id, node]));
  const nodes = els.map((el) => byId.get(el.dataset.nodeId)).filter(Boolean);
  const it = { ...sizable(ctx, els[0]), what: { nodes, places: [], from: note.id } };
  rowsFor(ctx, body, it, { key: 'all', run, words: [say('minimiseEverything'), say('showEverythingFull')] });
}
