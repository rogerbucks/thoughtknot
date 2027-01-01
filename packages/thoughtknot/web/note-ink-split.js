// Splitting a drawing in its full view (#3337, section 7): a loop round a part of it, a press that cuts a line in two, or
// the lines that are picked. The part becomes a drawing of its own. A loop alone saves nothing, and what is done with the
// part afterwards, such as a drag, is saved together with the split as one step.

import { lineAt } from './drawn-lines.js';
import { cutAt, cutByLoop, isMostlyIn } from './ink-loop.js';
import { draw, picked, placeOf } from './note-screen-ink-full-view.js';
import { backTo, bodyFor, save } from './note-screen-ink-pick.js';
import { barButton } from './note-screen-menus.js';
import { anchorsWith } from './note-screen-pictures.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-split', {
  tool: 'Split: draw a loop round a part, or press a line to cut it',
  first: 'Split it into parts',
  off: 'Make this part a drawing of its own',
  offShort: 'Split off',
  isSplit: 'The part is a drawing of its own now.',
  isCut: 'The line is cut in two.',
  nothing: 'There is nothing in that loop. Draw it round a part of the drawing.',
  noLine: 'Press on a line to cut it there, or draw a loop round a part.',
  hasHoles: 'A shape with holes stays whole. Draw a loop round all of it, or rub a part of it out.',
  atEnd: 'That is at the end of the line. Press further along it.',
});
export const splitWords = say;

/** Whether some of the drawing is picked, and not all of it. */
export const isPart = (f) => f.picks.length > 0 && f.picks.length < f.lines.length;

/** Forgets a loop, so that the lines are whole again. */
export function dropLoop(f) {
  if (!f.loop) return;
  Object.assign(f, { lines: f.loop, loop: null, picks: [] });
}

/** Shows the pieces of lines in place of those lines, and picks the ones that go. */
function putPieces(f, all) {
  const pieces = all.flatMap(({ line, parts }) =>
    parts.map(({ points, isIn }, nth) => {
      const isWhole = parts.length === 1;
      return { ...line, points, isIn, ...(isWhole ? {} : { id: `${line.id}|${nth}`, of: line.id, nth }) };
    }),
  );
  const goes = pieces.filter(({ isIn }) => isIn);
  if (goes.length === 0) return false;
  const isAll = goes.length === pieces.length;
  if (!isAll) Object.assign(f, { loop: f.lines, lines: pieces });
  f.picks = isAll ? [] : goes.map(({ id }) => id);
  return true;
}

/** The lines that were cut, each with its pieces, as the eraser would save them. */
function cutsOf(f) {
  const was = new Map((f.loop ?? []).map((line) => [line.id, line]));
  const cut = f.lines.filter((line) => line.of);
  return [...Map.groupBy(cut, (line) => line.of)].map(([id, pieces]) => {
    const line = was.get(id);
    return { id, rev: line.rev, parts: pieces.map(({ nth }) => backTo(line, f.pieces.get(`${id}|${nth}`))) };
  });
}

/**
 * Makes what is picked a drawing of its own, where it is now, and goes on with that. `onNote` gives lines by their places
 * on the note.
 */
export function splitPicked(f, onNote, message = say('isSplit')) {
  if (!isPart(f) || f.ctx.local.ink.isSaving) return null;
  const { ctx } = f;
  const its = picked(f);
  const part = bodyFor(ctx, onNote(f, its), f.frame);
  if (!part) return null;
  const stays = f.lines.filter((line) => !its.includes(line));
  const points = (lines) => onNote(f, lines).map((line) => line.points);
  const all = f.loop ?? f.lines;
  const rubbed = all.map(({ id }) => id).filter((id) => !stays.some((line) => (line.of ?? line.id) === id));
  const rest = anchorsWith(ctx, part.drawing, f.frame, { lines: points(stays), was: points(all), rubbed });
  const cuts = cutsOf(f);
  // The pieces get their names when the lines are cut, and every line that was cut has a new version.
  const named = (said) => {
    const revs = new Map(said?.lines.map((line) => [line.stroke_id, line.rev]));
    return part.lines.map((line, i) => {
      const { of, nth } = its[i];
      const id = of && nth > 0 ? said.made[of][nth - 1] : (of ?? line.id);
      return { ...line, id, rev: revs.get(id) ?? line.rev };
    });
  };
  const split = (said) => ({ ...part, split: true, lines: named(said), ...(rest ? { rest } : {}) });
  Object.assign(f, { loop: null, picks: [], isMoved: false });
  const bodies = cuts.length > 0 ? [{ drawing: part.drawing, lines: cuts }, split] : [split];
  return save(ctx, bodies, message);
}

/** Deletes what is in the loop. Gives what is saved for that, for the eraser. */
export function loopRubbed(f) {
  const cuts = new Map(cutsOf(f).map((one) => [one.id, one]));
  const goes = picked(f);
  const ids = [...new Set(goes.map((line) => line.of ?? line.id))];
  const lines = ids.map((id) => {
    const { rev } = f.loop.find((line) => line.id === id);
    const gone = new Set(goes.filter((line) => line.of === id).map((line) => line.nth));
    return { id, rev, parts: cuts.get(id)?.parts.filter((_, nth) => !gone.has(nth)) ?? [] };
  });
  return { lines, left: f.lines.filter((line) => !goes.includes(line)), was: f.loop };
}

/** The tool: a drag is a loop, and a press cuts a line. `reach` is how close to a line the press has to be. */
export function splitter(f, ev, { reach, onNote }) {
  const path = [placeOf(f, ev.clientX, ev.clientY)];
  const least = 4 / f.zoom;
  let far = 0;
  const put = (all) => {
    f.pieces = new Map(all.flatMap(({ line, parts }) => parts.map((one, nth) => [`${line.id}|${nth}`, one.points])));
    return putPieces(f, all);
  };
  const press = () => {
    const line = lineAt(f.lines, path[0], reach / f.zoom);
    if (line?.pen?.inside) return void f.ctx.setStatus(say('hasHoles'));
    const parts = line && cutAt(line.points, path[0], least);
    if (!parts) return void f.ctx.setStatus(say(line ? 'atEnd' : 'noLine'));
    const whole = (one) => ({ line: one, parts: [{ points: one.points, isIn: false }] });
    const pieces = { line, parts: parts.map((points, i) => ({ points, isIn: i === 1 })) };
    put(f.lines.map((one) => (one === line ? pieces : whole(one))));
    void splitPicked(f, onNote, say('isCut'));
  };
  // A shape with holes goes as a whole.
  const cutsIn = ({ points, pen }) =>
    pen?.inside ? [{ points, isIn: isMostlyIn([points], path) }] : cutByLoop(points, path, least);
  const loop = () => {
    if (!put(f.lines.map((line) => ({ line, parts: cutsIn(line) })))) {
      return void f.ctx.setStatus(say('nothing'));
    }
    f.mode = 'select';
  };
  return {
    isEdit: true,
    move(at) {
      path.push(placeOf(f, at.clientX, at.clientY));
      far = Math.max(far, Math.hypot(at.clientX - ev.clientX, at.clientY - ev.clientY));
      f.ring = path;
      draw(f);
    },
    end(isKept) {
      f.ring = null;
      if (isKept) (far < 5 ? press : loop)();
      draw(f);
      f.tools();
    },
  };
}

/** The button beside a selected drawing. It opens the full view with the tool. */
export const splitFirst = (ctx, openFull) =>
  barButton(ctx.doc, {
    ...{ key: 'ink-split', label: say('first'), iconName: 'split' },
    run: () => void openToSplit(ctx, openFull),
  });
export async function openToSplit(ctx, openFull) {
  await openFull(ctx);
  const { full } = ctx.local.ink;
  if (!full) return;
  full.mode = 'split';
  full.tools();
}

/** The button that makes what is picked a drawing of its own. */
export const splitButton = (f, onNote) =>
  barButton(f.ctx.doc, {
    ...{ key: 'full-off', label: say('off'), text: say('offShort'), iconName: 'split' },
    run: () => void splitPicked(f, onNote),
  });
