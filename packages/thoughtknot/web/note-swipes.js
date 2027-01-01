// Swipes with one finger, as shortcuts (#3851): sideways over a note goes to the view beside this one, up on the bar at the foot
// of a phone opens Navigate, and down on the top of an open panel closes it. Each has a button that does the same, and Settings
// turns them all off. They only look on: a scroll, a drag and the edge of the screen do what they did before.

import { isPhoneWide } from './note-screen-menus.js';
import { openViewId, viewsOf } from './note-views.js';
import { showView } from './note-view-jobs.js';
import { switchAction, switchCard } from './settings-switch.js';
import { wordsFor } from './words.js';

const say = wordsFor('swipes', {
  title: 'Swipes',
  hint: 'Sideways over a note for its next view, up on the bar at the foot for Navigate, and down on a panel to close it.',
  search: 'swipe gesture touch finger flick slide',
});
const PREF = 'swipes';
const prefs = () => globalThis.window?.__TK_UI_PREFS__;
/** On, until the user turns it off. */
export const hasSwipes = () => prefs()?.getPrefs?.()[PREF] !== false;

/** So far, in pixels, and so quickly. What goes less straight than this is a scroll. */
const LEAST = 60;
const MOST_MS = 600;
const STRAIGHT = 2;
/** Here the browser has swipes of its own, such as the one that goes back. */
const EDGE = 28;
/** Layouts that are read and not moved about in. A canvas, a board and a timeline go by the finger themselves. */
const READ = new Set([
  ...['flow', 'columns', 'grid', 'document', 'main', 'gallery', 'checklist', 'table', 'fold', 'steps', 'bydate'],
  ...['calendar', 'dashboard', 'compare', 'pivot', 'chart', 'blocks', 'cycle', 'pyramid'],
]);
const OWN = 'input, textarea, select, audio, video, canvas, [role="slider"], [contenteditable]:focus, [data-view]';

/** Calls `done` with `left`, `right`, `up` or `down` after one quick, straight swipe that `may` allows where it starts. */
function watchSwipe(el, { may, done, isDragging = () => false }) {
  let from = null;
  const on = (type, fn) => el.addEventListener?.(type, fn, { passive: true });
  on('touchstart', (ev) => {
    const [touch] = ev.touches;
    const isOne = ev.touches.length === 1 && hasSwipes() && !ev.target.closest?.(OWN);
    from = isOne && may(touch, ev.target) ? { x: touch.clientX, y: touch.clientY, at: ev.timeStamp } : null;
  });
  on('touchcancel', () => (from = null));
  // A press that was held has picked an item up, and then the finger moves that. By the end nothing tells so any more.
  on('touchmove', (ev) => {
    if (ev.defaultPrevented || isDragging()) from = null;
  });
  on('touchend', (ev) => {
    const start = from;
    from = null;
    if (!start || ev.touches.length > 0 || ev.timeStamp - start.at > MOST_MS) return;
    const { clientX, clientY } = ev.changedTouches[0];
    const [dx, dy] = [clientX - start.x, clientY - start.y];
    const [far, aside] = [Math.max(Math.abs(dx), Math.abs(dy)), Math.min(Math.abs(dx), Math.abs(dy))];
    if (far < LEAST || far < aside * STRAIGHT) return;
    if (Math.abs(dx) > Math.abs(dy)) done(dx < 0 ? 'left' : 'right');
    else done(dy < 0 ? 'up' : 'down');
  });
}

/**
 * Whether the finger is for something between here and the note: what scrolls sideways, such as a wide table, or what is moved
 * by it, such as a chosen drawing, its eraser or the edge of a picture. Those tell the browser to leave the finger alone.
 */
function goesByFinger(target, scroll) {
  for (let at = target; at; at = at.parentElement) {
    const { overflowX, touchAction } = globalThis.getComputedStyle?.(at) ?? {};
    if (touchAction === 'none') return true;
    if (at.scrollWidth > at.clientWidth + 1 && (overflowX === 'auto' || overflowX === 'scroll')) return true;
    if (at === scroll) return false;
  }
  return false;
}

function goBeside(ctx, by) {
  const id = ctx.local.activeContainerId;
  const views = viewsOf(ctx, id);
  const next = views[views.findIndex((view) => view.id === openViewId(ctx, id)) + by];
  if (next) showView(ctx, next.id);
}

export function bindSwipes(ctx, screen) {
  const { ui, doc, local, hostEl } = ctx;
  const view = doc.defaultView;
  const isBusy = () =>
    Boolean(local.editing || local.cellEdit || ctx.inkController?.getState().drawMode || ctx.show?.isOn()) ||
    Boolean(view?.getSelection?.()?.toString());
  watchSwipe(ui.scroll, {
    isDragging: () => hostEl.classList.contains('is-dragging'),
    may: ({ clientX: x }, target) =>
      x > EDGE &&
      x < view.innerWidth - EDGE &&
      !isBusy() &&
      READ.has(screen.lastView?.eff.layout_mode) &&
      !goesByFinger(target, ui.scroll),
    done(way) {
      if (isBusy() || !['left', 'right'].includes(way)) return;
      const isTurned = view.getComputedStyle(ui.scroll).direction === 'rtl';
      goBeside(ctx, (way === 'left') === isTurned ? -1 : 1);
    },
  });
  watchSwipe(ui.phoneBar, {
    may: () => isPhoneWide(ctx) && !isBusy(),
    done: (way) => way === 'up' && screen.panels.open('navigate', ui.phoneBar.querySelector?.('[data-k="p-navigate"]')),
  });
  watchSwipe(hostEl, {
    may: (_, target) => isPhoneWide(ctx) && !isBusy() && Boolean(target.closest?.('.tk-nm-top')),
    done: (way) => way === 'down' && screen.panels.close(),
  });
}

/** Puts the choice in Settings. Returns its action for the palette. */
export function startSwipes() {
  const settingsCard = (redraw) =>
    switchCard({ name: PREF, title: say('title'), hint: say('hint'), isOn: hasSwipes, redraw });
  globalThis.window.__TK_SWIPES__ = { settingsCard };
}
export const swipesAction = () =>
  switchAction({ id: 'app.swipes', name: PREF, label: () => say('title'), words: () => say('search') });
