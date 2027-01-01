// Presenting a note (#3337, section 12). Moments follows the timeline from one moment to the next (#3345), and Tour goes
// from item to item. It moves on at each press, or by itself. Nothing in the note changes.

import { barButton, menuHeading, menuRow, mk, panelButton } from './note-screen-menus.js';
import { fitKept } from './kept-ink.js';
import { bindShow, isAway, isDrawing } from './note-show-keys.js';
import { shownNote } from './note-views.js';
import { resolveEffectiveView } from './view-overrides.js';
import { aimAt, isSmallWhole, itemsOfNote, leaveOut, letGo, lightUp } from './note-show-view.js';
import { clearSlide, readSlides, showSlide } from './note-show-slides.js';
import { slideRows } from './note-slide-choices.js';
import { effectRows, effectStops, hasEffects, keepPresent, keptPresent } from './note-show-effects.js';
import { lengthOf } from './note-timeline-data.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteShow', {
  slides: 'Slides',
  slidesHint: 'made from the layout of the note',
  moments: 'Moments',
  momentsHint: 'plays the timeline from one moment to the next',
  effects: 'Effects',
  effectsHint: 'plays the timeline, one effect at a press',
  tour: 'Tour',
  tourHint: 'the whole note, then each item in turn',
  stopOf: '{at} of {all}',
  go: 'Go on',
  pause: 'Pause',
  stopDrawing: 'Stop drawing',
  draw: 'Draw',
  back: 'Back',
  next: 'Next',
  startAgain: 'Start again',
  howPresent: 'How to present',
  stopPresenting: 'Stop presenting',
  stop: 'Stop',
  moves: 'It moves on',
  eachPress: 'At each press',
  clickSwipeSpace: 'a click, a swipe, Space or an arrow',
  itself: 'By itself',
  youCanPause: 'you can pause it',
  startAgainAfter: 'Start again after the end',
  onlyCheckedItems: 'Only checked items',
  present: 'Present',
  presenting: 'Presenting',
});

/** How long each stop stays when it goes on by itself. */
const STAY = Object.freeze({ slides: 8000, moments: 2500, effects: 600, tour: 5000 });
/** These follow the timeline. */
const ON_TIME = ['moments', 'effects'];
/** A moment ends just before the next one, so nothing of that one shows yet. */
const JUST_BEFORE = 20;

const isCalm = ({ doc }) => Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** The ways this note can be presented. */
export const waysOf = (ctx) =>
  ['slides', 'moments', 'effects', 'tour'].filter((how) =>
    how === 'effects' ? hasEffects(ctx.timeline) : how !== 'moments' || ctx.timeline?.data,
  );

/** The stops after the first one, which is the whole note, or the first slide. */
function stopsOf(ctx) {
  const { show, timeline } = ctx;
  if (show.how === 'slides') return show.slides.slice(1);
  if (show.how === 'tour') return itemsOfNote(ctx).map((el) => ({ id: el.dataset.nodeId }));
  // By itself it plays on, without stopping at each.
  if (show.how === 'effects') return effectStops(timeline.data, show.isAuto ? 'all' : show.by, timeline.ink);
  const { moments, days } = timeline.data;
  // On dates it goes to the day itself, and rests there.
  if (days) return moments.map((m, i) => ({ id: m.see, name: m.name, from: moments[i - 1]?.at ?? m.at, to: m.at }));
  return moments.map((m, i) => ({
    id: m.see ?? null,
    name: m.name,
    from: m.at,
    to: Math.max(m.at, moments[i + 1] ? moments[i + 1].at - JUST_BEFORE : lengthOf(timeline.data)),
  }));
}

/** An item that is also shown in the words of another is meant in its own place. */
const elementOf = (ctx, id) =>
  (id &&
    (itemsOfNote(ctx).find((el) => el.dataset.nodeId === id) ??
      [...(ctx.ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])].find(
        (el) => el.dataset.nodeId === id && el.getClientRects?.().length !== 0,
      ))) ||
  null;

/** An item, or for a drawing the item that it is on. A drawing on the page itself has none. */
function holderNear(ctx, id) {
  if (!id) return null;
  const line = [...(ctx.ui.stageBody.querySelectorAll?.('[data-drawing]') ?? [])].find(
    (el) => el.dataset.drawing === id,
  );
  const el = line?.closest?.('[data-node-id]') ?? elementOf(ctx, id);
  return el?.classList.contains('is-root') ? null : el;
}

function createShow(ctx) {
  const { doc, hostEl, ui, local, screen } = ctx;
  const show = { how: null, at: 0, isAuto: false, isLoop: false, isPaused: false, isOnlyChecked: false };
  Object.assign(show, { by: 'effect', speed: 1, isKeeping: false });
  show.slides = [];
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
    if (show.how === 'slides') {
      showSlide(ctx, show.slides[show.at], { isCalm: isQuick || isCalm(ctx) });
      return show.draw();
    }
    const el = elementOf(ctx, stop()?.id);
    show.lit = el?.dataset.nodeId ?? null;
    ctx.timeline.paint();
    lightUp(ctx, el);
    // Where the whole note is too small to read, it goes to what the effect is on, and dims nothing.
    const near = !el && isSmallWhole(ctx) ? holderNear(ctx, stop()?.near) : null;
    aimAt(ctx, el ?? near, { isQuick: isQuick || isCalm(ctx) });
    show.draw();
  };
  /** By itself, the next stop comes after a while, and after the last one it ends or starts again. */
  const goOn = () => {
    // Nothing moves away under the pen, or while a choice is made about what is shown.
    if (!show.isAuto || show.isPaused || isDrawing(ctx) || screen.panels.current()) return wait(0, null);
    const isLast = show.at >= stopsOf(ctx).length;
    if (isLast && !show.isLoop) return wait(0, null);
    return wait(STAY[show.how], () => show.go(isLast ? 0 : show.at + 1));
  };
  /** The timeline at a stop. Going forward plays it, and going back shows how it ended. */
  const playTo = (now, isPlayed) => {
    ctx.timeline.halt();
    if (!ON_TIME.includes(show.how)) return false;
    const { inner } = ctx.timeline;
    if (!isPlayed || show.at === 0) inner.forgetTurns();
    const isStill = now && now.to <= now.from && !inner.isDue(now.to);
    if (!now || !isPlayed || isCalm(ctx) || isStill) {
      player.seek(now?.to ?? 0);
      if (now) inner.passTurns(now.to);
      if (now && isPlayed) ctx.timeline.sounds.reach(now.from, now.to);
      return false;
    }
    player.seek(now.from);
    ctx.timeline.playTo(now.to);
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
    if (ctx.timeline.isRunning() && way > 0) {
      const { to } = stop();
      ctx.timeline.skipTo(to);
      return void goOn();
    }
    const next = show.at + way;
    if (next > stopsOf(ctx).length && show.isLoop) return void show.go(0);
    if (next < 0 || next > stopsOf(ctx).length) return;
    show.go(next, { isPlayed: way > 0 });
  };
  show.resume = () => show.isOn() && !ctx.timeline.isRunning() && goOn();
  const isDue = () => ctx.timeline.inner.isDue(player.currentTimeMs);
  show.pause = (isPaused) => {
    show.isPaused = isPaused;
    // A sound can still run on while the playhead waits.
    if (isPaused) ctx.timeline.rest();
    if (isPaused) wait(0, null);
    // A note inside goes on with its turn.
    else if (ctx.timeline.inner.turn) ctx.timeline.inner.toggleTurn();
    // Something that was halfway plays to its end.
    else if (ON_TIME.includes(show.how) && stop() && (player.currentTimeMs < stop().to - 1 || isDue())) {
      ctx.timeline.playTo(stop().to);
    } else {
      if (ON_TIME.includes(show.how)) ctx.timeline.sounds.resume(player.currentTimeMs);
      goOn();
    }
    show.draw();
  };
  /** What was kept with the timeline, unless a change is on its way there. */
  show.read = () => {
    if (!show.isOn() && !show.isKeeping) Object.assign(show, keptPresent(ctx.timeline));
  };
  const keep = async (next) => {
    const isKept = Object.keys(next).some((key) => ['by', 'speed', 'isAuto', 'isLoop'].includes(key));
    if (ctx.timeline.data && isKept) {
      show.isKeeping = true;
      const saved = keepPresent(ctx.timeline, show);
      fillPresent(ctx);
      await saved;
      show.isKeeping = false;
    }
    fillPresent(ctx);
  };
  const stayThere = () => {
    const ms = player.currentTimeMs;
    const isRunning = ctx.timeline.isRunning();
    const all = stopsOf(ctx);
    show.at = Math.min(all.length, all.filter(({ to }) => to <= ms + 1).length + (isRunning ? 1 : 0));
    if (isRunning && stop()) ctx.timeline.playTo(stop().to);
  };
  show.set = (next) => {
    if (show.isOn() && ON_TIME.includes(next.how)) ctx.timeline.sounds.prime();
    const isOther = 'how' in next || 'isOnlyChecked' in next;
    Object.assign(show, next, { isPaused: false });
    // Chosen before it starts, it counts from then on.
    if (!show.isOn()) return keep(next);
    if ('speed' in next) player.setSpeed(show.speed);
    if (isOther) return begin();
    // The stops can be others now, and it stays where it is.
    if (show.how === 'effects' && ('by' in next || 'isAuto' in next)) stayThere();
    show.draw();
    return ctx.timeline.isRunning() ? undefined : goOn();
  };

  /** Tabs show one at a time, so for slides all of them are put on the page. */
  const unfold = () => {
    const { layout_mode: mode } = resolveEffectiveView(
      shownNote(
        ctx,
        local.nodes.find((n) => n.id === show.noteId),
      ),
      local.activeOverride,
    );
    const needsAll = show.how === 'slides';
    if (needsAll === Boolean(show.own)) return false;
    if (needsAll) {
      show.own = { override: local.activeOverride, isTabs: mode === 'tabs' };
      if (mode === 'tabs')
        local.activeOverride = { target_container_id: show.noteId, ...local.activeOverride, layout_mode: 'flow' };
    } else {
      if (local.activeContainerId === show.noteId) local.activeOverride = show.own.override;
      show.own = null;
      clearSlide(ctx);
      lightUp(ctx, null);
    }
    ctx.renderStage();
    return true;
  };
  const begin = () => {
    unfold();
    ctx.timeline.paint();
    leaveOut(ctx, show.isOnlyChecked);
    fitKept(ui.treeHost);
    if (show.how === 'slides') show.slides = readSlides(ctx, show.own);
    show.go(0, { isQuick: true });
  };

  show.start = (how) => {
    show.read();
    show.wasSpeed = player.speed;
    if (ON_TIME.includes(how) && 'speed' in keptPresent(ctx.timeline)) player.setSpeed(show.speed);
    show.speed = player.speed;
    // Some browsers only let a sound play later when it was started in a press.
    if (ON_TIME.includes(how)) ctx.timeline.sounds.prime();
    if (local.selectedNodeId) ctx.selectItem?.(null);
    if (isDrawing(ctx)) ctx.toggleDraw();
    // Only matches would leave out the other items without a word.
    screen.find.close({ refocus: false });
    const was = [ui.scroll.scrollLeft, ui.scroll.scrollTop];
    ctx.timeline.leave();
    Object.assign(show, { was, wasAt: player.currentTimeMs, noteId: local.activeContainerId });
    hostEl.classList.add('is-show');
    ui.showBar.setAttribute('aria-label', say('presenting'));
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
    if (isDrawing(ctx)) ctx.toggleDraw();
    // First, so that nothing goes on by itself when what plays is stopped.
    Object.assign(show, { how: null, at: 0, lit: null, isPaused: false });
    wait(0, null);
    ctx.timeline.halt();
    screen.panels.close();
    letGo(ctx);
    fitKept(ui.treeHost);
    ui.showBar.hidden = true;
    ui.showTitle.hidden = true;
    if (show.isFull) void doc.exitFullscreen?.().catch(() => {});
    show.isFull = false;
    unfold();
    ctx.timeline.inner.forgetTurns();
    player.setSpeed(show.wasSpeed);
    player.seek(show.wasAt);
    ctx.timeline.redraw();
    [ui.scroll.scrollLeft, ui.scroll.scrollTop] = show.was;
    const button = hostEl.querySelector?.('[data-k="present"]');
    (button?.offsetParent ? button : ui.scroll).focus?.({ preventScroll: true });
  };
  /** The slides can be others by now. The one with what was on the screen stays there. */
  const planAgain = () => {
    const id = show.slides[show.at]?.units[0]?.id;
    show.slides = readSlides(ctx, show.own);
    const same = show.slides.flatMap((slide, i) => (slide.units.some((u) => u.id === id) ? [i] : []));
    if (same.length > 0) show.at = same.reduce((a, b) => (Math.abs(b - show.at) < Math.abs(a - show.at) ? b : a));
  };
  /** The items were drawn again, or have another size. */
  show.again = () => {
    if (!show.isOn()) return;
    // Another screen can take its place, and then the keys belong to that one.
    if (isAway(hostEl)) return show.stop();
    if (local.activeContainerId !== show.noteId || !waysOf(ctx).includes(show.how)) return show.stop();
    leaveOut(ctx, show.isOnlyChecked);
    if (show.how === 'slides') planAgain();
    show.at = Math.min(show.at, stopsOf(ctx).length);
    settle(true);
    // The pen was taken up or put down.
    if (show.isInked !== isDrawing(ctx) && !ctx.timeline.isRunning()) goOn();
    show.isInked = isDrawing(ctx);
  };
  /** The notes on the page: the open one, and those inside it. */
  show.holders = () =>
    new Set([...(ui.treeHost.querySelectorAll?.('.tk-container') ?? [])].map((el) => el.dataset.nodeId));
  show.draw = () => drawBar(ctx, stopsOf(ctx));
  return show;
}

function drawBar(ctx, stops) {
  const { doc, ui, screen, show, local } = ctx;
  const all = stops.length + 1;
  const button = (props) => barButton(doc, props);
  const active = doc.activeElement?.dataset?.k;
  const isLast = show.at >= stops.length && !show.isLoop;
  const count = mk(doc, 'span', 'tk-show-count', say('stopOf', { at: show.at + 1, all }));
  count.setAttribute('aria-live', 'polite');
  const isSlides = show.how === 'slides';
  const { name } = stops[show.at - 1] ?? {};
  if (name) count.title = name;
  const pause = button({
    key: 'show-pause',
    label: show.isPaused ? say('go') : say('pause'),
    iconName: show.isPaused ? 'play' : 'pause',
    run: () => show.pause(!show.isPaused),
  });
  const drawing = isDrawing(ctx);
  const pen = button({
    key: 'show-pen',
    label: drawing ? say('stopDrawing') : say('draw'),
    iconName: 'pen',
    pressed: drawing,
    run: () => ctx.toggleDraw(),
  });
  ui.showBar.textContent = '';
  ui.showBar.append(
    button({ key: 'show-back', label: say('back'), iconName: 'back', run: () => show.step(-1) }),
    count,
    button({ key: 'show-next', label: say('next'), iconName: 'closed', cls: 'is-main', run: () => show.step(1) }),
    ...(show.isAuto ? [pause] : []),
    button({ key: 'show-restart', label: say('startAgain'), iconName: 'restart', run: () => show.go(0) }),
    ...(ctx.inkController ? [pen] : []),
    panelButton(screen, doc, 'show-set', 'present', { label: say('howPresent'), iconName: 'options' }),
    button({
      key: 'show-stop',
      label: say('stopPresenting'),
      text: say('stop'),
      iconName: 'close',
      run: () => show.stop(),
    }),
  );
  for (const [key, isOff] of [
    ['show-back', show.at === 0],
    ['show-next', isLast],
  ])
    ui.showBar.querySelector?.(`[data-k="${key}"]`)?.setAttribute('aria-disabled', String(isOff));
  if (active?.startsWith('show-')) ui.showBar.querySelector?.(`[data-k="${active}"]`)?.focus?.();
  const own = local.nodes.find((n) => n.id === show.noteId)?.title || untitled();
  ui.showTitle.hidden = show.at > 0 && !isSlides;
  ui.showTitle.textContent = (isSlides && show.slides[show.at]?.title) || own;
  screen.panels.syncButtons();
  if (screen.panels.current() === 'present') fillPresent(ctx);
}

/** The panel: how to present, and while presenting also how it goes on. */
function fillPresent(ctx) {
  const { doc, screen, show } = ctx;
  const { body } = screen;
  show.read();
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
    row(how, say(how), isOn ? show.how === how : undefined, run, say(`${how}Hint`));
  }
  body.present.append(menuHeading(doc, say('moves')));
  row('press', say('eachPress'), !show.isAuto, () => show.set({ isAuto: false }), say('clickSwipeSpace'));
  row('auto', say('itself'), show.isAuto, () => show.set({ isAuto: true }), say('youCanPause'));
  row('loop', say('startAgainAfter'), show.isLoop, () => show.set({ isLoop: !show.isLoop }));
  row('checked', say('onlyCheckedItems'), show.isOnlyChecked, () => show.set({ isOnlyChecked: !show.isOnlyChecked }));
  if (ctx.timeline?.data && !ctx.timeline.data.days && (!isOn || ON_TIME.includes(show.how))) {
    effectRows(ctx, body.present, {
      isBy: hasEffects(ctx.timeline) && (!isOn || show.how === 'effects') && !show.isAuto,
    });
  }
  if (show.how === 'slides') slideRows(ctx, body.present);
  if (had?.startsWith('present-')) body.present.querySelector?.(`[data-k="${had}"]`)?.focus?.();
}

/** The button for it. On a phone it is a row in Tools. */
export const presentButton = (ctx, screen) =>
  panelButton(screen, ctx.doc, 'present', 'present', {
    label: say('present'),
    text: say('present'),
    iconName: 'present',
  });

export function createPresenting(ctx, screen, add) {
  const { ui } = ctx;
  add('showTitle', 'tk-show-title').hidden = true;
  add('showBar', 'tk-show-bar').hidden = true;
  ui.showBar.setAttribute('role', 'toolbar');
  screen.fill.present = () => fillPresent(ctx);
  ctx.screen ??= screen;
  ctx.show = createShow(ctx);
  bindShow(ctx);
}
