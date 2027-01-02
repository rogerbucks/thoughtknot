// Puts the tabs of a note in another order by dragging one (#3851), in the row of tabs or in the list of all of them. Move left
// and Move right in the menu of a tab do the same.

import { moveAfter } from './note-view-jobs.js';
import { canChangeViews } from './note-views.js';

const STARTS = 6;

/** Which one the dragged one comes after now: the last whose middle it has passed, or null for none. */
function tabBefore(others, at, isAcross, isTurned) {
  const isPast = (el) => {
    const box = el.getBoundingClientRect();
    const middle = isAcross ? box.left + box.width / 2 : box.top + box.height / 2;
    return isTurned ? at < middle : at > middle;
  };
  return others.filter(isPast).at(-1)?.dataset.view ?? null;
}

/**
 * `handle` is what can be dragged by in each `[data-view]` of the host, or nothing for all of it. `isAcross` is for a row.
 */
export function bindTabDrag(ctx, host, { isAcross, handle = null }) {
  let held = null;
  const at = (ev) => (isAcross ? ev.clientX : ev.clientY);
  const end = (isKept) => {
    if (!held) return;
    const { el, after, isOn, id } = held;
    held = null;
    el.style.transform = '';
    el.classList.remove('is-dragged');
    if (isOn && isKept) void moveAfter(ctx, id, after);
  };
  host.addEventListener?.('pointerdown', (ev) => {
    const el = ev.target.closest?.('[data-view]');
    if (
      !el ||
      ev.button > 0 ||
      !canChangeViews(ctx, ctx.local.activeContainerId) ||
      ev.target.closest('input, .tk-view-dots')
    )
      return;
    if (handle && !ev.target.closest(handle)) return;
    held = { el, id: el.dataset.view, from: at(ev), after: null, isOn: false };
  });
  const view = ctx.doc.defaultView;
  const on = (type, fn) => view?.addEventListener?.(type, fn, { passive: false });
  on('pointermove', (ev) => {
    if (!held) return;
    const by = at(ev) - held.from;
    if (!held.isOn && Math.abs(by) < STARTS) return;
    if (!held.isOn) host.setPointerCapture?.(ev.pointerId);
    held.isOn = true;
    held.el.classList.add('is-dragged');
    held.el.style.transform = isAcross ? `translateX(${by}px)` : `translateY(${by}px)`;
    const others = [...host.querySelectorAll('[data-view]')].filter((el) => el !== held.el && !el.hidden);
    const isTurned = isAcross && view.getComputedStyle(host).direction === 'rtl';
    held.after = tabBefore(others, at(ev), isAcross, isTurned);
  });
  on('pointerup', () => end(true));
  on('pointercancel', () => end(false));
  // Letting go is no press on the tab.
  host.addEventListener?.('click', (ev) => host.querySelector?.('.is-dragged') && ev.stopPropagation(), true);
}
