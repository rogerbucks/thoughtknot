// What is drawn after the items of a note, because it goes by where they are. It is the same work when all of them were
// drawn and when something only moved (#3942).

import { focusKept } from './all-notes.js';
import { arriveAtSpot } from './note-link.js';
import { arrive } from './note-page.js';
import { drawMinimap, holdView, showOrder } from './note-screen-canvas.js';
import { glide } from './note-screen-glide.js';
import { placeItemBar } from './note-screen-item.js';
import { readyRings } from './note-screen-map-ink.js';
import { showLinks } from './note-screen-lines.js';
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
