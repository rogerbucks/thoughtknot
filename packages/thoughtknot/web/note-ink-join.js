// Several drawings at once on the note screen (#3337, section 7): picking them, one press at a time or with a loop round
// them, and joining them into one. Their lines stay separate, so a joined drawing can always be split again.

import { boxOf } from './drawn-lines.js';
import { isMostlyIn } from './ink-loop.js';
import { turnOf } from './ink-turn.js';
import { bodyFor, linesOn, pickedDrawings, pickedLines, save, whenSaved } from './note-screen-ink-pick.js';
import { barButton, mk } from './note-screen-menus.js';
import { liveLayer } from './note-screen-pictures.js';
import { addLineTo } from './ink-line.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-join', {
  more: 'Pick more drawings',
  how: 'Press other drawings, or draw a loop round them',
  picked: { one: '{count} drawing picked', other: '{count} drawings picked' },
  near: 'Pick the nearest one too',
  done: 'Done',
  join: 'Join them into one drawing',
  joinShort: 'Join',
  joined: 'The drawings are one now. Split takes them apart again.',
});

/** Picks one more drawing, or lets go of it. The last one stays picked. */
export function pickAlso(ctx, drawing) {
  const { ink } = ctx.local;
  const its = pickedDrawings(ink);
  const now = its.includes(drawing) ? its.filter((id) => id !== drawing) : [...its, drawing];
  const [first = drawing, ...also] = now;
  Object.assign(ink, { also, ...(first === ink.picked ? {} : { picked: first, copy: 0 }) });
  ctx.drawMarks();
}

/**
 * The picked drawings in the order that they were drawn. The first one takes the others in. `angle` is for its lines:
 * drawings that are turned in different ways have no angle together, and one they share stays.
 */
export function inDrawnOrder(ctx) {
  const its = pickedDrawings(ctx.local.ink);
  // Those that came with one import have the same time, and then it goes by where they are.
  const madeAt = (id) => ctx.local.nodes.find((node) => node.id === id)?.created_at ?? '';
  const order = [...new Set(linesOn(ctx).map(({ drawing }) => drawing))]
    .filter((id) => its.includes(id))
    .sort((a, b) => Date.parse(madeAt(a)) - Date.parse(madeAt(b)) || 0);
  const angles = new Set(its.map((id) => turnOf(ctx.local.nodes.find((node) => node.id === id))));
  const [into, ...take] = order;
  return { order, into, take, angle: angles.size > 1 ? { turn: 0 } : {} };
}

/** Makes one drawing of the ones that are picked. */
export const joinPicked = (ctx) =>
  whenSaved(ctx, () => {
    const { ink } = ctx.local;
    if (ink.also.length === 0) return null;
    const lines = pickedLines(ctx);
    const { order, into, take, angle } = inDrawnOrder(ctx);
    lines.sort((a, b) => order.indexOf(a.drawing) - order.indexOf(b.drawing));
    const body = bodyFor(
      ctx,
      lines.map((line) => ({ ...line, ...angle, drawing: into })),
    );
    ink.isAdding = false;
    return body && save(ctx, { ...body, take }, say('joined'));
  });

export const joinButton = (ctx) =>
  barButton(ctx.doc, {
    ...{ key: 'ink-join', label: say('join'), text: say('joinShort'), iconName: 'join' },
    run: () => void joinPicked(ctx),
  });

export const moreButton = (ctx) =>
  barButton(ctx.doc, {
    ...{ key: 'ink-more', label: say('more'), iconName: 'several' },
    run: () => ((ctx.local.ink.isAdding = true), ctx.timeline?.redraw(), ctx.drawMarks()),
  });

/** How many are picked, for the bar. */
export function countOf(ctx) {
  const el = mk(ctx.doc, 'span', 'tk-hl-say', say('picked', { count: pickedDrawings(ctx.local.ink).length }));
  el.setAttribute('role', 'status');
  return el;
}

/** The drawing that is closest to the picked ones, for who can't press it. */
function nearest(ctx) {
  const its = pickedDrawings(ctx.local.ink);
  const middle = (lines) => {
    const { left, top, right, bottom } = boxOf(lines);
    return [(left + right) / 2, (top + bottom) / 2];
  };
  const [x, y] = middle(pickedLines(ctx));
  const others = Map.groupBy(
    linesOn(ctx).filter((line) => !its.includes(line.drawing)),
    (line) => line.drawing,
  );
  const far = [...others].map(([id, lines]) => {
    const [a, b] = middle(lines);
    return { id, far: Math.hypot(a - x, b - y) };
  });
  return far.sort((a, b) => a.far - b.far)[0]?.id;
}

/** The bar while more are being picked. */
export function addingButtons(ctx) {
  const { ink } = ctx.local;
  const isOne = ink.also.length === 0;
  const text = isOne ? mk(ctx.doc, 'span', 'tk-hl-say', say('how')) : countOf(ctx);
  text.setAttribute('role', 'status');
  const run = () => ((ink.isAdding = false), ctx.drawMarks());
  const done = barButton(ctx.doc, { key: 'ink-added', label: say('done'), text: say('done'), run });
  const next = nearest(ctx);
  const near = () =>
    barButton(ctx.doc, { key: 'ink-near', label: say('near'), iconName: 'add', run: () => pickAlso(ctx, next) });
  return [text, ...(next ? [near()] : []), ...(isOne ? [] : [joinButton(ctx)]), done];
}

/** A loop round drawings picks those that are mostly in it. */
export function bindLoop(ctx) {
  const { local, ui } = ctx;
  const { ink } = local;
  let loop = null;
  const on = (name, fn) => ui.stageBody.addEventListener?.(name, fn, true);
  const show = () => {
    loop.el?.remove();
    const at = ui.stageBody.getBoundingClientRect();
    const points = [...loop.path, loop.path[0]].map(
      ([x, y]) => `${(x - at.left).toFixed(1)},${(y - at.top).toFixed(1)}`,
    );
    loop.el = addLineTo(liveLayer(ctx), { points: points.join(' '), color: 'currentColor', width: 1.5 });
    loop.el.classList.add('tk-ink-ghost');
  };
  on('pointerdown', (ev) => {
    if (!ink.isAdding || ink.isSaving || loop || ev.button) return;
    ev.preventDefault();
    ev.stopPropagation();
    loop = { pen: ev.pointerId, path: [[ev.clientX, ev.clientY]], far: 0, el: null };
    ink.isHeld = true;
    ui.stageBody.setPointerCapture?.(ev.pointerId);
  });
  on('pointermove', (ev) => {
    if (!loop || loop.pen !== ev.pointerId) return;
    loop.path.push([ev.clientX, ev.clientY]);
    loop.far = Math.max(loop.far, Math.hypot(ev.clientX - loop.path[0][0], ev.clientY - loop.path[0][1]));
    if (loop.far > 5) show();
  });
  const end = (isKept) => (ev) => {
    if (!loop || loop.pen !== ev.pointerId) return;
    const { path, far, el } = loop;
    loop = null;
    el?.remove();
    ink.isHeld = false;
    // The click that comes after a drag is not a press on what is under it.
    ink.looped = far > 5 ? Date.now() : 0;
    if (isKept && far > 5 && ink.picked) {
      const all = Map.groupBy(linesOn(ctx), (line) => line.drawing);
      const inside = [...all].filter(([, lines]) =>
        isMostlyIn(
          lines.map((line) => line.points),
          path,
        ),
      );
      const its = pickedDrawings(ink);
      ink.also = [...ink.also, ...inside.map(([id]) => id).filter((id) => !its.includes(id))];
    }
    if (ink.isOwed) ctx.renderStage();
    else ctx.drawMarks();
  };
  on('pointerup', end(true));
  on('pointercancel', end(false));
}
