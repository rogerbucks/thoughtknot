// Stage 2 slash insert/mutation handlers and root workspace fallback placement synthesis (#3167).

import { placeAll, viewKeptFor } from './all-notes.js';
import { pickLayout } from './note-layout-keep.js';
import { applyFocusFilterToCreate } from './focus-filter.js';
import { safeObj } from './note-screen-used.js';
import { isLive, readLive } from './live-search.js';
import { liveHere, showsOthers, showsRows } from './note-views.js';
import { isScreen, screenNote } from './app-screens.js';
import { addOthers, areaOfOthers, isOthers, recordKind } from './other-records.js';
import { ALL_AREAS, hasNoArea, isAllAreas } from './research-scope.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { allResearch, newTitle } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('slashActions', {
  mediaFile: 'Untitled media',
  mediaHint: 'Attach or drop media here.',
  notLoaded: "That note can't be shown: there are more notes than this screen can load, or it is in the Bin.",
  notHere: 'That note is not here. It may be in the Bin.',
  notAdded: 'That could not be added.',
  added: 'Added "{name}".',
  newTab: 'New Tab',
  onlyYou: 'only you can do this, in ThoughtKnot itself.',
  chooseInNote: 'Choose an item in this note first.',
  choose: 'Choose an item first.',
  tabBeside: 'The tab is now beside the others.',
  sized: 'Size changed to {columns} by {rows}.',
  thisItem: 'This item',
  archived: '"{name}" is now archived.',
  isNow: '"{name}" is now {state}.',
  noEarlier: '"{name}" has no earlier version.',
  wentBack: '"{name}" is back to the version before.',
  openFirst: 'Open a topic or a note first.',
  kept: 'A copy of this note as it is now has been kept.',
});

const nameOf = (node) => node.title || say('thisItem');

function starterContent(kind) {
  if (kind === 'media') return { filename: say('mediaFile'), blocks: [{ type: 'rich_text', text: say('mediaHint') }] };
  if (kind === 'data') return { fields: { key: 'value' } };
  return {};
}

function isMirroredIdeateItem(node) {
  if (!node || node.deleted_at || node.role !== 'element') return false;
  const props = safeObj(node.properties_json);
  if (props._legacy_collection === 'items') return true;
  if (String(node.kind || '').toLowerCase() !== 'items') return false;
  return !props._legacy_collection || props._legacy_collection === 'items';
}

/** Something added in a container screen, rather than a copy of a stored record such as a question. */
function isLooseElement(node) {
  if (node.role !== 'element' || ['ink', 'altitude_band'].includes(node.kind)) return false;
  return !safeObj(node.properties_json)._legacy_collection;
}

export function isMirroredTopicNode(node) {
  if (!node || node.deleted_at) return false;
  if (String(node.kind || '').toLowerCase() === 'topics') return true;
  return safeObj(node.properties_json)._legacy_collection === 'topics';
}

function isWorkspaceMainTopic(node) {
  const props = safeObj(node.properties_json);
  return (
    node.topic === 'workspace-main' ||
    props._legacy_id === 'workspace-main' ||
    node.id === 'vs-topics-workspace-main' ||
    node.id === 'workspace-main' ||
    node.title === 'Main Studio'
  );
}

function matchesPreferredTopic(node, preferredTopic) {
  if (!preferredTopic || !node) return false;
  const props = safeObj(node.properties_json);
  return (
    node.id === preferredTopic ||
    node.id === `vs-topics-${preferredTopic}` ||
    node.topic === preferredTopic ||
    props._legacy_id === preferredTopic
  );
}

/**
 * Picks the default Stage 2 root container:
 * 0. All research has its own root, which is not a stored record.
 * 1. When preferredTopic is set, prefer its own container (role === 'container', preferring topic root)
 *    or mirrored topic node over unrelated topics' containers.
 * 2. Explicit non-grouping containers (role === 'container' && kind !== 'grouping')
 * 3. Mirrored topic nodes (preferring workspace-main / General)
 * 4. Grouping containers, then non-item nodes, then first live node
 */
export function pickRootNodeId(nodes = [], preferredTopic = '') {
  const live = nodes.filter((x) => x && !x.deleted_at);
  if (isAllAreas(preferredTopic)) return live.length > 0 ? ALL_AREAS : null;
  const explicitContainers = live.filter((x) => x.role === 'container' && x.kind !== 'grouping');
  const topics = live.filter(isMirroredTopicNode);

  if (preferredTopic) {
    const topicContainers = explicitContainers.filter((x) => matchesPreferredTopic(x, preferredTopic));
    const topicRoot =
      topicContainers.find(
        (x) => isMirroredTopicNode(x) || x.id === preferredTopic || x.id === `vs-topics-${preferredTopic}`,
      ) ||
      topics.find((x) => matchesPreferredTopic(x, preferredTopic)) ||
      topicContainers[0];
    if (topicRoot) return topicRoot.id;
  }

  if (explicitContainers.length > 0) return explicitContainers[0].id;
  if (topics.length > 0) return (topics.find(isWorkspaceMainTopic) || topics[0]).id;

  const fallback =
    live.find((x) => x.role === 'container') || live.find((x) => !isMirroredIdeateItem(x)) || live[0] || nodes[0];
  return fallback?.id || null;
}

/** Says why the note that was asked for is not on screen. In the screen itself, because it can lie over the status line. */
export function sayIfNotOpen({ local, doc, hostEl }) {
  if (!local.cannotOpen) return;
  local.cannotOpen = false;
  const message = local.isCut?.nodes ? say('notLoaded') : say('notHere');
  showUndoToast({ doc, hostEl, message, durationMs: 10_000 });
}

/** Syncs local Stage 2 root/active container when preferredTopic changes or a container focus is queued. */
export function syncRootForTopicAndFocus(local, preferredTopic = '') {
  const topic = String(preferredTopic || '').trim();
  const topicChanged = Boolean(topic && local.lastPreferredTopic && topic !== local.lastPreferredTopic);
  const rootExists = isAllAreas(local.rootNodeId) || local.nodes.some((x) => x.id === local.rootNodeId);
  if (topicChanged || !local.rootNodeId || !rootExists) {
    local.rootNodeId = pickRootNodeId(local.nodes, topic);
    local.activeContainerId = local.rootNodeId;
    local.activeOverride = viewKeptFor(local, local.activeContainerId);
    local.activeGroupingId = null;
  }
  if (topic) local.lastPreferredTopic = topic;
  if (local.pendingFocusContainerId) {
    const targetId = local.pendingFocusContainerId;
    local.pendingFocusContainerId = null;
    const own = local.pendingStart;
    local.pendingStart = null;
    const target = local.nodes.find((x) => x && x.id === targetId && !x.deleted_at);
    // The list of the other records of a topic is no note that is stored.
    const isList = isOthers(targetId) && local.nodes.some((x) => x.id === areaOfOthers(targetId) && !x.deleted_at);
    const isOwn = Boolean(screenNote(targetId));
    local.cannotOpen = !target && !isList && !isOwn;
    if (isList || isOwn) local.activeContainerId = targetId;
    if (target) {
      local.activeContainerId = target.id;
      local.activeOverride = null;
      local.activeGroupingId = target.kind === 'grouping' ? target.id : null;
      const hasParentPlc = local.placements.some((p) => p && !p.deleted_at && p.child_id === target.id);
      const root = local.nodes.find((x) => x.id === local.rootNodeId);
      const underArea = target.kind !== 'grouping' && (isAllAreas(local.rootNodeId) || isMirroredTopicNode(root));
      if ((!hasParentPlc && !underArea) || !local.rootNodeId) local.rootNodeId = target.id;
    }
    // Back to a note of another topic returns to the same place in it, with the view that was tried there.
    if (own && !local.cannotOpen) Object.assign(local, { returnTop: own.top, activeOverride: own.view });
  }
}

/** The items of an area that no container of that area holds. */
function unplacedIn(local, nodesById, rootNode) {
  const rootTopic = rootNode.topic || '';
  const rootIsArea = isMirroredTopicNode(rootNode);
  const sameArea = (node) => !rootTopic || hasNoArea(node) || node.topic === rootTopic || node.topic === rootNode.id;
  const placed = new Set();
  for (const p of local.placements || []) {
    if (p.deleted_at) continue;
    const parent = nodesById.get(p.parent_id);
    if (parent && !parent.deleted_at && parent.kind !== 'grouping' && (!rootIsArea || sameArea(parent))) {
      placed.add(p.child_id);
    }
  }
  return (local.nodes || []).filter(
    (node) => node.id !== rootNode.id && !node.deleted_at && !placed.has(node.id) && sameArea(node),
  );
}

/** Lists read-only placements for the notes and containers among them. */
function virtualPlacementsFor(unplaced, rootNode, existing) {
  const rootIsArea = isMirroredTopicNode(rootNode);
  let nextOrder = existing.reduce((m, p) => Math.max(m, Number(p.order_idx ?? -1)), -1) + 1;
  const virtuals = [];
  for (const node of unplaced) {
    const looseContainer =
      rootIsArea && node.role === 'container' && node.kind !== 'grouping' && !isMirroredTopicNode(node);
    // It is found by its row.
    if (node.kind === 'row_note') continue;
    if (!looseContainer && !isMirroredIdeateItem(node)) continue;
    virtuals.push({
      id: `virtual-root-${node.id}`,
      parent_id: rootNode.id,
      child_id: node.id,
      order_idx: nextOrder++,
      col_span: 1,
      row_span: 1,
      rev: 0,
      _virtual: true,
    });
  }
  return virtuals;
}

/**
 * Augments placementsByParent with read-only virtual placements for unplaced notes and containers
 * inside the root area (e.g. General), leaving explicit placements and Research Groupings untouched.
 */
export function withRootFallbackPlacements(local, nodesById, placementsByParent) {
  const rootNode = nodesById.get(local?.rootNodeId);
  if (!rootNode || rootNode.kind === 'grouping' || isAllAreas(rootNode.id)) return placementsByParent;
  const existing = placementsByParent.get(rootNode.id) || [];
  const virtuals = virtualPlacementsFor(unplacedIn(local, nodesById, rootNode), rootNode, existing);
  if (virtuals.length === 0) return placementsByParent;
  return new Map(placementsByParent).set(rootNode.id, [...existing, ...virtuals]);
}

/**
 * Adds what the stored records don't hold: the virtual placements of the root area or, for
 * All research, a root that lists every area with its notes and containers.
 */
export function buildScopedMaps(local, nodesById, placementsByParent) {
  if (!isAllAreas(local.rootNodeId)) {
    const root = nodesById.get(local.rootNodeId);
    const listed = withRootFallbackPlacements(local, nodesById, placementsByParent);
    if (!isMirroredTopicNode(root)) return { nodesById, placementsByParent: listed };
    // The topic has a button for them, so that they don't come between its notes in a canvas or a table.
    const maps = { nodes: new Map(nodesById), placements: new Map(listed) };
    addOthers(maps, root.id, unplacedIn(local, nodesById, root));
    return { nodesById: maps.nodes, placementsByParent: maps.placements };
  }
  const nodes = new Map(nodesById);
  const placements = new Map(placementsByParent);
  const areas = (local.nodes || []).filter(isMirroredTopicNode);
  const link = (child, i) => ({
    id: `virtual-root-${child.id}`,
    parent_id: ALL_AREAS,
    child_id: child.id,
    order_idx: i,
    rev: 0,
    _virtual: true,
  });
  nodes.set(ALL_AREAS, {
    id: ALL_AREAS,
    role: 'container',
    kind: 'all_areas',
    title: allResearch(),
    default_layout: 'fold',
    _virtual: true,
  });
  const held = new Set(areas.map((a) => a.id));
  for (const area of areas) {
    const existing = placements.get(area.id) || [];
    const unplaced = unplacedIn(local, nodesById, area);
    const list = [...existing, ...virtualPlacementsFor(unplaced, area, existing)];
    const others = addOthers({ nodes, placements }, area.id, unplaced);
    // A topic that is open has a button for them instead.
    if (others && local.activeContainerId === ALL_AREAS)
      list.push({ ...link(others, list.length), parent_id: area.id });
    placements.set(area.id, list);
    for (const p of list) held.add(p.child_id);
    for (const node of unplaced) if (recordKind(node)) held.add(node.id);
    // Listed under All research, an area shows its items as a plain list, whatever its own layout is.
    if (local.activeContainerId === ALL_AREAS)
      nodes.set(area.id, { ...area, role: 'container', default_layout: 'flow' });
  }
  // Records whose area has no record of its own still have to be found somewhere.
  // One that is held by a note that was not loaded is not in sight there, so it is listed here.
  const placed = new Set(
    (local.placements || []).filter((p) => !p.deleted_at && nodesById.has(p.parent_id)).map((p) => p.child_id),
  );
  const left = (local.nodes || []).filter(
    (n) => !n.deleted_at && !held.has(n.id) && !placed.has(n.id) && n.kind !== 'grouping',
  );
  const strays = left.filter((n) => n.role === 'container' || isMirroredIdeateItem(n) || isLooseElement(n));
  const others = addOthers({ nodes, placements }, ALL_AREAS, left);
  if (others) strays.push(others);
  placeAll(local, { nodes, placements, areas, strays, link });
  return { nodesById: nodes, placementsByParent: placements };
}

function findRealPlacement(local, parentId, childId) {
  if (!parentId || !childId || showsOthers(local, parentId)) return null;
  return (
    (local.placements || []).find((p) => !p.deleted_at && p.parent_id === parentId && p.child_id === childId) || null
  );
}

/** The note that something new goes in: the open one, or `into`. With `isSet` that was worked out before, and it stays. */
export function whereToAdd(local, into = null, isSet = false) {
  // A view that shows the items of another note takes a new one in there (#3841).
  const { activeContainerId: open } = local;
  const wanted = into || open || local.rootNodeId;
  // The rows of a data table take no items, so there it goes in the note itself.
  // Records are in no note, so anything else that is added beside them goes in the note itself too.
  const holdsNone = showsRows({ local }, { id: wanted }) || liveHere(local, wanted);
  const isElsewhere = !isSet && wanted === open && showsOthers(local, wanted) && !holdsNone;
  const opened = isElsewhere ? local.dataFrom.id : wanted;
  const openId = areaOfOthers(opened) ?? opened;
  // All research holds nothing itself, so what is added there goes in General.
  const general = (n) => !n.deleted_at && isMirroredTopicNode(n) && isWorkspaceMainTopic(n);
  return local.nodes.find(isAllAreas(openId) ? general : (n) => n.id === openId) || null;
}

/** The live search that something new is for, or null: the one of the open note, or what `into` said when it was begun. */
export function liveToAdd(local, { into = null, isSet = false } = {}) {
  if (isLive(into)) return into;
  const open = local.activeContainerId;
  return !isSet && (into ?? open) === open ? liveHere(local, open) : null;
}

/** The names that a record keeps its title under, where that is not `title`. */
const TITLE_IN = { people: 'name', sources: 'name', questions: 'question', glossary: 'term' };

/** The topic that a new record goes in: the one that is looked in, or else that of the open note. */
export function topicToAdd(local, live) {
  // One of the app's own screens is in no topic, and then it is the one that is open.
  const open = isScreen(local.activeContainerId) ? local.rootNodeId : local.activeContainerId;
  const at = readLive(live).topic ?? open;
  return local.nodes.find((n) => n.id === at)?.topic || 'workspace-main';
}

/** A new record of the kind that a live search shows, and the first one where it shows several (#3930). */
function recordFor(live, topic, title) {
  const [kind] = readLive(live).kinds;
  return {
    ...{ role: 'element', kind, title, topic, persistence: 'saved' },
    content_json: { [TITLE_IN[kind] ?? 'title']: title, topic },
    properties_json: { _mission_store: kind, _legacy_collection: kind },
  };
}

/**
 * With `into` in the action it goes in that note, and otherwise in the open one. With an `id` it can be tried again: what
 * is there already is not made twice. `isQuiet` leaves alone what is chosen.
 */
async function createSlashNode(ctx, action, role, { title = null, tabOrder = false } = {}) {
  const { local, api, coreBase, setStatus, loadStage } = ctx;
  const live = role === 'element' && action.kind === 'note' ? liveToAdd(local, action) : null;
  const activeContainer = live ? null : whereToAdd(local, action.into, action.isSet);
  const activeContainerId = activeContainer?.id;
  const kind = String(action.kind || 'note');
  // A record is called after its own kind, because its name is a part of what it says.
  const nodeTitle = title || newTitle(live ? readLive(live).kinds[0] : kind);
  const { nodePayload, inheritedTags } = applyFocusFilterToCreate(
    live
      ? recordFor(live, action.topic ?? topicToAdd(local, live), nodeTitle)
      : {
          role,
          kind,
          title: nodeTitle,
          topic: activeContainer?.topic || 'workspace-main',
          persistence: 'saved',
          ...(role === 'container' ? { default_layout: action.default_layout || 'flow' } : {}),
          content_json: starterContent(kind),
        },
    local.focusFilter,
  );
  if (action.id) nodePayload.id = action.id;
  const isThere = Boolean(action.id) && local.nodes.some((n) => n.id === action.id);
  const out = isThere ? nodePayload : await api(`${coreBase()}/nodes`, { method: 'POST', body: nodePayload });
  const createdId = out?.node?.id || out?.id;
  if (!createdId) {
    setStatus(say('notAdded'));
    return null;
  }
  if (inheritedTags.length > 0) {
    await api(`${coreBase()}/nodes/${encodeURIComponent(createdId)}/tags`, {
      method: 'POST',
      body: { tags: inheritedTags },
    });
  }
  if (activeContainer && !(isThere && findRealPlacement(local, activeContainerId, createdId))) {
    const siblings = (local.placements || []).filter((p) => !p.deleted_at && p.parent_id === activeContainerId);
    const nextOrder = siblings.reduce((m, p) => Math.max(m, Number(p.order_idx ?? -1)), -1) + 1;
    const placementBody = { parent_id: activeContainerId, child_id: createdId, order_idx: nextOrder };
    if (tabOrder) placementBody.tab_order = nextOrder;
    // A heading runs across the whole grid.
    if (kind === 'section') placementBody.col_span = 4;
    await api(`${coreBase()}/placements`, { method: 'POST', body: placementBody });
  }
  // A new canvas is read in the order that its items are in on it, until the user chooses another order (#3528).
  if (kind === 'map' && ctx.userApi?.()) {
    const options = { target_container_id: createdId, owner_id: 'app:options', persistence: 'saved' };
    const sort = [{ field: 'place', part: null, down: false }];
    await ctx.userApi()(`${coreBase()}/view-overrides`, {
      method: 'POST',
      body: { ...options, deltas_json: { v: 1, sort } },
    });
  }
  // A long note can end below the screen.
  // Only the last one stays in sight whatever a filter says.
  local.newItems?.clear();
  local.newItems?.add(createdId);
  if (!action.isQuiet) Object.assign(local, { selectedNodeId: createdId, bringIntoView: createdId });
  if (kind === 'section') local.nameNext = createdId;
  await loadStage();
  setStatus(say('added', { name: nodeTitle }));
  return createdId;
}

/** Builds the full action handler map for Stage 2 slash commands. */
export function createSlashHandlers(ctx, applyAutoLayout) {
  const { local, api, coreBase, setStatus, loadStage, renderStage, toggleCalmMode } = ctx;
  const activeNode = () => local.nodes.find((n) => n.id === (local.selectedNodeId || local.activeContainerId));
  // Some jobs are the user's alone, and an assistant's window has no way to ask for them.
  const asUser = (url, opts) => {
    const userApi = ctx.userApi ? ctx.userApi() : api;
    if (!userApi) throw new Error(say('onlyYou'));
    return userApi(url, opts);
  };
  return {
    set_layout: (a) => pickLayout(ctx, a.layout_mode),
    set_chrome: (a) => ctx.changeLook({ chrome: a.chrome }),
    set_nesting: (a) => ctx.changeLook({ nesting_style: a.nesting_style }),
    auto_layout: (a) => applyAutoLayout(ctx, a.kind),
    toggle_calm: () => toggleCalmMode(),
    toggle_ink: () => {
      local.inkVisibility.globalVisible = !local.inkVisibility.globalVisible;
      renderStage();
    },
    create_element: (a) => createSlashNode(ctx, a, 'element', { title: a.title || null }),
    create_container: (a) => createSlashNode(ctx, a, 'container'),
    tab_add: () =>
      createSlashNode(ctx, { kind: 'note', default_layout: 'flow' }, 'container', {
        title: say('newTab'),
        tabOrder: true,
      }),
    tab_tearoff: async () => {
      const p = findRealPlacement(local, local.activeContainerId, local.selectedNodeId);
      if (!p) return void setStatus(say('chooseInNote'));
      await api(`${coreBase()}/placements/${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        body: { expected_rev: p.rev, patch: { col: 1 } },
      });
      await loadStage();
      setStatus(say('tabBeside'));
    },
    set_span: async (a) => {
      const p = findRealPlacement(local, local.activeContainerId, local.selectedNodeId);
      if (!p) return void setStatus(say('chooseInNote'));
      await api(`${coreBase()}/placements/${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        body: { expected_rev: p.rev, patch: { col_span: a.col_span, row_span: a.row_span } },
      });
      await loadStage();
      setStatus(say('sized', { columns: a.col_span, rows: a.row_span }));
    },
    set_lifecycle: async (a) => {
      const n = activeNode();
      if (!n) return void setStatus(say('choose'));
      await api(`${coreBase()}/nodes/${encodeURIComponent(n.id)}`, {
        method: 'PATCH',
        body: { expected_rev: n.rev, patch: { lifecycle_status: a.lifecycle_status } },
      });
      await loadStage();
      setStatus(
        a.lifecycle_status === 'archived'
          ? say('archived', { name: nameOf(n) })
          : say('isNow', { name: nameOf(n), state: a.lifecycle_status }),
      );
    },
    revert_revision: async () => {
      const n = activeNode();
      if (!n) return void setStatus(say('choose'));
      const out = await api(`${coreBase()}/revisions?table_name=nodes&record_id=${encodeURIComponent(n.id)}&limit=5`);
      const prev = (out?.revisions || []).find((r) => r.record_rev < n.rev);
      const targetRevId = prev?.rev_id ?? prev?.id;
      if (targetRevId === undefined || targetRevId === null) {
        return void setStatus(say('noEarlier', { name: nameOf(n) }));
      }
      await asUser(`${coreBase()}/revisions/revert`, {
        method: 'POST',
        body: { record_id: n.id, target_rev_id: targetRevId },
      });
      await loadStage();
      setStatus(say('wentBack', { name: nameOf(n) }));
    },
    freeze_snapshot: async () => {
      if (!local.activeContainerId) return;
      const isNone = [isAllAreas, areaOfOthers, isScreen].some((is) => is(local.activeContainerId));
      if (isNone) return void setStatus(say('openFirst'));
      await asUser(`${coreBase()}/snapshots`, {
        method: 'POST',
        body: { freeze: true, root_node_id: local.activeContainerId },
      });
      setStatus(say('kept'));
    },
    promote_surface: async () => {
      const n = activeNode();
      if (!n) return;
      await asUser(`${coreBase()}/surfaces/promote`, {
        method: 'POST',
        body: { table: 'nodes', id: n.id, expected_rev: n.rev },
      });
      await loadStage();
    },
    close_surface: async () => {
      const n = activeNode();
      if (!n) return;
      await api(`${coreBase()}/surfaces/close`, { method: 'POST', body: { table: 'nodes', id: n.id } });
      await loadStage();
    },
  };
}
