// Works out what an open container shows for the chosen research area and filter (#3336).

import { evaluateFocusFilter, normalizeFocusFilter } from './focus-filter.js';
import { addScreens } from './app-screens.js';
import { areaOfOthers, othersOf } from './other-records.js';
import { ALL_AREAS, areaLabel, isAllAreas, pruneToFilter } from './research-scope.js';
import { buildScopedMaps, isMirroredTopicNode } from './stage2-slash-actions.js';

export function legacyIdOf(node) {
  if (node.properties_json && typeof node.properties_json === 'object') return node.properties_json._legacy_id;
  try {
    return JSON.parse(node.properties_json || '{}')?._legacy_id;
  } catch {
    return null;
  }
}

export function buildMaps(local) {
  const nodesById = new Map(local.nodes.map((n) => [n.id, n]));
  const placementsByParent = new Map();
  for (const p of local.placements) {
    if (!placementsByParent.has(p.parent_id)) placementsByParent.set(p.parent_id, []);
    placementsByParent.get(p.parent_id).push(p);
  }
  return { nodesById, placementsByParent };
}

/** Lists the research areas that have a record, so this picker matches the one in the header. */
export function listAreas(nodes) {
  const areas = new Map();
  for (const n of nodes.filter(isMirroredTopicNode)) {
    const id = legacyIdOf(n) || n.topic || n.id;
    if (!n.deleted_at) areas.set(id, { id, label: areaLabel({ id, name: n.title }) });
  }
  return [...areas.values()];
}

/** Changes the filter. When the app owns the research area, the app changes it for every screen. */
export function changeFilter(ctx, next) {
  const { local, renderStage } = ctx;
  const filter = normalizeFocusFilter(next);
  const areaChanged = filter.topic !== normalizeFocusFilter(local.focusFilter).topic;
  local.focusFilter = filter;
  if (areaChanged && ctx.onAreaChange) return void ctx.onAreaChange(filter.topic || ALL_AREAS);
  renderStage();
}

/** Clears the filter but keeps the research area, which belongs to every screen. */
export function clearFilter(ctx) {
  ctx.local.peekingAll = false;
  changeFilter(ctx, ctx.onAreaChange ? { topic: normalizeFocusFilter(ctx.local.focusFilter).topic } : null);
}

/** When the last of the other records that are open has gone, its topic opens, so that nothing acts on a list that isn't there. */
function leaveGone(local, nodesById) {
  const area = areaOfOthers(local.activeContainerId);
  if (!area || nodesById.has(local.activeContainerId)) return;
  local.activeContainerId = [othersOf(area), area].find((id) => nodesById.has(id)) ?? local.rootNodeId;
}

/** Works out what the open container shows for the current filter, and how many items that is. */
export function scopeActiveContainer(ctx) {
  const { local } = ctx;
  const { nodesById: storedNodes, placementsByParent: stored } = buildMaps(local);
  const maps = buildScopedMaps(local, storedNodes, stored);
  addScreens(maps.nodesById);
  leaveGone(local, maps.nodesById);
  const activeId = maps.nodesById.has(local.activeContainerId) ? local.activeContainerId : local.rootNodeId;
  const evaluation = evaluateFocusFilter({
    nodes: local.nodes,
    edges: local.edges,
    placements: local.placements,
    filter: local.focusFilter,
  });
  const countable = (n) => !n._virtual && !isMirroredTopicNode(n) && n.kind !== 'altitude_band';
  const prune = (id) => pruneToFilter({ activeId: id, ...maps, evaluation, countable });
  const pruned = prune(activeId);
  // The list of everything has them in its rows.
  const others = !isAllAreas(activeId) && maps.nodesById.has(othersOf(activeId)) ? prune(othersOf(activeId)) : null;
  const hiddenCount = pruned.totalCount - pruned.visibleCount;
  const f = evaluation.filter;
  const narrowed = Boolean(f.context_id || f.kind || f.tags.length > 0);
  const canClear = narrowed || f.hops > 0 || !ctx.onAreaChange;
  return {
    nodesById: maps.nodesById,
    placementsByParent: local.peekingAll ? maps.placementsByParent : pruned.placementsByParent,
    evaluation,
    // The area alone is where you are, not a warning: say "filtered" only when something is left out.
    shown: {
      ...evaluation,
      active: narrowed || hiddenCount > 0,
      canClear,
      totalCount: pruned.totalCount,
      visibleCount: pruned.visibleCount,
      hiddenCount,
      // While all is shown for a moment, none of them is left out.
      others: (local.peekingAll ? others?.totalCount : others?.visibleCount) ?? 0,
      hiddenOthers: others && !local.peekingAll ? others.totalCount - others.visibleCount : 0,
      // A container that holds a match stays on the screen, so it isn't marked as filtered out.
      hopByNodeId: new Map([...pruned.keptIds.map((id) => [id, 0]), ...evaluation.hopByNodeId]),
    },
  };
}
