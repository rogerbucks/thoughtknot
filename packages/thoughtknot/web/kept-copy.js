// "Keep it as it is now" (#3851): a frozen copy of a note with its date (#3457), saved at a level as any pointer is. The note
// itself goes on changing. The copy is made and read as that of a frozen place in the words of a note, and opens in a panel.

import { isLive } from './live-search.js';
import { writeEmbed } from './note-embed-line.js';
import { layoutHere } from './note-embed-view.js';
import { drawEmbed } from './note-embed.js';
import { keepCopy } from './note-embed-places.js';
import { barButton, menuHeading, mk } from './note-screen-menus.js';
import { deltasOf, isTable, lookingLike, sourceOf, viewsOf } from './note-views.js';
import { isShort } from './note-fields-data.js';
import { readKeptOptions } from './note-options.js';
import { isGroup } from './note-screen-used.js';
import { region } from './region.js';
import { goTo } from './side-bar-way.js';
import { buildMaps } from './stage2-scope.js';
import { buildScopedMaps, isMirroredTopicNode } from './stage2-slash-actions.js';
import { wordsFor } from './words.js';

const say = wordsFor('keptCopy', {
  frozen: 'Frozen, {when}',
  how: 'This is how it was then. Changes since are in the note itself.',
  asNow: 'Open it as it is now',
  live: 'A list that fills itself can’t be kept as a dated copy yet.',
  tooMany: 'There are too many notes here for a copy of all of them. Keep a copy of a note in it.',
});
const PANEL = 'kept';

export const frozenOn = (at) => say('frozen', { when: region().dayOfInstant(at) });

/** The notes that a topic lists without a place in it. */
function looseIn({ local }, id) {
  const maps = buildMaps(local);
  if (id !== local.rootNodeId && !isMirroredTopicNode(maps.nodesById.get(id))) return [];
  const { placementsByParent } = buildScopedMaps({ ...local, rootNodeId: id }, maps.nodesById, maps.placementsByParent);
  return (placementsByParent.get(id) ?? []).filter((p) => p._virtual).map((p) => p.child_id);
}

/**
 * How a place can show it: in its own layout where a place has that, or else as a table of what is in it, or as its words.
 * What is in a group has its place in that group, and not on the map around it.
 */
function shownAs({ local }, id, { layout, loose }) {
  const inIt = new Set(local.placements.filter((p) => p.parent_id === id && !p.deleted_at).map((p) => p.child_id));
  const hasGroups = local.nodes.some((node) => inIt.has(node.id) && isGroup(node));
  const isApart = layout === 'spatial' && (hasGroups || loose.length > 0);
  return layoutHere(isApart ? 'table' : layout, inIt.size + loose.length > 0);
}

/** Makes the copy, and gives what a pointer keeps of it: what it is of, the copy, its date, and how the view showed it. */
export async function copyNow(ctx, note, view = viewsOf(ctx, note)[0]) {
  // Of a view that shows another note, it is that note that is copied.
  const source = sourceOf(ctx, note, view);
  // It is of no note, and a copy of this one would hold none of what shows.
  if (source?.isHere && isLive(source.id)) throw new Error(say('live'));
  const id = source?.isHere ? source.id : note;
  // What is being typed is a part of how it is now.
  if (ctx.local.editing) await ctx.stopEditing();
  const loose = looseIn(ctx, id);
  if (isShort(ctx, id) || (ctx.local.isCut?.nodes && loose.length > 0)) throw new Error(say('tooMany'));
  const it = ctx.local.nodes.find((n) => n.id === id);
  const look = it?.role === 'element' && !isTable(it) ? null : { ...deltasOf(ctx, note, view), from: undefined };
  const as = isTable(it) ? look.layout : shownAs(ctx, id, { layout: look?.layout, loose });
  const { kept, frozen_at: on } = await keepCopy(ctx, id, null, loose);
  return { to: id, kept, on, as, ...(look ? { look } : {}) };
}

/** The screen with the filter and the order that the copy was made with, and with no note open that could bring its own. */
function screenThen(ctx, { to, look }) {
  const noteOptions = lookingLike(ctx, to, look ?? {});
  // Going on to a note leaves the copy.
  const openNote = (...args) => (ctx.screen.panels.close({ refocus: false }), ctx.openNote(...args));
  const lookThen = look ? readKeptOptions(look) : null;
  // What comes late is for the looks of the whole screen, and that still has its own note.
  return {
    ...ctx,
    openNote,
    lookThen,
    wholeScreen: ctx,
    local: { ...ctx.local, noteOptions, activeContainerId: null, selectedNodeId: null },
  };
}

export function bindKept(ctx, screen) {
  screen.fill[PANEL] = () => {
    const body = screen.body[PANEL];
    const { saved, from } = screen.kept ?? {};
    const isOpen = screen.panels.current() === PANEL;
    // It is about the note that it was opened in. Closing it comes back here, to let go of what was shown.
    if (saved && isOpen && from !== ctx.local.activeContainerId) return screen.panels.close({ refocus: false });
    body.textContent = '';
    // What was shown is let go of when it closes.
    if (!saved || !isOpen) return void (screen.kept = null);
    const { doc } = ctx;
    const line = writeEmbed({ id: saved.to, as: saved.as, kept: saved.kept });
    const now = () => (screen.panels.close({ refocus: false }), void goTo(ctx, saved.to));
    body.append(
      menuHeading(doc, saved.title),
      mk(doc, 'p', 'tk-nm-note', say('how')),
      barButton(doc, { key: 'kept-now', label: say('asNow'), text: say('asNow'), run: now }),
      drawEmbed(screenThen(ctx, saved), line, { hasWords: true }),
    );
  };
}

/** Opens what is saved: the thing itself, or the copy that was kept of it. */
export function openSaved(ctx, saved) {
  if (!saved.kept) return goTo(ctx, saved.to, { view: saved.of });
  // In a narrow window the side bar lies over the note, and so over the panel.
  ctx.side.isLaidOver = false;
  ctx.renderStage();
  // Closing one lets go of what it showed.
  ctx.screen.panels.close({ refocus: false });
  ctx.screen.kept = { saved, from: ctx.local.activeContainerId };
  ctx.screen.panels.open(PANEL, null);
}
