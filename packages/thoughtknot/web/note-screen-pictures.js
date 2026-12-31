// Pictures on the note screen: which there are, where they show, and what keeps its shape for them (#3382).

import { boxRound, drawKeptInk, isBeside, keptOf, letGo, mostlyOn, pictureItem } from './kept-ink.js';
import { openTab } from './layout-registry.js';
import { canHoldItems } from './note-page.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { placesOf } from './note-screen-used.js';
import { isAllAreas } from './research-scope.js';
import { linesOf } from './word-ink.js';

/** Strokes made this soon after each other, in milliseconds, and this close, in pixels, are one picture. */
const SOON = 1200;
const CLOSE = 60;
const ITEM = '[data-node-id]';
const SVG = 'http://www.w3.org/2000/svg';
const count = (n) => `${n} ${n === 1 ? 'drawing' : 'drawings'}`;
const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

/** The drawings that are on words, and so not pictures, even when their words are gone. */
const onWords = (local, edge) =>
  (local.marks ?? []).some((one) => one.drawing === edge.from_id && one.node_id === edge.to_id);

/** The pictures on a note, as an item and as an open note, oldest first. */
export function picturesOf(local, id) {
  return (local.edges ?? []).flatMap((edge) => {
    if (edge.kind !== 'annotates' || edge.to_id !== id || edge.deleted_at) return [];
    const node = nodeOf(local, edge.from_id);
    const kept = keptOf(node);
    const has = () => local.inkStrokes.some((one) => one.ink_node_id === node.id && !one.deleted_at);
    return kept && !onWords(local, edge) && has() ? [{ id: node.id, node, kept }] : [];
  });
}

const itemsIn = (local, id) => local.placements.filter((p) => p.parent_id === id && !p.deleted_at);
const tabOf = (local, id) => openTab(itemsIn(local, id), local.activeTabByContainer.get(id));

/** Whether what a picture was drawn over shows now. One on a tab that is gone shows on every tab. */
const isOnTab = (local, id, tab) =>
  !tab || tab === tabOf(local, id) || !itemsIn(local, id).some((p) => p.child_id === tab);

/** A picture on an item that is in no other note can only show on the open note. */
const showsAsPage = (local, id, { as, layout, tab }, layoutMode) =>
  as === 'page' ? !layout || (layout === layoutMode && isOnTab(local, id, tab)) : placesOf(local, id).length === 0;

/** The element of the open note, which has its items in it. */
export const frameOf = (ui) => ui.treeHost.querySelector?.('.is-root') || null;
export const sizeOf = (el) => ({ width: el.offsetWidth, height: el.offsetHeight });

/** What `drawKeptInk` needs. A note is never as narrow as the card it was drawn on, so only its own pictures hold it. */
function heldBy(local, el, pictures, as) {
  const fixed = pictures.find(({ kept }) => kept.as === as && !kept.free);
  // A grid has one column on a phone, and it had one when it was drawn on there.
  el.classList.toggle('is-one-wide', Boolean(fixed?.kept.thin));
  el.classList.toggle('keeps-columns', Boolean(fixed && !fixed.kept.thin));
  // Items had other widths before they had sizes of their own.
  el.classList.toggle('had-columns', Boolean(fixed && !fixed.kept.sized));
  return {
    el,
    w: fixed?.kept.w ?? null,
    drawings: pictures.map(({ id, kept }) => ({
      id,
      // The items of a map keep their places when the note gets another size, and so does what is drawn over them.
      isFree: Boolean(kept.free) && Boolean(as),
      lines: linesOf(local.inkStrokes, id),
    })),
  };
}

/** Draws every picture that belongs on what is on the screen. Nothing changes for items without one. */
export function drawPictures(ctx, layoutMode, isShown) {
  const { doc, local, ui } = ctx;
  const root = frameOf(ui);
  letGo(ui.treeHost);
  if (!root || !doc.createElementNS || !isShown) return;
  const id = root.dataset.nodeId;
  const onPage = picturesOf(local, id).filter(({ kept }) => showsAsPage(local, id, kept, layoutMode));
  // On a Map each item has a place of its own, so the width of the note moves nothing.
  // The note comes first, because its items get their room from it.
  if (onPage.length > 0) drawKeptInk([heldBy(local, root, onPage, layoutMode === 'spatial' ? null : 'page')]);
  const items = [];
  for (const el of root.querySelectorAll(ITEM)) {
    if (el.tagName === 'TR') continue;
    const all = picturesOf(local, el.dataset.nodeId);
    const onCard = all.filter(({ kept }) => kept.as === 'card');
    if (onCard.length > 0) items.push(heldBy(local, el, onCard, 'card'));
    const inside = all.length - onCard.length;
    if (inside > 0 && el.tagName === 'ARTICLE') el.append(mk(doc, 'p', 'tk-ink-inside', `${count(inside)} inside`));
  }
  drawKeptInk(items);
}

/** How many lines of pictures do not show, because drawings are off or the items are rows of a table. */
export function hiddenPictureInk(local, activeId, items, { isOff, isTable, layoutMode }) {
  const lines = (its) => its.reduce((n, { id }) => n + linesOf(local.inkStrokes, id).length, 0);
  const own = picturesOf(local, activeId).filter(({ kept }) => showsAsPage(local, activeId, kept, layoutMode));
  const theirs = items.flatMap((p) => picturesOf(local, p.child_id).filter(({ kept }) => kept.as === 'card'));
  return (isOff ? lines(own) : 0) + (isOff || isTable ? lines(theirs) : 0);
}

/** Says under the title which pictures of the open note show somewhere else, and goes there. */
export function picturesElsewhere(ctx, { activeNode, eff }, layoutName) {
  const { doc, local } = ctx;
  const { id } = activeNode;
  const all = picturesOf(local, id).filter(({ kept }) => !showsAsPage(local, id, kept, eff.layout_mode));
  const where = ({ kept }) => (kept.as === 'card' ? '' : [kept.layout, kept.tab].filter(Boolean).join('-'));
  const groups = all.reduce((map, one) => map.set(where(one), [...(map.get(where(one)) ?? []), one]), new Map());
  return [...groups].map(([key, its]) => {
    const [{ kept }] = its;
    const { layout, tab } = kept.as === 'card' ? {} : kept;
    const [place] = placesOf(local, id);
    const inTab = tab && layout === eff.layout_mode ? `on "${nodeOf(local, tab)?.title || 'Untitled'}"` : null;
    const text = `${count(its.length)} ${inTab ?? (layout ? `in ${layoutName(layout)}` : 'on its card')}`;
    const show = layout
      ? () => {
          if (tab) local.activeTabByContainer.set(id, tab);
          if (inTab) ctx.renderStage();
          else ctx.applyTemporaryOverride({ layout_mode: layout });
        }
      : () => {
          // Opening a note goes back to where it was, so what is shown there comes after.
          ctx.openNote(place.parent_id, { back: true });
          Object.assign(local, { selectedNodeId: id, bringIntoView: id, returnTop: null });
          ctx.renderStage();
        };
    return barButton(doc, { key: `ink-${key || 'card'}`, label: `Show ${text}`, text, run: show });
  });
}

/** The switch in a menu for whether something keeps the shape that its pictures were drawn on. */
export function shapeRow(ctx, body, { node, as, key, layoutMode, run }) {
  const { local, doc } = ctx;
  const its = picturesOf(local, node.id).filter(({ kept }) =>
    as === 'page' ? showsAsPage(local, node.id, kept, layoutMode) : kept.as === 'card',
  );
  if (its.length === 0 || !ctx.userApi()) return;
  const free = its.every(({ kept }) => kept.free);
  const label = as === 'page' && canHoldItems(node) ? 'Let the items move freely' : 'Let it change shape';
  const flip = () => run(() => saveChange(ctx, its, !free).then(ctx.loadStage));
  body.appendChild(menuRow(doc, { key, label, hint: count(its.length), checked: free, run: flip }));
}

/** Lets what these pictures are on change shape, from the message that says it does not. */
export async function letChange(ctx, pictures) {
  try {
    await ctx.asStep(() => saveChange(ctx, pictures, true));
    await ctx.loadStage();
  } catch (err) {
    ctx.setStatus(`That did not work: ${err.message}`);
  }
}

async function saveChange(ctx, pictures, free) {
  for (const { node, kept } of pictures) {
    const { properties_json: raw } = node;
    const now = { ...(typeof raw === 'string' ? JSON.parse(raw) : raw), kept: { ...kept, free } };
    await ctx.userApi()(`${ctx.coreBase()}/nodes/${encodeURIComponent(node.id)}`, {
      method: 'PATCH',
      body: { expected_rev: node.rev, patch: { properties_json: now } },
    });
  }
}

/** What can be drawn on in a note, with where it is. */
const itemsOf = (root) =>
  [...root.querySelectorAll(ITEM)]
    .filter((el) => el.tagName !== 'TR' && !el.closest('.is-mirror'))
    .map((el) => ({ el, at: el.getBoundingClientRect() }));

/** What a picture is drawn on, and how that is kept. */
export function placePicture(ctx, points) {
  const { ui } = ctx;
  const root = frameOf(ui);
  if (!root) return null;
  const items = itemsOf(root);
  // All research is not a stored record, so there it goes on the item that most of it is on.
  const find = isAllAreas(root.dataset.nodeId) ? mostlyOn : pictureItem;
  return keepOn(ctx, find(points, items)?.el ?? root);
}

/** An item or the open note as something to draw on, and how it keeps its shape. */
export function keepOn(ctx, el) {
  const { local, ui } = ctx;
  const { nodeId: targetId } = el.dataset;
  const isPage = el === frameOf(ui);
  const holds = canHoldItems(nodeOf(local, targetId));
  const layout = isPage && holds ? ctx.screen.lastView.eff.layout_mode : null;
  // A note without items has no tab.
  const tab = layout === 'tabs' ? tabOf(local, targetId) : null;
  const thin = isPage && Boolean(ui.phoneBar.offsetParent);
  const size = sizeOf(el);
  const kept = {
    as: isPage ? 'page' : 'card',
    w: size.width,
    // Beside a drawing from before sizes came, it is drawn over the older columns as well.
    ...(el.closest('.had-columns') ? {} : { sized: true }),
    ...(layout ? { layout } : {}),
    ...(tab ? { tab } : {}),
    ...(thin ? { thin } : {}),
  };
  const anchorSpace = isPage && holds ? 'container' : 'element';
  return { target: { targetId, anchorSpace, rect: el.getBoundingClientRect(), size }, kept };
}

/** The picture that a stroke goes on with, when it follows close behind it. */
export function goesOnWith(ctx, points, began) {
  const { last } = ctx.local.ink;
  if (!last || began - last.ended > SOON) return null;
  // Another tab or layout was opened since.
  const layout = ctx.screen?.lastView?.eff.layout_mode;
  if (last.kept.as === 'page' && !showsAsPage(ctx.local, last.target, last.kept, layout)) return null;
  const root = frameOf(ctx.ui);
  const all = [root, ...root.querySelectorAll(ITEM)];
  const el = all.find((one) => one.dataset.nodeId === last.target);
  // Two ticks on two items are two drawings, however close they are. One over several items can end on any of them.
  const on = el && el !== root && pictureItem(points, itemsOf(root))?.el;
  if (on && !el.contains(on) && !on.contains(el)) return null;
  const at = el?.getBoundingClientRect();
  // Kept in the measure of the item, because the page can move between two strokes.
  const inside = at && points.map(([x, y]) => [(x - at.left) / at.width, (y - at.top) / at.height]);
  const { width, height } = last.size;
  const isNear =
    at &&
    isBeside(
      inside.map(([x, y]) => [x * width, y * height]),
      last.box,
      CLOSE,
    );
  return isNear ? { rect: at, size: last.size, last } : null;
}

/** Remembers a picture for the next stroke. Its points are in the measure of what it is on. */
export function remember(ctx, { size, points, box = null, ...more }) {
  const local = points.map(([x, y]) => [x * size.width, y * size.height]);
  ctx.local.ink.last = { ...more, size, box: boxRound(local, box), ended: Date.now() };
}

/** The layer over the note for lines that are not stored yet. */
function liveLayer({ doc, ui }) {
  if (!ui.liveInk) {
    ui.liveInk = doc.createElementNS(SVG, 'svg');
    ui.liveInk.setAttribute('class', 'tk-live-ink');
    ui.liveInk.setAttribute('aria-hidden', 'true');
    ui.stageBody.appendChild(ui.liveInk);
  }
  return ui.liveInk;
}

/** Shows lines of a drawing that is being changed, by their places on the screen. */
export function drawLines(ctx, lines) {
  const { doc, ui } = ctx;
  if (!ui.liveInk && lines.length === 0) return;
  const layer = liveLayer(ctx);
  for (const el of [...layer.querySelectorAll('.is-draft')]) el.remove();
  const at = ui.stageBody.getBoundingClientRect();
  for (const { el, points, width, scale } of lines) {
    const line = doc.createElementNS(SVG, 'polyline');
    line.setAttribute('class', 'is-draft');
    line.setAttribute(
      'points',
      points.map(([x, y]) => `${(x - at.left).toFixed(1)},${(y - at.top).toFixed(1)}`).join(' '),
    );
    line.setAttribute('stroke', el.getAttribute('stroke'));
    line.setAttribute('stroke-width', String(width * scale));
    layer.append(line);
  }
}

/** Shows the line while it is drawn. It stays until the drawing itself is there. Without points it is taken away. */
export function drawLive(ctx, points, { color, width } = {}) {
  const { doc, ui, local } = ctx;
  if (!doc.createElementNS) return;
  if (!points) return void local.ink.live?.remove();
  if (points.length === 1) {
    local.ink.live = doc.createElementNS(SVG, 'polyline');
    local.ink.live.setAttribute('stroke', color);
    local.ink.live.setAttribute('stroke-width', String(width));
    liveLayer(ctx).appendChild(local.ink.live);
  }
  const at = ui.stageBody.getBoundingClientRect();
  const [x, y] = points.at(-1);
  const was = points.length === 1 ? '' : `${local.ink.live.getAttribute('points')} `;
  local.ink.live.setAttribute('points', `${was}${(x - at.left).toFixed(1)},${(y - at.top).toFixed(1)}`);
}
