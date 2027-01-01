// A layout that is picked is kept with the note at once (#3488), so it opens that way everywhere, and Undo goes back.

import { layoutName } from './layout-picker.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-layout-keep', {
  kept: '{note}: {layout}',
  untitled: 'Untitled',
  inkHides: {
    one: 'A drawing on an item does not show in this layout. It is kept, and shows again in the others.',
    other:
      '{count} lines of drawings on items do not show in this layout. They are kept, and show again in the others.',
  },
  not: 'The layout was not kept. {why}',
});
const SHOWN_MS = 8000;

/** Shows the open note as this from now on. What nobody can keep, such as all areas together, only shows that way. */
export function pickLayout(ctx, mode) {
  const { local } = ctx;
  const { activeContainerId: id } = local;
  const note = local.nodes.find((n) => n.id === id);
  // Never without a word: a table and a chart have no place for what is drawn on an item.
  const items = local.placements.filter((p) => p.parent_id === id && !p.deleted_at);
  const lost = ctx.hiddenInk(id, items, mode);
  if (lost > ctx.hiddenInk(id, items, note?.default_layout ?? 'flow')) ctx.setStatus(say('inkHides', { count: lost }));
  // It shows at once, also when saving takes a while.
  ctx.applyTemporaryOverride({ layout_mode: mode });
  if (!note || !ctx.userApi()) return;
  // One after the other, so that the last one that is picked is the one that is kept.
  local.optionsSaved = local.optionsSaved.then(() => keep(ctx, id, mode));
}

/** What else is shown for now, such as other borders or a calm view, stays as it is. */
function letGo(local, id, mode) {
  const { activeOverride: now } = local;
  if (now?.target_container_id !== id || now.layout_mode !== mode) return;
  const { layout_mode: _kept, ...rest } = now;
  const isMore = rest.name || rest.chrome || rest.nesting_style || rest.deltas_json;
  local.activeOverride = isMore ? rest : null;
}

async function keep(ctx, id, mode) {
  const { doc, hostEl, local } = ctx;
  const note = local.nodes.find((n) => n.id === id);
  if (!note) return;
  if ((note.default_layout || 'flow') === mode) {
    letGo(local, id, mode);
    return void ctx.renderStage();
  }
  try {
    await ctx.asStep(async () => {
      await ctx.userApi()(`${ctx.coreBase()}/nodes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { expected_rev: note.rev, patch: { default_layout: mode } },
      });
      letGo(local, id, mode);
      await ctx.loadStage();
    });
    const message = say('kept', { note: note.title || say('untitled'), layout: layoutName(mode) });
    showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
  } catch (err) {
    await ctx.loadStage();
    ctx.setStatus(say('not', { why: err.message }));
  }
}
