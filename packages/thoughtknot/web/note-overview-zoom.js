// Zooming between levels (#3851). Zooming out of Overview as far as it goes opens the level above as an Overview too, and
// zooming in there goes back to where the user came from. That level shows so only for now, and its own view stays as it is.

import { isAllAreas } from './research-scope.js';
import { goTo, placesUp } from './side-bar-way.js';

/** As small as the pictures get, before the level above shows. */
export const LEAST_OVERVIEW = 0.5;
/** As large as the level above gets, before it goes back in. */
const MOST_ABOVE = 1.25;
const STEP = 1.5;
/** So much further than it goes is meant for another level, and not a slip. */
const PAST = 1.35;

const comesFrom = ({ local }) => (local.zoomed?.id === local.activeContainerId ? local.zoomed.from : null);

/** Opens the level above, or says that there is none. */
function goOut(ctx) {
  const { local } = ctx;
  const { activeContainerId: id, activeOverride } = local;
  const [up] = placesUp(ctx);
  if (!up) return false;
  // What shows only for now, such as in an assistant's window, shows so again on the way back.
  const isForNow = activeOverride?.layout_mode === 'overview';
  const zoomed = local.zoomed?.id === id ? local.zoomed : isForNow ? { id, from: null } : null;
  void goTo(ctx, up.id, { zoomed: { id: up.id, from: { id, zoomed } } });
  return true;
}

function goIn(ctx) {
  const from = comesFrom(ctx);
  const isThere = from && (isAllAreas(from.id) || ctx.local.nodes.some((n) => n.id === from.id && !n.deleted_at));
  if (!isThere) return false;
  void goTo(ctx, from.id, { back: true, zoomed: from.zoomed });
  return true;
}

/** How the zoom of an open Overview differs from that of other layouts. */
export const overviewZoom = (ctx) => ({
  factor: STEP,
  most: () => (comesFrom(ctx) ? MOST_ABOVE : 3),
  /** A press of a button or a key. True when it went to another level. */
  press: (way, by) => (way === 'out' ? by <= LEAST_OVERVIEW && goOut(ctx) : goIn(ctx)),
  /** The end of a pinch or a turn of the wheel. `past` is how much further it went than the zoom goes. */
  pass: (past) => (past < 1 / PAST ? goOut(ctx) : past > PAST && goIn(ctx)),
});
