// What the side bar changes (#3851): groups that are made, named and taken away, and what stands where. Each is one step of
// Undo, and uses the same routes as the menus of the note. Nothing here deletes a note.

import { quoted, untitled } from './common-words.js';
import { putInside } from './note-screen-move.js';
import { placeIn } from './note-screen-order.js';
import { deleteItem } from './note-screen-remove.js';
import { undoThis } from './note-screen-undo.js';
import { isGroup } from './note-screen-used.js';
import { keepSide, openRows } from './side-bar-keep.js';
import { treeOf, wayDown } from './side-bar-tree.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('sideJobs', {
  newGroup: 'New group',
  moved: 'Moved {what}.',
});
const SHOWN_MS = 8000;

/** Does one job, reads what there is now, and then says what was done, with Undo. */
export const sideJob = (ctx, fn) =>
  ctx.screen.run(async () => {
    const message = await fn().catch(async (err) => {
      // What is on the screen may be out of date, so the next try starts from what is there now.
      await ctx.loadStage();
      throw err;
    });
    await ctx.loadStage();
    await ctx.onChecked().catch(() => {});
    if (!message) return;
    const { doc, hostEl } = ctx;
    showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
  });

const nodeOf = (ctx, id) => ctx.local.nodes.find((n) => n.id === id && !n.deleted_at) ?? null;

export const isStored = (ctx, id) => Boolean(id && nodeOf(ctx, id));
/** A group holds notes, and no other group. */
export const canHold = (to, node) => !(isGroup(to) && isGroup(node));

/** What a row stands for: the note, and its place in what holds it there. An area lists some notes that have no place. */
export function whatIn(ctx, path) {
  const [id, from = null] = path.split('/').reverse();
  const place = from && placeIn(ctx.local, from, id);
  return { nodes: [nodeOf(ctx, id)].filter(Boolean), places: place ? [place] : [], from };
}

/** The topic that a row is in, or the topmost note when it is in none. */
const topOf = (tree, path) => path.split('/').find((id) => tree.isTopic(id)) ?? null;

/** Whether something in another topic is where it would go. Then it shows there as well, and stays in its own topic. */
export function isElsewhere(ctx, path, toId) {
  const tree = treeOf(ctx);
  const own = topOf(tree, path);
  if (!own) return false;
  const [top] = wayDown(tree, toId, own);
  return tree.isTopic(top) && top !== own;
}

/** The notes that the tree lists under one, as the server knows them: by their place, or by themselves without one. */
function orderIn(ctx, holder) {
  const ids = treeOf(ctx)
    .kidsOf(holder)
    .filter((id) => nodeOf(ctx, id));
  return ids.map((item) => {
    const place = placeIn(ctx.local, holder, item);
    return { id: item, at: place ? { id: place.id } : { item } };
  });
}

/** Where something goes, for the server. `beside` is `{ after }` or `{ before }`, with an id that is listed there. */
function spotIn(ctx, holder, { after = null, before = null }) {
  const all = orderIn(ctx, holder);
  const by = all.find((one) => one.id === (after ?? before));
  if (!by) return null;
  const isLoose = all.some((one) => one.at.item);
  return { [after ? 'after' : 'before']: by.at, ...(isLoose ? { order: all.map((one) => one.at) } : {}) };
}

/** Puts a row right after or before another one in the same note. */
function putBeside(ctx, { nodes, places, from }, beside) {
  const spot = spotIn(ctx, from, beside);
  if (!spot) return null;
  const sent = places.map(({ id, rev }) => ({ id, rev }));
  const items = sent.length > 0 ? [] : nodes.map((n) => n.id);
  const body = { in: from, places: sent, items, last: nodes[0].id, ...spot };
  return sideJob(ctx, async () => {
    await ctx.userApi()(`${ctx.coreBase()}/groups/order`, { method: 'POST', body });
    return say('moved', { what: quoted(nodes[0]) });
  });
}

function putFirst(ctx, { nodes }, holder, { order, ...spot }) {
  const item = { item: nodes[0].id };
  const all = [...(order ?? orderIn(ctx, holder).map((one) => one.at)), item];
  const body = { in: holder, places: [], items: [item.item], last: item.item, ...spot, order: all };
  return sideJob(ctx, async () => {
    await ctx.userApi()(`${ctx.coreBase()}/groups/order`, { method: 'POST', body });
    return say('moved', { what: quoted(nodes[0]) });
  });
}

/** Puts a row in another note or group, at the end or beside something there. In its own one that is only another place. */
export function putRow(ctx, path, toId, beside = null) {
  const what = whatIn(ctx, path);
  if (toId === what.from) return beside && putBeside(ctx, what, beside);
  const to = nodeOf(ctx, toId);
  const spot = beside && spotIn(ctx, toId, beside);
  // From no topic it has no place to take along. It gets one, and that is put where it was let go, in one step.
  if (spot && !isStored(ctx, what.from)) return putFirst(ctx, what, toId, spot);
  return ctx.screen.run(() => putInside(ctx, what, to, isElsewhere(ctx, path, toId), spot));
}

/** The row before and after this one in the same note, as `{ after }` and `{ before }`, or null at an end. */
export function stepsOf(ctx, path) {
  const { nodes, from } = whatIn(ctx, path);
  const all = isStored(ctx, from) ? orderIn(ctx, from).map((one) => one.id) : [];
  const at = all.indexOf(nodes[0]?.id);
  return {
    up: at > 0 ? { before: all[at - 1] } : null,
    down: at >= 0 && at < all.length - 1 ? { after: all[at + 1] } : null,
  };
}
export const moveRow = (ctx, path, beside) => putBeside(ctx, whatIn(ctx, path), beside);

/** A group goes in the topic or the note, and not in another group. */
export function holderFor(ctx, path) {
  const ids = path.split('/');
  ids.pop();
  while (ids.length > 1 && isGroup(nodeOf(ctx, ids.at(-1)))) ids.pop();
  return ids.at(-1);
}

/**
 * Makes a group with its name ready to type over. With a `path`, that row goes in it in the same step. Nothing lies over the
 * bar with an Undo of its own, because pressing that would save the name first. The Undo of the toolbar takes back both.
 */
export const makeGroup = (ctx, holder, path = null) =>
  sideJob(ctx, async () => {
    const user = ctx.userApi();
    const base = ctx.coreBase();
    const { topic } = nodeOf(ctx, holder);
    const body = { role: 'container', kind: 'section', title: say('newGroup'), topic, persistence: 'saved' };
    const out = await user(`${base}/nodes`, { method: 'POST', body: { ...body, default_layout: 'flow' } });
    const id = out.node?.id ?? out.id;
    // A heading runs across the whole grid.
    await user(`${base}/placements`, { method: 'POST', body: { parent_id: holder, child_id: id, col_span: 4 } });
    if (path) {
      const { places, nodes, from } = whatIn(ctx, path);
      const sent = places.map(({ id: one, rev }) => ({ id: one, rev }));
      const moved = sent.length > 0 ? { places: sent } : { items: nodes.map((n) => n.id) };
      await user(`${base}/groups/move`, { method: 'POST', body: { from, to: id, ...moved } });
    }
    openRows(ctx).set(holder, true);
    keepSide(ctx);
    Object.assign(ctx.side, { naming: id, namingAt: null });
  });

/** Takes the group away. What is in it moves up to where the group was. */
export const removeGroup = (ctx, id) => ctx.screen.run(() => deleteItem(ctx, nodeOf(ctx, id)));

/** `was` is the name that the user started from. */
export const nameRow = (ctx, id, text, was) => {
  const node = nodeOf(ctx, id);
  const next = text.trim();
  if (node && next && next !== (was || untitled())) void ctx.saveTitle(id, next, was);
};
