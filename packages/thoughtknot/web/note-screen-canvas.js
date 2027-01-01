// A canvas has no edge (#3528). When something goes left of its start or above it, the canvas gets room there, and what was
// on the screen stays where it was.

import { canvasOf, roomBefore, spotOf } from './item-place.js';
import { changeSort, sortOf } from './note-options.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { PLACE } from './note-sort.js';
import { region } from './region.js';
import { computeMinimapModel, renderSpatialMinimap } from './uxin-nav-and-preview.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-canvas', {
  order: 'Reading order',
  orderIs: 'for Document, and for reading aloud',
  places: 'From where items are',
  own: 'My own',
  ownIs: 'change it from the menu of an item',
  sorted: 'The note is no longer sorted.',
  show: 'Show the order',
  no: 'Read {no}',
});

/** A little further, because a bar on the screen can go away. */
const MORE = 80;

/** Where the view is, just before the note is drawn again. While that goes on it can be too small to stay there. */
export const viewNow = ({ ui: { scroll } }) => [scroll.scrollLeft || 0, scroll.scrollTop || 0];

/** Keeps the view of a canvas where it is, after it was drawn again with more or less room before its start. */
export function holdView(ctx) {
  const { local, ui } = ctx;
  const { treeHost } = ui;
  const root = treeHost.querySelector?.('.is-root');
  const canvas = canvasOf(root);
  const was = local.canvasRoom;
  const key = canvas && `${ctx.coreBase()}/${root.dataset.nodeId}`;
  local.canvasRoom = canvas ? { key, room: roomBefore(canvas) } : null;
  if (!canvas || was?.key !== key) return void ui.canvasEnd?.remove();
  const zoom = Number(treeHost.style.zoom) || 1;
  const [dx, dy] = local.canvasRoom.room.map((n, i) => (n - was.room[i]) * zoom);
  // Nothing went anywhere, and asking where the view is would make the browser lay out the page (#3962).
  if (!local.viewWas && dx === 0 && dy === 0) return;
  // One that is drawn in several steps can have been scrolled since.
  const [x, y] = local.viewWas ?? viewNow(ctx);
  const [left, top] = [x + dx, y + dy];
  scrollCanvas(ctx, left, top);
}

/** Puts the view of a canvas at a place, and makes room after it when there is less to scroll than that. */
export function scrollCanvas(ctx, left, top) {
  const { doc, ui } = ctx;
  const { scroll, stageBody } = ui;
  if (left === (scroll.scrollLeft || 0) && top === (scroll.scrollTop || 0)) return;
  Object.assign(scroll, { scrollLeft: left, scrollTop: top });
  if (scroll.scrollLeft >= left - 1 && scroll.scrollTop >= top - 1) return;
  // All of a small canvas is on the screen, so there is nothing to scroll. A dot at the far corner gives it that.
  ui.canvasEnd ??= mk(doc, 'span', 'tk-canvas-end');
  stageBody.append(ui.canvasEnd);
  const [at, view] = [stageBody.getBoundingClientRect(), scroll.getBoundingClientRect()];
  ui.canvasEnd.style.left = `${left - scroll.scrollLeft + view.left - at.left + scroll.clientWidth + MORE}px`;
  ui.canvasEnd.style.top = `${top - scroll.scrollTop + view.top - at.top + scroll.clientHeight + MORE}px`;
  Object.assign(scroll, { scrollLeft: left, scrollTop: top });
}

/** Lets go of the extra room, for showing all of it. */
export const endView = ({ ui }) => ui.canvasEnd?.remove();

/** Numbers the items of the open canvas in the order they are read in, for as long as the user wants to see that. */
export function showOrder(ctx) {
  const root = ctx.ui.treeHost.querySelector?.('.is-root');
  const canvas = canvasOf(root);
  for (const el of canvas?.querySelectorAll('.tk-canvas-no') ?? []) el.remove();
  if (!canvas || !ctx.local.showsOrder.has(root.dataset.nodeId)) return;
  const slots = [...canvas.children].filter((one) => one.classList.contains('tk-slot'));
  // Sorted by something else, such as the name, it is read in that order.
  const { order = [] } = ctx.local.itemsIn.get(root.dataset.nodeId) ?? {};
  const nth = (slot) => order.indexOf(slot.querySelector('[data-node-id]')?.dataset.nodeId);
  slots.sort((a, b) => nth(a) - nth(b));
  slots.forEach((slot, i) => {
    const text = region().number(i + 1);
    const no = mk(ctx.doc, 'span', 'tk-canvas-no', text);
    no.setAttribute('aria-label', say('no', { no: text }));
    slot.append(no);
  });
}

/** What can be chosen for a canvas, under the layouts in the picker. */
export function canvasRows(ctx, body, note) {
  const { doc, local } = ctx;
  const isOn = local.showsOrder.has(note.id);
  const toggle = () => {
    if (!local.showsOrder.delete(note.id)) local.showsOrder.add(note.id);
    ctx.renderStage();
  };
  const by = sortOf(ctx, note.id)[0]?.field;
  const isPlaces = by === PLACE;
  const set = (sort) => async () => {
    await changeSort(ctx, note.id, () => sort);
    if (by && !isPlaces && sortOf(ctx, note.id)[0]?.field !== by) ctx.setStatus(say('sorted'));
  };
  body.append(menuHeading(doc, say('order')));
  if (ctx.userApi())
    body.append(
      menuRow(doc, { key: 'order-places', label: say('places'), hint: say('orderIs'), checked: isPlaces, run: set([{ field: PLACE, part: null, down: false }]) }), // prettier-ignore
      menuRow(doc, { key: 'order-own', label: say('own'), hint: say('ownIs'), checked: !by, run: set([]) }),
    );
  body.append(menuRow(doc, { key: 'order-show', label: say('show'), checked: isOn, run: toggle }));
}

/** The part of a canvas that is on the screen, in its own pixels, and how large those are now. */
function viewOf({ ui: { scroll } }, canvas) {
  const [at, view] = [canvas.getBoundingClientRect(), scroll.getBoundingClientRect()];
  const zoom = at.width / canvas.offsetWidth || 1;
  const [w, h] = [scroll.clientWidth / zoom, scroll.clientHeight / zoom];
  return { zoom, x: (view.left - at.left) / zoom, y: (view.top - at.top) / zoom, w, h };
}

/** A small map of the open canvas, while some of it is out of sight. A press on it goes there. */
export function drawMinimap(ctx) {
  const { doc, ui } = ctx;
  const { scroll, treeHost, minimapHost: targetEl } = ui;
  const draw = () => {
    const canvas = canvasOf(treeHost.querySelector?.('.is-root'));
    const boxes = [...(canvas?.children ?? [])].flatMap((slot) => {
      const spot = spotOf(slot);
      const item = slot.querySelector('[data-node-id]');
      return spot && item
        ? [{ ...spot, isHolder: item.classList.contains('tk-container'), id: item.dataset.nodeId }]
        : [];
    });
    const view = canvas && viewOf(ctx, canvas);
    const isOut = ({ l, t, r, b }) => l < view.x || t < view.y || r > view.x + view.w || b > view.y + view.h;
    const visible = boxes.some(isOut);
    const placements = boxes.map(({ id, l, t, r, b }) => ({ child_id: id, x: l, y: t, w: r - l, h: b - t }));
    const nodesById = new Map(boxes.map(({ id, isHolder }) => [id, { role: isHolder ? 'container' : 'element' }]));
    const model = visible ? computeMinimapModel({ placements, nodesById, viewport: view }) : null;
    const onPanTo = ({ x, y }) => {
      scroll.scrollLeft += (x - view.x - view.w / 2) * view.zoom;
      scroll.scrollTop += (y - view.y - view.h / 2) * view.zoom;
    };
    renderSpatialMinimap({ doc, targetEl, model, visible, onPanTo });
  };
  if (!ui.drawMinimap) {
    let frame = null;
    const later = () => (frame ??= globalThis.requestAnimationFrame?.(() => ((frame = null), draw())) ?? null);
    scroll.addEventListener?.('scroll', later, { passive: true });
  }
  ui.drawMinimap = draw;
  draw();
}
