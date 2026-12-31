// Turning and flipping drawings on the note screen (#3455): the handle under the box, the keys, and the choices in the
// panel that also lines things up. In the full view it can be some lines of a drawing, and those have no angle.

import { boxOf, middleOf } from './drawn-lines.js';
import { flipLines, turnBy, turnLines, turnOf } from './ink-turn.js';
import { tidyAngle } from './item-turn.js';
import { mk } from './note-screen-menus.js';
import { pickedLines, saveLines, whenSaved } from './note-screen-ink-pick.js';
import { flipChoices, turnChoices, turnWords as say } from './note-turn-rows.js';

/** The angle that the drawing of a line has now. In the full view only for a whole drawing. */
const angleIn =
  (ctx, isWhole = true) =>
  ({ drawing }) =>
    isWhole ? turnOf(ctx.local.nodes.find((node) => node.id === drawing)) : undefined;
const isWhole = (f) => !f.loop && (f.picks.length === 0 || f.picks.length === f.lines.length);

/** Turns lines as one. `f` is the full view, when they are in it. */
export const turnNow = (ctx, lines, by, f = null) => turnLines(lines, by, angleIn(ctx, !f || isWhole(f)));
export const angleOf = (f, lines) => lines[0]?.turn ?? angleIn(f.ctx, isWhole(f))(lines[0]) ?? 0;

/** The handle, for the box round what is picked. */
export function turnHandle(doc) {
  const el = mk(doc, 'span', 'tk-ink-turn');
  el.title = say('drag');
  return el;
}

/**
 * One drag of the handle. `move` gives the lines as they are then, and what turns the box along. `zoom` is how much
 * larger things show than the lines have it, and `from` is where the lines start on the screen.
 */
export function turnDrag(ctx, handle, lines, start, { f = null, toLines }) {
  const [was, middle, at] = [angleIn(ctx, !f || isWhole(f)), middleOf(lines), boxOf(lines)];
  const angles = new Set(lines.map(was));
  const first = angles.size === 1 ? (was(lines[0]) ?? 0) : 0;
  const from = toLines(start);
  return {
    move(ev) {
      const by = turnBy(first, middle, from, toLines(ev), ev);
      // The number in it stays upright.
      handle.style.setProperty?.('--tk-turned', `${-by}deg`);
      handle.dataset.now = `${Math.round(tidyAngle(first + by))}°`;
      return { lines: turnLines(lines, by, was, middle), turning: { at, by, middle } };
    },
    stop() {
      handle.style.removeProperty?.('--tk-turned');
      delete handle.dataset.now;
    },
  };
}

/** What the choices are about: the lines, their angle when they have one, and how to save them. */
function targetOf(ctx) {
  const f = ctx.local.ink.full;
  const lines = f ? f.picked() : pickedLines(ctx);
  const was = angleIn(ctx, !f || isWhole(f));
  const angles = new Set(lines.map(was));
  const angle = angles.size === 1 ? was(lines[0]) : undefined;
  // Some lines of a drawing have no angle of their own.
  return { lines, was, angle, isTurned: lines.some(was), isLoose: lines.length > 0 && was(lines[0]) === undefined };
}

/** Does something with the lines as they are once the last change is saved. */
async function change(ctx, message, how) {
  const { full } = ctx.local.ink;
  if (full) {
    await full.flush();
    if (ctx.local.ink.isSaving) return;
    full.put(how(targetOf(ctx)), message);
    return;
  }
  await whenSaved(ctx, () => saveLines(ctx, how(targetOf(ctx)), message));
}

const turn = (ctx, by) => change(ctx, say('turned'), ({ lines, was }) => turnLines(lines, by, was));
/** Gives each drawing this angle. Each goes round its own middle, because each has its own angle. */
const turnTo = (ctx, to) =>
  change(ctx, say('turned'), ({ lines, was }) =>
    [...Map.groupBy(lines, (line) => line.drawing).values()].flatMap((its) =>
      turnLines(its, tidyAngle(to - was(its[0])), was),
    ),
  );

/** The choices, under those that line things up. */
export function turnRows(ctx, body) {
  const { angle, isTurned, isLoose } = targetOf(ctx);
  turnChoices(ctx.doc, body, {
    ...{ key: 'turn', angle, isTurned, isLoose },
    turn: (by) => void turn(ctx, by),
    turnTo: (to) => void turnTo(ctx, to),
  });
  flipChoices(ctx.doc, body, {
    key: 'turn',
    flip: (way) => void change(ctx, say('flipped'), ({ lines, was }) => flipLines(lines, way, was)),
  });
}
