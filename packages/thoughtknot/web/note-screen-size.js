// Choosing how big an item is (#3398): by its corner, from the Size menu, and with Alt, Shift and the arrow keys. A
// size on a narrow screen is kept apart, so it changes nothing on a wide one. Each is one step of Undo.

import {
  ACROSS,
  HEIGHT,
  acrossIn,
  boxOf,
  heightIn,
  lookOf,
  naturalHeight,
  roomAround,
  shrinks,
  sizePatch,
  slotOf,
  trySize,
} from './item-size.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { canPick, holderOf, ITEM } from './note-screen-pick.js';
import { whatIsAt } from './note-screen-drag.js';
import { orderFor, placeIn } from './note-screen-order.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const SHOWN_MS = 10_000;
/** As in the style sheet, where the gaps of a small grid leave room for its items. */
const gapOf = (body) =>
  Math.min(10 * (Number(body.style.getPropertyValue?.('--tk-space')) || 1), body.clientWidth * 0.025);
/** One step with the arrow keys, and how close to the height of the contents a drag goes back to fitting them. */
const STEP = 40;
const NEAR = 10;
const SLIP = 5;
const NAMES = new Map([
  [3, 'Quarter'],
  [4, 'Third'],
  [6, 'Half'],
  [8, 'Two thirds'],
  [9, 'Three quarters'],
  [ACROSS, 'Full width'],
]);
const CHOICES = Object.freeze({ wide: [...NAMES.keys()], middle: [6, 8, ACROSS], narrow: [6, ACROSS] });

const elOf = ({ ui }, { nodes, from }) =>
  [...(ui.treeHost.querySelectorAll?.(ITEM) ?? [])].find(
    (el) => el.dataset.nodeId === nodes[0].id && holderOf(el) === from,
  );

/** The place of an item as it is now. One that an area only lists has none, and shows as one without a size. */
const placeNow = ({ local }, from, id) => placeIn(local, from, id) ?? {};

/** What can be made larger or smaller, with the room around it, or null. */
export function sizable(ctx, el) {
  const room = el && el.tagName !== 'TR' && canPick(ctx) ? roomAround(el) : null;
  const what = room && whatIsAt(ctx, el);
  return what && ctx.local.nodes.some((n) => n.id === what.from) ? { ...room, what, el } : null;
}

function wordsFor({ nodes }, { across, height, over, mini, hide }) {
  const isOne = nodes.length === 1;
  const name = isOne ? `"${nodes[0].title || 'Untitled'}"` : `${nodes.length} items`;
  const width = `${across === 3 || across === 4 ? 'a ' : ''}${NAMES.get(across)?.toLowerCase()}`;
  const parts = [
    mini && (isOne ? 'shows only its title' : 'show only their titles'),
    mini === null && (isOne ? 'shows in full' : 'show in full'),
    hide && `${isOne ? 'is' : 'are'} hidden when space is narrow`,
    hide === null && across === undefined && `${isOne ? 'shows' : 'show'} when space is narrow too`,
    across && `${isOne ? 'is' : 'are'} now ${across === ACROSS ? 'the full width' : `${width} of the width`}`,
    across === null && (isOne ? 'has an automatic width' : 'have an automatic width'),
    height === null && (isOne ? 'fits its contents' : 'fit their contents'),
    height === 'row' && (isOne ? 'matches its row' : 'match their row'),
    Number.isFinite(height) && `${isOne ? 'is' : 'are'} now ${height} high`,
    over === 'scroll' && (isOne ? 'scrolls' : 'scroll'),
    over === 'zoom' && (isOne ? 'shrinks to fit' : 'shrink to fit'),
  ];
  return `${name} ${parts.filter(Boolean).join(' and ')}.`;
}

/** Saves a size for items of one note. `tier` says how much room there was when it was chosen. */
export async function saveSize(ctx, { what, tier, el }, change) {
  const { doc, hostEl } = ctx;
  const { from, nodes } = what;
  const frame = el.parentElement.closest(ITEM);
  const [places, items] = [[], []];
  for (const { id } of nodes) {
    const place = placeIn(ctx.local, from, id);
    const patch = sizePatch(place ?? {}, change, tier === 'narrow');
    if (place) places.push({ id: place.id, rev: place.rev, patch });
    else items.push({ item: id, patch });
  }
  const order =
    items.length > 0
      ? orderFor(
          ctx,
          frame,
          items.map(({ item }) => item),
        )
      : null;
  const columns = frame.classList.contains('layout-columns');
  const body = { in: from, places, items, columns, ...(order ? { order } : {}) };
  try {
    await ctx.userApi()(`${ctx.coreBase()}/groups/size`, { method: 'POST', body });
    // Nothing stays selected that can't be seen.
    if (change.hide && el.parentElement.parentElement.dataset.room === 'narrow') ctx.local.selectedNodeId = null;
  } finally {
    // What is on the screen may be out of date, so the next try starts from what is there now.
    await ctx.loadStage();
  }
  await ctx.onChecked().catch(() => {});
  showUndoToast({
    ...{ doc, hostEl, durationMs: SHOWN_MS, onUndo: undoThis(ctx) },
    message: wordsFor(what, change),
  });
}

const setSize = (ctx, it, change) => ctx.screen.run(() => saveSize(ctx, it, change));

/** The sizes to choose from. `it` is what they are for. */
function fillSizes(ctx, body, it) {
  const { doc } = ctx;
  const { what, mode, tier, el } = it;
  body.textContent = '';
  const looks = what.nodes.map(({ id }) => lookOf(placeNow(ctx, what.from, id)));
  const all = (test) => looks.every(test);
  const row = (key, label, change, { hint = null, checked, at = it } = {}) =>
    menuRow(doc, { key: `size-${key}`, label, hint, checked, run: () => setSize(ctx, at, change) });
  const isNarrow = tier === 'narrow';
  body.append(menuHeading(doc, isNarrow ? 'Width when space is narrow' : 'Width'));
  if (mode === 'grid') {
    const seg = mk(doc, 'div', 'tk-nm-seg is-widths');
    for (const across of CHOICES[tier]) {
      const checked = all((look) => acrossIn(look, tier) === across);
      const change = { across, ...(isNarrow ? { hide: null } : {}) };
      seg.append(row(`across-${across}`, NAMES.get(across), change, { checked }));
    }
    body.append(seg);
  } else {
    body.append(mk(doc, 'p', 'tk-nm-note', 'This layout sets the width. Choose Grid as the layout to set your own.'));
  }
  const hideRow = (at) => {
    const checked = all(({ narrow }) => narrow.hide);
    // Pressed again, it shows as before.
    body.append(row('hide', 'Hide', { hide: checked ? null : true }, { at, checked, hint: 'a button shows it' }));
  };
  if (isNarrow) hideRow(it);
  const heights = looks.map((look) => heightIn(look, tier));
  const fixed = heights.find((h) => Number.isFinite(h));
  body.append(
    menuHeading(doc, isNarrow ? 'Height when space is narrow' : 'Height'),
    row('fit', 'Fit the contents', { height: null }, { hint: 'always', checked: heights.every((h) => h === null) }),
  );
  if (mode === 'grid' && !isNarrow) {
    body.append(row('row', 'Match the row', { height: 'row' }, { checked: heights.every((h) => h === 'row') }));
  }
  const now = Math.round(Math.max(HEIGHT.least, Math.min(fixed ?? Math.min(naturalHeight(el), 360), HEIGHT.most)));
  const isFixed = heights.every((h) => Number.isFinite(h));
  body.append(row('fixed', 'Fixed', { height: now }, { hint: isFixed ? `${fixed} high` : null, checked: isFixed }));
  if (isFixed) {
    const isShrunk = looks.every((look) => shrinks(el, look, tier));
    body.append(
      menuHeading(doc, 'When there is too much inside'),
      row('scroll', 'Scroll', { over: 'scroll' }, { checked: !isShrunk }),
      row('zoom', 'Shrink to fit', { over: 'zoom' }, { checked: isShrunk }),
    );
  }
  if (isNarrow) return;
  const at = { ...it, tier: 'narrow' };
  body.append(menuHeading(doc, 'On phones and where space is narrow'));
  const widths = [
    [null, 'Automatic'],
    [6, 'Half'],
  ];
  for (const [across, label] of mode === 'grid' ? widths : []) {
    const checked = all(({ narrow }) => !narrow.hide && (across === 6) === (narrow.across === 6));
    const hint = across ? null : 'full width';
    body.append(row(`narrow-${across ?? 'auto'}`, label, { across, hide: null }, { at, checked, hint }));
  }
  hideRow(at);
}

function openSizes(ctx, it, button) {
  const { screen } = ctx;
  // The note can have been drawn again since, or have more or less room.
  screen.fill.size = () => {
    const now = sizable(ctx, elOf(ctx, it.what));
    fillSizes(ctx, screen.body.size, now ? { ...now, what: it.what } : it);
  };
  screen.panels.open('size', button);
}

/** The row in the menu of an item, or of several that are selected, that shows the sizes. */
export function sizeRow(ctx, body, target, what = null) {
  const el = what ? elOf(ctx, what) : ctx.ui.treeHost.querySelector?.('.is-selected');
  const it = sizable(ctx, el);
  if (!it) return;
  const { tier, mode } = it;
  const shown = what ?? it.what;
  const look = lookOf(placeNow(ctx, shown.from, shown.nodes[0].id));
  const height = heightIn(look, tier);
  const hint = [
    mode === 'grid' ? NAMES.get(acrossIn(look, tier))?.toLowerCase() : null,
    height === null ? 'fits its contents' : height === 'row' ? 'matches its row' : `${height} high`,
  ].filter(Boolean);
  const run = () => openSizes(ctx, { ...it, what: shown }, ctx.ui.itemBar.querySelector('[aria-expanded="true"]'));
  body.append(
    menuRow(ctx.doc, {
      key: `${target}-size`,
      label: 'Size',
      hint: shown.nodes.length === 1 ? hint.join(', ') : null,
      run,
    }),
  );
}

/** Makes an item one step wider or narrower, or higher or lower. Presses that come quickly are done one by one. */
export function sizeBy(ctx, readWhat, key) {
  const { local } = ctx;
  const go = () =>
    ctx.screen.run(async () => {
      const what = readWhat();
      const it = what && sizable(ctx, elOf(ctx, what));
      if (!it) return;
      const look = lookOf(placeNow(ctx, what.from, what.nodes[0].id));
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const fits = naturalHeight(it.el);
        const now = boxOf(it.el).height / scaleOf(it.el);
        const next = Math.round(
          Math.max(HEIGHT.least, Math.min(now + (key === 'ArrowUp' ? -STEP : STEP), HEIGHT.most)),
        );
        const isFit = heightIn(look, it.tier) !== null && Math.abs(next - fits) < STEP / 2;
        return saveSize(ctx, { ...it, what }, { height: isFit ? null : next });
      }
      if (it.mode !== 'grid') return;
      const now = acrossIn(look, it.tier);
      const list = CHOICES[it.tier];
      const across = key === 'ArrowRight' ? list.find((n) => n > now) : list.findLast((n) => n < now);
      if (across) await saveSize(ctx, { ...it, what }, { across });
    });
  local.arranging = (local.arranging ?? Promise.resolve()).then(go);
  return local.arranging;
}

/** How much larger things are on the screen than in the note, which can be zoomed. */
function scaleOf(el) {
  const slot = slotOf(el);
  return slot.getBoundingClientRect().width / slot.offsetWidth || 1;
}

/** Puts the corner on the selected item, or hides it. */
export function showSizer(ctx, el) {
  const { ui } = ctx;
  if (!ui.sizer) return;
  const it = sizable(ctx, el);
  ui.sizer.hidden = !it;
  ctx.local.sizing = it;
  if (!it) return;
  const name = it.what.nodes[0].title || 'Untitled';
  ui.sizer.setAttribute('aria-label', `Size of ${name}. Drag the corner, or press to choose`);
  ui.sizer.title = 'Drag to change the size, or press to choose';
  ui.sizer.classList.toggle('is-down', it.mode !== 'grid');
  followSizer(ctx);
}

/** Keeps the corner on its item while the note is scrolled. */
export function followSizer(ctx) {
  const { ui, hostEl, local } = ctx;
  if (!ui.sizer || ui.sizer.hidden || !local.sizing) return;
  const at = boxOf(local.sizing.el);
  const view = ui.scroll.getBoundingClientRect();
  const host = hostEl.getBoundingClientRect();
  const isOut = at.bottom < view.top + 8 || at.bottom > view.bottom + 8;
  ui.sizer.style.visibility = isOut ? 'hidden' : '';
  // All of it stays on the screen, or a phone would scroll sideways.
  ui.sizer.style.left = `${Math.round(Math.min(at.right - host.left - 24, host.width - 44))}px`;
  ui.sizer.style.top = `${Math.round(at.bottom - host.top - 24)}px`;
}

/** What a drag of the corner asks for. */
function sizeAt({ it, from, look }, x, y) {
  const { tier, mode, body } = it;
  const { scale, width, height, fits } = from;
  const change = {};
  if (mode === 'grid' && Math.abs(x - from.x) > SLIP) {
    const gap = gapOf(body);
    const part = (body.clientWidth + gap) / ACROSS;
    const want = (width + (x - from.x)) / scale;
    const far = (n) => Math.abs(n * part - gap - want);
    const across = CHOICES[tier].reduce((best, n) => (far(n) < far(best) ? n : best));
    if (across !== acrossIn(look, tier)) change.across = across;
  }
  if (Math.abs(y - from.y) > SLIP) {
    const want = Math.round(Math.max(HEIGHT.least, Math.min((height + (y - from.y)) / scale, HEIGHT.most)));
    const next = Math.abs(want - fits) < NEAR ? null : want;
    if (next !== heightIn(look, tier)) change.height = next;
  }
  return change;
}

/** The corner of the selected item. Dragging it changes the size, and a press shows the sizes to choose from. */
export function bindSizer(ctx) {
  const { doc, ui, hostEl, local } = ctx;
  const b = mk(doc, 'button', 'tk-sizer');
  Object.assign(b, { type: 'button', hidden: true });
  Object.assign(b.dataset, { k: 'item-size-corner', panel: 'size' });
  b.setAttribute('aria-haspopup', 'dialog');
  b.setAttribute('aria-expanded', 'false');
  ui.sizer = b;
  // For the menu of several items, which this module needs itself.
  ctx.sizeRow = (...given) => sizeRow(ctx, ...given);
  hostEl.appendChild(b);
  let drag = null;
  const show = (change) => {
    const { it, place } = drag;
    trySize(slotOf(it.el), { ...place, ...sizePatch(place, change, it.tier === 'narrow') });
    followSizer(ctx);
  };
  const end = () => {
    const was = drag;
    drag = null;
    hostEl.classList.remove('is-sizing');
    return was;
  };
  /** Nothing can be measured on an item that was drawn again meanwhile, so a drag of it ends without a change. */
  const isGone = () => drag.it.el.isConnected === false && Boolean(end());
  b.onclick = (ev) => {
    ev?.stopPropagation?.();
    const it = sizable(ctx, local.sizing?.el);
    if (it && !b.wasDragged) openSizes(ctx, it, b);
    b.wasDragged = false;
  };
  b.addEventListener('pointerdown', (ev) => {
    // A window that was made larger or smaller since can have another amount of room.
    const it = !ev.button && !drag ? sizable(ctx, local.sizing?.el) : null;
    if (!it) return;
    const place = placeNow(ctx, it.what.from, it.what.nodes[0].id);
    const { width, height } = boxOf(it.el);
    const from = { x: ev.clientX, y: ev.clientY, width, height, scale: scaleOf(it.el), fits: naturalHeight(it.el) };
    b.wasDragged = false;
    drag = { id: ev.pointerId, it, place, look: lookOf(place), from, change: {} };
    b.setPointerCapture?.(ev.pointerId);
  });
  b.addEventListener('pointermove', (ev) => {
    if (drag?.id !== ev.pointerId || isGone()) return;
    if (!b.wasDragged && Math.hypot(ev.clientX - drag.from.x, ev.clientY - drag.from.y) <= SLIP) return;
    b.wasDragged = true;
    hostEl.classList.add('is-sizing');
    drag.change = sizeAt(drag, ev.clientX, ev.clientY);
    show(drag.change);
  });
  b.addEventListener('pointerup', (ev) => {
    if (drag?.id !== ev.pointerId || isGone()) return;
    const { it, change } = end();
    if (Object.keys(change).length > 0) void setSize(ctx, it, change);
  });
  const stop = () => {
    if (!drag) return;
    show({});
    end();
  };
  b.addEventListener('pointercancel', (ev) => drag?.id === ev.pointerId && stop());
  // Nothing else may act on Escape while the corner is held, such as closing the screen.
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (!drag || ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      stop();
    },
    true,
  );
}
