// The Add panel of the note screen (#3352): new things, and things the vault already has.

import { appActions } from './app-actions.js';
import { listPlaceableElements, nextChildOrderIndex } from './containers-ui.js';
import { renderNewTable } from './new-table.js';
import { choosePlace } from './note-embed-menu.js';
import { chooseFiles } from './note-files.js';
import { canHoldItems } from './note-page.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { namesakes, partNote, tellApart, whereItIs } from './note-screen-used.js';
import { openTimeline } from './note-timeline.js';
import { isAllAreas } from './research-scope.js';
import { createSlashHandlers, isMirroredTopicNode } from './stage2-slash-actions.js';
import { applyAutoLayout } from './stage2-workspace-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { sortOf } from './whats-listed.js';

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
  const id = await createSlashHandlers(ctx, applyAutoLayout)[type](action);
  if (!id) return;
  after?.(id);
  showUndoToast({
    doc,
    hostEl,
    message: 'Added.',
    onUndo: undoThis(ctx),
  });
}

export async function addExisting(ctx, node) {
  const { local, api, coreBase, doc, hostEl } = ctx;
  const parentId = local.activeContainerId;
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
    message: `Added "${node.title || 'Untitled'}".${elsewhere ? ' It is still everywhere else it was.' : ''}`,
    onUndo: undoThis(ctx),
  });
}

function renderChooser(ctx, body, run) {
  const { doc, local } = ctx;
  body.textContent = '';
  const input = mk(doc, 'input', 'tk-nm-input');
  input.type = 'search';
  input.placeholder = 'Find by name';
  input.setAttribute('aria-label', 'Find something you already have');
  input.dataset.first = '1';
  const list = mk(doc, 'div', 'tk-nm-list');
  const draw = () => {
    list.textContent = '';
    const found = listExistingToAdd(local, local.activeContainerId, input.value);
    if (found.length === 0) list.appendChild(mk(doc, 'p', 'tk-nm-note', 'Nothing else to add here.'));
    for (const n of found.slice(0, MAX_LISTED)) {
      list.appendChild(
        menuRow(doc, {
          key: `have-${n.id}`,
          label: n.title || 'Untitled',
          hint: tellApart(local, n),
          run: () => run(() => addExisting(ctx, n)),
        }),
      );
    }
    if (found.length > MAX_LISTED) {
      list.appendChild(mk(doc, 'p', 'tk-nm-note', `${found.length - MAX_LISTED} more. Type a name to narrow it down.`));
    }
  };
  input.oninput = draw;
  draw();
  body.append(input, list);
  input.focus?.();
}

/** What to offer for a typed name: the ones that have it first, then a new one, then others that contain it. */
function renderNamed(ctx, list, name, run) {
  const { doc, local } = ctx;
  const parentId = local.activeContainerId;
  const row = (props) => list.appendChild(menuRow(doc, props));
  const usable = isAllAreas(parentId) ? [] : listExistingToAdd(local, parentId, name);
  const same = namesakes(local, name);
  const canUse = same.filter((n) => usable.includes(n));
  const isHere = (n) => local.placements.some((p) => !p.deleted_at && p.parent_id === parentId && p.child_id === n.id);
  if (same.length > 0) list.appendChild(menuHeading(doc, `You already have "${name}"`));
  for (const [i, n] of canUse.slice(0, MAX_NAMED).entries()) {
    const label = canUse.length === 1 ? 'Use the one you have' : 'Use this one';
    row({ key: `use-${i}`, label, hint: tellApart(local, n), run: () => run(() => addExisting(ctx, n)) });
  }
  // The ones that can't be added are named too, so that the choice is clear.
  for (const n of same.filter((one) => !canUse.includes(one)).slice(0, MAX_NAMED)) {
    const where = isHere(n) ? 'in this note already' : tellApart(local, n) || 'in no note';
    list.appendChild(mk(doc, 'p', 'tk-nm-note', `One is ${where}.`));
  }
  const make = () => run(() => createThing(ctx, 'create_element', { kind: 'note', title: name }));
  row({ key: 'add-named', label: same.length > 0 ? 'Make another' : `New note: ${name}`, run: make });
  if (partNote(local)) list.appendChild(mk(doc, 'p', 'tk-nm-note', partNote(local)));
  const others = usable.filter((n) => !same.includes(n)).slice(0, MAX_NAMED);
  if (others.length === 0) return;
  list.appendChild(menuHeading(doc, 'Already in ThoughtKnot'));
  for (const n of others) {
    const label = n.title || 'Untitled';
    row({ key: `have-${n.id}`, label, hint: tellApart(local, n), run: () => run(() => addExisting(ctx, n)) });
  }
}

export function renderAddPanel(ctx, body, { run, onNewNote }) {
  const { doc, local } = ctx;
  body.textContent = '';
  const inAll = isAllAreas(local.activeContainerId);
  const input = mk(doc, 'input', 'tk-nm-input');
  input.type = 'text';
  input.dataset.k = 'add-name';
  // On a phone the keyboard would cover what can be added.
  if (!doc.defaultView?.matchMedia?.('(pointer: coarse)').matches) input.dataset.first = '1';
  input.placeholder = 'Name a new note, or find one you have';
  input.setAttribute('aria-label', 'Name a new note, or find one you have');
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
  if (onNewNote) row('add-note', 'Note', 'words, photos, files', () => run(() => onNewNote()));
  const write = (action, after) => () => run(() => createThing(ctx, 'create_element', action, after));
  row(
    'add-blank',
    'Blank note',
    'opens ready to type',
    write({ kind: 'note' }, (id) => ctx.openNote(id)),
  );
  row(
    'add-text',
    'Text',
    'type it here',
    write({ kind: 'text' }, (id) => void ctx.editWords(id)),
  );
  const open = local.nodes.find((n) => n.id === local.activeContainerId);
  if (ctx.canEditWords?.(open)) {
    const choose = () => choosePlace(ctx, body, open.id, run);
    row('add-place', 'Show in the words', 'a note, table or chart', choose);
  }
  row('add-holder', 'Note that holds others', null, make('create_container', { kind: 'note', default_layout: 'flow' }));
  const group = make('create_container', { kind: 'section', default_layout: 'flow' });
  row('add-group', 'Group', 'a heading with items under it', group);
  row('add-table', 'Table', 'or paste one from a spreadsheet', () => renderNewTable(ctx, body, run));
  const canKeep = Boolean(ctx.userApi());
  const where = canKeep ? 'from this device' : 'only in ThoughtKnot itself';
  row('add-media', 'Photo, sound or file', where, () => run(() => void chooseFiles(ctx)), !canKeep);
  if (appActions.can('app.load-folder')) {
    const load = () => run(() => void appActions.run('app.load-folder'));
    row('add-folder', 'Folder of notes and files', 'comes in as a note of its own', load);
  }
  row('add-data', 'Fields', 'names and values', make('create_element', { kind: 'data' }));
  row('add-map', 'Canvas', null, make('create_container', { kind: 'map', default_layout: 'spatial' }));
  row('add-tab', 'Tab', null, make('tab_add', {}));
  // A plain note shows no items, so there is nothing to change over time.
  if (!inAll && canHoldItems(ctx.screen?.lastView?.activeNode))
    row('add-timeline', 'Timeline', 'change how items look over time', () => run(() => openTimeline(ctx, true)));
  row(
    'add-have',
    'Something you already have',
    inAll ? 'open an area first' : null,
    () => renderChooser(ctx, body, run),
    inAll,
  );
  if (inAll) kinds.appendChild(menuHeading(doc, 'New items go in the General area.'));
}
