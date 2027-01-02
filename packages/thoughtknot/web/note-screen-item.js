// The bar for the selected item of the note screen (#3352).

import { isFixed, isShownInWords, lineAt } from './note-embed-line.js';
import { boxOf } from './item-size.js';
import { everythingButton } from './less-on-screen.js';
import { arrangeStops, focusStop, isShut } from './note-screen-keys.js';
import { hintNoteKeys } from './note-screen-actions.js';
import { whatIsAt } from './note-screen-drag.js';
import { canMove, moveRows } from './note-screen-move.js';
import { barButton, isMac, keepFocus, mk, panelButton, placeBeside, withKeys } from './note-screen-menus.js';
import { nameNewNote } from './note-new-button.js';
import { endNaming, nameGroup } from './note-screen-group.js';
import { drawPicked, holderOf, placeOf, startPicking } from './note-screen-pick.js';
import { isSaving } from './save-this.js';
import { renderItemPanel } from './note-screen-panels.js';
import { deleteWord, pressDelete, removeChoices, ungroups } from './note-screen-remove.js';
import { litPicked } from './note-links.js';
import { litOverview } from './note-overview.js';
import { followSizer, showSizer } from './note-screen-sizer.js';
import { isGroup } from './note-screen-used.js';
import { markUsed } from './note-used-list.js';
import { editRow } from './note-table.js';
import { styleButtons } from './note-theme-panel.js';
import { placeToast } from './toast-place.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenItem', {
  selectedItem: 'Selected item',
  open: 'Open',
  enter: '⌘ Enter',
  editWords: 'Edit the words',
  edit: 'Edit',
  detailsTags: 'Details and tags',
  details: 'Details',
  moreItem: 'More for this item',
  more: 'More',
  unselect: 'Unselect',
  moveIt: 'Move. Drag it, or press for more ways',
  move: 'Move',
  howToMove: 'Drag the item or this button. To put it inside another note, hold it there.',
  alt: 'Alt',
  moveKeys: 'With the keyboard: {keys} and an arrow.',
});

/** The selected item on the page. One that shows twice is the one that was pressed, also after it is drawn again. */
function findShown({ ui, local }, id) {
  const all = [...(ui.treeHost.querySelectorAll?.('[data-node-id]') || [])].filter((x) => x.dataset.nodeId === id);
  const pressed = all.find((x) => x.contains?.(local.pressed));
  if (pressed) Object.assign(local, { selectedIn: holderOf(pressed), selectedLine: lineAt(pressed) });
  const near = all.filter((x) => holderOf(x) === local.selectedIn);
  // What is gone to from somewhere else is the item.
  const line = local.bringIntoView === id ? undefined : local.selectedLine;
  return pressed || near.find((x) => lineAt(x) === line) || near[0] || all[0] || null;
}

/** In a table the bar stands at the foot, because beside a row it would lie on top of the next one. */
function placeBar(ctx, el) {
  const isRow = el.tagName === 'TR';
  ctx.ui.itemBar.classList.toggle('is-row', isRow);
  if (isRow) Object.assign(ctx.ui.itemBar.style, { top: '', left: '', visibility: '' });
  // Beside what is seen of it, when it has a height of its own.
  else placeBeside(ctx, { getBoundingClientRect: () => boxOf(el) });
}

/**
 * Draws the bar of the selected item. The focus goes back to the button that had it. When that is gone, as after the
 * item is deleted, it goes to the item that is in its place now.
 */
export function placeItemBar(ctx, screen, { onlyMoved = false } = {}) {
  const { doc, ui, local } = ctx;
  const at = doc.activeElement;
  if (at && ui.itemBar.contains?.(at)) local.barKey = at.dataset?.k || '';
  drawBar(ctx, screen, onlyMoved);
  placeToast();
  nameNewNote(ctx);
  // A long note is drawn in several steps, and the item may not be there yet.
  if (local.barKey === undefined || local.renderer?._queue?.length > 0) return;
  const key = local.barKey;
  delete local.barKey;
  const now = doc.activeElement;
  if (now && now !== doc.body && now.isConnected !== false) return;
  const button = ui.itemBar.hidden ? null : ui.itemBar.querySelector?.(`[data-k="${key}"]`);
  button?.focus({ preventScroll: true });
  // A bar that is out of sight, next to an item that moved far, takes no focus.
  if (!button || doc.activeElement !== button) focusStop(ctx);
}

/** The button that shows an item can be moved. It is dragged like the item itself, and a press lists the other ways. */
function moveButton(ctx, screen, { node, place, from, inWords, el }) {
  const canDrag = Boolean(whatIsAt(ctx, el));
  ctx.hostEl.classList?.toggle('can-move', canDrag);
  if (inWords || !canMove(ctx, [node])) return [];
  const { doc } = ctx;
  const body = screen.body.move;
  screen.fill.move = () => {
    body.textContent = '';
    if (canDrag) body.append(mk(doc, 'p', 'tk-nm-note', say('howToMove')));
    body.append(mk(doc, 'p', 'tk-nm-note', say('moveKeys', { keys: isMac() ? '⌥' : say('alt') })));
    const places = place ? [place] : [];
    moveRows(ctx, body, { nodes: [node], places, from, target: 'move', run: screen.run });
  };
  // It can stay open after a choice, and then it has to show that one.
  if (screen.panels.current() === 'move') keepFocus(doc, body, screen.fill.move);
  return [panelButton(screen, doc, 'item-move', 'move', { label: say('moveIt'), text: say('move'), iconName: 'move' })];
}

/** Marks the selected item and shows its bar just above it. On a phone the bar takes the place of the bottom one. */
function drawBar(ctx, screen, onlyMoved) {
  const { doc, ui, local, hostEl } = ctx;
  ctx.drawMarks?.({ onlyMoved });
  if (!onlyMoved) markUsed(ctx);
  litPicked(ctx);
  litOverview(ctx);
  arrangeStops(ctx, { onlyMoved });
  const view = screen.lastView;
  const naming = local.nameNext;
  local.nameNext = null;
  for (const el of ui.treeHost.querySelectorAll?.('.is-selected') || []) el.classList.remove('is-selected');
  endNaming(ctx);
  showSizer(ctx, null);
  if (drawPicked(ctx, screen)) return;
  const id = local.selectedNodeId;
  // While drawing, the phone bar keeps its Stop button.
  const drawing = Boolean(ctx.inkController?.getState().drawMode);
  const node = !drawing && id && id !== local.activeContainerId ? local.nodes.find((n) => n.id === id) : null;
  const el = node ? findShown(ctx, id) : null;
  ui.itemBar.textContent = '';
  ui.itemBar.hidden = !el;
  ui.itemBar.style.visibility = '';
  hostEl.classList?.toggle('has-item', Boolean(el));
  if (!el || !view) return;
  el.classList.add('is-selected');
  // What is shown in the words of a note has no place among its items, also when it is one of those as well.
  const inWords = isShownInWords(el);
  const placeIn = (note) => (inWords ? null : placeOf(local, note, id));
  // An item shown inside another note or a group is taken out of that one, not out of the open note.
  const holder = local.nodes.find((n) => n.id === holderOf(el) && n.id !== local.activeContainerId);
  const placement = holder ? null : placeIn(local.activeContainerId);
  const place = holder ? placeIn(holder.id) : placement;
  const pick = ctx.userApi() && place ? () => startPicking(ctx, place.parent_id, id) : null;
  const panel = { node, placement, place, from: holder, pick, eff: view.eff, run: screen.run, inWords };
  // What is typed to save the item under stays when the notes are read again.
  screen.fill.item = () =>
    isSaving(ctx, screen.body.item, id) ||
    keepFocus(doc, screen.body.item, () => renderItemPanel(ctx, screen.body.item, panel));
  screen.fill.item();
  const choices = removeChoices(ctx, node, place);
  const word = deleteWord(local, node);
  const remove = barButton(doc, {
    key: 'item-bar-delete',
    label: word,
    text: word,
    iconName: ungroups(local, node) ? 'group' : 'bin',
    menu: choices.notes > 1,
    run: (button) => pressDelete(ctx, screen, { node, place, from: holder, button }),
  });
  remove.dataset.panel = 'remove';
  ui.itemBar.setAttribute('role', 'toolbar');
  ui.itemBar.setAttribute('aria-label', node.title || say('selectedItem'));
  ui.itemBar.append(
    withKeys(
      barButton(doc, {
        key: 'item-open',
        label: say('open'),
        text: say('open'),
        iconName: 'open',
        run: () => ctx.openNote(id),
      }),
      ...(el.tagName === 'TR' || isGroup(node)
        ? ['Control+Enter Meta+Enter', isMac() ? say('enter') : 'Ctrl+Enter']
        : ['Enter']),
    ),
    ...(ctx.canEditWords(node) && !isFixed(el) && !isShut(el)
      ? [
          withKeys(
            barButton(doc, {
              key: 'item-edit',
              label: say('editWords'),
              text: say('edit'),
              iconName: 'edit',
              run: () => (el.tagName === 'TR' ? editRow(el) : ctx.editWords(id, { el })),
            }),
            el.tagName === 'TR' || isGroup(node) ? 'Enter' : 'F2',
          ),
        ]
      : []),
    ...moveButton(ctx, screen, { node, place, from: place?.parent_id || local.activeContainerId, inWords, el }),
    ...styleButtons(ctx, el),
    barButton(doc, {
      key: 'item-details',
      label: say('detailsTags'),
      text: say('details'),
      iconName: 'details',
      pressed: Boolean(local.detailsOpen),
      run: () => ctx.setDetails(!local.detailsOpen),
    }),
    panelButton(screen, doc, 'item-more', 'item', { label: say('moreItem'), text: say('more'), iconName: 'more' }),
    // Deleting it here would delete the original, and not the line that shows it.
    ...(choices.canDelete && !inWords ? [remove] : []),
    everythingButton(doc, 'item-everything'),
    barButton(doc, {
      key: 'item-clear',
      label: say('unselect'),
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
    // The keyboard goes on from what was gone to, unless something has the focus already.
    local.stop = { id, holder: holderOf(el), line: lineAt(el), isFocused: true };
    arrangeStops(ctx);
  }
  placeBar(ctx, el);
  showSizer(ctx, el);
  if (screen.panels.current() === 'style') screen.fill.style?.();
  nameGroup(ctx, node, el, naming === id);
  hintNoteKeys(ctx);
}

export function followItem(ctx) {
  // A long note is drawn in several steps, and what is selected may not be there yet. It gets its place at the end.
  if (ctx.local.renderer?._queue.length > 0) return;
  const id = ctx.local.selectedNodeId;
  const el = id && !ctx.ui.itemBar.hidden ? ctx.ui.treeHost.querySelector?.('.is-selected') : null;
  if (el) placeBar(ctx, el);
  followSizer(ctx);
  ctx.followMark?.();
}

/**
 * The bar of an item can grow after it got its place, as when Accessibility view writes names beside the icons. The bar
 * of the note grows with bigger words, and a message has its place under it.
 */
export function watchBar(ctx) {
  const { ResizeObserver: Watch } = globalThis;
  if (!Watch) return;
  const { itemBar, toolbar } = ctx.ui;
  new Watch(() => followItem(ctx)).observe(itemBar);
  new Watch(() => ctx.hostEl.style.setProperty('--note-bar', `${toolbar.offsetHeight || 60}px`)).observe(toolbar);
}
