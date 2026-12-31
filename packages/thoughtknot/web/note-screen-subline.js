// The line under the toolbar of the note screen: what is on, such as a filter or a sort, and how to turn it off (#3346).

import { canHoldItems, renderUnsaved } from './note-page.js';
import { renderChips } from './note-rules-panel.js';
import { lostMarks } from './note-screen-highlights.js';
import { barButton, mk } from './note-screen-menus.js';
import { layoutName } from './note-screen-panels.js';
import { picturesElsewhere } from './note-screen-pictures.js';

/** The line under the toolbar. It shows only while there is something to say. */
export function renderSubline(ctx, view) {
  const { doc, ui } = ctx;
  const { shown, eff, onClearFilter, onKeepView, activeNode } = view;
  ui.subline.textContent = '';
  const parts = [
    ...renderChips(ctx, view),
    ...renderUnsaved(ctx),
    ...lostMarks(ctx, activeNode),
    ...picturesElsewhere(ctx, view, layoutName),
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
    parts.push(mk(doc, 'span', 'tk-note-changed', `Shown as ${layoutName(eff.layout_mode)} for now`));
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
