// The bar for the selected item of the note screen (#3352).

import { arrangeStops } from './note-screen-keys.js';
import { barButton, isMac, panelButton, withKeys } from './note-screen-menus.js';
import { endNaming, nameGroup } from './note-screen-group.js';
import { drawPicked, holderOf, startPicking } from './note-screen-pick.js';
import { renderItemPanel } from './note-screen-panels.js';
import { deleteWord, pressDelete, removeChoices } from './note-screen-remove.js';
import { markUsed } from './note-screen-used.js';

/** The selected item on the page. One that shows twice is the one that was pressed, also after it is drawn again. */
function findShown({ ui, local }, id) {
  const all = [...(ui.treeHost.querySelectorAll?.('[data-node-id]') || [])].filter((x) => x.dataset.nodeId === id);
  const pressed = all.find((x) => x.contains?.(local.pressed));
  if (pressed) local.selectedIn = holderOf(pressed);
  return pressed || all.find((x) => holderOf(x) === local.selectedIn) || all[0] || null;
}

/** Marks the selected item and shows its bar just above it. On a phone the bar takes the place of the bottom one. */
export function placeItemBar(ctx, screen) {
  const { doc, ui, local, hostEl } = ctx;
  markUsed(ctx);
  arrangeStops(ctx);
  const view = screen.lastView;
  const naming = local.nameNext;
  local.nameNext = null;
  for (const el of ui.treeHost.querySelectorAll?.('.is-selected') || []) el.classList.remove('is-selected');
  endNaming(ctx);
  if (drawPicked(ctx, screen)) return;
  const id = local.selectedNodeId;
  // While drawing, the phone bar keeps its Stop button.
  const drawing = Boolean(ctx.inkController?.getState().drawMode);
  const node = !drawing && id && id !== local.activeContainerId ? local.nodes.find((n) => n.id === id) : null;
  const el = node ? findShown(ctx, id) : null;
  ui.itemBar.textContent = '';
  ui.itemBar.hidden = !el;
  hostEl.classList?.toggle('has-item', Boolean(el));
  if (!el || !view) return;
  el.classList.add('is-selected');
  const placeIn = (note) => local.placements.find((p) => !p.deleted_at && p.parent_id === note && p.child_id === id);
  // An item shown inside another note or a group is taken out of that one, not out of the open note.
  const holder = local.nodes.find((n) => n.id === holderOf(el) && n.id !== local.activeContainerId);
  const placement = holder ? null : placeIn(local.activeContainerId);
  const place = holder ? placeIn(holder.id) : placement;
  const pick = ctx.userApi() && place ? () => startPicking(ctx, place.parent_id, id) : null;
  const panel = { node, placement, place, from: holder, pick, eff: view.eff, run: screen.run };
  screen.fill.item = () => renderItemPanel(ctx, screen.body.item, panel);
  screen.fill.item();
  const choices = removeChoices(ctx, node, place);
  const word = deleteWord(local, node);
  const remove = barButton(doc, {
    key: 'item-bar-delete',
    label: word,
    text: word,
    iconName: word === 'Delete' ? 'bin' : 'group',
    menu: choices.notes > 1,
    run: (button) => pressDelete(ctx, screen, { node, place, from: holder, button }),
  });
  remove.dataset.panel = 'remove';
  ui.itemBar.setAttribute('role', 'toolbar');
  ui.itemBar.setAttribute('aria-label', node.title || 'Selected item');
  ui.itemBar.append(
    withKeys(
      barButton(doc, { key: 'item-open', label: 'Open', text: 'Open', iconName: 'open', run: () => ctx.openNote(id) }),
      'Control+Enter Meta+Enter',
      isMac() ? '⌘ Enter' : 'Ctrl+Enter',
    ),
    ...(ctx.canEditWords(node)
      ? [
          withKeys(
            barButton(doc, {
              key: 'item-edit',
              label: 'Edit the words',
              text: 'Edit',
              iconName: 'edit',
              run: () => ctx.editWords(id, { el }),
            }),
            'Enter',
          ),
        ]
      : []),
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
  nameGroup(ctx, node, el, naming === id);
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
