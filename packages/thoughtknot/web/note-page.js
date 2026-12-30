// The top of an open note: its tags, fields and words, and one plain line when there is nothing to show (#3357).
// Every note uses it, whether or not it holds others.

import { renderExternalRefCard } from './altitude-and-media-ui.js';
import { extractContainerLeadInfo, renderContainerLeadBody } from './container-render-views.js';
import { renderUnifiedMultimediaBody } from './multimedia-block-view.js';
import { barButton, mk } from './note-screen-menus.js';
import { extractNodeTags, renderTagChips } from './tags-ui.js';

/** Only a note made to hold others can have items put in it, until step 2d of #3337. */
export const canHoldItems = (node) => node?.role !== 'element';

function hasBlocks(node) {
  try {
    const content = typeof node.content_json === 'string' ? JSON.parse(node.content_json) : node.content_json;
    return Array.isArray(content?.blocks) && content.blocks.length > 0;
  } catch {
    return false;
  }
}

/** Draws the open note's own part. `view` carries what the tree was drawn with: edges, strokes, zone and callbacks. */
export function renderNotePage(doc, node, frame, view) {
  const { callbacks } = view;
  const page = mk(doc, 'div', 'tk-note-page');
  const tags = extractNodeTags(node);
  if (tags.length > 0) {
    page.appendChild(renderTagChips({ doc, tags, readOnly: true, onClickTag: callbacks.onFilterByTag }));
  }
  if (node.kind === 'external_ref') {
    page.appendChild(renderExternalRefCard({ doc, node, callbacks }));
  } else if (!node._virtual) {
    // A summary folds away above the items, so it is not shown a second time here.
    const wordsBelow = canHoldItems(node) && extractContainerLeadInfo(node) && !hasBlocks(node);
    const body = renderUnifiedMultimediaBody({ ...view, doc, node, asPage: true, showBlocks: !wordsBelow });
    if (body.children.length > 0) page.appendChild(body);
  }
  if (page.children.length > 0) frame.appendChild(page);
  if (canHoldItems(node) && !hasBlocks(node)) renderContainerLeadBody(doc, node, frame);
}

/** Says why a page is blank and what can be done, once everything has been drawn. */
export function renderNothingHere(ctx, { activeNode, shown, isEmpty, onClearFilter }) {
  const { doc, ui } = ctx;
  if (!isEmpty) return;
  const box = mk(doc, 'div', 'tk-note-none');
  const say = (text) => box.appendChild(mk(doc, 'p', '', text));
  if (canHoldItems(activeNode) && shown?.hiddenCount > 0) {
    say('Nothing here matches.');
    if (shown.canClear !== false) {
      box.appendChild(
        barButton(doc, { key: 'none-clear', label: 'Clear the filter', text: 'Clear the filter', run: onClearFilter }),
      );
    }
  } else if (!canHoldItems(activeNode)) {
    if (ui.treeHost.querySelector?.('.tk-note-page')) return;
    say('There are no words in this note yet.');
  } else {
    say('Nothing is in this note yet. Add words, photos or notes, or drop them here.');
    box.appendChild(
      barButton(doc, {
        key: 'none-add',
        label: 'Add to this note',
        text: 'Add',
        iconName: 'add',
        cls: 'is-main',
        run: (el) => ctx.screen.panels.open('add', el),
      }),
    );
  }
  ui.treeHost.appendChild(box);
}

/** The line shown while a title could not be saved. The words stay until they are saved or let go. */
export function renderUnsaved(ctx) {
  const { doc, local } = ctx;
  const { unsaved } = local;
  if (!unsaved) return [];
  const drop = () => {
    local.unsaved = null;
    ctx.renderStage();
  };
  const again = async () => {
    // Read the note again first, because its version may be what was out of date.
    await ctx.loadStage();
    await ctx.saveTitle(unsaved.id, unsaved.title);
  };
  const copy = async () => {
    try {
      await globalThis.navigator.clipboard.writeText(unsaved.title);
      ctx.setStatus('Copied.');
    } catch {
      ctx.setStatus(`Copy this by hand: ${unsaved.title}`);
    }
  };
  const words = mk(doc, 'span', 'tk-note-unsaved', `Not saved: "${unsaved.title}"`);
  words.setAttribute('role', 'alert');
  words.title = unsaved.why;
  return [
    words,
    barButton(doc, { key: 'unsaved-again', label: 'Try to save again', text: 'Try again', run: () => void again() }),
    barButton(doc, { key: 'unsaved-copy', label: 'Copy the words', text: 'Copy', run: () => void copy() }),
    barButton(doc, { key: 'unsaved-drop', label: 'Let go of the words', text: 'Discard', run: drop }),
  ];
}

/** Opens a note at its top. Going back returns to the same place, with the item that was opened still selected. */
export function openNote(ctx, id, back) {
  const { local, ui } = ctx;
  const plain = local.nodes.find((n) => n.id === id)?.role === 'element';
  local.leftAt.set(local.activeContainerId, { top: ui.scroll.scrollTop, item: plain ? id : null });
  const was = (back && local.leftAt.get(id)) || { top: 0, item: null };
  Object.assign(local, { activeContainerId: id, selectedNodeId: was.item, activeOverride: null, returnTop: was.top });
  ui.scroll.scrollTop = 0;
  ctx.renderStage();
}

/** Puts the page back where it was, once it has been drawn. The keyboard carries on from the item that was opened. */
export function arrive(ctx) {
  const { local, ui } = ctx;
  if (local.returnTop === null) return;
  ui.scroll.scrollTop = local.returnTop;
  local.returnTop = null;
  (ui.treeHost.querySelector?.('.is-selected') || ui.scroll).focus?.({ preventScroll: true });
}

/** Saves a title. If that fails, the words are kept on screen until they are saved, copied or let go. */
export async function saveTitle(ctx, id, title) {
  const { local } = ctx;
  const node = local.nodes.find((n) => n.id === id);
  if (!node) return;
  try {
    await ctx.api(`${ctx.coreBase()}/nodes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { expected_rev: node.rev, patch: { title } },
    });
    if (local.unsaved?.id === id) local.unsaved = null;
    await ctx.loadStage();
  } catch (err) {
    local.unsaved = { id, title, why: err.message };
    ctx.renderStage();
  }
}
