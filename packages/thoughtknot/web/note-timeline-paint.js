// Puts a timeline on the page (#3345): how the items and the drawings look at the playhead, together with what runs inside.

import { showInk } from './note-ink-effects.js';
import { showPicked } from './note-ink-parts.js';
import { dayAt, dayLooks } from './note-timeline-dates.js';
import { showMotion } from './note-motion-time.js';
import { showItems } from './note-item-effects.js';
import { withDrag } from './note-timeline-fine.js';
import { forgetWants, keepInSight } from './note-timeline-ink.js';
import { showLooks } from './note-timeline-look.js';
import { moveHeads } from './note-timeline-rows.js';
import { looksOn } from './timeline-looks.js';

/** While lines are rubbed out or worked on, the drawing shows as it is stored. */
const isBeingDrawn = ({ isRubbing, full }) => Boolean(isRubbing || full);
const inkStateOf = (ink) => `${ink.picked} ${ink.also?.length ?? 0} ${isBeingDrawn(ink)}`;

export function bindPaint(ctx, tl) {
  const { local } = ctx;
  const { player } = tl;
  const paint = () => {
    const how = ctx.show?.how;
    const isOn =
      (local.timelineOpen || tl.isPressed || ['moments', 'effects'].includes(how)) &&
      !['tour', 'slides'].includes(how) &&
      tl.data;
    const isShown = isOn && !tl.isAside;
    tl.inkId = local.ink.picked;
    tl.inkState = inkStateOf(local.ink);
    const { treeHost, stageBody } = ctx.ui;
    const isStill = !tl.isRunning() && !tl.marks.isOn() && !ctx.show?.isOn();
    const ink = {
      isCalm: tl.isCalm(),
      wholeId: isBeingDrawn(local.ink) ? tl.inkId : null,
      faintId: isStill ? tl.inkId : null,
    };
    // Everything on the note plays, also while the panel shows the time of one group.
    const when = tl.data && tl.whenAt(tl.now());
    const looks = () =>
      tl.data.days ? dayLooks(tl.data.days, dayAt(tl.data.days, tl.now())) : looksOn(tl.playing(), when, ink.isCalm);
    const own = isShown ? withDrag(looks(), tl.dragged) : null;
    const isInner = !tl.isAside && (own || tl.inner.isOn());
    const ms = own && when();
    const skip = new Set([
      ...tl.inner.showInk(isInner, ms, ink),
      ...showInk(stageBody, tl.ink, {
        cues: isShown ? tl.playing() : null,
        parts: tl.data?.parts,
        groups: tl.data?.groups,
        poses: tl.data?.poses,
        ms: when ?? 0,
        ...ink,
      }),
    ]);
    const more = { inkId: tl.inkId, lit: ctx.show?.lit, skip };
    showLooks(treeHost, isInner ? tl.inner.looks(own, ms) : null, tl.shown, more);
    const runs = [
      ...(own && !tl.data.days ? [{ cues: tl.playing(), groups: tl.data.groups, parts: tl.data.parts, ms: when }] : []),
      ...(isInner ? tl.inner.running(ms) : []),
    ];
    showItems(treeHost, tl.items, { runs, isCalm: ink.isCalm, faintId: isStill ? local.selectedNodeId : null });
    showMotion(stageBody, tl.motion, runs);
    showPicked(ctx, Boolean(isShown && isStill && local.timelineOpen));
    if (isOn) moveHeads(ctx, tl);
    tl.marks.place();
    tl.placeBox();
    // The buttons of the chosen item go where the item is, once it stands still.
    if (!player.playing) ctx.followItem?.();
  };
  tl.paint = paint;
  /** While an item is moved or measured it looks as it does in the note, or a look would be saved as its size. */
  tl.putAside = (isAside) => {
    if (tl.isAside === isAside) return;
    tl.isAside = isAside;
    paint();
  };
  tl.afterInk = () => {
    if (tl.inkState === inkStateOf(local.ink)) return void tl.placeBox();
    const isOther = tl.inkId !== local.ink.picked;
    if (isOther) tl.lines = null;
    forgetWants(ctx);
    paint();
    if (!isOther || !tl.data || !local.timelineOpen) return;
    if (local.ink.picked) tl.picked = null;
    tl.redraw();
    keepInSight(ctx);
  };
}
