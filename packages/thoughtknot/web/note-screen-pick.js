// Selecting several items on the note screen, and putting them in a titled group (#3366). A press with Shift, Ctrl or
// Command adds an item, and so does Shift and Space on the keyboard. On a touch screen, Select in an item's menu starts it.

import { findBy } from './list-index.js';
import { isShownInWords } from './note-embed-line.js';
import { fillSetMany } from './note-many.js';
import { barButton, menuHeading, mk } from './note-screen-menus.js';
import { moveRows } from './note-screen-move.js';
import { isBehind, undoThis } from './note-screen-undo.js';
import { showsOthers } from './note-views.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenPick', {
  sameNote: 'Select items that are in the same note.',
  inWords: "This is shown in the words, so it can't be selected with others.",
  fromArea: '"{name}" shows here because it belongs to this topic, so it can\'t be grouped.',
  grouped: {
    one: '{count} item is in a new group. Give it a name.',
    other: '{count} items are in a new group. Give it a name.',
  },
  selected: { one: '{count} selected', other: '{count} selected' },
  pressItems: 'Press items to select',
  groupThese: 'Put these in a group',
  group: 'Group',
  moveThese: 'Move these',
  move: 'Move',
  setThese: 'Set a field on these',
  set: 'Set',
  unselectAll: 'Unselect all',
  selectedItems: 'Selected items',
});

const SHOWN_MS = 10_000;
export const ITEM = '[data-node-id]';
export const CONTROL = 'a, button, summary, select, input, textarea, audio, video';

/** The note or group that an item is drawn in. */
export const holderOf = (el) => el.parentElement?.closest?.(ITEM)?.dataset.nodeId;

/** The place of an item in the note that it is drawn in. What a note shows of another one has none there (#3841). */
export const placeOf = (local, holder, id) =>
  showsOthers(local, holder)
    ? undefined
    : findBy(local.placements, 'child_id', id).find((p) => !p.deleted_at && p.parent_id === holder);

/** Only the user can group, so an assistant's window has nothing to select several items for. */
export const canPick = (ctx) => Boolean(ctx.userApi()) && !ctx.inkController?.getState().drawMode;

export function stopPicking(ctx) {
  ctx.local.picked = null;
  ctx.drawItemBar();
}

export function startPicking(ctx, holder, id) {
  Object.assign(ctx.local, { picked: { holder, ids: [id], many: true }, selectedNodeId: null });
  ctx.drawItemBar();
}

/** Adds an item to the selected ones, or takes it off. All of them have to be in one note or group. */
function toggle(ctx, target) {
  const { local, ui } = ctx;
  const pressed = target.closest?.(ITEM);
  if (!pressed) return;
  const first = ui.treeHost.querySelector?.('.is-selected');
  const start = first
    ? { holder: holderOf(first), ids: [first.dataset.nodeId] }
    : { holder: holderOf(pressed), ids: [] };
  const picked = local.picked || start;
  // A press inside a note that is one of the choices means that note.
  let el = pressed;
  while (el && holderOf(el) !== picked.holder) el = el.parentElement?.closest?.(ITEM);
  if (!el || !holderOf(el)) return void ctx.setStatus(say('sameNote'));
  const id = el.dataset.nodeId;
  if (isShownInWords(el)) return void ctx.setStatus(say('inWords'));
  if (!placeOf(local, picked.holder, id)) {
    const name = local.nodes.find((n) => n.id === id)?.title || untitled();
    return void ctx.setStatus(say('fromArea', { name }));
  }
  const ids = picked.ids.includes(id) ? picked.ids.filter((one) => one !== id) : [...picked.ids, id];
  local.picked = ids.length > 0 || picked.many ? { ...picked, ids } : null;
  local.selectedNodeId = null;
  ctx.drawItemBar();
}

/** Puts the selected items in a new group, which is then ready to be named. */
async function groupPicked(ctx, { holder, ids }) {
  const { local } = ctx;
  const places = ids.map((id) => placeOf(local, holder, id)).map(({ id, rev }) => ({ id, rev }));
  let out;
  try {
    out = await ctx.userApi()(`${ctx.coreBase()}/groups`, { method: 'POST', body: { parent_id: holder, places } });
  } catch (err) {
    // What is on the screen may be out of date, so the next try starts from what is there now.
    await ctx.loadStage();
    throw err;
  }
  Object.assign(local, { picked: null, selectedNodeId: out.group.id, nameNext: out.group.id });
  await ctx.loadStage();
  await ctx.onChecked().catch(() => {});
  showUndoToast({
    doc: ctx.doc,
    hostEl: ctx.hostEl,
    message: say('grouped', { count: out.count }),
    onUndo: undoThis(ctx),
    durationMs: SHOWN_MS,
  });
}

/** Fills the menu of the selected items with the ways to move them. */
function showMoves(ctx, screen) {
  const { local } = ctx;
  // They were let go of while this was open.
  if (!local.picked?.ids.length) return;
  const { holder, ids } = local.picked;
  const body = screen.body.item;
  body.textContent = '';
  body.appendChild(menuHeading(ctx.doc, say('selected', { count: ids.length })));
  const nodes = ids.map((id) => local.nodes.find((n) => n.id === id)).filter(Boolean);
  const places = ids.map((id) => placeOf(local, holder, id));
  const what = { nodes, places, from: holder };
  ctx.sizeRow(body, 'pick', what);
  if (what.places.length > 0) ctx.styleRow(body, what);
  const el = ctx.ui.treeHost.querySelector?.('.is-picked');
  ctx.miniRows(body, { el, what, key: 'pick', run: screen.run });
  moveRows(ctx, body, { nodes, places, from: holder, target: 'pick', run: screen.run });
}

/** Marks the selected items and shows their bar at the foot of the screen. Returns whether there are any. */
export function drawPicked(ctx, screen) {
  const { doc, local, ui, hostEl } = ctx;
  hostEl.classList?.toggle('can-drag', canPick(ctx));
  const all = [...(ui.treeHost.querySelectorAll?.(ITEM) || [])];
  for (const el of all) el.classList.remove('is-picked');
  ui.itemBar.classList.remove('is-foot');
  if (!local.picked) return false;
  const { holder, many } = local.picked;
  const shown = all.filter(
    (el) => holderOf(el) === holder && !isShownInWords(el) && local.picked.ids.includes(el.dataset.nodeId),
  );
  const ids = local.picked.ids.filter(
    (id) => shown.some((el) => el.dataset.nodeId === id) && placeOf(local, holder, id),
  );
  // They were removed, or another note is open.
  if (!canPick(ctx) || (ids.length === 0 && !many) || !all.some((el) => el.dataset.nodeId === holder)) {
    local.picked = null;
    return false;
  }
  local.picked = { ...local.picked, ids };
  for (const el of shown) el.classList.add('is-picked');
  const count = mk(
    doc,
    'span',
    'tk-pick-count',
    ids.length > 0 ? say('selected', { count: ids.length }) : say('pressItems'),
  );
  count.setAttribute('role', 'status');
  const group = barButton(doc, {
    key: 'pick-group',
    label: say('groupThese'),
    text: say('group'),
    iconName: 'group',
    run: () => screen.run(() => groupPicked(ctx, local.picked)),
  });
  group.disabled = ids.length === 0;
  screen.fill.item = () => showMoves(ctx, screen);
  const move = barButton(doc, {
    key: 'pick-move',
    label: say('moveThese'),
    text: say('move'),
    iconName: 'open',
    menu: true,
    run: (button) => screen.panels.toggle('item', button),
  });
  move.dataset.panel = 'item';
  move.disabled = ids.length === 0;
  const { ids: now } = local.picked;
  const nodesNow = () => now.map((id) => local.nodes.find((n) => n.id === id)).filter(Boolean);
  screen.fill.set = () => fillSetMany(ctx, screen.body.set, nodesNow);
  const set = barButton(doc, {
    key: 'pick-set',
    label: say('setThese'),
    text: say('set'),
    iconName: 'edit',
    menu: true,
    run: (button) => screen.panels.toggle('set', button),
  });
  set.dataset.panel = 'set';
  set.disabled = ids.length === 0;
  const done = barButton(doc, {
    key: 'pick-done',
    label: say('unselectAll'),
    iconName: 'close',
    run: () => stopPicking(ctx),
  });
  ui.itemBar.textContent = '';
  ui.itemBar.hidden = false;
  ui.itemBar.classList.add('is-foot');
  Object.assign(ui.itemBar.style, { top: '', left: '', visibility: '' });
  ui.itemBar.setAttribute('role', 'toolbar');
  ui.itemBar.setAttribute('aria-label', say('selectedItems'));
  ui.itemBar.append(count, group, move, set, done);
  hostEl.classList?.toggle('has-item', true);
  return true;
}

export function bindPicking(ctx) {
  const { doc, local, ui, hostEl } = ctx;
  const wants = (ev) => {
    if (!canPick(ctx) || ev.target?.closest?.(CONTROL)) return false;
    if (local.picked) return true;
    // On the open note's own words, Shift and a press selects text, as anywhere else.
    if (ev.target?.closest?.(ITEM)?.classList.contains('is-root')) return false;
    return Boolean(ev.shiftKey || ev.ctrlKey || ev.metaKey);
  };
  const take = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  // Without this a press would put the cursor in a title, or select the words in between.
  ui.treeHost.addEventListener?.('mousedown', (ev) => wants(ev) && ev.preventDefault(), true);
  ui.treeHost.addEventListener?.(
    'click',
    (ev) => {
      local.pressed = ev.target;
      if (!wants(ev)) return;
      take(ev);
      toggle(ctx, ev.target);
    },
    true,
  );
  ui.treeHost.addEventListener?.(
    'keydown',
    (ev) => {
      const at = ev.target;
      const onItem = at?.dataset?.nodeId || at?.classList?.contains('tk-container-title');
      const isPicking = local.picked ? ev.key === ' ' || ev.key === 'Enter' : ev.key === ' ' && ev.shiftKey;
      if (!isPicking || !onItem || at.isContentEditable || ev.ctrlKey || ev.metaKey || !canPick(ctx)) return;
      take(ev);
      const el = at.closest(ITEM);
      const { nodeId: id } = el.dataset;
      // The arrows selected this one already, so it is the first of several.
      if (local.picked || local.selectedNodeId !== id || !placeOf(local, holderOf(el), id)) toggle(ctx, at);
      else startPicking(ctx, holderOf(el), id);
    },
    true,
  );
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (ev.key !== 'Escape' || !local.picked || ev.defaultPrevented || !hostEl.getClientRects?.().length) return;
      // An open menu, or a window on top of this screen, closes first.
      if (ctx.screen?.panels.current() || isBehind(doc, hostEl)) return;
      take(ev);
      stopPicking(ctx);
    },
    true,
  );
}
