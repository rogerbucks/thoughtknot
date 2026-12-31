// The exact look of an item at one time (#3345): shown or not, its size, colour and line, and where it stands. While "Move
// it" is on, the item can be dragged on the page to where it should be at that time. It moves only in the timeline, never
// in the note.

import { boxElOf } from './item-size.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { TINTS, clock, lookAt, makeLook } from './note-timeline-fx.js';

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
function moveButtons({ doc }, tl, item) {
  const { dx, dy } = placeAt(tl.data.cues, item.id, tl.now());
  const flip = () => {
    tl.halt();
    tl.isMoving = !tl.isMoving;
    tl.redraw();
  };
  const label = 'Move it: drag the item to where it should be at this time';
  const on = barButton(doc, { key: 'tl-move', label, text: 'Move it', pressed: Boolean(tl.isMoving), run: flip });
  if (!tl.isMoving) return [on];
  const ways = WAYS.map(([id, text, x, y]) => {
    const to = (from) => ({ dx: from.dx + x * STEP, dy: from.dy + y * STEP });
    const run = () => void moveTo(tl, item, to, (at) => `Moved at ${clock(at)}.`);
    return barButton(doc, { key: `tl-move-${id}`, label: `Move it a little ${id}`, text, run });
  });
  const home = () =>
    void moveTo(
      tl,
      item,
      () => ({ dx: 0, dy: 0 }),
      (at) => `Back in its place at ${clock(at)}.`,
    );
  if (dx || dy)
    ways.push(barButton(doc, { key: 'tl-move-home', label: 'Back in its place', text: 'In place', run: home }));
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
export function bindMoving({ ui, local }, tl) {
  const host = ui.scroll;
  if (!host?.addEventListener) return;
  let drag = null;
  let swallows = false;
  const chosen = (ev) => {
    if (!tl.isMoving || !tl.isFine || !local.timelineOpen || !tl.data || tl.data.days) return null;
    const item = tl.chosenItem();
    return item?.el.contains(ev.target) ? item : null;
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
      drag = { item, from, zoom, pointer: ev.pointerId, x: ev.clientX, y: ev.clientY, isDrag: false };
      host.setPointerCapture?.(ev.pointerId);
    },
    true,
  );
  host.addEventListener(
    'pointermove',
    (ev) => {
      if (ev.pointerId !== drag?.pointer) return;
      take(ev);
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
    const { item, isDrag } = drag;
    const { dragged } = tl;
    drag = null;
    swallows = true;
    if (isDrag && ev.type === 'pointerup') {
      const { dx, dy } = dragged;
      await moveTo(
        tl,
        item,
        () => ({ dx, dy }),
        (at) => `Moved at ${clock(at)}.`,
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
      `Saved at ${clock(tl.now())}.`,
    );
  const shows = mk(doc, 'div', 'tk-nm-seg');
  for (const [value, label] of [
    [1, 'Show'],
    [0.25, 'Dim'],
    [0, 'Hide'],
  ]) {
    const checked = Math.abs((now.opacity ?? 1) - value) < 0.05;
    shows.append(menuRow(doc, { key: `tl-show-${value}`, label, checked, run: () => set({ opacity: value }) }));
  }
  const size = now.scale ?? 1;
  const sized = (by) => () => set({ scale: Number(Math.min(3, Math.max(0.3, size + by)).toFixed(2)) });
  const tints = Object.entries(TINTS).map(([key, name]) => {
    const isOn = now.fill === key;
    const label = `${name} tint`;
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
    barButton(doc, { key: 'tl-smaller', label: 'Smaller', text: 'A−', run: sized(-0.1) }),
    barButton(doc, { key: 'tl-bigger', label: 'Bigger', text: 'A+', run: sized(0.1) }),
    ...tints,
    barButton(doc, { key: 'tl-outline', label: 'Outline', text: 'Outline', pressed: isLit, run: line }),
    ...moveButtons(ctx, tl, item),
  );
  return part;
}
