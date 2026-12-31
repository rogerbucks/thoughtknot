// Presenting a note (#3337, section 12). Moments follows the timeline from one moment to the next (#3345), and Tour goes
// from item to item. It moves on at each press, or by itself. Nothing in the note changes.

import { barButton, menuHeading, menuRow, mk, panelButton } from './note-screen-menus.js';
import { isBehind } from './note-screen-undo.js';
import { aimAt, itemsOfNote, leaveOut, letGo, lightUp } from './note-show-view.js';
import { lengthOf } from './note-timeline-data.js';

const HOW = Object.freeze({
  moments: ['Moments', 'plays the timeline from one moment to the next'],
  tour: ['Tour', 'the whole note, then each item in turn'],
});
/** How long each stop stays when it goes on by itself. */
const STAY = Object.freeze({ moments: 2500, tour: 5000 });
/** A moment ends just before the next one, so nothing of that one shows yet. */
const JUST_BEFORE = 20;
const SWIPE = 50;
const WAYS = Object.freeze({
  ' ': 1,
  Enter: 1,
  ArrowRight: 1,
  ArrowDown: 1,
  PageDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
  PageUp: -1,
});
/** What keeps its own press while presenting. */
const OWN = 'a[href], audio, video, summary';

const isCalm = ({ doc }) => Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** The ways this note can be presented. */
export const waysOf = (ctx) => Object.keys(HOW).filter((how) => how !== 'moments' || ctx.timeline?.data);

/** The stops after the first one, which is always the whole note. */
function stopsOf(ctx) {
  const { show, timeline } = ctx;
  if (show.how === 'tour') return itemsOfNote(ctx).map((el) => ({ id: el.dataset.nodeId }));
  const { moments } = timeline.data;
  return moments.map((m, i) => ({
    id: m.see ?? null,
    name: m.name,
    from: m.at,
    to: Math.max(m.at, moments[i + 1] ? moments[i + 1].at - JUST_BEFORE : lengthOf(timeline.data)),
  }));
}

const elementOf = ({ ui }, id) =>
  (id &&
    [...(ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])].find(
      (el) => el.dataset.nodeId === id && el.getClientRects?.().length !== 0,
    )) ||
  null;

function createShow(ctx) {
  const { doc, hostEl, ui, local, screen } = ctx;
  const show = { how: null, at: 0, isAuto: false, isLoop: false, isPaused: false, isOnlyChecked: false };
  let timer = null;
  const wait = (ms, then) => {
    clearTimeout(timer);
    timer = then ? setTimeout(then, ms) : null;
  };
  show.isOn = () => show.how !== null;
  const stop = () => stopsOf(ctx)[show.at - 1] ?? null;
  const { player } = ctx.timeline;

  /** Shows the stop as it is by now: where the note is, and what is dimmed. */
  const settle = (isQuick) => {
    const el = elementOf(ctx, stop()?.id);
    show.lit = el?.dataset.nodeId ?? null;
    ctx.timeline.paint();
    lightUp(ctx, el);
    aimAt(ctx, el, { isQuick: isQuick || isCalm(ctx) });
    show.draw();
  };
  /** By itself, the next stop comes after a while, and after the last one it ends or starts again. */
  const goOn = () => {
    if (!show.isAuto || show.isPaused) return wait(0, null);
    const isLast = show.at >= stopsOf(ctx).length;
    if (isLast && !show.isLoop) return wait(0, null);
    return wait(STAY[show.how], () => show.go(isLast ? 0 : show.at + 1));
  };
  /** The timeline at a stop. Going forward plays it, and going back shows how it ended. */
  const playTo = (now, isPlayed) => {
    ctx.timeline.halt();
    if (show.how !== 'moments') return false;
    if (!now || !isPlayed || isCalm(ctx) || now.to <= now.from) {
      player.seek(now?.to ?? 0);
      return false;
    }
    player.seek(now.from);
    Object.assign(player, { stops: [], until: now.to });
    player.play();
    return true;
  };

  show.go = (at, { isPlayed = true, isQuick = false } = {}) => {
    wait(0, null);
    show.at = Math.min(stopsOf(ctx).length, Math.max(0, at));
    const isPlaying = playTo(stop(), isPlayed);
    settle(isQuick);
    // Ending what played before can have started the wait.
    if (isPlaying) wait(0, null);
    else goOn();
  };
  /** A press while something still moves shows how it ends. The next press goes on. */
  show.step = (way) => {
    if (player.playing && way > 0) {
      const { to } = stop();
      ctx.timeline.halt();
      player.seek(to);
      return void goOn();
    }
    const next = show.at + way;
    if (next > stopsOf(ctx).length && show.isLoop) return void show.go(0);
    if (next < 0 || next > stopsOf(ctx).length) return;
    show.go(next, { isPlayed: way > 0 });
  };
  show.afterPlaying = () => show.isOn() && !player.playing && goOn();
  show.pause = (isPaused) => {
    show.isPaused = isPaused;
    if (isPaused && player.playing) ctx.timeline.halt();
    if (isPaused) wait(0, null);
    // Something that was halfway plays to its end.
    else if (show.how === 'moments' && stop() && player.currentTimeMs < stop().to - 1) {
      player.until = stop().to;
      player.play();
    } else goOn();
    show.draw();
  };
  show.set = (next) => {
    const isOther = 'how' in next || 'isOnlyChecked' in next;
    Object.assign(show, next, { isPaused: false });
    // Chosen before it starts, it counts from then on.
    if (!show.isOn()) return fillPresent(ctx);
    if ('isOnlyChecked' in next) leaveOut(ctx, show.isOnlyChecked);
    if (isOther) return show.go(0, { isQuick: true });
    show.draw();
    return player.playing ? undefined : goOn();
  };

  show.start = (how) => {
    if (local.selectedNodeId) ctx.selectItem?.(null);
    if (ctx.inkController?.getState().drawMode) ctx.toggleDraw();
    Object.assign(show, { was: [ui.scroll.scrollLeft, ui.scroll.scrollTop], noteId: local.activeContainerId });
    hostEl.classList.add('is-show');
    ui.showBar.hidden = false;
    show.set({ how });
    ctx.timeline.redraw();
    // The buttons at the foot are the only ones left.
    ui.showBar.querySelector?.('[data-k="show-next"]')?.focus?.();
    // Not every window may fill the screen, and then the note fills its own window.
    show.isFull = false;
    hostEl.requestFullscreen?.().then(
      () => (show.isOn() ? (show.isFull = true) : doc.exitFullscreen?.()),
      () => {},
    );
  };
  show.stop = () => {
    if (!show.isOn()) return;
    // First, so that nothing goes on by itself when what plays is stopped.
    Object.assign(show, { how: null, at: 0, lit: null, isPaused: false });
    wait(0, null);
    ctx.timeline.halt();
    screen.panels.close();
    letGo(ctx);
    ui.showBar.hidden = true;
    ui.showTitle.hidden = true;
    if (show.isFull) void doc.exitFullscreen?.().catch(() => {});
    show.isFull = false;
    player.seek(0);
    ctx.timeline.redraw();
    [ui.scroll.scrollLeft, ui.scroll.scrollTop] = show.was;
    const button = hostEl.querySelector?.('[data-k="present"]');
    (button?.offsetParent ? button : ui.scroll).focus?.({ preventScroll: true });
  };
  /** The items were drawn again, or have another size. */
  show.again = () => {
    if (!show.isOn()) return;
    if (local.activeContainerId !== show.noteId || !waysOf(ctx).includes(show.how)) return show.stop();
    leaveOut(ctx, show.isOnlyChecked);
    show.at = Math.min(show.at, stopsOf(ctx).length);
    settle(true);
  };
  show.draw = () => drawBar(ctx, stopsOf(ctx));
  return show;
}

function drawBar(ctx, stops) {
  const { doc, ui, screen, show, local } = ctx;
  const all = stops.length + 1;
  const button = (props) => barButton(doc, props);
  const active = doc.activeElement?.dataset?.k;
  const isLast = show.at >= stops.length && !show.isLoop;
  const count = mk(doc, 'span', 'tk-show-count', `${show.at + 1} of ${all}`);
  count.setAttribute('aria-live', 'polite');
  const { name } = stops[show.at - 1] ?? {};
  if (name) count.title = name;
  const pause = button({
    key: 'show-pause',
    label: show.isPaused ? 'Go on' : 'Pause',
    iconName: show.isPaused ? 'play' : 'pause',
    run: () => show.pause(!show.isPaused),
  });
  ui.showBar.textContent = '';
  ui.showBar.append(
    button({ key: 'show-back', label: 'Back', iconName: 'back', run: () => show.step(-1) }),
    count,
    button({ key: 'show-next', label: 'Next', iconName: 'closed', cls: 'is-main', run: () => show.step(1) }),
    ...(show.isAuto ? [pause] : []),
    button({ key: 'show-restart', label: 'Start again', iconName: 'restart', run: () => show.go(0) }),
    panelButton(screen, doc, 'show-set', 'present', { label: 'How to present', iconName: 'options' }),
    button({ key: 'show-stop', label: 'Stop presenting', text: 'Stop', iconName: 'close', run: () => show.stop() }),
  );
  for (const [key, isOff] of [
    ['show-back', show.at === 0],
    ['show-next', isLast],
  ])
    ui.showBar.querySelector?.(`[data-k="${key}"]`)?.setAttribute('aria-disabled', String(isOff));
  if (active?.startsWith('show-')) ui.showBar.querySelector?.(`[data-k="${active}"]`)?.focus?.();
  ui.showTitle.hidden = show.at > 0;
  ui.showTitle.textContent = local.nodes.find((n) => n.id === show.noteId)?.title || 'Untitled';
  screen.panels.syncButtons();
  if (screen.panels.current() === 'present') fillPresent(ctx);
}

/** The panel: how to present, and while presenting also how it goes on. */
function fillPresent(ctx) {
  const { doc, screen, show } = ctx;
  const { body } = screen;
  const had = doc.activeElement?.dataset?.k;
  body.present.textContent = '';
  const row = (key, label, checked, run, hint = null) =>
    body.present.append(menuRow(doc, { key: `present-${key}`, label, hint, checked, run }));
  const isOn = show.isOn();
  for (const how of waysOf(ctx)) {
    const run = () => {
      if (isOn) return show.set({ how });
      screen.panels.close({ refocus: false });
      return show.start(how);
    };
    row(how, HOW[how][0], isOn ? show.how === how : undefined, run, HOW[how][1]);
  }
  body.present.append(menuHeading(doc, 'It moves on'));
  row('press', 'At each press', !show.isAuto, () => show.set({ isAuto: false }), 'a click, a swipe, Space or an arrow');
  row('auto', 'By itself', show.isAuto, () => show.set({ isAuto: true }), 'you can pause it');
  row('loop', 'Start again after the end', show.isLoop, () => show.set({ isLoop: !show.isLoop }));
  row('checked', 'Only checked items', show.isOnlyChecked, () => show.set({ isOnlyChecked: !show.isOnlyChecked }));
  if (had?.startsWith('present-')) body.present.querySelector?.(`[data-k="${had}"]`)?.focus?.();
}

/** While presenting, every key and press is about going on, and nothing reaches the note. */
function bindShow(ctx) {
  const { doc, hostEl, ui, screen } = ctx;
  // The window hears of it before anything on the page does.
  const view = doc.defaultView?.addEventListener ? doc.defaultView : doc;
  const isHere = () => ctx.show.isOn() && !isBehind(doc, hostEl);
  view.addEventListener?.(
    'keydown',
    (ev) => {
      if (!isHere() || screen.panels.current()) return;
      // A button at the foot is pressed as anywhere else.
      const isButton = ui.showBar.contains?.(doc.activeElement) && [' ', 'Enter'].includes(ev.key);
      if (ev.key === 'Tab' || isButton) return;
      ev.stopImmediatePropagation();
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const way = WAYS[ev.key];
      if (!way && !['Escape', 'Home'].includes(ev.key)) return;
      ev.preventDefault();
      if (ev.key === 'Escape') ctx.show.stop();
      else if (ev.key === 'Home') ctx.show.go(0);
      else if (!ev.repeat) ctx.show.step(way);
    },
    true,
  );
  let from = null;
  let isSwipe = false;
  const onPage = (ev) => isHere() && ui.scroll.contains?.(ev.target);
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click', 'dblclick', 'wheel', 'contextmenu'])
    view.addEventListener?.(
      type,
      (ev) => {
        if (!onPage(ev)) return;
        ev.stopImmediatePropagation();
        if (type === 'pointerdown') [from, isSwipe] = [{ x: ev.clientX, y: ev.clientY }, false];
        if (type === 'pointerup' && from) {
          const [dx, dy] = [ev.clientX - from.x, ev.clientY - from.y];
          isSwipe = Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy);
          if (isSwipe) ctx.show.step(dx < 0 ? 1 : -1);
        }
        if (type === 'pointerup' || type === 'pointercancel') from = null;
        if (type !== 'click' || ev.target.closest?.(OWN)) return;
        ev.preventDefault();
        // An open panel closes first, and a swipe has gone on already.
        if (screen.panels.current()) return void screen.panels.close();
        if (!isSwipe) ctx.show.step(1);
        isSwipe = false;
      },
      { capture: true, passive: false },
    );
  // The focus can move the page to something that is out of sight.
  ui.scroll.addEventListener?.('scroll', () => {
    if (ctx.show.isOn()) Object.assign(ui.scroll, { scrollLeft: 0, scrollTop: 0 });
  });
  // Escape in full screen is for the browser, and it says only this.
  doc.addEventListener?.('fullscreenchange', () => {
    if (ctx.show.isFull && !doc.fullscreenElement) ctx.show.stop();
  });
  if (globalThis.ResizeObserver) new ResizeObserver(() => ctx.show.again()).observe(ui.scroll);
}

/** The button for it. On a phone it is a row in Tools. */
export const presentButton = (ctx, screen) =>
  panelButton(screen, ctx.doc, 'present', 'present', { label: 'Present', text: 'Present', iconName: 'present' });

export function createPresenting(ctx, screen, add) {
  const { ui } = ctx;
  add('showTitle', 'tk-show-title').hidden = true;
  add('showBar', 'tk-show-bar').hidden = true;
  ui.showBar.setAttribute('role', 'toolbar');
  ui.showBar.setAttribute('aria-label', 'Presenting');
  screen.fill.present = () => fillPresent(ctx);
  ctx.screen ??= screen;
  ctx.show = createShow(ctx);
  bindShow(ctx);
}
