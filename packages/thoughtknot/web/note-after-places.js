// What is drawn after the items of a note, because it goes by where they are. It is the same work when all of them were
// drawn and when something only moved (#3942).

import { focusKept } from './all-notes.js';
import { canvasOf, canShrink } from './item-place.js';
import { placeFor } from './item-size.js';
import { showOverview } from './note-overview.js';
import { arriveAtSpot } from './note-link.js';
import { takeMoved } from './note-moved.js';
import { arrive } from './note-page.js';
import { drawMinimap, holdView, showOrder, viewNow } from './note-screen-canvas.js';
import { isTyping } from './note-screen-edit.js';
import { glide } from './note-screen-glide.js';
import { waitsForPen } from './note-screen-ink.js';
import { placeItemBar } from './note-screen-item.js';
import { readyRings } from './note-screen-map-ink.js';
import { showLinks } from './note-screen-lines.js';
import { keepFocus } from './note-screen-menus.js';
import { drawThese } from './note-screen-pictures.js';
import { showMoved, showSizes } from './note-screen-space.js';
import { afterItems } from './note-timeline.js';

/** What goes by where the items are, once all of them are there. */
export function afterPlaces(ctx) {
  showSizes(ctx);
  afterBoxes(ctx);
  drawMinimap(ctx);
  placeItemBar(ctx, ctx.screen);
  arriveHere(ctx);
}

function afterBoxes(ctx) {
  // Lines can need room before the start as well, so the view is held after them.
  showLinks(ctx);
  showOverview(ctx);
  holdView(ctx);
  showOrder(ctx);
  afterItems(ctx);
}

function arriveHere(ctx) {
  arrive(ctx);
  arriveAtSpot(ctx);
  glide(ctx);
  focusKept(ctx);
  ctx.lookForMotion?.();
  readyRings(ctx);
}

const REFILLED = [
  'options',
  'column',
  'total',
  'space',
  'zoom',
  'theme',
  'ground',
  'views',
  'navigate',
  'kept',
  'data-from',
  'new-from',
];
/** Fills the open panel again, where what it shows can be different now. */
export const fillOpen = ({ panels, fill }) => REFILLED.includes(panels.current()) && fill[panels.current()]();

/** After a move. The More menu is long, so while it is shut it waits until somebody asks for a row of it (#3962). */
function freshenPanels(screen) {
  if (screen.panels.current() === 'more') screen.fill.more();
  else screen.isMoreOld = true;
  fillOpen(screen);
}

/**
 * Runs these one by one once the screen shows what was drawn, so that no one of them holds up a press (#3962). When all
 * of it is drawn meanwhile they are done by that, and it is asked for where the user holds something by then.
 */
function onceShown(ctx, jobs) {
  const { local } = ctx;
  const { drawn } = local;
  const turn = (local.movedTurn = (local.movedTurn ?? 0) + 1);
  const next = () => {
    if (local.drawn !== drawn || local.movedTurn !== turn || isTyping(ctx) || waitsForPen(ctx)) return;
    jobs.shift()();
    if (jobs.length > 0) setTimeout(next);
  };
  if (globalThis.requestAnimationFrame) requestAnimationFrame(() => setTimeout(next));
  else for (const job of jobs) job();
}

/**
 * After a move only what moved is drawn. The bars, the side bar and the menus show nothing of where items are, and
 * whatever else changes them draws all of it (#3962).
 */
export function drawMoved(ctx, was, moved) {
  const { local, screen } = ctx;
  const canvas = canvasOf(was.frame);
  const ids = new Set(moved.places.map(([place]) => place.id));
  const slots = [...canvas.children].filter((slot) => ids.has(placeFor(slot)?.id));
  // A canvas that gets smaller would take the view along.
  if (moved.inks.length > 0 || canShrink(canvas, slots)) local.viewWas = viewNow(ctx);
  drawThese(ctx, moved.pictures);
  takeMoved(ctx, was, moved);
  showMoved(ctx, moved);
  afterBoxes(ctx);
  Object.assign(local, { viewWas: null, drawn: was });
  arriveHere(ctx);
  onceShown(ctx, [
    () => placeItemBar(ctx, screen, { onlyMoved: true }),
    () => drawMinimap(ctx),
    () => {
      keepFocus(ctx.doc, ctx.hostEl, () => freshenPanels(screen));
      was.showDetails();
    },
  ]);
}
