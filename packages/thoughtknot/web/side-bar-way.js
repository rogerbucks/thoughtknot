// Back and Up (#3851). Back follows the way the user came, also through a link, one step or several. Up goes to where a note
// is kept, and never follows a link. Each says where it goes.

import { allResearch } from './common-words.js';
import { legacyIdOf } from './stage2-scope.js';
import { turnTo } from './note-page.js';
import { openViewId, setOpenView } from './note-views.js';
import { keepLast } from './note-views-save.js';
import { showView } from './note-view-jobs.js';
import { screenTitle } from './app-screens.js';
import { othersPlace } from './other-records.js';
import { isAllAreas } from './research-scope.js';
import { placesAbove, titleIn, treeOf, wayDown } from './side-bar-tree.js';

/** What a topic is called in the choice of topic that the whole app has. */
const scopeOf = (tree, id) => {
  const node = tree.nodesById.get(id);
  return legacyIdOf(node) || node.topic || id;
};

/** The topic to choose first, so that the note is not left out as one of another topic. Null when it can open as it is. */
function otherTopic(ctx, id) {
  const now = ctx.getTopic?.();
  if (!ctx.onAreaChange || !now || isAllAreas(now)) return null;
  if (isAllAreas(id)) return id;
  const tree = treeOf(ctx);
  if (!tree.nodesById.has(id)) return null;
  const { rootNodeId } = ctx.local;
  const [top] = wayDown(tree, id, rootNodeId);
  return tree.isTopic(top) && top !== rootNodeId ? scopeOf(tree, top) : null;
}

/** Opens a note from the side bar, in its own topic. `back` is for a way the user came already, and `zoomed` for a level. */
export function goTo(ctx, id, { back = false, view = null, zoomed = null } = {}) {
  const { local } = ctx;
  // In a narrow window the bar lies over the note that is opened.
  ctx.side.isLaidOver = false;
  const isHere = id === local.activeContainerId;
  // The bar that lay over it has to go, also when nothing else changes.
  if (view && isHere && !back) return view === openViewId(ctx, id) ? ctx.renderStage() : showView(ctx, view);
  if (view && view !== openViewId(ctx, id)) {
    setOpenView(ctx, id, view);
    keepLast(ctx, id);
  }
  // What is being typed in the note that stays open would keep it from being drawn again.
  if (isHere) void ctx.stopEditing?.();
  const topic = otherTopic(ctx, id);
  if (!topic) return ctx.openNote(id, { back, zoomed });
  const start = turnTo(ctx, id, back, zoomed);
  // All research is no note, so there is nothing to look for in it.
  if (!isAllAreas(id)) Object.assign(local, { pendingFocusContainerId: id, pendingStart: start });
  return ctx.onAreaChange(topic);
}

/** The steps that led here, the first one first: `{ id, title, view }`, or `run` for another screen. */
export function wayHere(ctx) {
  const { local } = ctx;
  const titleOf = (id) => {
    if (isAllAreas(id)) return allResearch();
    const tree = treeOf(ctx);
    return othersPlace(id)?.title ?? screenTitle(id) ?? (tree.nodesById.has(id) ? titleIn(tree, id) : null);
  };
  const way = [];
  let at = local.activeContainerId;
  for (const step of [...local.steps].reverse()) {
    if (step.to !== at) break;
    at = step.from;
    const title = titleOf(at);
    // One that was removed meanwhile is passed by.
    if (title !== null) way.unshift({ id: at, title, view: step.view ?? null });
  }
  const { cameFrom } = local;
  return cameFrom && cameFrom.id === at ? [{ title: cameFrom.title, run: cameFrom.run }, ...way] : way;
}

/** Goes back to one of the steps of `wayHere`. */
export const goBack = (ctx, { id, view, run }) => (run ? run() : goTo(ctx, id, { back: true, view }));

/** Where the open note is kept: `{ id, title, path }`. The one that the user came from is first. */
export function placesUp(ctx) {
  const tree = treeOf(ctx);
  const { activeContainerId: open, rootNodeId, steps } = ctx.local;
  const isThere = (id) => !isAllAreas(id) || isAllAreas(rootNodeId) || Boolean(ctx.onAreaChange);
  const from = steps.at(-1)?.to === open ? steps.at(-1).from : null;
  return placesAbove(tree, open)
    .filter(isThere)
    .map((id) => ({
      id,
      title: titleIn(tree, id),
      path: wayDown(tree, id, rootNodeId)
        .map((one) => titleIn(tree, one))
        .join(' › '),
    }))
    .sort((a, b) => Number(b.id === from) - Number(a.id === from));
}
