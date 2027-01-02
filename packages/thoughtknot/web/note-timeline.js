// The timeline of a note (#3345): a panel under the note where the user picks a time, an item, and what it does. It
// changes how items look while the playhead moves, never the note. This file holds the panel and plays it. The strip for
// editing is in note-timeline-edit.js, and the ruler and rows are in note-timeline-rows.js.

import { keepFocus, mk } from './note-screen-menus.js';
import { isBehind, undoThis } from './note-screen-undo.js';
import { changeTimeline, fetchTimelines, lengthOf, newId, timelineOf } from './note-timeline-data.js';
import { allDays, onDates, renderDays } from './note-timeline-dates.js';
import { playFrames, renderEdit } from './note-timeline-edit.js';
import { pressLine } from './note-ink-parts.js';
import { isInHand } from './note-pen-off.js';
import { bindGroupTime } from './note-group-time.js';
import { onClock, viewOn } from './group-clocks.js';
import { bindLetGo } from './note-timeline-drag.js';
import { bindMoving } from './note-timeline-fine.js';
import { renderClosed, renderHead, timeWords } from './note-timeline-head.js';
import { createInner, readInner, renderInnerChoice } from './note-timeline-inner.js';
import { forgetWants, keepInSight, pickedDrawing, titleOf, withGroup } from './note-timeline-ink.js';
import { bindMoveBox } from './note-ink-move-box.js';
import { bindWay } from './note-ink-way.js';
import { bindPaint } from './note-timeline-paint.js';
import { endPress, liftButtons, showPress } from './note-timeline-press.js';
import { moveHeads, renderRows } from './note-timeline-rows.js';
import { fillSettings } from './note-timeline-settings.js';
import { bindSounds, soundsFor } from './note-timeline-sounds.js';
import { saveGone } from './note-timeline-typed.js';
import { TimelinePlayer } from './timeline-engine.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTimeline', {
  nothingHappensYet: 'Nothing happens yet. Choose an item, then what it does.',
  onlyYouCan: '{message} Only you can keep it, in ThoughtKnot.',
  thereAlreadyMoment: 'There is already a moment here.',
  moment: 'Moment {number}',
  momentAdded: 'Moment added.',
  timeline: 'Timeline',
  start: 'Start',
  timelineAdded: 'Timeline added.',
});

const ITEM = '[data-node-id]';
/** Two times this near each other are the same one to the user. */
const NEAR = 20;

const isCalm = ({ doc }) => Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** The item that is chosen on the page, when it is one that can have effects. */
function chosenItem(ctx) {
  const { local, ui } = ctx;
  const id = local.selectedNodeId;
  if (!id) return pickedDrawing(ctx);
  if (id === local.activeContainerId) return null;
  const el = [...(ui.treeHost.querySelectorAll?.(ITEM) ?? [])].find((one) => one.dataset.nodeId === id);
  return el ? { id, title: titleOf(ctx, id), el } : null;
}

/** Moves the note so that the item a moment is about can be seen. */
function showMoment(ctx, moment) {
  const all = moment?.see ? [...(ctx.ui.treeHost.querySelectorAll?.(ITEM) ?? [])] : [];
  const el = all.find((one) => one.dataset.nodeId === moment.see);
  el?.scrollIntoView?.({ block: 'nearest', behavior: isCalm(ctx) ? 'auto' : 'smooth' });
}

const lastMoment = (moments, ms) => moments.findLast((m) => m.at <= ms + NEAR) ?? null;

/** Everything the parts of the panel can ask for. There is one for each note screen. */
function createTimeline(ctx) {
  const { doc } = ctx;
  const tl = {
    noteId: null,
    data: null,
    picked: null,
    isFine: false,
    isDetails: false,
    isMoving: false,
    dragged: null,
    letGo: null,
    shown: new Map(),
    ink: {},
    items: {},
    motion: {},
    seen: null,
    isHeld: false,
    isAside: false,
    isDrawing: false,
    inkId: null,
    lines: null,
    end: null,
    stops: [],
    isHalting: false,
  };
  ctx.pressLine = (found) => pressLine(ctx, found);
  const player = new TimelinePlayer();
  tl.player = player;
  tl.timeWords = (ms) => timeWords(tl.data, ms);
  tl.chosenItem = () => (tl.data?.days ? chosenItem(ctx) : withGroup(ctx, chosenItem(ctx)));
  tl.redraw = () => drawPanel(ctx);
  tl.saveGone = () => saveGone(ctx, tl);
  tl.playFrames = () => playFrames(ctx, tl);
  tl.openPanel = (isOpen) => openTimeline(ctx, isOpen);
  tl.sounds = bindSounds(ctx, tl);
  tl.isCalm = () => isCalm(ctx);
  tl.inner = createInner(ctx, tl, (how) => soundsFor(ctx, how));
  /** Whether it plays, or waits for the turn of a timeline inside it that plays. */
  tl.isRunning = () => player.playing || tl.inner.isPlaying();

  bindGroupTime(ctx, tl, chosenItem);
  bindPaint(ctx, tl);
  bindMoveBox(ctx, tl);
  bindWay(ctx, tl);
  let wasPlaying = false;
  player.subscribe(() => {
    tl.paint();
    if (tl.data && tl.isMain()) {
      tl.sounds.follow({ playing: player.playing, ms: player.currentTimeMs, speed: player.speed });
    }
    // It has stopped already when it tells of the moment that it stops at.
    if ((player.playing || wasPlaying) && tl.data && !ctx.show?.isOn()) {
      const moment = lastMoment(tl.data.moments, tl.now());
      if (moment && moment.id !== tl.seen) showMoment(ctx, moment);
      tl.seen = moment?.id ?? null;
    }
    if (wasPlaying !== player.playing) {
      wasPlaying = player.playing;
      // It stopped by itself, and that can be because a note inside has its turn.
      if (!player.playing && tl.end !== null && !tl.isHalting) takeTurn();
      if (!tl.isHalting) tl.settle();
      if (tl.data) drawPanel(ctx);
      ctx.show?.resume();
    }
  });

  /** Notes inside take their turn on the timeline of the note, and not on that of a group. */
  const takeTurn = () => tl.isMain() && tl.inner.takeTurn(player.currentTimeMs);
  tl.halt = () => {
    if (tl.isMain()) tl.sounds.hold(player.currentTimeMs);
    tl.inner.dropTurn();
    tl.isHalting = true;
    if (player.playing) player.pause();
    tl.isHalting = false;
    tl.settle();
  };
  /** Pauses everything where it is, also a note inside that has its turn. */
  tl.rest = () => {
    if (!tl.inner.turn) return tl.halt();
    tl.sounds.hold(tl.now());
    if (tl.inner.isPlaying()) tl.inner.toggleTurn();
  };
  /** Goes on to a later time at once. What is heard runs on, and what would have begun on the way begins. */
  tl.skipTo = (ms) => {
    const from = tl.now();
    tl.inner.dropTurn();
    tl.isHalting = true;
    if (player.playing) player.pause();
    tl.isHalting = false;
    player.seek(ms);
    tl.inner.passTurns(ms);
    tl.sounds.reach(from, ms);
  };
  /** Goes to a time and stays there. */
  tl.jump = (ms, { see = null } = {}) => {
    tl.halt();
    tl.inner.forgetTurns();
    player.seek(Math.max(0, Math.round(ms)));
    tl.seen = lastMoment(tl.data?.moments ?? [], tl.now())?.id ?? null;
    if (see) showMoment(ctx, see);
  };
  /** Plays on from here to the end, or only as far as `until`. */
  tl.play = (until = null) => {
    if (!tl.data) return;
    const end = until ?? lengthOf(tl.data);
    if (end <= 0 && (!tl.isMain() || tl.inner.turns().length === 0))
      return void ctx.setStatus(tl.data.days ? allDays(tl.data.days) : say('nothingHappensYet'));
    if (tl.now() >= end - 1) {
      // Also a sound that is still running on after the end begins again.
      tl.sounds.hush();
      tl.inner.forgetTurns();
      player.seek(0);
    }
    player.isCalm = isCalm(ctx);
    tl.sounds.prime();
    // Showing one effect stops for nothing.
    if (until === null) return tl.playTo(end, tl.data.unit === 'click' ? tl.data.moments.map((m) => m.at) : []);
    Object.assign(player, { stops: [], until: end });
    tl.end = null;
    player.play();
  };
  /** Plays as far as `end`, and waits on the way at each of `stops` and for every note inside that takes a turn. */
  tl.playTo = (end, stops = []) => {
    Object.assign(tl, { end, stops });
    if (takeTurn()) return void drawPanel(ctx);
    Object.assign(player, { stops: [...stops, ...(tl.isMain() ? tl.inner.turns() : [])], until: end });
    player.play();
  };
  tl.afterTurn = () => {
    // Another one can wait at the same time.
    if (takeTurn()) return void drawPanel(ctx);
    const ms = player.currentTimeMs;
    const isStop = tl.stops.some((at) => Math.abs(at - ms) < NEAR);
    if (!isStop && ms < tl.end - 1) return tl.playTo(tl.end, tl.stops);
    tl.settle();
    drawPanel(ctx);
    ctx.show?.resume();
  };
  tl.toggle = () => {
    if (tl.inner.turn) return tl.inner.toggleTurn();
    return player.playing ? tl.halt() : tl.play();
  };
  /** The moment before or after this time. */
  tl.step = (by) => {
    if (by > 0) tl.inner.skipTurn(tl.now());
    const { moments } = tl.data;
    const next = by > 0 ? moments.find((m) => m.at > tl.now() + NEAR) : moments.findLast((m) => m.at < tl.now() - NEAR);
    if (by > 0 && next && tl.data.unit === 'click') return tl.play();
    tl.jump(next?.at ?? (by > 0 ? lengthOf(tl.data) : 0), { see: next });
    tl.redraw();
  };
  tl.pick = (picked) => {
    tl.picked = picked;
    tl.redraw();
    keepInSight(ctx);
  };
  /** Saves a change, then says so with Undo beside it. */
  tl.change = async (make, message = null) => {
    tl.halt();
    // What is made while a group is open runs on its time.
    const { open } = tl;
    const isDone = await changeTimeline(ctx, tl.noteId, (now) => {
      const what = make(now && open ? viewOn(now, open) : now);
      return open && what?.cues?.create
        ? { ...what, cues: { ...what.cues, create: onClock(what.cues.create, open) } }
        : what;
    });
    if (!isDone || !message) return isDone;
    const said = tl.data?.isTried ? say('onlyYouCan', { message }) : message;
    showUndoToast({ doc, hostEl: ctx.hostEl, message: said, onUndo: tl.data?.isTried ? null : undoThis(ctx) });
    return isDone;
  };
  tl.addMoment = () => {
    const at = Math.round(tl.now());
    if (tl.data.moments.some((m) => Math.abs(m.at - at) < 300)) return void ctx.setStatus(say('thereAlreadyMoment'));
    const id = newId('m');
    tl.picked = { kind: 'moment', id };
    const see = firstInSight(ctx);
    void tl
      .change(
        (now) => ({
          set: { moments: [...now.moments, { id, at, name: say('moment', { number: now.moments.length + 1 }), see }] },
        }),
        say('momentAdded'),
      )
      .then(() => {
        const name = ctx.hostEl.querySelector?.('[data-k="tl-moment-name"]');
        name?.focus?.();
        name?.select?.();
      });
  };
  return tl;
}

/** The first item that can be seen, for a moment that is made now. */
function firstInSight({ ui }) {
  const top = ui.scroll.getBoundingClientRect?.().top ?? 0;
  const all = [...(ui.treeHost.querySelectorAll?.(ITEM) ?? [])];
  const el = all.find((one) => {
    if (one.classList.contains('is-root')) return false;
    const { top: at, height } = one.getBoundingClientRect();
    return at + height > top + 60;
  });
  return el?.dataset.nodeId ?? null;
}

function drawPanel(ctx) {
  const { doc, ui, hostEl, local, screen, timeline: tl } = ctx;
  // What is being dragged stays the same element until it is let go.
  if (tl.isHeld) return;
  if (tl.follow()) tl.paint();
  // The pen and "Move it" both take a drag on the page, so the one that was taken up last has it.
  if (isInHand(ctx)) tl.isMoving = false;
  showPress(ctx);
  hostEl.classList?.toggle('is-tl-moving', tl.isMoving && tl.isFine && local.timelineOpen);
  if (ctx.show?.isOn()) return;
  const host = ui.timelineHost;
  host.hidden = !tl.data;
  // With large text the whole panel scrolls, and otherwise the rows.
  const scrolls = ['.tk-tl', '.tk-tl-edit', '.tk-tl-rows'];
  const tops = scrolls.map((at) => host.querySelector?.(at)?.scrollTop ?? 0);
  keepFocus(doc, hostEl, () => {
    tl.isDrawing = true;
    host.textContent = '';
    tl.isDrawing = false;
    if (!tl.data) return;
    if (!local.timelineOpen) return void host.append(renderClosed(ctx, tl));
    const panel = mk(doc, 'section', `tk-tl${tl.isDetails ? ' has-details' : ''}`);
    panel.setAttribute('aria-label', say('timeline'));
    const rows = renderRows(ctx, tl);
    const edit = (tl.data.days ? renderDays : renderEdit)(ctx, tl);
    const item = tl.data.days && tl.chosenItem();
    if (item) edit.append(...renderInnerChoice(ctx, tl, item));
    panel.append(renderHead(ctx, tl), edit, rows);
    host.append(panel);
    moveHeads(ctx, tl);
  });
  tl.saveGone();
  // After the focus is back, because that scrolls too.
  scrolls.forEach((at, i) => {
    const el = host.querySelector?.(at);
    if (el) el.scrollTop = tops[i];
  });
  if (screen.panels.current() === 'timeline') fillSettings(ctx, tl);
  tl.placeBox();
  liftButtons(ctx);
}

/** Opens or closes the panel. Closed, the note looks as it always does. */
export function openTimeline(ctx, isOpen) {
  const { local, timeline: tl } = ctx;
  tl.halt();
  tl.leave();
  tl.sounds.hush();
  if (!isOpen) tl.recording?.keep();
  endPress(ctx);
  local.timelineOpen = isOpen;
  Object.assign(tl, { picked: null, isMoving: false, chosen: local.selectedNodeId });
  if (isOpen && !tl.data) {
    const add = { id: newId('track'), name: say('timeline') };
    const moments = [{ id: newId('m'), at: 0, name: say('start') }];
    return tl.change((now) => (now ? null : { add, set: { unit: 'sec', moments } }), say('timelineAdded'));
  }
  drawPanel(ctx);
  tl.paint();
  return Promise.resolve();
}

export const readTimelines = (ctx) => fetchTimelines(ctx);

/** Brings the panel up to date with the note, each time it is drawn. */
export function showTimeline(ctx, note, canHold) {
  const { local, timeline: tl } = ctx;
  if (tl.noteId !== note.id) {
    tl.halt();
    tl.sounds.hush();
    tl.recording?.keep();
    endPress(ctx);
    tl.inner.stop();
    tl.leave();
    tl.take(null);
    // The timeline of another note starts at its own beginning, and closed.
    if (tl.noteId) local.timelineOpen = false;
    Object.assign(tl, { noteId: note.id, picked: null, isFine: false, seen: null });
    tl.player.currentTimeMs = 0;
    tl.inner.forgetTurns();
  }
  const wasOnDates = Boolean(tl.data?.days);
  const inner = tl.main?.inner ?? [];
  const main = note._virtual || !canHold ? null : onDates(ctx, note.id, timelineOf(ctx, note.id), inner);
  // The notes inside are read once the items are drawn. Until then they are as they were.
  tl.take(main && { ...main, inner });
  // A time on dates is a day, so it says nothing about seconds.
  if (tl.data && Boolean(tl.data.days) !== wasOnDates) {
    tl.halt();
    tl.player.currentTimeMs = 0;
    tl.inner.forgetTurns();
  }
  // It can be undone while it plays, and then there is no end to stop at.
  if (!tl.data) tl.halt();
  tl.sounds.show(tl.main);
  tl.player.isCalm = isCalm(ctx);
  ctx.screen.fill.timeline = () => fillSettings(ctx, tl);
  drawPanel(ctx);
}

/** Puts the looks back after the items were drawn again. */
export function afterItems(ctx) {
  const { timeline: tl } = ctx;
  tl.shown.clear();
  const hadInner = tl.main?.inner?.length > 0;
  const inner = readInner(ctx, tl.main);
  if (tl.data) {
    tl.take({ ...onDates(ctx, tl.noteId, timelineOf(ctx, tl.noteId), inner), inner });
    if (!tl.main.sounds.length && (hadInner || inner.length > 0)) tl.sounds.show(tl.main);
  }
  tl.inner.show(inner);
  tl.paint();
  if (ctx.local.timelineOpen || (tl.data && (hadInner || inner.length > 0))) drawPanel(ctx);
  ctx.show?.again();
}

/** The panel is about the item that is chosen. */
export function afterChoosing(ctx) {
  const { local, timeline: tl } = ctx;
  if (!tl?.data || !local.timelineOpen) return;
  forgetWants(ctx);
  if (tl.chosen !== local.selectedNodeId) tl.picked = null;
  tl.chosen = local.selectedNodeId;
  drawPanel(ctx);
}

/** Space plays and pauses while the timeline is open and nothing else wants the key. With Shift, all of the note plays. */
export function bindTimeline(ctx) {
  const { doc, hostEl, ui, local } = ctx;
  ctx.timeline = createTimeline(ctx);
  bindLetGo(ctx, ctx.timeline);
  bindMoving(ctx, ctx.timeline);
  doc.addEventListener?.('keydown', (ev) => {
    const isTaken = ev.defaultPrevented && !ev.onlyStopsScroll;
    if (ev.key !== ' ' || ev.ctrlKey || ev.metaKey || ev.altKey || isTaken) return;
    if (ev.shiftKey && !ctx.timeline.open) return;
    if (
      ctx.show?.isOn() ||
      !local.timelineOpen ||
      !ctx.timeline.data ||
      ctx.screen?.panels.current() ||
      isBehind(doc, hostEl)
    )
      return;
    if (!hostEl.getClientRects?.().length) return;
    const at = doc.activeElement;
    const isItem = Boolean(at?.dataset?.nodeId) || at === ui.inkBox;
    const isFree = !at || isItem || at === doc.body || at === ui.scroll || at.dataset?.k === 'tl-ruler';
    if (!isFree) return;
    ev.preventDefault();
    if (ev.shiftKey) ctx.timeline.playAll();
    else ctx.timeline.toggle();
  });
}
