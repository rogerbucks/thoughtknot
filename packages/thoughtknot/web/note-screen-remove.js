// Taking an item out of a note, deleting it, and putting it back (#3359). Every one of these can be undone.

import { menuRow, mk } from './note-screen-menus.js';
import { buildScopedMaps, isMirroredTopicNode } from './stage2-slash-actions.js';
import { buildMaps } from './stage2-workspace-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const SHOWN_MS = 10_000;
const named = (node) => `"${node?.title || 'Untitled'}"`;
const counted = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The live places an item has. A research grouping only points at things, so being in one is not a place. */
export function placesOf(local, id) {
  return local.placements.filter((p) => {
    if (p.deleted_at || p.child_id !== id) return false;
    const parent = local.nodes.find((n) => n.id === p.parent_id);
    return !parent || (!parent.deleted_at && parent.kind !== 'grouping');
  });
}

/** An area also lists what belongs to it by subject, so taking such an item out would change nothing on screen. */
function staysAnyway(local, place) {
  const without = { ...local, placements: local.placements.filter((p) => p !== place) };
  const raw = buildMaps(without);
  const shown = buildScopedMaps(without, raw.nodesById, raw.placementsByParent).placementsByParent;
  return (shown.get(place.parent_id) || []).some((p) => p.child_id === place.child_id);
}

/** What can be done with an item: `place` is where it is being looked at, when that is a stored place. */
export function removeChoices(ctx, node, place) {
  const { local } = ctx;
  const notes = new Set(placesOf(local, node.id).map((p) => p.parent_id)).size;
  const fixed = Boolean(node._virtual) || isMirroredTopicNode(node) || node.kind === 'grouping';
  return { notes, canDelete: !fixed, canTakeOut: Boolean(place), stays: Boolean(place) && staysAnyway(local, place) };
}

/** On the user's own page the change log names the user. Beside an assistant it names the assistant. */
const asUser = (ctx) => ctx.userApi() || ctx.api;

async function refresh(ctx) {
  await ctx.loadStage();
  // The rest of the app keeps its own copies, and saving an old one would bring a deleted item back.
  await ctx.onChecked().catch(() => {});
}

const say = (ctx, message, more = {}) =>
  showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, durationMs: SHOWN_MS, ...more });

/** Runs an Undo, and says so if it could not be done. */
const undo = (ctx, fn) => async () => {
  try {
    await fn();
  } catch (err) {
    ctx.setStatus(`That could not be undone: ${err.message}`);
  }
};

const showLoose = (ctx) => ({ label: 'Show', run: () => ctx.openList('loose') });
const showNote = (ctx, id) => ({ label: 'Show', run: () => ctx.openNote(id) });

/** Takes an item out of one note. It stays in every other note it is in. */
export async function takeOut(ctx, node, place) {
  const { local, coreBase } = ctx;
  const parent = local.nodes.find((n) => n.id === place.parent_id);
  const wasOpen = local.activeContainerId === node.id;
  await asUser(ctx)(`${coreBase()}/placements/${encodeURIComponent(place.id)}`, { method: 'DELETE' });
  if (local.selectedNodeId === node.id) local.selectedNodeId = null;
  if (wasOpen) ctx.openNote(place.parent_id, { back: true });
  await refresh(ctx);
  const left = new Set(placesOf(local, node.id).map((p) => p.parent_id)).size;
  const now = left > 0 ? `It is still in ${counted(left, 'other note')}.` : 'It is now under "Not in any note".';
  say(ctx, `Took ${named(node)} out of ${named(parent)}. ${now}`, {
    onUndo: undo(ctx, async () => {
      const { id: _id, rev: _rev, created_at: _at, created_by_kind: _by, deleted_at: _gone, ...same } = place;
      await asUser(ctx)(`${coreBase()}/placements`, { method: 'POST', body: same });
      await refresh(ctx);
    }),
    more: left > 0 ? [] : [showLoose(ctx)],
  });
}

/** Names the notes that something went to, two at most. */
function nameNotes(local, ids) {
  const names = ids.slice(0, 2).map((id) => named(local.nodes.find((n) => n.id === id)));
  if (ids.length > 2) return `${names.join(', ')} and ${counted(ids.length - 2, 'other note')}`;
  return names.join(' and ');
}

/** Puts an item back from the bin and says what came with it. Only the user can. */
export async function putBack(ctx, item) {
  const out = await ctx.userApi()(`${ctx.coreBase()}/bin/put-back`, { method: 'POST', body: { id: item.id } });
  await refresh(ctx);
  const notes = [`Put ${named(item)} back.`];
  if (!out.complete) notes.push('It was deleted by an older version, so only the item itself came back.');
  if (out.waiting > 0) notes.push(`${counted(out.waiting, 'link')} will return with another deleted item.`);
  if (out.stayed?.length > 0) {
    const n = new Set(out.stayed).size;
    notes.push(`${counted(n, 'item')} ${n === 1 ? 'stays' : 'stay'} where you put ${n === 1 ? 'it' : 'them'}.`);
  }
  return notes.join(' ');
}

/** Deletes an item. What was inside it moves up into every note that held it. */
export async function deleteItem(ctx, node) {
  const { local, coreBase } = ctx;
  const wasOpen = local.activeContainerId === node.id;
  const back = wasOpen ? ctx.backTo()?.id || local.rootNodeId : null;
  const out = await asUser(ctx)(`${coreBase()}/nodes/${encodeURIComponent(node.id)}`, { method: 'DELETE' });
  if (wasOpen) ctx.openNote(back, { back: true });
  if (local.selectedNodeId === node.id) local.selectedNodeId = null;
  await refresh(ctx);
  const went = [...new Set((out?.moved || []).map((m) => m.parent_id))];
  const held = out?.inside?.length || 0;
  const words = [`Deleted ${named(node)}.`];
  if (held > 0) {
    words.push(`What was in it is now ${went.length ? `in ${nameNotes(local, went)}` : 'under "Not in any note"'}.`);
  }
  const more = held > 0 ? [went.length ? showNote(ctx, went[0]) : showLoose(ctx)] : [];
  // An assistant's window may not put things back, so it leads to the place that can.
  const url = ctx.userApi() ? '' : ctx.checkUrl(back || local.activeContainerId);
  if (!ctx.userApi()) words.push('You can put it back from the Bin in ThoughtKnot.');
  if (url) more.push({ label: 'Open ThoughtKnot', href: url });
  const onUndo = undo(ctx, async () => {
    const message = await putBack(ctx, node);
    if (wasOpen) ctx.openNote(node.id);
    say(ctx, message);
  });
  say(ctx, words.join(' '), { more, onUndo: ctx.userApi() ? onUndo : null });
}

/** The two choices, Take out first. `from` names the note when the item is the one that is open. */
export function removeRows(ctx, body, { node, place, target, run, from = null }) {
  const { doc } = ctx;
  const { notes, canDelete, canTakeOut, stays } = removeChoices(ctx, node, place);
  const row = (key, label, hint, fn, disabled = false) =>
    body.appendChild(menuRow(doc, { key: `${target}-${key}`, label, hint, disabled, run: () => run(fn) }));
  if (canTakeOut) {
    const label = from ? `Take out of ${named(from)}` : 'Take out of this note';
    row('take-out', label, stays ? 'it belongs to this area' : null, () => takeOut(ctx, node, place), stays);
  }
  if (!canDelete) return;
  const everywhere = notes > 1;
  const label = everywhere ? 'Delete everywhere' : `Delete${target === 'note' ? ' this note' : ''}`;
  row('delete', label, everywhere ? `it is in ${notes} notes` : 'goes to the Bin', () => deleteItem(ctx, node));
}

/** Deletes at once, or asks first when the item is in several notes. */
export function pressDelete(ctx, screen, { node, place, button }) {
  if (removeChoices(ctx, node, place).notes < 2) return screen.run(() => deleteItem(ctx, node));
  const { doc } = ctx;
  const body = screen.body.remove;
  body.textContent = '';
  body.appendChild(mk(doc, 'p', 'tk-nm-note', `${named(node)} is in more than one note.`));
  removeRows(ctx, body, { node, place, target: 'ask', run: screen.run });
  return screen.panels.toggle('remove', button);
}
