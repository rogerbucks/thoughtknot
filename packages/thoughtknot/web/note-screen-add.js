// The Add panel of the note screen (#3352): new things, and things the vault already has.

import { listPlaceableElements, nextChildOrderIndex } from './containers-ui.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { isAllAreas } from './research-scope.js';
import { createSlashHandlers, isMirroredTopicNode } from './stage2-slash-actions.js';
import { applyAutoLayout } from './stage2-workspace-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const MAX_LISTED = 40;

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
      !isMirroredTopicNode(n) &&
      (!q ||
        String(n.title || '')
          .toLowerCase()
          .includes(q)),
  );
}

/** Says where an item is, so two with the same name can be told apart. */
export function whereItIs(local, id) {
  const held = local.placements.find((p) => !p.deleted_at && p.child_id === id);
  const parent = held && local.nodes.find((n) => n.id === held.parent_id);
  return parent ? `in ${parent.title || 'an untitled note'}` : '';
}

async function createThing(ctx, type, action, after = null) {
  const { api, coreBase, doc, hostEl } = ctx;
  const id = await createSlashHandlers(ctx, applyAutoLayout)[type](action);
  if (!id) return;
  after?.(id);
  showUndoToast({
    doc,
    hostEl,
    message: 'Added.',
    onUndo: async () => {
      await api(`${coreBase()}/nodes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await ctx.loadStage();
    },
  });
}

export async function addExisting(ctx, node) {
  const { local, coreBase, doc, hostEl } = ctx;
  // Where the user has a door of their own, the change log names the user, so a tool leaves this place alone.
  const api = ctx.userApi() || ctx.api;
  const parentId = local.activeContainerId;
  const elsewhere = whereItIs(local, node.id);
  const out = await api(`${coreBase()}/placements`, {
    method: 'POST',
    body: { parent_id: parentId, child_id: node.id, order_idx: nextChildOrderIndex(local.placements, parentId) },
  });
  await ctx.loadStage();
  const placementId = out?.placement?.id;
  showUndoToast({
    doc,
    hostEl,
    message: `Added "${node.title || 'Untitled'}".${elsewhere ? ' It is still everywhere else it was.' : ''}`,
    onUndo: async () => {
      if (placementId) await api(`${coreBase()}/placements/${encodeURIComponent(placementId)}`, { method: 'DELETE' });
      await ctx.loadStage();
    },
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
          hint: whereItIs(local, n.id),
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

export function renderAddPanel(ctx, body, { run, onNewNote }) {
  const { doc, local } = ctx;
  body.textContent = '';
  const inAll = isAllAreas(local.activeContainerId);
  const row = (key, label, hint, fn, disabled = false) =>
    body.appendChild(menuRow(doc, { key, label, hint, disabled, run: fn }));
  const make = (type, action) => () => run(() => createThing(ctx, type, action));
  if (onNewNote) row('add-note', 'Note', 'words, photos, files', () => run(() => onNewNote()));
  row('add-text', 'Text', 'a block of words', make('create_element', { kind: 'text' }));
  row('add-holder', 'Note that holds others', null, make('create_container', { kind: 'note', default_layout: 'flow' }));
  row('add-media', 'Photo, sound or file', 'a space to drop one on', make('create_element', { kind: 'media' }));
  row('add-data', 'Fields', 'names and values', make('create_element', { kind: 'data' }));
  row('add-map', 'Map', null, make('create_container', { kind: 'map', default_layout: 'spatial' }));
  row('add-tab', 'Tab', null, make('tab_add', {}));
  row(
    'add-have',
    'Something you already have',
    inAll ? 'open an area first' : null,
    () => renderChooser(ctx, body, run),
    inAll,
  );
  if (inAll) body.appendChild(menuHeading(doc, 'New items go in the General area.'));
}
