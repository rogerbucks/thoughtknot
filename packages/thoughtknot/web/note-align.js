// Lining things up on the note screen (#3337, section 7): the panel for drawings and for the lines of one, and the
// magnets of a drawing that is dragged. Items on a map have the same choices, in `note-align-map.js`.

import { boxOf } from './drawn-lines.js';
import { alignBy } from './item-align.js';
import { pullTo } from './item-map.js';
import { alignRows, alignWords as say, messageFor } from './note-align-rows.js';
import { optionsOf } from './note-options.js';
import { bindMerge } from './note-ink-merge.js';
import { orderRows } from './note-ink-order.js';
import { NEAR, drawLines } from './note-screen-map-drag.js';
import { linesOn, pickedDrawings, pickedLines, saveLines, whenSaved } from './note-screen-ink-pick.js';
import { panelButton } from './note-screen-menus.js';
import { refill } from './note-pens.js';
import { turnRows } from './note-turn.js';

const PANEL = 'align';

const asBox = ({ left, top, right, bottom }) => ({ l: left, t: top, r: right, b: bottom });
/** Lines, those that go together as one list, with the box of each list. */
const boxesOf = (groups) => groups.map((lines) => asBox(boxOf(lines)));
const byDrawing = (lines) => [...Map.groupBy(lines, (line) => line.drawing).values()];
const pageOf = ({ ui }) => ui.treeHost.querySelector?.('.is-root[data-node-id]') ?? ui.treeHost;

/** Moves each list of lines by as much as it needs. Nothing comes back when all of them are there already. */
function aligned(groups, how, page) {
  const by = alignBy(boxesOf(groups), how, page);
  if (by.every(([x, y]) => Math.hypot(x, y) < 0.5)) return null;
  return groups.flatMap((lines, i) =>
    lines.map((line) => ({ ...line, points: line.points.map(([x, y]) => [x + by[i][0], y + by[i][1]]) })),
  );
}

/** Drawings line up with each other, and one alone with the page. */
const alignPicked = (ctx, how) =>
  whenSaved(ctx, () => {
    const now = aligned(byDrawing(pickedLines(ctx)), how, asBox(pageOf(ctx).getBoundingClientRect()));
    return now ? saveLines(ctx, now, messageFor(how)) : ctx.setStatus(say('already'));
  });

/** The lines of one drawing line up with each other in its full view. */
async function alignLines(f, how) {
  await f.flush();
  if (f.ctx.local.ink.isSaving) return;
  const { width: r, height: b } = f.size;
  const its = f.picks.length > 0 ? f.picked() : f.lines;
  const now = aligned(f.loop ? [its] : its.map((line) => [line]), how, { l: 0, t: 0, r, b });
  if (!now) return void f.ctx.setStatus(say('already'));
  f.put(now, messageFor(how));
}

function fill(ctx) {
  const { full, picked } = ctx.local.ink;
  if (!picked) return ctx.screen.panels.close({ refocus: false });
  const lines = full && (full.loop ? 1 : full.picks.length || full.lines.length);
  const run = (how) => void (full ? alignLines(full, how) : alignPicked(ctx, how));
  refill(ctx, PANEL, (body) => {
    alignRows(ctx.doc, body, { key: 'align', count: lines || pickedDrawings(ctx.local.ink).length, run });
    orderRows(ctx, body);
    turnRows(ctx, body);
  });
  full?.makeRoom(ctx.screen.body[PANEL]);
}

export const alignButton = (ctx, key) =>
  panelButton(ctx.screen, ctx.doc, key, PANEL, { label: say('button'), iconName: 'align' });

/** The two panels that are about several drawings together. */
export function bindAlign(ctx, screen) {
  bindMerge(ctx, screen);
  screen.fill[PANEL] = () => fill(ctx);
  // The choices are shown again when something else is picked, as the look is.
  const { inkStyleAgain } = ctx;
  ctx.inkStyleAgain = () => {
    inkStyleAgain();
    if (screen.panels.current() === PANEL && !ctx.local.ink.isSaving) fill(ctx);
  };
}

/** Whether magnets pull now. With Ctrl or Command held, or when they are off for this note, they do not. */
const hasMagnets = (ctx, ev) =>
  !ev.ctrlKey && !ev.metaKey && optionsOf(ctx, ctx.local.activeContainerId).magnets !== false;

/**
 * The magnets for lines that are dragged: `pull(dx, dy, ev)` says how far they really go, and shows what they line up
 * with. `others` are lists of lines that stay. `at` gives the page: where it starts, how wide it is and its zoom.
 */
export function magnetsFor(ctx, lines, others, { body, width, x = 0, y = 0, zoom = 1 }) {
  const start = asBox(boxOf(lines));
  const put = ({ l, t, r, b }, dx, dy) => ({ l: l - x + dx, t: t - y + dy, r: r - x + dx, b: b - y + dy });
  // They stay where they are during a drag, so what is between them is looked for once.
  const there = boxesOf(others).map((box) => put(box, 0, 0));
  const stop = () => void drawLines(ctx, null);
  return {
    pull(dx, dy, ev) {
      if (!hasMagnets(ctx, ev)) {
        stop();
        return [dx, dy];
      }
      const me = put(start, dx, dy);
      const { box, lines: shown } = pullTo(me, there, { page: width, near: NEAR / zoom });
      drawLines(ctx, { lines: shown, body, zoom });
      return [dx + box.l - me.l, dy + box.t - me.t];
    },
    stop,
  };
}

/** The magnets for the picked drawings: the other drawings of the note, and the middle of the page. */
export function drawingMagnets(ctx) {
  const its = pickedDrawings(ctx.local.ink);
  const body = pageOf(ctx);
  const { left: x, top: y, width } = body.getBoundingClientRect();
  const others = byDrawing(linesOn(ctx).filter((line) => !its.includes(line.drawing)));
  return magnetsFor(ctx, pickedLines(ctx), others, { body, width, x, y });
}
