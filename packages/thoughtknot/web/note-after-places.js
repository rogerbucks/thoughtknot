// What is drawn after the items of a note, because it goes by where they are. It is the same work when all of them were
// drawn and when something only moved (#3942).

import { focusKept } from './all-notes.js';
import { arriveAtSpot } from './note-link.js';
import { takeMoved } from './note-moved.js';
import { arrive } from './note-page.js';
import { drawMinimap, holdView, showOrder, viewNow } from './note-screen-canvas.js';
import { glide } from './note-screen-glide.js';
import { placeItemBar } from './note-screen-item.js';
import { readyRings } from './note-screen-map-ink.js';
import { showLinks } from './note-screen-lines.js';
import { keepFocus } from './note-screen-menus.js';
import { drawThese } from './note-screen-pictures.js';
import { showSizes } from './note-screen-space.js';
import { afterItems } from './note-timeline.js';

/** What goes by where the items are, once all of them are there, or `onlyMoved` and are the same as before. */
export function afterPlaces(ctx, { onlyMoved = false } = {}) {
  showSizes(ctx);
  // Lines can need room before the start as well, so the view is held after them.
  showLinks(ctx);
  holdView(ctx);
  showOrder(ctx);
  drawMinimap(ctx);
  afterItems(ctx);
  placeItemBar(ctx, ctx.screen, { onlyMoved });
  arrive(ctx);
  arriveAtSpot(ctx);
  glide(ctx);
  focusKept(ctx);
  ctx.lookForMotion?.();
  readyRings(ctx);
}

const REFILLED = ['options', 'column', 'total', 'space', 'zoom', 'theme', 'ground', 'views'];
/** Fills the open panel again, where what it shows can be different now. */
export const fillOpen = ({ panels, fill }) => REFILLED.includes(panels.current()) && fill[panels.current()]();

/** After a move. The More menu is long, so while it is shut it waits until somebody asks for a row of it (#3962). */
function freshenPanels(screen) {
  if (screen.panels.current() === 'more') screen.fill.more();
  else screen.isMoreOld = true;
  fillOpen(screen);
}

/**
 * After a move only what moved is drawn. The bars, the side bar and the menus show nothing of where items are, and
 * whatever else changes them draws all of it (#3962). `showDetails` draws the panel of what is chosen.
 */
export function drawMoved(ctx, was, moved, showDetails) {
  const { local } = ctx;
  local.viewWas = viewNow(ctx);
  keepFocus(ctx.doc, ctx.hostEl, () => freshenPanels(ctx.screen));
  drawThese(ctx, moved.pictures);
  takeMoved(ctx, was, moved);
  afterPlaces(ctx, { onlyMoved: true });
  Object.assign(local, { viewWas: null, drawn: was });
  showDetails();
}
