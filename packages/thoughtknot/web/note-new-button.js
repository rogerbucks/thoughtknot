// The round + button beside the pen. It makes a note where the user is, and says where that is (#3853).
import { screenNote } from './app-screens.js';
import { dropInLane, laneOf } from './note-group-drop.js';
import { groupsIn } from './note-options.js';
import { createThing } from './note-screen-add.js';
import { barButton } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { canTakeItems } from './note-screen-used.js';
import { showsOthers } from './note-views.js';
import { quoted } from './common-words.js';
import { findBy } from './list-index.js';
import { readLive } from './live-search.js';
import { titleOfKind } from './record-kinds.js';
import { liveToAdd, whereToAdd } from './stage2-slash-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteNewButton', {
  newIn: 'New note in {note}',
  newInLane: 'New note in {note}, in the lane "{lane}"',
  newNote: 'New note',
  newRecord: 'Add to {kind}',
  newRecordInLane: 'Add to {kind}, in the lane "{lane}"',
  addedInLane: 'Added in the lane "{lane}".',
});

/** What a new note is before it is there: one without any value. */
const BLANK = Object.freeze({ id: '', role: 'element', kind: 'note', properties_json: '{}' });
const ITEM = '[data-node-id]';

/** The note or group a new note goes in: the selected one if it holds others, the one around what is selected, or the open one. */
export function newNotePlace(ctx) {
  const { local } = ctx;
  const nodeOf = (id) => (id ? findBy(local.nodes, 'id', id)[0] : null);
  const selected = nodeOf(local.selectedNodeId);
  const near = selected ? [selected, nodeOf(local.selectedIn)] : [nodeOf(local.picked?.holder)];
  const into = near.find((n) => n?.role === 'container' && canTakeItems(ctx, n));
  // One of the app's own screens is no place, but it has lanes, and says which records are made there.
  return into ?? whereToAdd(local) ?? screenNote(local.activeContainerId);
}

/** A board of its own, and not one that is shown in the words of a note. */
const isOnBoard = (el) =>
  Boolean(el?.closest('.tk-lane')?.closest('.layout-body-board')) && !el.closest('.tk-embed-box');

/** What a new one is before it is there: a note, or in a list of records the kind that it will be. */
function blankIn(ctx) {
  const live = liveToAdd(ctx.local, { into: newNotePlace(ctx)?.id });
  return live ? { ...BLANK, role: 'element', properties_json: { _legacy_collection: readLive(live).kinds[0] } } : BLANK;
}

/** The lane of this board that a new note goes in: the one of the selected item, or else the one that was pressed. */
function laneIn(ctx, note) {
  const { local, ui } = ctx;
  let key = local.laneAt?.note === note ? local.laneAt.key : null;
  if (local.selectedNodeId && local.selectedNodeId !== note) {
    const el = ui.treeHost.querySelector?.('.is-selected');
    key = isOnBoard(el) ? laneOf(note, el) : null;
  }
  // What has no value yet is in the last lane by itself.
  if (!key) return null;
  const group = groupsIn(ctx, note)?.find((one) => one.key === key);
  // A lane that an item can't be dragged to can't get a new one either.
  return group && setLane(ctx, note, group, blankIn(ctx))?.run ? group : null;
}

/** The note whose lanes a new note can go in: the open one, where that shows the items of this one. */
const shownIn = ({ local }, { id }) =>
  local.dataFrom?.id === id && showsOthers(local, local.activeContainerId) ? local.activeContainerId : id;

const setLane = (ctx, note, group, node) => dropInLane(ctx, { from: note, nodes: [node], lane: '' }, { group }, true);

const labelOf = (ctx) => {
  const place = newNotePlace(ctx);
  if (!place) return say('newNote');
  const lane = laneIn(ctx, shownIn(ctx, place));
  const live = liveToAdd(ctx.local, { into: place.id });
  if (live) {
    const kind = titleOfKind(readLive(live).kinds[0]);
    return lane ? say('newRecordInLane', { kind, lane: lane.name }) : say('newRecord', { kind });
  }
  return lane ? say('newInLane', { note: quoted(place), lane: lane.name }) : say('newIn', { note: quoted(place) });
};

/** The same for a menu, which only says where when it makes a record and no note. */
export const newLabel = (ctx) =>
  liveToAdd(ctx.local, { into: newNotePlace(ctx)?.id }) ? labelOf(ctx) : say('newNote');

async function makeNote(ctx) {
  const place = newNotePlace(ctx);
  const into = place?.id;
  const board = place ? shownIn(ctx, place) : null;
  const lane = board ? laneIn(ctx, board) : null;
  let made = null;
  await createThing(ctx, 'create_element', { kind: 'note', into }, (id) => (made = id));
  if (!made) return;
  try {
    const node = lane && findBy(ctx.local.nodes, 'id', made)[0];
    if (node) {
      await setLane(ctx, board, lane, node).run();
      const { doc, hostEl } = ctx;
      showUndoToast({ doc, hostEl, message: say('addedInLane', { lane: lane.name }), onUndo: undoThis(ctx) });
    }
  } finally {
    // It is there, also when its lane could not be set.
    ctx.local.justMade = made;
    ctx.openNote(made);
  }
}

export const makeNewNote = (ctx, screen) => screen.run(() => makeNote(ctx));

export const newNoteButton = (ctx, screen) =>
  barButton(ctx.doc, {
    key: 'new-note',
    label: labelOf(ctx),
    iconName: 'add',
    cls: 'tk-nb-round tk-nb-new',
    run: () => void makeNewNote(ctx, screen),
  });

/** Another item or lane is chosen, so a new note can go somewhere else. */
export function nameNewNote(ctx) {
  const { local, ui } = ctx;
  for (const el of ui.treeHost.querySelectorAll?.('.tk-lane.is-for-new') ?? []) el.classList.remove('is-for-new');
  const button = ui.floats?.querySelector?.('[data-k="new-note"]');
  if (!button) return;
  const label = labelOf(ctx);
  button.title = label;
  button.setAttribute('aria-label', label);
  const at = local.laneAt;
  // The open note can be what is selected, and then no item is.
  if (!at || (local.selectedNodeId && local.selectedNodeId !== at.note)) return;
  if (newNotePlace(ctx)?.id !== at.note || !laneIn(ctx, at.note)) return;
  for (const el of ui.treeHost.querySelectorAll?.('.tk-lane') ?? [])
    if (el.dataset.lane === at.key && isOnBoard(el) && el.closest(ITEM)?.dataset.nodeId === at.note)
      el.classList.add('is-for-new');
}

/** A press on a lane of a board, and not on an item in it, makes it the one for the next note. An empty lane has no item to select. */
export function bindLanePress(ctx) {
  const { ui, local } = ctx;
  ui.scroll.addEventListener?.(
    'click',
    (ev) => {
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey || ctx.inkController?.getState().drawMode) return;
      const lane = ev.target?.closest?.('.tk-lane');
      const note = lane?.closest(ITEM);
      const isLane = note && isOnBoard(lane) && ev.target.closest(ITEM) === note;
      local.laneAt = isLane ? { note: note.dataset.nodeId, key: lane.dataset.lane } : null;
      nameNewNote(ctx);
    },
    true,
  );
}
