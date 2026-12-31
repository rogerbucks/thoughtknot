// The exact look of an item at one time (#3345): shown or not, its size, colour and line, and where it stands. While "Move
// it" is on, the item can be dragged on the page to where it should be at that time. It moves only in the timeline, never
// in the note.

import { boxElOf } from './item-size.js';
import { isInHand, stopDrawing } from './note-pen-off.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { TINTS, clock, lookAt, makeLook } from './note-timeline-fx.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-timeline-fine', {
  move: 'Move it',
  moveHow: 'Move it: drag the item to where it should be at this time',
  moved: 'Moved at {time}.',
  left: 'Move it a little left',
  up: 'Move it a little up',
  down: 'Move it a little down',
  right: 'Move it a little right',
  home: 'In place',
  homeHow: 'Back in its place',
  isHome: 'Back in its place at {time}.',
  saved: 'Saved at {time}.',
  show: 'Show',
  dim: 'Dim',
  hide: 'Hide',
  tint: '{colour} tint',
  smaller: 'Smaller',
  bigger: 'Bigger',
  outline: 'Outline',
});

const STEP = 10;
/** How far a press moves before it is a drag, in pixels. */
const SLIP = 4;

const placeAt = (cues, id, ms) => {
  const { dx = 0, dy = 0 } = lookAt(cues, id, ms);
  return { dx, dy };
};

/** Saves where an item stands at the playhead. `to` gets the place it has there when it is its turn to be saved. */
async function moveTo(tl, item, to, message) {
  const at = Math.round(tl.now());
  await tl.change((now) => ({ cues: makeLook(now, item.id, at, to(placeAt(now.cues, item.id, at))) }), message(at));
}

const WAYS = Object.freeze([
  ['left', '←', -1, 0],
  ['up', '↑', 0, -1],
  ['down', '↓', 0, 1],
  ['right', '→', 1, 0],
]);

/** Turns dragging on or off, with a button for each direction for people who can't drag. */
function moveButtons(ctx, tl, item) {
  const { doc } = ctx;
  const { dx, dy } = placeAt(tl.data.cues, item.id, tl.now());
  const flip = () => {
    tl.halt();
    if (!tl.isMoving) stopDrawing(ctx);
    tl.isMoving = !tl.isMoving;
    tl.redraw();
  };
  const label = say('moveHow');
  const on = barButton(doc, { key: 'tl-move', label, text: say('move'), pressed: Boolean(tl.isMoving), run: flip });
  if (!tl.isMoving) return [on];
  const ways = WAYS.map(([id, text, x, y]) => {
    const to = (from) => ({ dx: from.dx + x * STEP, dy: from.dy + y * STEP });
    const run = () => void moveTo(tl, item, to, (at) => say('moved', { time: clock(at) }));
    return barButton(doc, { key: `tl-move-${id}`, label: say(id), text, run });
  });
  const home = () =>
    void moveTo(
      tl,
      item,
      () => ({ dx: 0, dy: 0 }),
      (at) => say('isHome', { time: clock(at) }),
    );
  if (dx || dy) ways.push(barButton(doc, { key: 'tl-move-home', label: say('homeHow'), text: say('home'), run: home }));
  return [on, ...ways];
}

/** While an item is dragged, it is where the pointer has it. */
export function withDrag(overrides, dragged) {
  if (!dragged) return overrides;
  const { id, dx, dy } = dragged;
  const all = new Map(overrides);
  const key = [...all.keys()].find((one) => {
    const ov = all.get(one);
    return ov.target_node_id === id && !ov.target_stroke_id && !ov.target_span_id;
  });
  return all.set(key ?? `drag:${id}`, { ...all.get(key), target_node_id: id, dx, dy });
}

/** Lets the chosen item be dragged while "Move it" is on. Everything else on the page works as it always does. */
export function bindMoving(ctx, tl) {
  const { ui, local } = ctx;
  const host = ui.scroll;
  if (!host?.addEventListener) return;
  let drag = null;
  let swallows = false;
  const chosen = (ev) => {
    if (!tl.isMoving || !tl.isFine || !local.timelineOpen || !tl.data || tl.data.days || isInHand(ctx)) return null;
    const item = tl.chosenItem();
    // A drawing has no element of its own to drag.
    return item?.el?.contains(ev.target) ? item : null;
  };
  const take = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  host.addEventListener(
    'pointerdown',
    (ev) => {
      swallows = false;
      const item = !drag && !ev.button && chosen(ev);
      if (!item) return;
      take(ev);
      tl.halt();
      const around = boxElOf(item.el).parentElement;
      // The page can be zoomed, and then a pixel under the pointer is not one of the note.
      const zoom = around.getBoundingClientRect().width / around.offsetWidth || 1;
      const from = placeAt(tl.data.cues, item.id, tl.now());
      drag = { item, from, zoom, pointer: ev.pointerId, x: ev.clientX, y: ev.clientY, isDrag: false, isOff: false };
      tl.letGo = () => {
        drag.isOff = true;
        tl.dragged = null;
        tl.paint();
      };
      host.setPointerCapture?.(ev.pointerId);
    },
    true,
  );
  host.addEventListener(
    'pointermove',
    (ev) => {
      if (ev.pointerId !== drag?.pointer) return;
      take(ev);
      if (drag.isOff) return;
      const [x, y] = [ev.clientX - drag.x, ev.clientY - drag.y];
      if (!drag.isDrag && Math.hypot(x, y) < SLIP) return;
      drag.isDrag = true;
      const { from, zoom, item } = drag;
      tl.dragged = { id: item.id, dx: Math.round(from.dx + x / zoom), dy: Math.round(from.dy + y / zoom) };
      tl.paint();
    },
    true,
  );
  const stop = async (ev) => {
    if (ev.pointerId !== drag?.pointer) return;
    take(ev);
    const { item, isDrag, isOff } = drag;
    const { dragged } = tl;
    drag = null;
    tl.letGo = null;
    swallows = true;
    if (isDrag && !isOff && ev.type === 'pointerup') {
      const { dx, dy } = dragged;
      await moveTo(
        tl,
        item,
        () => ({ dx, dy }),
        (at) => say('moved', { time: clock(at) }),
      );
    }
    // Another drag can have begun while this one was saved.
    if (tl.dragged === dragged) tl.dragged = null;
    tl.paint();
  };
  host.addEventListener('pointerup', stop, true);
  host.addEventListener('pointercancel', stop, true);
  for (const type of ['mousedown', 'dragstart', 'touchmove'])
    host.addEventListener(type, (ev) => chosen(ev) && take(ev), { capture: true, passive: false });
  host.addEventListener(
    'click',
    (ev) => {
      if (!swallows) return;
      swallows = false;
      take(ev);
    },
    true,
  );
}

/** The exact look at this time. */
export function renderFine(ctx, tl, item) {
  const { doc } = ctx;
  const now = lookAt(tl.data.cues, item.id, tl.now());
  const set = (look) =>
    void tl.change(
      (data) => ({ cues: makeLook(data, item.id, Math.round(tl.now()), look) }),
      say('saved', { time: clock(tl.now()) }),
    );
  const shows = mk(doc, 'div', 'tk-nm-seg');
  for (const [value, label] of [
    [1, say('show')],
    [0.25, say('dim')],
    [0, say('hide')],
  ]) {
    const checked = Math.abs((now.opacity ?? 1) - value) < 0.05;
    shows.append(menuRow(doc, { key: `tl-show-${value}`, label, checked, run: () => set({ opacity: value }) }));
  }
  const size = now.scale ?? 1;
  const sized = (by) => () => set({ scale: Number(Math.min(3, Math.max(0.3, size + by)).toFixed(2)) });
  const tints = Object.entries(TINTS).map(([key, name]) => {
    const isOn = now.fill === key;
    const label = say('tint', { colour: name });
    const b = barButton(doc, {
      key: `tl-tint-${key}`,
      label,
      pressed: isOn,
      run: () => set({ fill: isOn ? 'none' : key }),
    });
    const dot = mk(doc, 'span', 'tk-tl-tint');
    dot.dataset.tint = key;
    b.append(dot);
    return b;
  });
  const isLit = Number(now.highlight ?? 0) > 0.5;
  const line = () => set({ highlight: isLit ? 0 : 1 });
  const part = mk(doc, 'div', 'tk-tl-part');
  part.append(
    shows,
    barButton(doc, { key: 'tl-smaller', label: say('smaller'), text: 'A−', run: sized(-0.1) }),
    barButton(doc, { key: 'tl-bigger', label: say('bigger'), text: 'A+', run: sized(0.1) }),
    ...tints,
    barButton(doc, { key: 'tl-outline', label: say('outline'), text: say('outline'), pressed: isLit, run: line }),
    ...moveButtons(ctx, tl, item),
  );
  return part;
}
