// A drag with the mouse on the empty space of a note draws a box, and what it touches is selected (#3936). It never
// selects words. Fingers and pens scroll as before.

import { mk } from './note-screen-menus.js';
import { canPick, holderOf, ITEM, placeOf, stopPicking } from './note-screen-pick.js';

const { abs, hypot, min } = Math;
const SLIP = 4;

const touches = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Selects the items of the open note that the box touches. With Shift or ⌘ it adds to the ones selected already. */
function pickIn(ctx, box, isMore) {
  const { local, ui } = ctx;
  const holder = local.activeContainerId;
  const found = [...ui.treeHost.querySelectorAll(ITEM)]
    .filter((el) => holderOf(el) === holder && touches(box, el.getBoundingClientRect()))
    .map((el) => el.dataset.nodeId)
    .filter((id) => placeOf(local, holder, id));
  // An item selected with a plain press is one of the choices too.
  const one = local.selectedNodeId && placeOf(local, holder, local.selectedNodeId) ? [local.selectedNodeId] : [];
  const kept = !isMore ? [] : local.picked ? (local.picked.holder === holder ? local.picked.ids : []) : one;
  const ids = [...new Set([...kept, ...found])];
  if (ids.length === 0) return void (local.picked && stopPicking(ctx));
  Object.assign(local, { picked: { holder, ids, many: true }, selectedNodeId: null });
  ctx.drawItemBar();
}

export function bindBand(ctx, isEmpty) {
  const { doc, ui, hostEl } = ctx;
  const { scroll } = ui;
  let from = null;
  let shown = null;
  const boxTo = (ev) => {
    const [left, top] = [min(from.x, ev.clientX), min(from.y, ev.clientY)];
    const [width, height] = [abs(ev.clientX - from.x), abs(ev.clientY - from.y)];
    return { left, top, width, height, right: left + width, bottom: top + height };
  };
  const end = () => {
    from = null;
    shown?.remove();
    shown = null;
  };
  let isMoved = false;
  scroll.addEventListener?.('pointerdown', (ev) => {
    isMoved = false;
    if (ev.pointerType !== 'mouse' || ev.button || ctx.inkController?.getState().drawMode) return;
    if (!ev.target.matches?.(isEmpty)) return;
    const at = scroll.getBoundingClientRect();
    // The scrollbars are a part of it too.
    if (ev.clientX > at.left + scroll.clientWidth || ev.clientY > at.top + scroll.clientHeight) return;
    // The browser would start to select words.
    ev.preventDefault();
    doc.getSelection?.()?.removeAllRanges();
    doc.activeElement?.blur?.();
    from = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
  });
  doc.addEventListener?.('pointermove', (ev) => {
    if (!from || from.id !== ev.pointerId || !canPick(ctx)) return;
    if (!shown && hypot(ev.clientX - from.x, ev.clientY - from.y) < SLIP) return;
    if (!shown) {
      shown = mk(doc, 'div', 'tk-band');
      shown.setAttribute('aria-hidden', 'true');
      // Inside the screen, so that it shows in full screen too.
      hostEl.append(shown);
    }
    const { left, top, width, height } = boxTo(ev);
    Object.assign(shown.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  });
  doc.addEventListener?.('pointerup', (ev) => {
    if (!from || from.id !== ev.pointerId) return;
    isMoved = Boolean(shown);
    const box = boxTo(ev);
    end();
    if (isMoved) pickIn(ctx, box, ev.shiftKey || ev.ctrlKey || ev.metaKey);
    // The click comes at once, if it comes here at all.
    setTimeout(() => (isMoved = false));
  });
  doc.addEventListener?.('pointercancel', end);
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (ev.key !== 'Escape' || !shown || !hostEl.getClientRects?.().length) return;
      ev.preventDefault();
      ev.stopPropagation();
      end();
    },
    true,
  );
  // Letting go is not a press on the note, which would clear what was just selected.
  scroll.addEventListener?.(
    'click',
    (ev) => {
      if (!isMoved) return;
      isMoved = false;
      ev.preventDefault();
      ev.stopPropagation();
    },
    true,
  );
}
