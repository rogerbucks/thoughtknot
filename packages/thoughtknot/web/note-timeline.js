// The timeline of a note (#3345): a panel under the note where the user picks a time, an item, and what it does. It
// changes how items look while the playhead moves, never the note. This file holds the panel and plays it. The strip for
// editing is in note-timeline-edit.js, and the ruler and rows are in note-timeline-rows.js.

import { showInk } from './note-ink-effects.js';
import { barButton, icon, keepFocus, mk, panelButton } from './note-screen-menus.js';
import { isBehind, undoThis } from './note-screen-undo.js';
import { changeTimeline, fetchTimelines, lengthOf, newId, timelineOf } from './note-timeline-data.js';
import { renderEdit } from './note-timeline-edit.js';
import { clock } from './note-timeline-fx.js';
import { keepInSight, pickedDrawing, titleOf } from './note-timeline-ink.js';
import { showLooks } from './note-timeline-look.js';
import { endPress, liftButtons, showPress } from './note-timeline-press.js';
import { moveHeads, renderRows, spanOf } from './note-timeline-rows.js';
import { fillSettings } from './note-timeline-settings.js';
import { bindSounds } from './note-timeline-sounds.js';
import { TimelinePlayer } from './timeline-engine.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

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

/** While lines are rubbed out or worked on, the drawing shows as it is stored. */
const isBeingDrawn = ({ isRubbing, full }) => Boolean(isRubbing || full);
const inkStateOf = (ink) => `${ink.picked} ${ink.also?.length ?? 0} ${isBeingDrawn(ink)}`;

const lastMoment = (moments, ms) => moments.findLast((m) => m.at <= ms + NEAR) ?? null;

/** What the time says: seconds, or how many moments have been reached. */
function timeWords({ unit, moments }, ms) {
  if (unit !== 'click') return clock(ms, { tenths: true });
  return `${moments.filter((m) => m.at <= ms + NEAR).length} of ${moments.length}`;
}

/** Everything the parts of the panel can ask for. There is one for each note screen. */
function createTimeline(ctx) {
  const { doc, local } = ctx;
  const tl = {
    noteId: null,
    data: null,
    picked: null,
    isFine: false,
    isDetails: false,
    shown: new Map(),
    ink: {},
    seen: null,
    isHeld: false,
    isAside: false,
    isDrawing: false,
    typed: null,
    inkId: null,
  };
  const player = new TimelinePlayer();
  tl.player = player;
  tl.now = () => player.currentTimeMs;
  tl.timeWords = (ms) => timeWords(tl.data, ms);
  tl.chosenItem = () => chosenItem(ctx);
  tl.redraw = () => drawPanel(ctx);
  tl.sounds = bindSounds(ctx, tl);

  const paint = () => {
    const how = ctx.show?.how;
    const isOn =
      (local.timelineOpen || tl.isPressed || how === 'moments') && !['tour', 'slides'].includes(how) && tl.data;
    const isShown = isOn && !tl.isAside;
    tl.inkId = local.ink.picked;
    tl.inkState = inkStateOf(local.ink);
    const { treeHost, stageBody } = ctx.ui;
    const isStill = !player.playing && !ctx.show?.isOn();
    const skip = showInk(stageBody, tl.ink, {
      ...{ cues: isShown ? player.cues : null, ms: tl.now(), isCalm: player.isCalm },
      wholeId: isBeingDrawn(local.ink) ? tl.inkId : null,
      faintId: isStill ? tl.inkId : null,
    });
    const more = { inkId: tl.inkId, lit: ctx.show?.lit, skip };
    showLooks(treeHost, isShown ? player.snapshot().evaluation.overrides : null, tl.shown, more);
    if (isOn) moveHeads(ctx, tl);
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
    if (tl.inkState === inkStateOf(local.ink)) return;
    const isOther = tl.inkId !== local.ink.picked;
    paint();
    if (!isOther || !tl.data || !local.timelineOpen) return;
    if (local.ink.picked) tl.picked = null;
    tl.redraw();
    keepInSight(ctx);
  };
  let wasPlaying = false;
  player.subscribe(() => {
    paint();
    if (tl.data) tl.sounds.follow({ playing: player.playing, ms: tl.now(), speed: player.speed });
    // It has stopped already when it tells of the moment that it stops at.
    if ((player.playing || wasPlaying) && tl.data && !ctx.show?.isOn()) {
      const moment = lastMoment(tl.data.moments, tl.now());
      if (moment && moment.id !== tl.seen) showMoment(ctx, moment);
      tl.seen = moment?.id ?? null;
    }
    if (wasPlaying !== player.playing) {
      wasPlaying = player.playing;
      if (tl.data) drawPanel(ctx);
      ctx.show?.resume();
    }
  });

  tl.halt = () => {
    tl.sounds.hold(tl.now());
    if (player.playing) player.pause();
  };
  /** Goes on to a later time at once. What is heard runs on, and what would have begun on the way begins. */
  tl.skipTo = (ms) => {
    const from = tl.now();
    if (player.playing) player.pause();
    player.seek(ms);
    tl.sounds.reach(from, ms);
  };
  /** Goes to a time and stays there. */
  tl.jump = (ms, { see = null } = {}) => {
    tl.halt();
    player.seek(Math.max(0, Math.round(ms)));
    tl.seen = lastMoment(tl.data?.moments ?? [], tl.now())?.id ?? null;
    if (see) showMoment(ctx, see);
  };
  /** Plays on from here to the end, or only as far as `until`. */
  tl.play = (until = null) => {
    if (!tl.data) return;
    const end = until ?? lengthOf(tl.data);
    if (end <= 0) return void ctx.setStatus('Nothing happens yet. Choose an item, then what it does.');
    if (tl.now() >= end - 1) {
      // Also a sound that is still running on after the end begins again.
      tl.sounds.hush();
      player.seek(0);
    }
    player.isCalm = isCalm(ctx);
    player.stops = until === null && tl.data.unit === 'click' ? tl.data.moments.map((m) => m.at) : [];
    player.until = end;
    tl.sounds.prime();
    player.play();
  };
  tl.toggle = () => (player.playing ? tl.halt() : tl.play());
  /** The moment before or after this time. */
  tl.step = (by) => {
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
    const isDone = await changeTimeline(ctx, tl.noteId, make);
    if (!isDone || !message) return isDone;
    const said = tl.data?.isTried ? `${message} Only you can keep it, in ThoughtKnot.` : message;
    showUndoToast({ doc, hostEl: ctx.hostEl, message: said, onUndo: tl.data?.isTried ? null : undoThis(ctx) });
    return isDone;
  };
  tl.addMoment = () => {
    const at = Math.round(tl.now());
    if (tl.data.moments.some((m) => Math.abs(m.at - at) < 300))
      return void ctx.setStatus('There is already a moment here.');
    const id = newId('m');
    tl.picked = { kind: 'moment', id };
    const see = firstInSight(ctx);
    void tl
      .change(
        (now) => ({ set: { moments: [...now.moments, { id, at, name: `Moment ${now.moments.length + 1}`, see }] } }),
        'Moment added.',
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

function renderHead(ctx, tl) {
  const { doc, screen } = ctx;
  const head = mk(doc, 'div', 'tk-tl-head');
  const button = (props) => barButton(doc, props);
  const isPlaying = tl.player.playing;
  const time = mk(doc, 'span', 'tk-tl-time', timeWords(tl.data, tl.now()));
  const sounds = panelButton(screen, doc, 'tl-sounds', 'sounds', { label: 'Sounds', text: 'Sound', iconName: 'sound' });
  const gear = panelButton(screen, doc, 'tl-set', 'timeline', { label: 'Timeline settings', iconName: 'options' });
  head.append(
    button({ key: 'tl-back', label: 'Moment before', iconName: 'back', cls: 'tk-tl-wide', run: () => tl.step(-1) }),
    button({
      key: 'tl-play',
      label: isPlaying ? 'Pause' : 'Play',
      iconName: isPlaying ? 'pause' : 'play',
      cls: 'is-main',
      run: () => tl.toggle(),
    }),
    button({ key: 'tl-next', label: 'Next moment', iconName: 'closed', cls: 'tk-tl-wide', run: () => tl.step(1) }),
    time,
    button({
      key: 'tl-add-moment',
      label: 'Add a moment at the playhead',
      text: 'Moment',
      iconName: 'add',
      run: () => tl.addMoment(),
    }),
    sounds,
    mk(doc, 'span', 'tk-tl-gap'),
    gear,
    button({
      key: 'tl-details',
      label: tl.isDetails ? 'Back to the simple view' : 'Show every row and dot',
      text: 'Details',
      iconName: 'list',
      pressed: tl.isDetails,
      run: () => {
        tl.isDetails = !tl.isDetails;
        tl.redraw();
      },
    }),
    button({ key: 'tl-close', label: 'Close the timeline', iconName: 'close', run: () => openTimeline(ctx, false) }),
  );
  return head;
}

/** The thin bar that opens a closed timeline again. */
function renderClosed(ctx, tl) {
  const { doc } = ctx;
  const bar = mk(doc, 'button', 'tk-tl-bar');
  bar.type = 'button';
  bar.dataset.k = 'tl-open';
  const { moments } = tl.data;
  const long = clock(lengthOf(tl.data));
  const count = moments.length === 1 ? '1 moment' : `${moments.length} moments`;
  bar.append(icon(doc, 'play'), mk(doc, 'b', '', 'Timeline'), mk(doc, 'span', 'tk-tl-hint', `${long} long, ${count}`));
  bar.append(mk(doc, 'span', 'tk-tl-open', 'Open'));
  bar.onclick = () => openTimeline(ctx, true);
  return bar;
}

function drawPanel(ctx) {
  const { doc, ui, hostEl, local, screen, timeline: tl } = ctx;
  // What is being dragged stays the same element until it is let go.
  if (tl.isHeld) return;
  showPress(ctx);
  if (ctx.show?.isOn()) return;
  const host = ui.timelineHost;
  host.hidden = !tl.data;
  // With large text the whole panel scrolls, and otherwise the rows.
  const scrolls = ['.tk-tl', '.tk-tl-rows'];
  const tops = scrolls.map((at) => host.querySelector?.(at)?.scrollTop ?? 0);
  keepFocus(doc, hostEl, () => {
    tl.isDrawing = true;
    host.textContent = '';
    tl.isDrawing = false;
    if (!tl.data) return;
    if (!local.timelineOpen) return void host.append(renderClosed(ctx, tl));
    const panel = mk(doc, 'section', `tk-tl${tl.isDetails ? ' has-details' : ''}`);
    panel.setAttribute('aria-label', 'Timeline');
    const rows = renderRows(ctx, tl);
    panel.append(renderHead(ctx, tl), renderEdit(ctx, tl), rows);
    host.append(panel);
    moveHeads(ctx, tl);
  });
  // After the focus is back, because that scrolls too.
  scrolls.forEach((at, i) => {
    const el = host.querySelector?.(at);
    if (el) el.scrollTop = tops[i];
  });
  if (screen.panels.current() === 'timeline') fillSettings(ctx, tl);
  liftButtons(ctx);
}

/** Opens or closes the panel. Closed, the note looks as it always does. */
export function openTimeline(ctx, isOpen) {
  const { local, timeline: tl } = ctx;
  tl.halt();
  tl.sounds.hush();
  if (!isOpen) tl.recording?.keep();
  endPress(ctx);
  local.timelineOpen = isOpen;
  Object.assign(tl, { picked: null, chosen: local.selectedNodeId });
  if (isOpen && !tl.data) {
    const add = { id: newId('track'), name: 'Timeline' };
    const moments = [{ id: newId('m'), at: 0, name: 'Start' }];
    return tl.change((now) => (now ? null : { add, set: { unit: 'sec', moments } }), 'Timeline added.');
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
    // The timeline of another note starts at its own beginning, and closed.
    if (tl.noteId) local.timelineOpen = false;
    Object.assign(tl, { noteId: note.id, picked: null, isFine: false, seen: null });
    tl.player.currentTimeMs = 0;
  }
  tl.data = note._virtual || !canHold ? null : timelineOf(ctx, note.id);
  // It can be undone while it plays, and then there is no end to stop at.
  if (!tl.data) tl.halt();
  tl.sounds.show(tl.data);
  tl.player.cues = tl.data?.cues ?? [];
  // The playhead can go past the end, because that is where the next effect may have to be.
  tl.player.lengthMs = tl.data ? spanOf(tl.data) : 0;
  tl.player.isCalm = isCalm(ctx);
  ctx.screen.fill.timeline = () => fillSettings(ctx, tl);
  drawPanel(ctx);
}

/** Puts the looks back after the items were drawn again. */
export function afterItems(ctx) {
  ctx.timeline.shown.clear();
  ctx.timeline.paint();
  if (ctx.local.timelineOpen) drawPanel(ctx);
  ctx.show?.again();
}

/** The panel is about the item that is chosen. */
export function afterChoosing(ctx) {
  const { local, timeline: tl } = ctx;
  if (!tl?.data || !local.timelineOpen) return;
  if (tl.chosen !== local.selectedNodeId) tl.picked = null;
  tl.chosen = local.selectedNodeId;
  drawPanel(ctx);
}

/** Space plays and pauses while the timeline is open and nothing else wants the key. */
export function bindTimeline(ctx) {
  const { doc, hostEl, ui, local } = ctx;
  ctx.timeline = createTimeline(ctx);
  doc.addEventListener?.('keydown', (ev) => {
    if (ev.key !== ' ' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.defaultPrevented) return;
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
    ctx.timeline.toggle();
  });
}
