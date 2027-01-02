// A layout that is picked is kept as a change of the open view (#3851), so the note still opens that way, and the saved view
// stays as it was. In a note with nothing in it, it is kept at once.

import { isScreen, noteOpen } from './app-screens.js';
import { layoutName } from './layout-picker.js';
import { setOptions } from './note-options.js';
import { canHaveViews, openView, placesShown, shownNote } from './note-views.js';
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
});
const SHOWN_MS = 8000;

/** Shows the open note as this from now on. What nobody can keep, such as all areas together, only shows that way. */
export function pickLayout(ctx, mode) {
  const { local } = ctx;
  const { activeContainerId: id } = local;
  const note = shownNote(ctx, noteOpen(local));
  const was = note?.default_layout ?? 'flow';
  // Never without a word: a table and a chart have no place for what is drawn on an item.
  const items = placesShown(local, id);
  const lost = ctx.hiddenInk(id, items, mode);
  if (lost > ctx.hiddenInk(id, items, was)) ctx.setStatus(say('inkHides', { count: lost }));
  // It shows at once, also when saving takes a while.
  ctx.applyTemporaryOverride({ layout_mode: mode });
  if (!ctx.userApi() || !canHaveViews(ctx, id)) return;
  const change = () => {
    letGo(local, id, mode);
    return { layout: mode };
  };
  void setOptions(ctx, id, change).then(() => {
    // On a screen of the app nothing is stored, so Undo would take back something else.
    if (isScreen(id) || mode === was || local.activeContainerId !== id || openView(ctx, id).draft) return;
    const { doc, hostEl } = ctx;
    const message = say('kept', { note: note.title || say('untitled'), layout: layoutName(mode) });
    showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
  });
}

/** What else is shown for now, such as a calm view, stays as it is. */
function letGo(local, id, mode) {
  const { activeOverride: now } = local;
  if (now?.target_container_id !== id || now.layout_mode !== mode) return;
  const { layout_mode: _kept, ...rest } = now;
  const isMore = rest.name || rest.chrome || rest.nesting_style || rest.deltas_json;
  local.activeOverride = isMore ? rest : null;
}
