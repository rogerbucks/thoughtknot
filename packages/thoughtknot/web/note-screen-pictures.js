// Pictures on the note screen: which there are, where they show, and what keeps its shape for them (#3382).

import { placeOfDrawing } from './ink-order.js';
import { anchorsAdded, anchorsOf, anchorsRubbed, itemsIn as itemsOn, shiftOf, startOf } from './ink-on-items.js';
import { canvasOf, columnOf, holdColumn } from './item-place.js';
import { sizeAgain } from './item-size.js';
import { turnedAround } from './item-turn.js';
import { addLineTo, penOn, setPoints } from './ink-line.js';
import { changeKept, clearKept, drawKeptInk, dropKept, keptOf, letGo } from './kept-ink.js';
import { boxRound, isBeside, mostlyOn, onItems, pictureItem } from './ink-under.js';
import { openTab } from './layout-registry.js';
import { canHoldItems } from './note-page.js';
import { readPen } from './ink-style.js';
import { barButton, isPhoneWide, menuRow, mk } from './note-screen-menus.js';
import { placesOf } from './note-screen-used.js';
import { isAllAreas } from './research-scope.js';
import { linesOf } from './word-ink.js';
import { quoted } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenPictures', {
  inside: { one: '{count} drawing inside', other: '{count} drawings inside' },
  drawings: { one: '{count} drawing', other: '{count} drawings' },
  onTab: { one: '{count} drawing on {tab}', other: '{count} drawings on {tab}' },
  inLayout: { one: '{count} drawing in {layout}', other: '{count} drawings in {layout}' },
  onCard: { one: '{count} drawing on its card', other: '{count} drawings on its card' },
  show: 'Show {what}',
  letItemsMove: 'Let the items move freely',
  letChangeShape: 'Let it change shape',
  didNotWork: 'That did not work: {message}',
});

/** Strokes made this soon after each other, in milliseconds, and this close, in pixels, are one picture. */
const SOON = 1200;
const CLOSE = 60;
const ITEM = '[data-node-id]';
const SVG = 'http://www.w3.org/2000/svg';
const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

/** The drawings that are on words, and so not pictures, even when their words are gone. */
const onWords = (local, edge) =>
  (local.marks ?? []).some((one) => one.drawing === edge.from_id && one.node_id === edge.to_id);

const hasLines = (local, id) => local.inkStrokes.some((one) => one.ink_node_id === id && !one.deleted_at);

/** The pictures on a note, as an item and as an open note, oldest first. Or only those among `its`. */
export function picturesOf(local, id, its = null) {
  return (local.edges ?? []).flatMap((edge) => {
    if (its && !its.has(edge.from_id)) return [];
    if (edge.kind !== 'annotates' || edge.to_id !== id || edge.deleted_at) return [];
    const node = nodeOf(local, edge.from_id);
    const kept = keptOf(node);
    return kept && !onWords(local, edge) && hasLines(local, node.id)
      ? [{ id: node.id, node, kept, place: placeOfDrawing(node.properties_json, edge.created_at) }]
      : [];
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

const drawingsOf = (local, pictures, as) =>
  pictures.map(({ id, kept, place }) => ({
    ...{ id, place },
    // The items of a map keep their places when the note gets another size, and so does what is drawn over them.
    isFree: Boolean(kept.free) && Boolean(as),
    isLoose: Boolean(kept.free),
    // On an empty part of a canvas it goes along with that.
    on: kept.as === 'page' ? (kept.on ?? (kept.layout === 'spatial' ? [] : null)) : null,
    start: kept.start,
    lines: linesOf(local.inkStrokes, id),
  }));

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
    drawings: drawingsOf(local, pictures, as),
  };
}

/**
 * Items without a place on a canvas stay where they were when something was drawn over them, also while drawings are off:
 * in rows for one from before they stood in a column, and otherwise in a column as wide as it was then.
 */
function holdPlaces(local, root, pictures, layoutMode) {
  const isCanvas = layoutMode === 'spatial';
  const isOlder = ({ kind, to_id: to, from_id: from, deleted_at: gone }) =>
    kind === 'annotates' &&
    to === root.dataset.nodeId &&
    !gone &&
    !keptOf(nodeOf(local, from)) &&
    hasLines(local, from);
  const had =
    isCanvas &&
    (pictures.some(({ kept }) => !kept.start) ||
      (local.edges ?? []).some((edge) => isOlder(edge) && !onWords(local, edge)));
  root.classList.toggle('had-places', had);
  holdColumn(root, isCanvas ? pictures.find(({ kept }) => kept.col && !kept.free)?.kept.col : null);
}

/** Draws every picture that belongs on what is on the screen. Nothing changes for items without one. */
export function drawPictures(ctx, layoutMode, isShown) {
  const { doc, local, ui } = ctx;
  const root = frameOf(ui);
  letGo(ui.treeHost);
  if (!root) return;
  const id = root.dataset.nodeId;
  const onPage = picturesOf(local, id).filter(({ kept }) => showsAsPage(local, id, kept, layoutMode));
  holdPlaces(local, root, onPage, layoutMode);
  if (!doc.createElementNS || !isShown) return;
  // On a Map each item has a place of its own, so the width of the note moves nothing.
  // The note comes first, because its items get their room from it.
  if (onPage.length > 0)
    drawKeptInk([heldBy(local, root, onPage, layoutMode === 'spatial' ? null : 'page')], () => ctx.drawings?.again());
  const items = [];
  for (const el of root.querySelectorAll(ITEM)) {
    if (el.tagName === 'TR') continue;
    const all = picturesOf(local, el.dataset.nodeId);
    const onCard = all.filter(({ kept }) => kept.as === 'card');
    if (onCard.length > 0) items.push(heldBy(local, el, onCard, 'card'));
    const inside = all.length - onCard.length;
    if (inside > 0 && el.tagName === 'ARTICLE')
      el.append(mk(doc, 'p', 'tk-ink-inside', say('inside', { count: inside })));
  }
  drawKeptInk(items);
}

/**
 * Where these drawings show now, for when only they moved (#3942): each element with its pictures. Null when one of them
 * shows in another way, such as on words, and then all of the note is drawn again. `holders` are what a drawing came on or
 * went away from. Those are the note and what is right on its canvas, or it is null too.
 */
export function shownAs({ local, ui }, drawings, layoutMode, holders = new Set()) {
  if (drawings.size === 0) return [];
  const root = frameOf(ui);
  if ((local.marks ?? []).some((one) => drawings.has(one.drawing))) return null;
  const on = new Set((local.edges ?? []).filter(({ from_id: id }) => drawings.has(id)).map(({ to_id: id }) => id));
  const shown = new Set();
  const canvas = canvasOf(root);
  const held = new Set();
  const found = [root, ...root.querySelectorAll(ITEM)].flatMap((el) => {
    const isHolder = holders.has(el.dataset.nodeId);
    if (!(isHolder || on.has(el.dataset.nodeId)) || el.tagName === 'TR') return [];
    const isPage = el === root;
    const its = shownOn(local, { el, isPage }, layoutMode, drawings);
    for (const { id } of its) shown.add(id);
    if (isHolder && (isPage || el.parentElement.parentElement === canvas)) held.add(el);
    return isHolder || its.length > 0 ? [{ el, isPage, layoutMode, moved: drawings, isHolder }] : [];
  });
  const isIn = new Set([...held].map((el) => el.dataset.nodeId));
  const isAll =
    found.every(({ el, isHolder }) => !isHolder || held.has(el)) && [...holders].every((id) => isIn.has(id));
  return isAll && [...drawings].every((id) => shown.has(id)) ? found : null;
}

const shownOn = (local, { el, isPage }, layoutMode, its = null) =>
  picturesOf(local, el.dataset.nodeId, its).filter(({ kept }) =>
    isPage ? showsAsPage(local, el.dataset.nodeId, kept, layoutMode) : kept.as === 'card',
  );

/**
 * Draws the pictures on those again. Everything else on the screen stays. `isHolder` is for one that got a drawing or lost
 * one: then it can have another size, and an item without any is as it was before the first one.
 */
export function drawThese(ctx, found) {
  const { local } = ctx;
  for (const { el, isPage, layoutMode, moved, isHolder } of found) {
    const as = isPage ? null : 'card';
    const its = shownOn(local, { el, isPage }, layoutMode);
    if (isPage && isHolder) holdPlaces(local, el, its, layoutMode);
    const changed = isPage && its.filter(({ id }) => moved.has(id));
    const ids = its.map(({ id }) => id);
    if (isPage && ids.length > 0 && changeKept(el, ids, drawingsOf(local, changed, as))) continue;
    if (isHolder) clearKept(el);
    else dropKept(el);
    const held = heldBy(local, el, its, as);
    if (ids.length > 0) drawKeptInk([held], isPage ? () => ctx.drawings?.again() : null);
    if (isHolder && !isPage) sizeAgain(el.parentElement);
  }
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
    const isOnTab = tab && layout === eff.layout_mode;
    const count = its.length;
    let text = say('onCard', { count });
    if (isOnTab) text = say('onTab', { count, tab: quoted(nodeOf(local, tab)) });
    else if (layout) text = say('inLayout', { count, layout: layoutName(layout) });
    const show = layout
      ? () => {
          if (tab) local.activeTabByContainer.set(id, tab);
          if (isOnTab) ctx.renderStage();
          else ctx.applyTemporaryOverride({ layout_mode: layout });
        }
      : () => {
          // Opening a note goes back to where it was, so what is shown there comes after.
          ctx.openNote(place.parent_id, { back: true });
          Object.assign(local, { selectedNodeId: id, bringIntoView: id, returnTop: null });
          ctx.renderStage();
        };
    return barButton(doc, { key: `ink-${key || 'card'}`, label: say('show', { what: text }), text, run: show });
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
  const label = as === 'page' && canHoldItems(node) ? say('letItemsMove') : say('letChangeShape');
  const flip = () => run(() => saveChange(ctx, its, !free).then(ctx.loadStage));
  body.appendChild(
    menuRow(doc, { key, label, hint: say('drawings', { count: its.length }), checked: free, run: flip }),
  );
}

/** Lets what these pictures are on change shape, from the message that says it does not. */
export async function letChange(ctx, pictures) {
  try {
    await ctx.asStep(() => saveChange(ctx, pictures, true));
    await ctx.loadStage();
  } catch (err) {
    ctx.setStatus(say('didNotWork', { message: err.message }));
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
    // On one that is turned, a drawing goes over it and stays upright.
    .filter((el) => el.tagName !== 'TR' && !el.closest('.is-mirror') && !turnedAround(el))
    .map((el) => ({ el, at: el.getBoundingClientRect() }));

/** What a picture is drawn on, and how that is kept. */
export function placePicture(ctx, points, lines = [points]) {
  const { ui } = ctx;
  const root = frameOf(ui);
  if (!root) return null;
  const items = itemsOf(root);
  // All research is not a stored record, so there it goes on the item that most of it is on.
  const find = isAllAreas(root.dataset.nodeId) ? mostlyOn : pictureItem;
  return keepOn(ctx, find(points, items)?.el ?? root, lines);
}

/** Which of these items lines on the screen go over, for a drawing on the whole note. */
function under(root, lines, items) {
  const { left, top, width } = root.getBoundingClientRect();
  const zoom = width / root.offsetWidth || 1;
  const own = lines.map((points) => points.map(([x, y]) => [(x - left) / zoom, (y - top) / zoom]));
  return onItems(own, items);
}
const itemsUnder = (root, lines, shift) => anchorsOf(under(root, lines, itemsOn(root)), shift);

/** How large the open note counts as for a drawing that can change shape. On a map that changes nothing. */
const freeSize = (ctx, kept, el) =>
  kept.free && ctx.screen.lastView.eff.layout_mode !== 'spatial' ? sizeOf(el) : undefined;

/** How far a drawing on the open note has gone along with its items. */
export function gone(ctx, drawing, el) {
  const kept = keptOf(nodeOf(ctx.local, drawing));
  const [line] = linesOf(ctx.local.inkStrokes, drawing);
  if (kept?.as !== 'page' || !line) return [0, 0];
  const { on, start, free } = kept;
  return shiftOf(el, on, line.size, { now: freeSize(ctx, kept, el), isLoose: Boolean(free), start });
}

/** The items whose middle is in the box round these lines. A ring with a gap in it is still round them. */
function round(root, lines, items) {
  const points = lines.flat();
  if (points.length === 0) return [];
  const { left, top, width } = root.getBoundingClientRect();
  const zoom = width / root.offsetWidth || 1;
  const box = boxRound(points.map(([x, y]) => [(x - left) / zoom, (y - top) / zoom]));
  return items.filter(({ at }) => {
    const [x, y] = [(at.left + at.right) / 2, (at.top + at.bottom) / 2];
    return x > box.left && x < box.right && y > box.top && y < box.bottom;
  });
}

/**
 * What a drawing on the open note is on when its lines, by their places on the screen, are `lines` and were `was`. Null
 * when it is on one item or on words. `rubbed` has the ids of the lines that go as a whole, when some of it is rubbed out.
 */
export function anchorsWith(ctx, drawing, el, { lines, was, rubbed = null }) {
  const { local, ui } = ctx;
  const kept = keptOf(nodeOf(local, drawing));
  const stored = linesOf(local.inkStrokes, drawing);
  // They are kept in the measure of the first line, and the first one can be the one that goes.
  const first = stored.find(({ id }) => !rubbed?.includes(id));
  if (kept?.as !== 'page' || el !== frameOf(ui) || !first || !canHoldItems(nodeOf(local, el.dataset.nodeId)))
    return null;
  const items = itemsOn(el);
  const [before, after] = [was, lines].map((all) => under(el, all, items));
  const now = freeSize(ctx, kept, el);
  const by = now ? [first.size.width / now.width, first.size.height / now.height] : undefined;
  const shift = gone(ctx, drawing, el);
  return rubbed
    ? anchorsRubbed(kept.on, items, { before, after: [...after, ...round(el, lines, items)] }, shift, by)
    : anchorsAdded(kept.on, items, { before, after }, shift, by);
}

/** An item or the open note as something to draw on, and how it keeps its shape. `lines` are on the screen. */
export function keepOn(ctx, el, lines = []) {
  const { local, ui } = ctx;
  const { nodeId: targetId } = el.dataset;
  const isPage = el === frameOf(ui);
  const holds = canHoldItems(nodeOf(local, targetId));
  const layout = isPage && holds ? ctx.screen.lastView.eff.layout_mode : null;
  // A note without items has no tab.
  const tab = layout === 'tabs' ? tabOf(local, targetId) : null;
  const thin = isPage && isPhoneWide(ctx);
  const size = sizeOf(el);
  const on = isPage && holds ? itemsUnder(el, lines) : [];
  const kept = {
    as: isPage ? 'page' : 'card',
    w: size.width,
    // Beside a drawing from before sizes came, it is drawn over the older columns as well.
    ...(el.closest('.had-columns') ? {} : { sized: true }),
    ...(layout ? { layout } : {}),
    ...(tab ? { tab } : {}),
    ...(thin ? { thin } : {}),
    ...(on.length > 0 ? { on } : {}),
    ...(canvasOf(el) ? { start: startOf(el), col: columnOf(canvasOf(el)) } : {}),
  };
  const anchorSpace = isPage && holds ? 'container' : 'element';
  return { target: { targetId, anchorSpace, rect: el.getBoundingClientRect(), size }, kept };
}

/** The box that the lines of a picture are measured in. A canvas can have grown since, or have got room before its start. */
function measureFor(el, { size, kept }) {
  const at = el?.getBoundingClientRect();
  const start = at && kept.as === 'page' && kept.start && startOf(el);
  if (!start) return { at };
  const zoom = at.width / el.offsetWidth || 1;
  const shift = start.map((n, i) => n - kept.start[i]);
  const [left, top] = [at.left + shift[0] * zoom, at.top + shift[1] * zoom];
  return { at: { left, top, width: size.width * zoom, height: size.height * zoom }, shift };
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
  const { at, shift } = measureFor(el, last);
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
  if (!isNear) return null;
  // What this line goes over as well belongs to the drawing too.
  const { on: _on, ...kept } = last.kept;
  const more = el === root && kept.as === 'page' && kept.layout ? itemsUnder(root, [points], shift) : [];
  return { rect: at, size: last.size, last, kept: { ...kept, ...(more.length > 0 ? { on: more } : {}) } };
}

/** Remembers a picture for the next stroke. Its points are in the measure of what it is on. */
export function remember(ctx, { size, points, box = null, ...more }) {
  const local = points.map(([x, y]) => [x * size.width, y * size.height]);
  ctx.local.ink.last = { ...more, size, box: boxRound(local, box), ended: Date.now() };
}

/** The layer over the note for lines that are not stored yet. */
export function liveLayer({ doc, ui }) {
  if (!ui.liveInk) {
    ui.liveInk = doc.createElementNS(SVG, 'svg');
    ui.liveInk.setAttribute('class', 'tk-live-ink');
    ui.liveInk.setAttribute('aria-hidden', 'true');
    ui.stageBody.appendChild(ui.liveInk);
  }
  return ui.liveInk;
}

/** A line in that layer. What holds it goes, or is marked, as one thing, also when its pen shows more than the line. */
function liveLine(ctx, look) {
  const layer = liveLayer(ctx);
  if (Object.keys(readPen(look.pen)).length === 0) {
    const line = addLineTo(layer, look);
    return { holder: line, line };
  }
  const holder = layer.appendChild(ctx.doc.createElementNS(SVG, 'g'));
  return { holder, line: addLineTo(holder, look) };
}

/** Shows lines of a drawing that is being changed, by their places on the screen. */
export function drawLines(ctx, lines) {
  const { ui } = ctx;
  if (!ui.liveInk && lines.length === 0) return;
  const layer = liveLayer(ctx);
  const at = lines.length > 0 ? ui.stageBody.getBoundingClientRect() : null;
  for (const el of [...layer.querySelectorAll('.is-draft')]) el.remove();
  for (const { el, points, width, scale } of lines) {
    const text = points.map(([x, y]) => `${(x - at.left).toFixed(1)},${(y - at.top).toFixed(1)}`).join(' ');
    const look = { color: el.getAttribute('stroke'), width: width * scale, pen: penOn(el) };
    liveLine(ctx, { ...look, points: text }).holder.classList.add('is-draft');
  }
}

/** Shows all of the line again, when the pen made it neat. */
export function redrawLive({ ui, local }, points) {
  const at = ui.stageBody.getBoundingClientRect();
  const text = points.map(([x, y]) => `${(x - at.left).toFixed(1)},${(y - at.top).toFixed(1)}`).join(' ');
  if (local.ink.liveLine) setPoints(local.ink.liveLine, text);
}

/** Shows the line while it is drawn. It stays until the drawing itself is there. Without points it is taken away. */
export function drawLive(ctx, points, { color, width, pen } = {}) {
  const { doc, ui, local } = ctx;
  if (!doc.createElementNS) return;
  if (!points) return void local.ink.live?.remove();
  const at = ui.stageBody.getBoundingClientRect();
  const [x, y] = points.at(-1);
  const now = `${(x - at.left).toFixed(1)},${(y - at.top).toFixed(1)}`;
  if (points.length === 1) {
    const { holder, line } = liveLine(ctx, { points: now, color, width, pen });
    return void Object.assign(local.ink, { live: holder, liveLine: line });
  }
  setPoints(local.ink.liveLine, `${local.ink.liveLine.getAttribute('points')} ${now}`);
}
