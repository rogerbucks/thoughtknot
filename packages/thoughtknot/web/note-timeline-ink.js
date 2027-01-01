// Drawings as something a timeline can change (#3402). A drawing can be on an item or on the note itself, and it is chosen
// by pressing it, as for its other tools.

import { untitled } from './common-words.js';
import { linesOf } from './group-boxes.js';
import { clockFor } from './group-clocks.js';
import { groupsRound } from './ink-groups.js';
import { asDrawn } from './ink-order.js';
import { linesOn } from './note-ink-effects.js';
import { pickInk } from './note-screen-ink-pick.js';
import { wordsFor } from './words.js';

const say = wordsFor('timeline-ink', { one: 'Drawing', many: 'Drawing {number}', group: 'Group {number}' });

/** The drawings on the screen, in the order they were drawn. */
export function drawingsHere({ ui }) {
  const all = [...(ui.stageBody.querySelectorAll?.('polyline') ?? [])].filter(
    (line) => line.dataset.drawing && !line.closest('.tk-edit-back'),
  );
  return [...new Set(asDrawn(all).map((line) => line.dataset.drawing))];
}

const isInk = ({ local }, id) => local.nodes.some((node) => node.id === id && node.kind === 'ink');

const NONE = new Map();
const groupsOf = (ctx) => ctx.timeline?.data?.groups ?? NONE;

/** What the timeline calls an item. Drawings have no names, so they are counted. */
export function titleOf(ctx, id) {
  const groups = groupsOf(ctx);
  if (groups.has(id)) return groups.get(id).name || say('group', { number: [...groups.keys()].indexOf(id) + 1 });
  if (!isInk(ctx, id)) return ctx.local.nodes.find((node) => node.id === id)?.title || untitled();
  const all = drawingsHere(ctx);
  return all.length > 1 && all.includes(id) ? say('many', { number: all.indexOf(id) + 1 }) : say('one');
}

/** The drawing that is picked, when it is only one. */
export function pickedDrawing(ctx) {
  const { picked, also } = ctx.local.ink;
  return picked && also.length === 0 ? { id: picked, title: titleOf(ctx, picked), isInk: true } : null;
}

/** The first of these that is still on the page. */
export function memberHere(ctx, of) {
  const { ui } = ctx;
  const items = new Set([...(ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])].map((el) => el.dataset.nodeId));
  return of.find((id) => (isInk(ctx, id) ? linesOn(ui.stageBody, id).length > 0 : items.has(id))) ?? of[0];
}

/** Chooses an item, a drawing or a group. One that is in a group stands for all of it, unless `isExact`. */
export function choose(ctx, id, { isExact = true } = {}) {
  const { timeline: tl, local } = ctx;
  // For a group, what is chosen on the page is one of the things in it.
  const { of = [id] } = groupsOf(ctx).get(id) ?? {};
  const now = local.selectedNodeId ?? local.ink.picked;
  const isIt = of.includes(now);
  const one = isIt ? now : memberHere(ctx, of);
  if (tl) Object.assign(tl, { wants: isExact ? id : null, wantsOn: one });
  if (isIt) return tl?.redraw();
  return isInk(ctx, one) ? pickInk(ctx, one) : ctx.selectItem?.(one);
}

/**
 * What new effects go on when this is chosen: its group, unless the user asked for only this. `wants` has the id of what
 * was asked for, and that lasts until something else is chosen on the page. A press on something in a group with a timeline
 * of its own is about that thing, and opens it.
 */
export function withGroup(ctx, item) {
  if (!item) return item;
  const { wants, wantsOn } = ctx.timeline;
  const its = wantsOn === item.id ? wants : null;
  if (its === item.id) return item;
  const asked = groupsOf(ctx).get(its);
  const round = groupsRound(groupsOf(ctx), item.id);
  const clock = clockFor(groupsOf(ctx), item.id);
  // The one round all of it, or round all of it in the group with a timeline of its own.
  const first = clock ? round[round.findIndex((one) => one.id === clock) - 1] : round.at(-1);
  const group = asked?.of.includes(item.id) ? asked : first;
  return group ? { id: group.id, title: titleOf(ctx, group.id), isGroup: true, member: item } : item;
}

/** What was asked for ends when something else is chosen on the page. */
export function forgetWants({ local, timeline: tl }) {
  const now = local.selectedNodeId ?? local.ink.picked;
  if (now && now !== tl.wantsOn) Object.assign(tl, { wants: null, wantsOn: null });
}

/** The drawings on these items. */
export const drawingsOn = ({ local }, ids) =>
  local.edges.filter((e) => !e.deleted_at && e.kind === 'annotates' && ids.has(e.to_id)).map((e) => e.from_id);

/** How many lines of ink an effect on this item or drawing is about. */
export function countLines(ctx, id) {
  const group = groupsOf(ctx).get(id);
  if (group) return Math.max(1, new Set(linesOf(ctx.ui.stageBody, group).map((line) => line.dataset.line)).size);
  return linesOn(ctx.ui.stageBody, id)[0]?.length ?? 0;
}

/** Scrolls to the picked drawing when the panel has grown over it. */
export function keepInSight({ ui, local }) {
  const lines = linesOn(ui.stageBody, local.ink.picked).flat();
  const view = ui.scroll.getBoundingClientRect?.();
  if (!view || lines.length === 0) return;
  const isSeen = lines.some((line) => {
    const { top, bottom } = line.getBoundingClientRect();
    return bottom <= view.bottom && top >= view.top;
  });
  if (!isSeen) lines[0].scrollIntoView?.({ block: 'center' });
}
