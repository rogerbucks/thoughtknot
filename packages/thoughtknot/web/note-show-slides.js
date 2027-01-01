// Slides of the open note (#3337, section 12): reads what is on the page, plans the slides, and shows one of them. The items
// are the ones on the page, with the others out of the way, so a slide is as up to date as the note.

import { isSkipped, pagesOf, planSlides } from './note-show-plan.js';
import { slotOf } from './item-size.js';
import { itemsOf } from './note-screen-order.js';
import { placeOf } from './note-screen-pick.js';
import { isGroup, isLink } from './note-screen-used.js';
import { isDrawing } from './note-show-keys.js';
import { FOOT, TITLE, isPhone, moveTo, placesOf } from './note-show-view.js';
import { untitled } from './common-words.js';

/** How large words are at least, beside their usual size. A slide that would need less goes on in another one. */
const readable = (ctx) => (isPhone(ctx) ? 1 : 1.2);
const BOTH = 48;
const AWAY = 'is-show-away';
const BARE = 'is-show-bare';
const DIM = 'is-show-dim';
const ALONE = 'is-show-alone';
/** A link in the place of an item: one that is on the page already, or a map of its own. */
const LINKS = '.tk-cycle-chip, .tk-diamond-chip, .tk-map-chip';
const LEAD = ['tk-note-page', 'tk-container-lead'];

const modeOf = (frame) => /(?:^|\s)layout-([\w-]+)/.exec(frame.className)?.[1] ?? 'flow';
const isSeen = (el) => el.getClientRects?.().length !== 0;

function around(all) {
  const [x, y] = [Math.min(...all.map((b) => b.x)), Math.min(...all.map((b) => b.y))];
  return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y };
}

const boxFor = (ctx, els) => around(placesOf(ctx, els));

/** The heading that an item is under, where a field groups the items. */
export function headingsIn(body) {
  const found = new Map();
  let now;
  // On a board they are in lanes.
  const all = [...(body?.children ?? [])].flatMap((one) =>
    one.dataset?.lane === undefined ? [one] : [...one.children],
  );
  for (const one of all) {
    if (one.classList.contains('tk-g-head')) now = one.querySelector?.('.tk-g-name')?.textContent;
    else found.set(one, now);
  }
  return found;
}

/** A note on the page, as the plan needs it. */
function readNote(ctx, frame, isTabs = false) {
  const { local } = ctx;
  const id = frame.dataset.nodeId;
  const body = [...frame.children].find((one) => one.classList.contains('tk-container-body'));
  const headings = headingsIn(body);
  const nodeOf = (el) => local.nodes.find((n) => n.id === el.dataset.nodeId);
  const span = (els) => {
    const { y, h } = boxFor(ctx, els);
    return { els, top: y, bottom: y + h };
  };
  const items = itemsOf(frame).map((el) => ({ el, node: nodeOf(el), place: placeOf(local, id, el.dataset.nodeId) }));
  const cols = new Set(items.map(({ place }) => place?.col ?? 0));
  const isLanes = modeOf(frame) === 'columns' && cols.size > 1;
  const units = items.map(({ el, node, place }) => ({
    ...{ id: el.dataset.nodeId, title: node?.title || untitled(), place },
    ...span([slotOf(el) ?? el]),
    heading: headings.get(slotOf(el) ?? el),
    lane: isLanes ? (place?.col ?? 0) : undefined,
    isTab: isTabs,
    isOwn: isTabs || isGroup(node) || node?.default_layout === 'tabs',
    note:
      node?.role === 'container' && !el.classList.contains('is-folded')
        ? readNote(ctx, el, node.default_layout === 'tabs')
        : null,
    frame: el,
  }));
  if (isLanes) units.sort((a, b) => a.lane - b.lane);
  const nth = ({ place }) => place?.tab_order ?? place?.order_idx ?? 0;
  if (isTabs) units.sort((a, b) => nth(a) - nth(b));
  const own = [...frame.children].filter(
    (el) => LEAD.some((name) => el.classList.contains(name)) && isSeen(el) && el.offsetHeight > 4,
  );
  // A table or a chart has no items of its own on the page, and is one picture.
  const picture = units.length === 0 && body && isSeen(body) && body.children.length > 0 ? [body] : [];
  return {
    ...{ title: nodeOf(frame)?.title || untitled(), mode: modeOf(frame), units },
    lead: own.length + picture.length > 0 ? { id: `${id} lead`, ...span([...own, ...picture]) } : null,
  };
}

/** Brings everything back that a slide put out of the way. */
function clear({ ui }, classes) {
  for (const el of ui.treeHost.querySelectorAll?.(classes.map((one) => `.${one}`).join(', ')) ?? [])
    el.classList.remove(...classes);
}

export function clearSlide(ctx) {
  ctx.hostEl.classList.remove('is-show-page');
  clear(ctx, [AWAY, BARE, DIM, ALONE]);
}

const unitsIn = (note, around = null) => [
  ...(note.lead ? [{ ...note.lead, around }] : []),
  ...note.units.flatMap((u) => [{ ...u, around }, ...(u.note ? unitsIn(u.note, u) : [])]),
];

/** Plans the slides of the note as it is now. */
export function readSlides(ctx, { isTabs = false } = {}) {
  const { ui, local } = ctx;
  const frame = ui.treeHost.querySelector?.('.is-root');
  if (!frame) return [];
  clearSlide(ctx);
  const note = readNote(ctx, frame, isTabs);
  const room = (ui.scroll.clientHeight || 0) - TITLE - FOOT;
  const most = Math.max(120, room / readable(ctx));
  // Something long that is narrow, because others are beside it, has the whole width on its own slide.
  const widen = ({ units }) => {
    for (const unit of units) {
      if (unit.note) widen(unit.note);
      if (unit.bottom - unit.top <= most) continue;
      for (const el of unit.els) el.classList.add(ALONE);
      unit.bottom = unit.top + boxFor(ctx, unit.els).h;
    }
  };
  if (note.mode !== 'spatial') widen(note);
  const slides = planSlides(note, { most, edges: local.edges.filter(isLink) });
  const all = unitsIn(note);
  // With everything left out there is still a slide with the title, or all of it would show.
  if (slides.length === 0) return [{ title: note.title, units: [], all, page: 0, pages: 1 }];
  return slides.flatMap((slide) => {
    // A map is made to fit, but a long table goes on.
    const isPicture = slide.isWhole && Boolean(slide.units[0].place);
    const high = isPicture
      ? 0
      : Math.max(...slide.units.map((u) => u.bottom)) - Math.min(...slide.units.map((u) => u.top));
    const pages = pagesOf(high, most, BOTH);
    return Array.from({ length: pages }, (_, page) => ({ ...slide, all, page, pages }));
  });
}

const isOut = (unit) => isSkipped(unit) || Boolean(unit.around && isOut(unit.around));

/**
 * The lines that were drawn on what a slide shows whole: on an item, or on a note with every item of it on the slide. They
 * can be beside the items, or below them. On a slide with a part of a note, a drawing on that note is not for that part.
 */
function linesOn(ctx, slide, boxes) {
  if (slide.pages > 1 || slide.focus) return [];
  const isShown = (el) => boxes.some((one) => one === el || one.contains?.(el));
  const leaves = slide.all.filter((u) => u.frame && !(u.note?.units.length > 0) && !isOut(u));
  const isWhole = (owner) =>
    boxes.some((one) => owner.contains(one)) &&
    leaves.every((u) => !owner.contains(u.frame) || u.els.every((el) => isShown(el)));
  return [...(ctx.ui.treeHost.querySelectorAll?.('.tk-kept-ink') ?? [])]
    .filter((svg) => isSeen(svg) && (isShown(svg.parentElement) || isWhole(svg.parentElement)))
    .flatMap((svg) => [...svg.children]);
}

/** Where those lines are. Nothing moves away under the pen: what is drawn now counts once the pen is put down. */
function inkOn(ctx, slide, boxes) {
  const { show } = ctx;
  // A map has the same items on every slide, and shows another part of them.
  const idsOf = (units) => units?.map((u) => u.id).join();
  const key = JSON.stringify([slide.page, idsOf(slide.units), idsOf(slide.focus)]);
  if (isDrawing(ctx) && show.slideInk?.key === key) return show.slideInk.places;
  const places = placesOf(ctx, linesOn(ctx, slide, boxes).filter(isSeen));
  show.slideInk = { key, places };
  return places;
}

/** Shows one slide: its items, as large as fits, with the rest of the note out of the way. */
export function showSlide(ctx, slide, { isCalm = false } = {}) {
  const { ui, hostEl } = ctx;
  clear(ctx, [AWAY, BARE, DIM]);
  if (!slide) return;
  const shown = new Set(slide.units.flatMap((u) => u.els));
  const boxes = [...shown];
  const isBeside = (el) => !boxes.some((one) => one === el || one.contains?.(el) || el.contains?.(one));
  // What is skipped stays out, also where the note that it is in shows whole.
  for (const unit of slide.all) for (const el of unit.els) if (isSkipped(unit) || isBeside(el)) el.classList.add(AWAY);
  // A link can't be pressed on a slide, so it has none of its own. It goes with the note that it is in, and with a picture of that note.
  for (const link of ui.treeHost.querySelectorAll?.(LINKS) ?? []) {
    const slot = link.closest('.tk-slot');
    const isInPicture = slide.isWhole && boxes[0]?.parentElement === slot?.parentElement;
    if (slot && !isInPicture && isBeside(slot)) slot.classList.add(AWAY);
  }
  // What the slide is in has no box or heading here, because the title says it.
  for (const { frame, els } of slide.all)
    if (frame && els.some((el) => !shown.has(el) && boxes.some((one) => el.contains?.(one)))) frame.classList.add(BARE);
  const focus = slide.focus?.flatMap((u) => u.els) ?? null;
  for (const u of focus ? slide.units : []) u.els.forEach((el) => el.classList.toggle(DIM, !focus.includes(el)));
  hostEl.classList.toggle('is-show-page', slide.pages > 1);
  if (boxes.length === 0) return;
  const box = around([...placesOf(ctx, focus ?? boxes), ...inkOn(ctx, slide, boxes)]);
  moveTo(ctx, box, { page: slide.pages > 1 ? slide.page : null, both: BOTH, least: readable(ctx) });
  if (!isCalm) ui.stageBody.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
}
