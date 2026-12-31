// Items that show as only their title (#3398). It is kept with the place of an item, so it can be small in one note and
// show in full in another. The arrow on an item opens and closes it for now, without a change to what is kept.

import { SIZED, lookOf } from './item-size.js';
import { menuRow } from './note-screen-menus.js';
import { itemsOf, placeIn } from './note-screen-order.js';
import { canPick } from './note-screen-pick.js';
import { saveSize, sizable } from './note-screen-size.js';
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
export function layoutsNow({ local, show }, activeNode) {
  const tabs = show?.how === 'slides' ? local.nodes.filter((node) => node.default_layout === 'tabs') : [];
  const now = new Map(tabs.map(({ id }) => [id, { layout_mode: 'flow' }]));
  if (local.activeOverride) now.set(activeNode.id, local.activeOverride);
  return now;
}

/** Which items show as only their title: those that are kept so, except where the arrow says otherwise for now. */
export function shutIn({ local, show }, activeNode, eff) {
  const byId = new Map(local.nodes.map((node) => [node.id, node]));
  const layoutOf = (id) => (id === activeNode.id ? eff.layout_mode : (byId.get(id)?.default_layout ?? 'flow'));
  // Other layouts, such as tabs, show one item at a time or have their own way to be brief.
  const isKept = (place) => lookOf(place).mini && SIZED.includes(layoutOf(place.parent_id));
  const kept = new Set(local.placements.filter((p) => !p.deleted_at && isKept(p)).map((p) => p.id));
  // The arrow says otherwise than what was kept. When that has changed, such as by Undo or another layout, it is over.
  const was = local.keptSmall ?? kept;
  for (const path of local.collapsedIds) {
    const id = placeIdIn(path);
    if (was.has(id) !== kept.has(id)) local.collapsedIds.delete(path);
  }
  local.keptSmall = kept;
  // Slides show everything in full.
  if (show?.how === 'slides') return { has: () => false };
  return { has: (path) => local.collapsedIds.has(path) !== kept.has(placeIdIn(path)) };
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
  const nodes = els.map((el) => local.nodes.find((n) => n.id === el.dataset.nodeId)).filter(Boolean);
  const it = { ...sizable(ctx, els[0]), what: { nodes, places: [], from: note.id } };
  rowsFor(ctx, body, it, { key: 'all', run, words: [say('minimiseEverything'), say('showEverythingFull')] });
}
