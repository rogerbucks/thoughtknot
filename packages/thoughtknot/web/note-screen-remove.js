// Taking an item out of a note, deleting it, and putting it back (#3359). Every one of these can be undone.

import { askIn, whatGoes } from './data-table-note.js';
import { menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { isGroup, placesOf } from './note-screen-used.js';
import { buildScopedMaps, isMirroredTopicNode } from './stage2-slash-actions.js';
import { buildMaps } from './stage2-workspace-actions.js';
import { region } from './region.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { quoted } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenRemove', {
  ungroup: 'Ungroup',
  delete: 'Delete',
  show: 'Show',
  nowUnderNot: 'It is now under "Not in any note".',
  deletedOlderVersion: 'It was deleted by an older version, so only the item itself came back.',
  youCanPut: 'You can put it back from the Bin in ThoughtKnot.',
  openThoughtknot: 'Open ThoughtKnot',
  takeOutNote: 'Take out of this note',
  belongsArea: 'it belongs to this topic',
  goesBin: 'goes to the Bin',
  itemsMoveUp: 'its items move up',
  still: { one: 'It is still in {count} other note.', other: 'It is still in {count} other notes.' },
  otherNotes: { one: '{count} other note', other: '{count} other notes' },
  tookOut: 'Took {item} out of {note}.',
  putBack: 'Put {name} back.',
  waiting: {
    one: '{count} link will return with another deleted item.',
    other: '{count} links will return with another deleted item.',
  },
  stayed: { one: '{count} item stays where you put it.', other: '{count} items stay where you put them.' },
  ungrouped: 'Ungrouped {name}.',
  deleted: 'Deleted {name}.',
  insideNow: 'What was in it is now in {notes}.',
  insideLoose: 'What was in it is now under "Not in any note".',
  takeOut: 'Take out of {name}',
  deleteNote: 'Delete this note',
  deleteEverywhere: 'Delete everywhere',
  ungroupEverywhere: 'Ungroup everywhere',
  notes: { one: 'it is in {count} note', other: 'it is in {count} notes' },
  moreThanOne: '{name} is in more than one note.',
});

const SHOWN_MS = 10_000;

/** Deleting a group keeps what is under it, so while it has items the button says what happens: it is ungrouped. */
export const ungroups = (local, node) =>
  isGroup(node) && local.placements.some((p) => !p.deleted_at && p.parent_id === node.id);
export const deleteWord = (local, node) => (ungroups(local, node) ? say('ungroup') : say('delete'));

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

async function refresh(ctx) {
  await ctx.loadStage();
  // The rest of the app keeps its own copies, and saving an old one would bring a deleted item back.
  await ctx.onChecked().catch(() => {});
}

const tell = (ctx, message, more = {}) =>
  showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, durationMs: SHOWN_MS, ...more });

const showLoose = (ctx) => ({ label: say('show'), run: () => ctx.openList('loose') });
const showNote = (ctx, id) => ({ label: say('show'), run: () => ctx.openNote(id) });

/** Takes an item out of one note. It stays in every other note it is in. */
export async function takeOut(ctx, node, place) {
  const { local, coreBase } = ctx;
  const parent = local.nodes.find((n) => n.id === place.parent_id);
  const wasOpen = local.activeContainerId === node.id;
  await ctx.api(`${coreBase()}/placements/${encodeURIComponent(place.id)}`, { method: 'DELETE' });
  if (local.selectedNodeId === node.id) local.selectedNodeId = null;
  if (wasOpen) ctx.openNote(place.parent_id, { back: true });
  await refresh(ctx);
  const left = new Set(placesOf(local, node.id).map((p) => p.parent_id)).size;
  const now = left > 0 ? say('still', { count: left }) : say('nowUnderNot');
  tell(ctx, `${say('tookOut', { item: quoted(node), note: quoted(parent) })} ${now}`, {
    onUndo: undoThis(ctx),
    more: left > 0 ? [] : [showLoose(ctx)],
  });
}

/** Names the notes that something went to, two at most. */
function nameNotes(local, ids) {
  const names = ids.slice(0, 2).map((id) => quoted(local.nodes.find((n) => n.id === id)));
  return region().list(ids.length > 2 ? [...names, say('otherNotes', { count: ids.length - 2 })] : names);
}

/** Puts an item back from the bin and says what came with it. Only the user can. */
export async function putBack(ctx, item) {
  const out = await ctx.userApi()(`${ctx.coreBase()}/bin/put-back`, { method: 'POST', body: { id: item.id } });
  await refresh(ctx);
  const notes = [say('putBack', { name: quoted(item) })];
  if (!out.complete) notes.push(say('deletedOlderVersion'));
  if (out.waiting > 0) notes.push(say('waiting', { count: out.waiting }));
  if (out.stayed?.length > 0) notes.push(say('stayed', { count: new Set(out.stayed).size }));
  return notes.join(' ');
}

/** Deletes an item. What was inside it moves up into every note that held it. */
export async function deleteItem(ctx, node, { isSure = false } = {}) {
  const { local, coreBase, screen } = ctx;
  const goes = node.kind === 'dataset' && ctx.userApi() ? await whatGoes(ctx, node.id) : null;
  if (goes?.ask && !isSure) {
    screen.panels.open('remove', screen.moreButton());
    return askIn(ctx, screen.body.remove, goes.ask, () => {
      screen.panels.close();
      void screen.run(() => deleteItem(ctx, node, { isSure: true }));
    });
  }
  const wasGroup = ungroups(local, node);
  const wasOpen = local.activeContainerId === node.id;
  const back = wasOpen ? ctx.backTo()?.id || local.rootNodeId : null;
  const out = await ctx.api(`${coreBase()}/nodes/${encodeURIComponent(node.id)}`, { method: 'DELETE' });
  if (wasOpen) ctx.openNote(back, { back: true });
  if (local.selectedNodeId === node.id) local.selectedNodeId = null;
  await refresh(ctx);
  const went = [...new Set((out?.moved || []).map((m) => m.parent_id))];
  const held = out?.inside?.length || 0;
  const words = [say(wasGroup ? 'ungrouped' : 'deleted', { name: quoted(node) }) + (goes?.said ?? '')];
  if (held > 0) {
    words.push(went.length ? say('insideNow', { notes: nameNotes(local, went) }) : say('insideLoose'));
  }
  const more = held > 0 ? [went.length ? showNote(ctx, went[0]) : showLoose(ctx)] : [];
  // An assistant's window may not put things back, so it leads to the place that can.
  const url = ctx.userApi() ? '' : ctx.checkUrl(back || local.activeContainerId);
  if (!ctx.userApi()) words.push(say('youCanPut'));
  if (url) more.push({ label: say('openThoughtknot'), href: url });
  const onUndo = undoThis(ctx, { entry: out.entry, after: wasOpen ? () => ctx.openNote(node.id) : null });
  tell(ctx, words.join(' '), { more, onUndo: ctx.userApi() ? onUndo : null });
}

/** The two choices, Take out first. `from` names the note when the item is the one that is open. */
export function removeRows(ctx, body, { node, place, target, run, from = null }) {
  const { doc } = ctx;
  const { notes, canDelete, canTakeOut, stays } = removeChoices(ctx, node, place);
  const row = (key, label, hint, fn, disabled = false) =>
    body.appendChild(menuRow(doc, { key: `${target}-${key}`, label, hint, disabled, run: () => run(fn) }));
  if (canTakeOut) {
    const label = from ? say('takeOut', { name: quoted(from) }) : say('takeOutNote');
    row('take-out', label, stays ? say('belongsArea') : null, () => takeOut(ctx, node, place), stays);
  }
  if (!canDelete) return;
  const everywhere = notes > 1;
  const isUngroup = ungroups(ctx.local, node);
  const here = target === 'note' && !isUngroup ? say('deleteNote') : deleteWord(ctx.local, node);
  const all = isUngroup ? say('ungroupEverywhere') : say('deleteEverywhere');
  const hint = isUngroup ? say('itemsMoveUp') : say('goesBin');
  row('delete', everywhere ? all : here, everywhere ? say('notes', { count: notes }) : hint, () =>
    deleteItem(ctx, node),
  );
}

/** Deletes at once, or asks first when the item is in several notes. */
export function pressDelete(ctx, screen, { node, place, from = null, button }) {
  if (removeChoices(ctx, node, place).notes < 2) return screen.run(() => deleteItem(ctx, node));
  const { doc } = ctx;
  const body = screen.body.remove;
  body.textContent = '';
  body.appendChild(mk(doc, 'p', 'tk-nm-note', say('moreThanOne', { name: quoted(node) })));
  removeRows(ctx, body, { node, place, from, target: 'ask', run: screen.run });
  return screen.panels.toggle('remove', button);
}
