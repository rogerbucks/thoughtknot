// Putting items inside another note, showing them there as well, and taking them up a level (#3369). Everything here
// has a row in a menu. Dragging does the same.

import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { alignMapRows } from './note-align-map.js';
import { lineRow } from './note-screen-line-panel.js';
import { mapRows } from './note-screen-map.js';
import { placeRows } from './note-boxes-panel.js';
import { orderRows } from './note-screen-order.js';
import { canTakeItems, placesOf, whereItIs } from './note-screen-used.js';
import { isMirroredTopicNode } from './stage2-slash-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const SHOWN_MS = 10_000;
const MAX_LISTED = 40;
const named = (node) => `"${node?.title || 'Untitled'}"`;
const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;
const counted = (nodes) => (nodes.length === 1 ? named(nodes[0]) : `${nodes.length} items`);

/** The items, and everything inside them at any depth. */
function withContents(local, ids) {
  const found = new Set(ids);
  for (const id of found) {
    for (const p of local.placements) if (!p.deleted_at && p.parent_id === id) found.add(p.child_id);
  }
  return found;
}

/** The notes that can receive these items, the ones beside them first. A note can't go into itself or what it holds. */
export function listTargets(ctx, { nodes, from, keep }, query = '') {
  const { local } = ctx;
  const q = query.trim().toLowerCase();
  const own = withContents(
    local,
    nodes.map((n) => n.id),
  );
  const beside = new Set(local.placements.filter((p) => !p.deleted_at && p.parent_id === from).map((p) => p.child_id));
  const holders = nodes.map((n) => new Set(placesOf(local, n.id).map((p) => p.parent_id)));
  return local.nodes
    .filter(
      (note) =>
        canTakeItems(ctx, note) &&
        !own.has(note.id) &&
        note.id !== from &&
        !(keep && holders.every((ids) => ids.has(note.id))) &&
        String(note.title || '')
          .toLowerCase()
          .includes(q),
    )
    .sort((a, b) => beside.has(b.id) - beside.has(a.id) || String(a.title).localeCompare(String(b.title)));
}

/** The note that holds `from`, for taking an item out to. An area lists some notes that have no place in it. */
function noteAbove(ctx, from) {
  const { local } = ctx;
  const note = nodeOf(local, from);
  if (!note || isMirroredTopicNode(note)) return null;
  const places = placesOf(local, from);
  const path = [local.activeContainerId, ...(ctx.screen.lastView?.trail || []).map((t) => t.id).reverse()];
  const place = path.map((id) => places.find((p) => p.parent_id === id)).find(Boolean) || places[0];
  if (place) return { note: nodeOf(local, place.parent_id), after: place.id };
  const area = local.nodes.find(
    (n) => !n.deleted_at && isMirroredTopicNode(n) && n.id !== from && n.topic === note.topic,
  );
  return area ? { note: area, after: null } : null;
}

/**
 * Finds the place of an item that the screen showed without one: a note that was opened through a link, or one that an
 * area lists. With several places it is not clear which one is meant, so it can only be shown in one more.
 */
function placed(ctx, what) {
  if (what.places.length > 0) return what;
  const [place, ...others] = placesOf(ctx.local, what.nodes[0].id);
  if (!place) return what;
  return others.length > 0 ? { ...what, onlyAlso: true } : { ...what, places: [place], from: place.parent_id };
}

async function send(ctx, { nodes, places, from }, to, { keep = false, after = null, spot = null } = {}) {
  const post = (at, body) => ctx.userApi()(`${ctx.coreBase()}${at}`, { method: 'POST', body });
  if (places.length > 0) {
    const sent = places.map(({ id, rev }) => ({ id, rev }));
    return post('/groups/move', { from, to, keep, places: sent, ...(spot ?? { after }) });
  }
  const isStored = ctx.local.nodes.some((n) => n.id === from);
  if (spot && isStored) return post('/groups/move', { from, to, items: nodes.map((n) => n.id), ...spot });
  // There is no place to take away: it has none, or it stays in the ones it has.
  return post('/placements', { parent_id: to, child_id: nodes[0].id, ...spot?.at?.[nodes[0].id] });
}

async function moveTo(ctx, what, to, { say, ...how }) {
  const { local } = ctx;
  try {
    await send(ctx, what, to.id, how);
  } catch (err) {
    // What is on the screen may be out of date, so the next try starts from what is there now.
    await ctx.loadStage();
    throw err;
  }
  const isOpen = what.nodes.some((n) => n.id === local.activeContainerId);
  local.picked = null;
  if (!isOpen) {
    const id = what.nodes.length === 1 && !how.keep ? what.nodes[0].id : null;
    Object.assign(local, { selectedNodeId: id, bringIntoView: id });
  }
  await ctx.loadStage();
  if (!isOpen && !ctx.ui.treeHost.querySelector('.is-selected')) {
    // It went to a note that is not on the screen. Left selected, it would still be what a command or Details acts on.
    Object.assign(local, { selectedNodeId: null, bringIntoView: null });
    ctx.renderStage();
  }
  // The rest of the app keeps its own copies, and saving an old one would undo this.
  await ctx.onChecked().catch(() => {});
  const show = to.id === local.activeContainerId ? [] : [{ label: 'Show', run: () => ctx.openNote(to.id) }];
  showUndoToast({
    doc: ctx.doc,
    hostEl: ctx.hostEl,
    message: say,
    onUndo: undoThis(ctx),
    more: show,
    durationMs: SHOWN_MS,
  });
}

/** Takes items out of the note they are in, to the one that holds it. */
function moveOut(ctx, what, up, spot = null) {
  const from = named(nodeOf(ctx.local, what.from));
  const say = `Moved ${counted(what.nodes)} out of ${from}, into ${named(up.note)}.`;
  return moveTo(ctx, what, up.note, { after: up.after, spot, say });
}

/** Puts items inside a note, or shows them there as well. */
export const putInside = (ctx, what, to, keep = false, spot = null) =>
  moveTo(ctx, what, to, {
    keep,
    spot,
    say: keep
      ? `${counted(what.nodes)} now also ${what.nodes.length === 1 ? 'shows' : 'show'} in ${named(to)}.`
      : `Put ${counted(what.nodes)} inside ${named(to)}.`,
  });

/** What letting go of dragged items over a note does, in words, or nothing when it can't take them. */
export function dropOn(ctx, shown, note, alsoShow, spot = null) {
  const what = placed(ctx, shown);
  const keep = what.onlyAlso || (alsoShow && what.places.length > 0);
  const canGo = (kept) => listTargets(ctx, { ...what, keep: kept }).includes(note);
  if (!canGo(false)) return null;
  if (keep) {
    return canGo(true)
      ? { say: `Also show in ${named(note)}`, run: () => putInside(ctx, what, note, true, spot?.()) }
      : { say: `Already in ${named(note)}`, run: null };
  }
  const up = what.places.length > 0 ? noteAbove(ctx, what.from) : null;
  return up?.note === note
    ? { say: `Move out, into ${named(note)}`, run: () => moveOut(ctx, what, up, spot?.()) }
    : { say: `Put inside ${named(note)}`, run: () => putInside(ctx, what, note, false, spot?.()) };
}

/** Fills a menu with the notes to choose from. */
function chooseNote(ctx, body, what, { keep, run }) {
  const { doc, local } = ctx;
  body.textContent = '';
  const title = keep ? `Also show ${counted(what.nodes)} in` : `Put ${counted(what.nodes)} inside`;
  const input = mk(doc, 'input', 'tk-nm-input');
  input.type = 'search';
  input.placeholder = 'Find by name';
  input.setAttribute('aria-label', 'Find a note');
  const list = mk(doc, 'div', 'tk-nm-list');
  const draw = () => {
    list.textContent = '';
    const found = listTargets(ctx, { ...what, keep }, input.value);
    if (found.length === 0) list.appendChild(mk(doc, 'p', 'tk-nm-note', 'There is no other note that can take it.'));
    for (const note of found.slice(0, MAX_LISTED)) {
      const go = () => run(() => putInside(ctx, what, note, keep));
      const hint = isMirroredTopicNode(note) ? 'a research area' : whereItIs(local, note.id);
      list.appendChild(menuRow(doc, { key: `into-${note.id}`, label: note.title || 'Untitled', hint, run: go }));
    }
    const left = found.length - MAX_LISTED;
    if (left > 0) list.appendChild(mk(doc, 'p', 'tk-nm-note', `${left} more. Type a name to narrow it down.`));
  };
  input.oninput = draw;
  draw();
  body.append(menuHeading(doc, title), input, list);
  input.focus?.();
}

/** Only the user can move things, so an assistant's window does not offer it. */
export function canMove(ctx, nodes) {
  const cannot = (n) => n._virtual || isMirroredTopicNode(n) || n.kind === 'grouping';
  return Boolean(ctx.userApi()) && nodes.length > 0 && !nodes.some(cannot);
}

/** The rows for moving. `places` are the stored places of the items in `from`, and there are none for an area's own. */
export function moveRows(ctx, body, { target, run, ...shown }) {
  const { doc } = ctx;
  const { nodes } = shown;
  if (!canMove(ctx, nodes)) return;
  const what = placed(ctx, shown);
  const { places, from, onlyAlso } = what;
  if (target !== 'note') {
    orderRows(ctx, body, { target, ...shown });
    placeRows(ctx, body, { target, ...shown });
    mapRows(ctx, body, { target, ...shown });
    alignMapRows(ctx, body, { target, ...shown });
    ctx.turnRows?.(body, { target, ...shown });
    lineRow(ctx, body, { target, ...shown });
  }
  const row = (key, label, hint, go) =>
    body.appendChild(menuRow(doc, { key: `${target}-${key}`, label, hint, run: go }));
  if (!onlyAlso)
    row('inside', 'Put inside...', 'another note', () => chooseNote(ctx, body, what, { keep: false, run }));
  if (places.length > 0 || onlyAlso) {
    row('also', 'Also show in...', onlyAlso ? 'it stays where it is' : 'it stays here too', () =>
      chooseNote(ctx, body, what, { keep: true, run }),
    );
  }
  const up = places.length > 0 ? noteAbove(ctx, from) : null;
  if (!up?.note || nodes.some((n) => n.id === up.note.id)) return;
  row('move-out', 'Move out', `beside ${named(nodeOf(ctx.local, from))}`, () => run(() => moveOut(ctx, what, up)));
}
