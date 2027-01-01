// Zooming and moving around a note with the wheel, a trackpad, two fingers, the keys, and by dragging an empty space
// (#3398). What each does is in `note-screen-zoom.js`, and all of it has a button too.

import { isBehind } from './note-screen-undo.js';

const { hypot, max, min } = Math;
/** What is empty: the note itself and the room around its items. */
const EMPTY =
  '.tk-note-scroll, .tk-stage2-body, .tk-tree-host, .is-root, .is-root > .tk-container-body, .is-root > .tk-container-body > .tk-slot, .is-root > .tk-container-body > .tk-lane, .is-root > .tk-container-body > .tk-lane > .tk-slot';
const SLIP = 4;
/** A wheel says nothing when it stops, so this long without it is the end. */
const SETTLE_MS = 180;

/** One of these for each time the screen is drawn is enough. */
function onceDrawn(fn) {
  const wait = globalThis.requestAnimationFrame;
  let isWaiting = false;
  return () => {
    if (!wait) return fn();
    if (isWaiting) return;
    isWaiting = true;
    wait(() => {
      isWaiting = false;
      fn();
    });
  };
}

/** While a zoom goes on only the picture changes. The words settle when it is over, which takes long in a large note. */
function createStretch({ ui }, zoom) {
  const { scroll, treeHost } = ui;
  let held = null;
  return {
    isOn: () => held !== null,
    start(at) {
      const { by } = zoom.now();
      const { left, top } = treeHost.getBoundingClientRect();
      held = { by, from: at, at, scale: 1 };
      treeHost.style.transformOrigin = `${(at[0] - left) / by}px ${(at[1] - top) / by}px`;
    },
    /** `scale` is how large it is next to what it was at the start, and `at` is where that place is now. */
    move(at, scale) {
      const { by, from } = held;
      Object.assign(held, { at, scale: zoom.within(by * scale) / by });
      const [x, y] = [0, 1].map((i) => (at[i] - from[i]) / by);
      treeHost.style.transform = `translate(${x}px, ${y}px) scale(${held.scale})`;
      zoom.nav?.setZoom(by * held.scale);
    },
    end() {
      if (!held) return;
      const { by, from, at, scale } = held;
      held = null;
      Object.assign(treeHost.style, { transform: '', transformOrigin: '' });
      if (scale !== 1) zoom.to(by * scale, from);
      scroll.scrollLeft -= at[0] - from[0];
      scroll.scrollTop -= at[1] - from[1];
    },
  };
}

function bindWheel({ ui }, zoom, stretch) {
  let far = 0;
  let at = null;
  let scale = 1;
  let timer = null;
  const settle = () => {
    clearTimeout(timer);
    stretch.end();
  };
  const go = onceDrawn(() => {
    // Another place is zoomed at from there on.
    const from = stretch.isOn() && at.from;
    if (!from || hypot(from[0] - at.x, from[1] - at.y) > SLIP) settle();
    if (!stretch.isOn()) {
      scale = 1;
      at.from = [at.x, at.y];
      stretch.start(at.from);
    }
    const { by } = zoom.now();
    scale = zoom.within(by * scale * max(0.88, min(1.13, Math.exp(-far * 0.0045)))) / by;
    far = 0;
    stretch.move(at.from, scale);
    clearTimeout(timer);
    timer = setTimeout(settle, SETTLE_MS);
  });
  ui.scroll.addEventListener?.(
    'wheel',
    (ev) => {
      if (!ev.ctrlKey && !ev.metaKey) return void settle();
      ev.preventDefault();
      far += ev.deltaY;
      at = { from: at?.from, x: ev.clientX, y: ev.clientY };
      go();
    },
    { passive: false },
  );
  ui.scroll.addEventListener?.('pointerdown', settle, true);
  // Safari on a Mac tells of a pinch in its own way. On a touch screen the fingers do.
  const on = (name, fn) =>
    ui.scroll.addEventListener?.(
      name,
      (ev) => {
        if (globalThis.navigator?.maxTouchPoints > 0) return;
        ev.preventDefault();
        fn(ev);
      },
      { passive: false },
    );
  let pinchedAt = null;
  on('gesturestart', (ev) => {
    settle();
    pinchedAt = [ev.clientX, ev.clientY];
    stretch.start(pinchedAt);
  });
  on('gesturechange', (ev) => stretch.isOn() && stretch.move(pinchedAt, ev.scale));
  on('gestureend', settle);
}

function bindFingers(ctx, stretch) {
  const { scroll } = ctx.ui;
  let far = 0;
  const read = ({ touches: [a, b] }) => ({
    at: [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2],
    far: max(1, hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
  });
  const on = (name, fn) => scroll.addEventListener?.(name, fn, { passive: false });
  on('touchstart', (ev) => {
    if (ev.touches.length !== 2 || ctx.inkController?.getState().drawMode) return;
    stretch.end();
    const now = read(ev);
    far = now.far;
    stretch.start(now.at);
  });
  on('touchmove', (ev) => {
    if (!stretch.isOn() || ev.touches.length < 2) return;
    if (ev.cancelable) ev.preventDefault();
    const now = read(ev);
    stretch.move(now.at, now.far / far);
  });
  on('touchend', stretch.end);
  on('touchcancel', stretch.end);
}

/** Dragging an empty space with the mouse moves the note, and so does the middle button anywhere. */
function bindPan(ctx) {
  const { doc, ui, hostEl } = ctx;
  const { scroll } = ui;
  let from = null;
  let isMoved = false;
  const end = () => {
    from = null;
    hostEl.classList?.remove('is-panning');
  };
  scroll.addEventListener?.('pointerdown', (ev) => {
    isMoved = false;
    const isMiddle = ev.button === 1;
    if (ev.pointerType !== 'mouse' || (ev.button && !isMiddle) || ctx.inkController?.getState().drawMode) return;
    if (!isMiddle && (ev.shiftKey || !ev.target.matches(EMPTY))) return;
    const hasMore = scroll.scrollWidth > scroll.clientWidth || scroll.scrollHeight > scroll.clientHeight;
    const box = scroll.getBoundingClientRect();
    // The scrollbars are a part of it too.
    const isBar = ev.clientX > box.left + scroll.clientWidth || ev.clientY > box.top + scroll.clientHeight;
    if (!hasMore || isBar) return;
    // The browser would start to select words, or to scroll by itself.
    ev.preventDefault();
    from = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, left: scroll.scrollLeft, top: scroll.scrollTop };
    doc.activeElement?.blur?.();
  });
  doc.addEventListener?.('pointermove', (ev) => {
    if (from?.id !== ev.pointerId) return;
    const [dx, dy] = [ev.clientX - from.x, ev.clientY - from.y];
    if (!isMoved && hypot(dx, dy) < SLIP) return;
    isMoved = true;
    hostEl.classList.add('is-panning');
    Object.assign(scroll, { scrollLeft: from.left - dx, scrollTop: from.top - dy });
  });
  doc.addEventListener?.('pointerup', (ev) => from?.id === ev.pointerId && end());
  doc.addEventListener?.('pointercancel', end);
  // Letting go is not a press on the note, which would clear what is selected.
  scroll.addEventListener?.(
    'click',
    (ev) => {
      if (!isMoved) return;
      isMoved = false;
      ev.preventDefault();
      ev.stopPropagation();
    },
    true,
  );
}

function bindKeys(ctx, zoom) {
  const { doc, hostEl, ui } = ctx;
  const jobs = {
    '+': () => zoom.step('in'),
    '=': () => zoom.step('in'),
    '-': () => zoom.step('out'),
    0: () => zoom.to(1),
    1: () => zoom.fit(),
    2: () => zoom.fit('wide'),
    3: () => zoom.item(),
  };
  doc.addEventListener?.('keydown', (ev) => {
    const job = jobs[ev.key];
    if (!job || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (!hostEl.getClientRects?.().length || isBehind(doc, hostEl)) return;
    // While drawing, the numbers choose a pen.
    if (/[1-9]/.test(ev.key) && ctx.inkController?.getState().drawMode) return;
    // The full view of a drawing lies over the note, and has a zoom of its own.
    if (ctx.local.ink.full) return;
    if (ctx.screen?.panels.current() && ctx.screen.panels.current() !== 'zoom') return;
    const at = doc.activeElement;
    if (at?.isContentEditable || at?.matches?.('input, textarea, select')) return;
    if (at && at !== doc.body && !hostEl.contains(at)) return;
    if (ui.scroll.getClientRects?.().length === 0) return;
    ev.preventDefault();
    job();
  });
}

export function bindZoom(ctx, zoom) {
  const stretch = createStretch(ctx, zoom);
  bindWheel(ctx, zoom, stretch);
  bindFingers(ctx, stretch);
  bindPan(ctx);
  bindKeys(ctx, zoom);
}
