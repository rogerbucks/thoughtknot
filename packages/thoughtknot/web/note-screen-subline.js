// The line under the toolbar of the note screen: what is on, such as a filter or a sort, and how to turn it off (#3346).

import { keepFocus } from './all-notes.js';
import { canHoldItems, renderUnsaved } from './note-page.js';
import { researchLine } from './note-research.js';
import { renderChips } from './note-rules-panel.js';
import { linesAway } from './note-screen-lines-away.js';
import { lostMarks } from './note-screen-highlights.js';
import { barButton, mk } from './note-screen-menus.js';
import { layoutName } from './note-screen-panels.js';
import { picturesElsewhere } from './note-screen-pictures.js';
import { othersButton } from './other-records.js';
import { isMirroredTopicNode } from './stage2-slash-actions.js';
import { wordsFor } from './words.js';

const words = wordsFor('noteScreenSubline', {
  notShown: {
    one: '{count} item of this note can’t be shown: there are more notes than this screen can load.',
    other: '{count} items of this note can’t be shown: there are more notes than this screen can load.',
  },
  someNotShown: 'Some items can’t be shown: there are more notes than this screen can load.',
  showing: 'Showing {shown} of {count}',
  filter: 'Filter on',
  clearFilter: 'Clear the filter',
  clear: 'Clear',
  shownNow: 'Shown as {layout} on this device',
  keepView: 'Keep this view',
  keep: 'Keep it',
  goBackSaved: 'Go back to the saved view',
  undo: 'Undo',
});

/** Says that items are missing here, because there are more notes than the screen can load. */
export function notLoaded({ doc, local }, note) {
  if (!local.isCut?.nodes && !local.isCut?.placements) return [];
  const here = new Set(local.nodes.map((n) => n.id));
  const gone = local.placements.filter((p) => !p.deleted_at && p.parent_id === note.id && !here.has(p.child_id)).length;
  const isList = note._virtual || isMirroredTopicNode(note);
  if (gone === 0 && !isList && !local.isCut.placements) return [];
  const what = gone > 0 ? words('notShown', { count: gone }) : words('someNotShown');
  const line = mk(doc, 'span', 'tk-note-cut', what);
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
    ...[othersButton(ctx, activeNode, shown?.others)].filter(Boolean).map((one) => barButton(doc, one)),
    ...researchLine(ctx, activeNode),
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
    const what = canHoldItems(activeNode)
      ? words('showing', { shown: shown.visibleCount, count: shown.totalCount })
      : words('filter');
    const text = [what, view.areaName, tags].filter(Boolean).join(' · ');
    parts.push(mk(doc, 'span', 'tk-note-filter', text));
    if (shown.canClear !== false) {
      parts.push(
        barButton(doc, { key: 'clear-filter', label: words('clearFilter'), text: words('clear'), run: onClearFilter }),
      );
    }
  }
  if (eff.isOverridden) {
    parts.push(mk(doc, 'span', 'tk-note-changed', words('shownNow', { layout: layoutName(eff.layout_mode) })));
    if (!activeNode._virtual) {
      parts.push(barButton(doc, { key: 'keep-view', label: words('keepView'), text: words('keep'), run: onKeepView }));
    }
    parts.push(
      barButton(doc, {
        key: 'reset-view',
        label: words('goBackSaved'),
        text: words('undo'),
        run: () => {
          keepFocus(ctx, 'reset-view', 'all-full-text');
          ctx.setOverride(null);
        },
      }),
    );
  }
  ui.subline.hidden = parts.length === 0;
  ui.subline.append(...parts);
}
