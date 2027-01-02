// The Add panel of the note screen (#3352): new things, and things the vault already has.

import { appActions } from './app-actions.js';
import { listPlaceableElements, nextChildOrderIndex } from './containers-ui.js';
import { renderNewTable } from './new-table.js';
import { addWhatIf } from './what-if.js';
import { choosePlace } from './note-embed-menu.js';
import { chooseFiles } from './note-files.js';
import { isScreen } from './app-screens.js';
import { liveOf, readLive } from './live-search.js';
import { canHoldItems } from './note-page.js';
import { titleOfKind } from './record-kinds.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { namesakes, partNote, tellApart, whereItIs } from './note-screen-used.js';
import { openTimeline } from './note-timeline.js';
import { isAllAreas } from './research-scope.js';
import { createSlashHandlers, isMirroredTopicNode, liveToAdd, whereToAdd } from './stage2-slash-actions.js';
import { tidyMap } from './note-screen-map-tidy.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { sortOf } from './whats-listed.js';
import { quoted, untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenAdd', {
  added: 'Added.',
  findName: 'Find by name',
  findSomethingYou: 'Find something you already have',
  nothingElseAdd: 'Nothing else to add here.',
  moreTypeName: '{count} more. Type a name to narrow it down.',
  youAlreadyHave: 'You already have "{name}"',
  useOneYou: 'Use the one you have',
  useOne: 'Use this one',
  noteAlready: 'in this note already',
  noNote: 'in no note',
  one: 'One is {where}.',
  makeAnother: 'Make another',
  newNote: 'New note: {name}',
  alreadyThoughtknot: 'Already in ThoughtKnot',
  addTo: 'Add to',
  nameNewNote: 'Name a new note, or find one you have',
  note: 'Note',
  wordsPhotosFiles: 'words, photos, files',
  blankNote: 'Blank note',
  opensReadyType: 'opens ready to type',
  text: 'Text',
  typeHere: 'type it here',
  showWords: 'Show in the words',
  noteTableChart: 'a note, table or chart',
  noteHoldsOthers: 'Note that holds others',
  group: 'Group',
  headingItemsUnder: 'a heading with items under it',
  table: 'Table',
  pasteOneFrom: 'or paste one from a spreadsheet',
  whatIf: 'What-if',
  tryNumbers: 'try other numbers and see the difference',
  fromDevice: 'from this device',
  onlyThoughtknotItself: 'only in ThoughtKnot itself',
  photoSoundFile: 'Photo, sound or file',
  folderNotesFiles: 'Folder of notes and files',
  comesNoteOwn: 'comes in as a note of its own',
  fields: 'Fields',
  namesValues: 'names and values',
  canvas: 'Canvas',
  tab: 'Tab',
  timeline: 'Timeline',
  changeHowItems: 'change how items look over time',
  somethingYouAlready: 'Something you already have',
  openAreaFirst: 'open a topic first',
  newItemsGo: 'New items go in the General topic.',
  addedNamed: 'Added {name}.',
  addedStays: 'Added {name}. It is still everywhere else it was.',
});

const MAX_LISTED = 40;
const MAX_NAMED = 6;

/** Everything that holds `id`, at any depth. Putting one of these inside `id` would make a loop. */
export function listHolders(id, placements = []) {
  const holders = new Set();
  const queue = [id];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const p of placements) {
      if (p.deleted_at || p.child_id !== cur || holders.has(p.parent_id)) continue;
      holders.add(p.parent_id);
      queue.push(p.parent_id);
    }
  }
  return holders;
}

/** Lists what can go inside the open note. An area, a grouping and anything that already holds the note are left out. */
export function listExistingToAdd(local, containerId, query = '') {
  const holders = listHolders(containerId, local.placements);
  const q = query.trim().toLowerCase();
  return listPlaceableElements({ containerId, items: local.nodes, placements: local.placements }).filter(
    (n) =>
      !holders.has(n.id) &&
      n.kind !== 'grouping' &&
      n.kind !== 'ink' &&
      sortOf(n) !== 'part' &&
      !isMirroredTopicNode(n) &&
      (!q ||
        String(n.title || '')
          .toLowerCase()
          .includes(q)),
  );
}

export async function createThing(ctx, type, action, after = null) {
  const { doc, hostEl } = ctx;
  const id = await createSlashHandlers(ctx, tidyMap)[type](action);
  if (!id) return;
  after?.(id);
  showUndoToast({
    doc,
    hostEl,
    message: say('added'),
    onUndo: undoThis(ctx),
  });
}

export async function addExisting(ctx, node) {
  const { local, api, coreBase, doc, hostEl } = ctx;
  const parentId = whereToAdd(local).id;
  const elsewhere = whereItIs(local, node.id);
  await api(`${coreBase()}/placements`, {
    method: 'POST',
    body: { parent_id: parentId, child_id: node.id, order_idx: nextChildOrderIndex(local.placements, parentId) },
  });
  local.newItems.clear();
  local.newItems.add(node.id);
  await ctx.loadStage();
  showUndoToast({
    doc,
    hostEl,
    message: say(elsewhere ? 'addedStays' : 'addedNamed', { name: quoted(node) }),
    onUndo: undoThis(ctx),
  });
}

function renderChooser(ctx, body, run) {
  const { doc, local } = ctx;
  body.textContent = '';
  const input = mk(doc, 'input', 'tk-nm-input');
  input.type = 'search';
  input.placeholder = say('findName');
  input.setAttribute('aria-label', say('findSomethingYou'));
  input.dataset.first = '1';
  const list = mk(doc, 'div', 'tk-nm-list');
  const draw = () => {
    list.textContent = '';
    const found = listExistingToAdd(local, whereToAdd(local)?.id, input.value);
    if (found.length === 0) list.appendChild(mk(doc, 'p', 'tk-nm-note', say('nothingElseAdd')));
    for (const n of found.slice(0, MAX_LISTED)) {
      list.appendChild(
        menuRow(doc, {
          key: `have-${n.id}`,
          label: n.title || untitled(),
          hint: tellApart(local, n),
          run: () => run(() => addExisting(ctx, n)),
        }),
      );
    }
    if (found.length > MAX_LISTED) {
      list.appendChild(mk(doc, 'p', 'tk-nm-note', say('moreTypeName', { count: found.length - MAX_LISTED })));
    }
  };
  input.oninput = draw;
  draw();
  body.append(input, list);
  input.focus?.();
}

/** Beside a list of records, a note is still a note. It goes in the open note itself. */
const inNote = ({ local }) => (liveToAdd(local) ? { isSet: true } : {});

/** What to offer for a typed name: the ones that have it first, then a new one, then others that contain it. */
function renderNamed(ctx, list, name, run) {
  const { doc, local } = ctx;
  const parentId = whereToAdd(local)?.id ?? local.activeContainerId;
  const row = (props) => list.appendChild(menuRow(doc, props));
  const usable = isAllAreas(local.activeContainerId) ? [] : listExistingToAdd(local, parentId, name);
  const same = namesakes(local, name);
  const canUse = same.filter((n) => usable.includes(n));
  const isHere = (n) => local.placements.some((p) => !p.deleted_at && p.parent_id === parentId && p.child_id === n.id);
  if (same.length > 0) list.appendChild(menuHeading(doc, say('youAlreadyHave', { name })));
  for (const [i, n] of canUse.slice(0, MAX_NAMED).entries()) {
    const label = canUse.length === 1 ? say('useOneYou') : say('useOne');
    row({ key: `use-${i}`, label, hint: tellApart(local, n), run: () => run(() => addExisting(ctx, n)) });
  }
  // The ones that can't be added are named too, so that the choice is clear.
  for (const n of same.filter((one) => !canUse.includes(one)).slice(0, MAX_NAMED)) {
    const where = isHere(n) ? say('noteAlready') : tellApart(local, n) || say('noNote');
    list.appendChild(mk(doc, 'p', 'tk-nm-note', say('one', { where })));
  }
  const make = () => run(() => createThing(ctx, 'create_element', { kind: 'note', title: name, ...inNote(ctx) }));
  row({ key: 'add-named', label: same.length > 0 ? say('makeAnother') : say('newNote', { name }), run: make });
  if (partNote(local)) list.appendChild(mk(doc, 'p', 'tk-nm-note', partNote(local)));
  const others = usable.filter((n) => !same.includes(n)).slice(0, MAX_NAMED);
  if (others.length === 0) return;
  list.appendChild(menuHeading(doc, say('alreadyThoughtknot')));
  for (const n of others) {
    const label = n.title || untitled();
    row({ key: `have-${n.id}`, label, hint: tellApart(local, n), run: () => run(() => addExisting(ctx, n)) });
  }
}

/** A new record of each kind that the open view lists by itself (#3930). It shows there, and is placed nowhere. */
function addRecords(ctx, body, run) {
  const live = liveToAdd(ctx.local);
  if (!live) return;
  const { kinds, topic } = readLive(live);
  body.append(menuHeading(ctx.doc, say('addTo')));
  for (const kind of kinds) {
    const action = { kind: 'note', into: liveOf([kind], topic) };
    const make = () => run(() => createThing(ctx, 'create_element', action, (id) => ctx.openNote(id)));
    body.append(menuRow(ctx.doc, { key: `add-record-${kind}`, label: titleOfKind(kind), run: make }));
  }
}

export function renderAddPanel(ctx, body, { run: runIn, onNewNote }) {
  const { doc, local } = ctx;
  body.textContent = '';
  addRecords(ctx, body, runIn);
  if (isScreen(local.activeContainerId)) return;
  const inAll = isAllAreas(local.activeContainerId);
  const input = mk(doc, 'input', 'tk-nm-input');
  input.type = 'text';
  input.dataset.k = 'add-name';
  // On a phone the keyboard would cover what can be added.
  if (!doc.defaultView?.matchMedia?.('(pointer: coarse)').matches) input.dataset.first = '1';
  input.placeholder = say('nameNewNote');
  input.setAttribute('aria-label', say('nameNewNote'));
  const run = (fn) => {
    const name = input.value;
    // A name that could not be saved is still there to try again with.
    const again = () => {
      ctx.screen.panels.open('add', ctx.hostEl.querySelector?.('[data-k="add"]'));
      const box = ctx.hostEl.querySelector?.('[data-k="add-name"]');
      if (!box) return;
      box.value = name;
      box.oninput();
      box.focus?.();
    };
    return runIn(fn, name.trim() ? { again } : {});
  };
  const named = mk(doc, 'div', 'tk-nm-list');
  const kinds = mk(doc, 'div', 'tk-nm-list');
  input.oninput = () => {
    const name = input.value.trim();
    named.textContent = '';
    kinds.hidden = Boolean(name);
    if (name) renderNamed(ctx, named, name, run);
  };
  // Enter makes the note when the name is new. When it isn't, the choice is the user's.
  input.onkeydown = (ev) => {
    if (ev.key !== 'Enter' || !input.value.trim()) return;
    ev.preventDefault();
    const [first] = named.querySelectorAll?.('button') || [];
    if (namesakes(local, input.value).length > 0) first?.focus?.();
    else void first?.onclick?.(ev);
  };
  body.append(input, named, kinds);
  const row = (key, label, hint, fn, disabled = false) =>
    kinds.appendChild(menuRow(doc, { key, label, hint, disabled, run: fn }));
  const make = (type, action) => () => run(() => createThing(ctx, type, action));
  if (onNewNote) row('add-note', say('note'), say('wordsPhotosFiles'), () => run(() => onNewNote()));
  const write = (action, after) => () => run(() => createThing(ctx, 'create_element', action, after));
  row(
    'add-blank',
    say('blankNote'),
    say('opensReadyType'),
    write({ kind: 'note', ...inNote(ctx) }, (id) => ctx.openNote(id)),
  );
  row(
    'add-text',
    say('text'),
    say('typeHere'),
    write({ kind: 'text' }, (id) => void ctx.editWords(id)),
  );
  const open = local.nodes.find((n) => n.id === local.activeContainerId);
  if (ctx.canEditWords?.(open)) {
    const choose = () => choosePlace(ctx, body, open.id, run);
    row('add-place', say('showWords'), say('noteTableChart'), choose);
  }
  row('add-holder', say('noteHoldsOthers'), null, make('create_container', { kind: 'note', default_layout: 'flow' }));
  const group = make('create_container', { kind: 'section', default_layout: 'flow' });
  row('add-group', say('group'), say('headingItemsUnder'), group);
  row('add-table', say('table'), say('pasteOneFrom'), () => renderNewTable(ctx, body, runIn));
  row('add-what-if', say('whatIf'), say('tryNumbers'), () => run(() => addWhatIf(ctx)));
  const canKeep = Boolean(ctx.userApi());
  const where = canKeep ? say('fromDevice') : say('onlyThoughtknotItself');
  row('add-media', say('photoSoundFile'), where, () => run(() => void chooseFiles(ctx)), !canKeep);
  if (appActions.can('app.load-folder')) {
    const load = () => run(() => void appActions.run('app.load-folder'));
    row('add-folder', say('folderNotesFiles'), say('comesNoteOwn'), load);
  }
  row('add-data', say('fields'), say('namesValues'), make('create_element', { kind: 'data' }));
  row('add-map', say('canvas'), null, make('create_container', { kind: 'map', default_layout: 'spatial' }));
  row('add-tab', say('tab'), null, make('tab_add', {}));
  // A plain note shows no items, so there is nothing to change over time.
  if (!inAll && canHoldItems(ctx.screen?.lastView?.activeNode))
    row('add-timeline', say('timeline'), say('changeHowItems'), () => run(() => openTimeline(ctx, true)));
  row(
    'add-have',
    say('somethingYouAlready'),
    inAll ? say('openAreaFirst') : null,
    () => renderChooser(ctx, body, run),
    inAll,
  );
  if (inAll) kinds.appendChild(menuHeading(doc, say('newItemsGo')));
}
