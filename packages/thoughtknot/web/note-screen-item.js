// The bar for the selected item of the note screen (#3352).

import { barButton, panelButton } from './note-screen-menus.js';
import { renderItemPanel } from './note-screen-panels.js';
import { pressDelete, removeChoices } from './note-screen-remove.js';
import { markUsed } from './note-screen-used.js';

/** Marks the selected item and shows its bar just above it. On a phone the bar takes the place of the bottom one. */
export function placeItemBar(ctx, screen) {
  const { doc, ui, local, hostEl } = ctx;
  markUsed(ctx);
  const view = screen.lastView;
  for (const el of ui.treeHost.querySelectorAll?.('.is-selected') || []) el.classList.remove('is-selected');
  const id = local.selectedNodeId;
  // While drawing, the phone bar keeps its Stop button.
  const drawing = Boolean(ctx.inkController?.getState().drawMode);
  const node = !drawing && id && id !== local.activeContainerId ? local.nodes.find((n) => n.id === id) : null;
  const el = node
    ? [...(ui.treeHost.querySelectorAll?.('[data-node-id]') || [])].find((x) => x.dataset.nodeId === id)
    : null;
  ui.itemBar.textContent = '';
  ui.itemBar.hidden = !el;
  hostEl.classList?.toggle('has-item', Boolean(el));
  if (!el || !view) return;
  el.classList.add('is-selected');
  const placement = local.placements.find(
    (p) => !p.deleted_at && p.parent_id === local.activeContainerId && p.child_id === id,
  );
  renderItemPanel(ctx, screen.body.item, { node, placement, eff: view.eff, run: screen.run });
  const choices = removeChoices(ctx, node, placement);
  const remove = barButton(doc, {
    key: 'item-bar-delete',
    label: 'Delete',
    text: 'Delete',
    iconName: 'bin',
    menu: choices.notes > 1,
    run: (button) => pressDelete(ctx, screen, { node, place: placement, button }),
  });
  remove.dataset.panel = 'remove';
  ui.itemBar.setAttribute('role', 'toolbar');
  ui.itemBar.setAttribute('aria-label', node.title || 'Selected item');
  ui.itemBar.append(
    barButton(doc, { key: 'item-open', label: 'Open', text: 'Open', iconName: 'open', run: () => ctx.openNote(id) }),
    barButton(doc, {
      key: 'item-details',
      label: 'Details and tags',
      text: 'Details',
      iconName: 'details',
      pressed: Boolean(local.detailsOpen),
      run: () => ctx.setDetails(!local.detailsOpen),
    }),
    panelButton(screen, doc, 'item-more', 'item', { label: 'More for this item', text: 'More', iconName: 'more' }),
    ...(choices.canDelete ? [remove] : []),
    barButton(doc, {
      key: 'item-clear',
      label: 'Unselect',
      iconName: 'close',
      run: () => {
        local.selectedNodeId = null;
        ctx.renderStage();
      },
    }),
  );
  if (local.bringIntoView === id) {
    local.bringIntoView = null;
    el.scrollIntoView?.({ block: 'center' });
  }
  holdBeside(ctx, el);
}

/** Keeps the bar next to its item while the note is scrolled or zoomed, and hides it when the item is out of sight. */
function holdBeside(ctx, el) {
  const { ui, hostEl } = ctx;
  const a = el.getBoundingClientRect?.();
  const s = ui.scroll.getBoundingClientRect?.();
  const h = hostEl.getBoundingClientRect?.();
  if (!a || !s || !h) return;
  const phone = h.width <= 700;
  ui.itemBar.style.visibility = !phone && (a.bottom < s.top || a.top > s.bottom) ? 'hidden' : '';
  const barH = ui.itemBar.offsetHeight || 52;
  const barW = ui.itemBar.offsetWidth || 240;
  const above = a.top - barH - 6;
  const top = above >= s.top ? above : Math.min(a.bottom + 6, s.bottom - barH - 8);
  ui.itemBar.style.top = `${Math.round(Math.max(s.top, top) - h.top)}px`;
  ui.itemBar.style.left = `${Math.round(Math.max(8, Math.min(a.right - barW, s.right - barW - 8) - h.left))}px`;
}

export function followItem(ctx) {
  const id = ctx.local.selectedNodeId;
  const el = id && !ctx.ui.itemBar.hidden ? ctx.ui.treeHost.querySelector?.('.is-selected') : null;
  if (el) holdBeside(ctx, el);
}
