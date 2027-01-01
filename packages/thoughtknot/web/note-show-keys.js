// The keys, presses and swipes of a presentation (#3337, section 12).

import { isBehind, readUndoKey } from './note-screen-undo.js';
import { isFromRight, keyIn } from './note-way.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteShowKeys', {
  slideStartDrawing: 'On a slide, start drawing on an item.',
});

/** An item of the note, but not the note itself. */
const ITEM = '[data-node-id]:not(.is-root)';
const SWIPE = 50;
const WAYS = Object.freeze({
  ' ': 1,
  Enter: 1,
  ArrowRight: 1,
  ArrowDown: 1,
  PageDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
  PageUp: -1,
});
/** What keeps its own press while presenting. */
const OWN = 'a[href], audio, video, summary';
const PRESS = '.tk-tl-press';
/** The button that pauses what moves. */
const STILL = '.tk-note-still';

export const isDrawing = (ctx) => Boolean(ctx.inkController?.getState().drawMode);

/** The note screen is not on the page now, for example because another screen was opened. */
export const isAway = (hostEl) => hostEl.getClientRects?.().length === 0;

/** While presenting, every key and press is about going on, and nothing reaches the note. */
export function bindShow(ctx) {
  const { doc, hostEl, ui, screen } = ctx;
  // The window hears of it before anything on the page does.
  const view = doc.defaultView?.addEventListener ? doc.defaultView : doc;
  const isHere = () => ctx.show.isOn() && !isAway(hostEl) && !isBehind(doc, hostEl);
  view.addEventListener?.(
    'keydown',
    (ev) => {
      if (!isHere() || screen.panels.current()) return;
      // A button at the foot is pressed as anywhere else.
      const isOnButton =
        ui.showBar.contains?.(doc.activeElement) || [PRESS, STILL].some((one) => doc.activeElement?.closest?.(one));
      const isButton = isOnButton && [' ', 'Enter'].includes(ev.key);
      // So is Undo, and its key works as in the note.
      const isUndo = doc.activeElement?.closest?.('.tk-undo-toast') && [' ', 'Enter'].includes(ev.key);
      if (ev.key === 'Tab' || isButton || isUndo || readUndoKey(ev)) return;
      ev.stopImmediatePropagation();
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const way = WAYS[keyIn(ev.key, ui.showBar)];
      if (!way && !['Escape', 'Home'].includes(ev.key)) return;
      ev.preventDefault();
      if (ev.key === 'Escape' && isDrawing(ctx)) ctx.inkController.dropStroke() || ctx.toggleDraw();
      else if (ev.key === 'Escape') ctx.show.stop();
      else if (ev.key === 'Home') ctx.show.go(0);
      else if (!ev.repeat) ctx.show.step(way);
    },
    true,
  );
  let from = null;
  let isSwipe = false;
  const onPage = (ev) => isHere() && ui.scroll.contains?.(ev.target);
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click', 'dblclick', 'wheel', 'contextmenu'])
    view.addEventListener?.(
      type,
      (ev) => {
        // A note with a play button of its own is played while presenting too.
        if (!onPage(ev) || ev.target.closest?.(PRESS)) return;
        // The pen has the page while it is on. On a slide it draws on an item, because the rest of the note is not there.
        if (isDrawing(ctx) && type !== 'wheel') {
          const isLoose = ctx.show.how === 'slides' && !ev.target.closest?.(ITEM);
          if (!isLoose) return;
          if (type === 'pointerdown') ctx.setStatus(say('slideStartDrawing'));
        }
        ev.stopImmediatePropagation();
        if (type === 'pointerdown') [from, isSwipe] = [{ x: ev.clientX, y: ev.clientY }, false];
        if (type === 'pointerup' && from) {
          const [dx, dy] = [ev.clientX - from.x, ev.clientY - from.y];
          isSwipe = Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy);
          if (isSwipe) ctx.show.step(dx < 0 === isFromRight(ui.showBar) ? -1 : 1);
        }
        if (type === 'pointerup' || type === 'pointercancel') from = null;
        if (type !== 'click' || isDrawing(ctx) || ev.target.closest?.(OWN)) return;
        ev.preventDefault();
        // An open panel closes first, and a swipe has gone on already.
        if (screen.panels.current()) return void screen.panels.close();
        if (!isSwipe) ctx.show.step(1);
        isSwipe = false;
      },
      { capture: true, passive: false },
    );
  // The focus can move the page to something that is out of sight.
  ui.scroll.addEventListener?.('scroll', () => {
    if (ctx.show.isOn()) Object.assign(ui.scroll, { scrollLeft: 0, scrollTop: 0 });
  });
  // Escape in full screen is for the browser, and it says only this.
  doc.addEventListener?.('fullscreenchange', () => {
    if (ctx.show.isFull && !doc.fullscreenElement) ctx.show.stop();
  });
  if (globalThis.ResizeObserver) new ResizeObserver(() => ctx.show.again()).observe(ui.scroll);
}
