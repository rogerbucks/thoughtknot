// What the user can do with one of the app's own screens (#3930), such as Strategy: make a note of it that is theirs to change, and
// put back what was tried in it.

import { screenTitle } from './app-screens.js';
import { undoThis } from './note-screen-undo.js';
import { lookIn, openView, setOpenView, trySo, viewsOf, withoutLook } from './note-views.js';
import { keepBeside, keepLast, make } from './note-views-save.js';
import { isAllAreas } from './research-scope.js';
import { goTo } from './side-bar-way.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { onceAtATime, stillAt } from './what-if.js';
import { wordsFor } from './words.js';

const say = wordsFor('appScreenCopy', {
  title: 'My {name}',
  made: '“{name}” is a note of yours now. The one of the app stays too.',
  failed: 'The copy was not made. {why}',
});
const SHOWN_MS = 10_000;

/** Lets go of what was tried in the open tab. */
export function putScreenBack(ctx, id) {
  trySo(ctx, id, openView(ctx, id).id, null);
  ctx.renderStage();
}

/**
 * Makes a note with the tabs of the screen, as they look now, after the one that every note has for what is in itself. It goes in
 * the topic that is open, and is one step of Undo.
 */
export const copyScreen = (ctx, id) => onceAtATime(ctx, 'copy', () => makeCopy(ctx, id));

async function makeCopy(ctx, id) {
  const isHere = stillAt(ctx);
  const { doc, hostEl, local } = ctx;
  const open = openView(ctx, id).id;
  const views = viewsOf(ctx, id);
  const title = say('title', { name: screenTitle(id) });
  const root = isAllAreas(local.rootNodeId) ? null : local.nodes.find((n) => n.id === local.rootNodeId);
  const topic = root?.topic || 'workspace-main';
  const body = { role: 'container', kind: 'note', title, topic, persistence: 'saved', default_layout: 'flow' };
  let made = null;
  const addViews = async () => {
    for (const [nth, view] of views.entries()) {
      const deltas = { v: 1, ...lookIn({ ...view.look, ...view.draft }), at: nth + 1 };
      const row = await make(ctx, made, 'app:view', deltas, { name: view.name });
      if (view.id === open) setOpenView(ctx, made, row.id);
    }
    // The rest of what was tried is kept beside a note, for all of its tabs.
    // Where two tabs differ, the open one counts.
    const inOrder = views.toSorted((a, b) => (a.id === open) - (b.id === open));
    await keepBeside(ctx, made, Object.assign({}, ...inOrder.map((view) => withoutLook(view.draft ?? {}))));
  };
  try {
    await ctx.asStep(async () => {
      const { node } = await ctx.api(`${ctx.coreBase()}/nodes`, { method: 'POST', body });
      made = node.id;
      try {
        await addViews();
      } catch (err) {
        // A copy with only some of its tabs looks whole, and the next try would make a second one.
        await ctx.api(`${ctx.coreBase()}/nodes/${encodeURIComponent(made)}`, { method: 'DELETE' });
        throw err;
      }
      await ctx.loadStage();
    });
    if (isHere()) {
      await goTo(ctx, made);
      keepLast(ctx, made);
    }
    showUndoToast({ doc, hostEl, message: say('made', { name: title }), onUndo: undoThis(ctx), durationMs: SHOWN_MS });
  } catch (err) {
    await ctx.loadStage();
    ctx.setStatus(say('failed', { why: err.message }));
  }
}
