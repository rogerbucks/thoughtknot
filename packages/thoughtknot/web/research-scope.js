// One research area choice for every research screen (#3336).
// Pure helpers: which records belong to the chosen area, and which items a container shows for it.
import { allResearch, generalTopic } from './common-words.js';

/** Scope value for "All research". It is not a valid record id, so it can't clash with a real area. */
export const ALL_AREAS = '*';

export const isAllAreas = (scope) => scope === ALL_AREAS;

/** True for a record nobody put in an area. `default` is what the store writes when no area is given. */
export const hasNoArea = (rec) => !rec?.topic || rec.topic === 'default';

/** Tells whether a record belongs to the chosen area. Records with no area belong to every area. */
export function inScope(rec, scope) {
  return isAllAreas(scope) || hasNoArea(rec) || rec.topic === scope;
}

/** The name a person sees for an area. */
export function areaLabel(topic) {
  if (!topic) return '';
  const name = topic.name || topic.title || '';
  if (topic.id === 'workspace-main' && (!name || name === 'General' || name === 'Main Studio')) return generalTopic();
  return name || topic.id;
}

/** Builds the [value, label] choices for a research area picker, with All research first. */
export function buildAreaOptions(topics = []) {
  return [[ALL_AREAS, allResearch()], ...topics.filter((t) => t?.id).map((t) => [t.id, areaLabel(t)])];
}

/** The area a new record is saved in: the chosen one, or General while All research is chosen. */
export function saveAreaFor(scope, topics = []) {
  if (scope && !isAllAreas(scope) && topics.some((t) => t.id === scope)) return scope;
  return (topics.find((t) => t.id === 'workspace-main') || topics[0])?.id || 'workspace-main';
}

/** Keeps a source when it is in the area, or when something in the area cites it. */
export function sourcesInScope({ sources = [], relations = [], records = [], scope }) {
  if (isAllAreas(scope)) return sources;
  const inArea = new Set(records.map((r) => r.id));
  const cited = new Set();
  for (const rel of relations) {
    const from = String(rel?.from || '');
    const to = String(rel?.to || '');
    if (to.startsWith('sources/') && inArea.has(from.split('/').pop())) cited.add(to.slice(8));
    if (from.startsWith('sources/') && inArea.has(to.split('/').pop())) cited.add(from.slice(8));
  }
  return sources.filter((s) => s && (inScope(s, scope) || cited.has(s.id)));
}

/**
 * Drops the items that don't match the filter from a container, before it is drawn.
 * A nested container stays when something inside it matches. The counts are the items under
 * `activeId`, each counted once, so they always equal what is on the screen.
 */
export function pruneToFilter({ activeId, nodesById, placementsByParent, evaluation, countable = () => true }) {
  const kept = new Map();
  const visit = (id, ancestors) => {
    if (kept.has(id)) return kept.get(id);
    const inside = new Set(ancestors).add(id);
    let hit = !evaluation?.active || evaluation.hopByNodeId.has(id);
    for (const p of placementsByParent.get(id) || []) {
      if (p.deleted_at || !nodesById.has(p.child_id) || inside.has(p.child_id)) continue;
      if (visit(p.child_id, inside)) hit = true;
    }
    kept.set(id, hit);
    return hit;
  };
  visit(activeId, new Set());

  const next = new Map();
  for (const [parentId, list] of placementsByParent) {
    next.set(parentId, kept.has(parentId) ? list.filter((p) => kept.get(p.child_id) !== false) : list);
  }
  const counted = [...kept].filter(([id]) => id !== activeId && countable(nodesById.get(id)));
  return {
    placementsByParent: next,
    keptIds: [activeId, ...[...kept].filter(([, hit]) => hit).map(([id]) => id)],
    totalCount: counted.length,
    visibleCount: counted.filter(([, hit]) => hit).length,
  };
}

/**
 * The laid out page that the Publisher page shows for the chosen area, or null for the live page (#3884).
 * A page that is in no area can be picked in every area, but it doesn't show by itself there: then each area would look
 * the same.
 */
export function pageToShow(pages, scope, pickedId = null) {
  if (pickedId === '__live__') return null;
  const here = pages.filter((p) => p && inScope(p, scope));
  return here.find((p) => p.id === pickedId) || here.find((p) => isAllAreas(scope) || p.topic === scope) || null;
}
