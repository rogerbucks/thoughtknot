// The line under the toolbar of the note screen: what is on, such as a filter or a sort, and how to turn it off (#3346).

import { canHoldItems, renderUnsaved } from './note-page.js';
import { renderChips } from './note-rules-panel.js';
import { linesAway } from './note-screen-lines-away.js';
import { lostMarks } from './note-screen-highlights.js';
import { barButton, mk } from './note-screen-menus.js';
import { layoutName } from './note-screen-panels.js';
import { picturesElsewhere } from './note-screen-pictures.js';
import { isMirroredTopicNode } from './stage2-slash-actions.js';

/** Says that items are missing here, because there are more notes than the screen can load. */
export function notLoaded({ doc, local }, note) {
  if (!local.isCut?.nodes && !local.isCut?.placements) return [];
  const here = new Set(local.nodes.map((n) => n.id));
  const gone = local.placements.filter((p) => !p.deleted_at && p.parent_id === note.id && !here.has(p.child_id)).length;
  const isList = note._virtual || isMirroredTopicNode(note);
  if (gone === 0 && !isList && !local.isCut.placements) return [];
  const what = gone > 0 ? `${gone} ${gone === 1 ? 'item' : 'items'} of this note` : 'Some items';
  const line = mk(
    doc,
    'span',
    'tk-note-cut',
    `${what} can’t be shown: there are more notes than this screen can load.`,
  );
  line.setAttribute('role', 'status');
  return [line];
}

/** The line under the toolbar. It shows only while there is something to say. */
export function renderSubline(ctx, view) {
  const { doc, ui } = ctx;
  const { shown, eff, onClearFilter, onKeepView, activeNode } = view;
  ui.subline.textContent = '';
  const parts = [
    ...notLoaded(ctx, activeNode),
    ...renderChips(ctx, view),
    ...renderUnsaved(ctx),
    ...lostMarks(ctx, activeNode),
    ...picturesElsewhere(ctx, view, layoutName),
    ...linesAway(ctx, view),
  ];
  if (shown?.active) {
    const f = shown.filter || {};
    const tags = (f.tags || []).map((t) => `#${t}`).join(' ');
    // A plain note holds nothing to count, but a tag pressed on it still sets the filter, so say that it is on.
    const what = canHoldItems(activeNode) ? `Showing ${shown.visibleCount} of ${shown.totalCount}` : 'Filter on';
    const text = [what, view.areaName, tags].filter(Boolean).join(' · ');
    parts.push(mk(doc, 'span', 'tk-note-filter', text));
    if (shown.canClear !== false) {
      parts.push(barButton(doc, { key: 'clear-filter', label: 'Clear the filter', text: 'Clear', run: onClearFilter }));
    }
  }
  if (eff.isOverridden) {
    parts.push(mk(doc, 'span', 'tk-note-changed', `Shown as ${layoutName(eff.layout_mode)} on this device`));
    if (!activeNode._virtual) {
      parts.push(barButton(doc, { key: 'keep-view', label: 'Keep this view', text: 'Keep it', run: onKeepView }));
    }
    parts.push(
      barButton(doc, {
        key: 'reset-view',
        label: 'Go back to the saved view',
        text: 'Undo',
        run: () => ctx.setOverride(null),
      }),
    );
  }
  ui.subline.hidden = parts.length === 0;
  ui.subline.append(...parts);
}
