// Linked Inspectors (inspector_hint -> inspector_binding='selection') with self-selection loop guard (#3115 Slice 4).
// What the Details panel shows is in `note-details.js`.

function parseHint(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Collects all node IDs inside a container's own subtree (including the container itself). */
export function collectSubtreeIds(rootId, placements = []) {
  const byParent = new Map();
  for (const p of placements) {
    if (p.deleted_at) continue;
    if (!byParent.has(p.parent_id)) byParent.set(p.parent_id, []);
    byParent.get(p.parent_id).push(p.child_id);
  }
  const ids = new Set([rootId]);
  const queue = [rootId];
  while (queue.length > 0 && ids.size < 2000) {
    const cur = queue.shift();
    for (const childId of byParent.get(cur) || []) {
      if (!ids.has(childId)) {
        ids.add(childId);
        queue.push(childId);
      }
    }
  }
  return ids;
}

/** Returns true if candidateId sits inside the Linked Inspector's own subtree (must not trigger self-selection loops). */
export function isInInspectorSubtree(candidateId, inspectorContainerId, placements = []) {
  if (!candidateId || !inspectorContainerId) return false;
  if (candidateId === inspectorContainerId) return true;
  return collectSubtreeIds(inspectorContainerId, placements).has(candidateId);
}

/**
 * Resolves the active Inspector mode for a selection:
 * - Looks up inspector_hint on activeContainer (or selectedNode) pointing to a Container with inspector_binding='selection'.
 * - Strictly blocks self-selection loops if selectedNode is inside the Inspector's own subtree.
 * - Falls back to the built-in Universal Inspector ('raw_default').
 */
export function resolveLinkedInspector({
  selectedNode = null,
  activeContainer = null,
  nodesById = new Map(),
  placements = [],
  preferRawDefault = false,
}) {
  const hint = parseHint(activeContainer?.inspector_hint) || parseHint(selectedNode?.inspector_hint);
  const targetId = hint?.inspector_container_id || hint?.container_id || (typeof hint === 'string' ? hint : null);
  const inspectorNode = targetId ? nodesById.get(targetId) : null;
  const validLinked = Boolean(
    inspectorNode && inspectorNode.role === 'container' && inspectorNode.inspector_binding === 'selection',
  );

  if (!validLinked) {
    return {
      mode: 'raw_default',
      hasLinked: false,
      inspectorNode: null,
      blockedSelfSelection: false,
      boundNode: selectedNode,
    };
  }

  const blockedSelfSelection = Boolean(
    selectedNode && isInInspectorSubtree(selectedNode.id, inspectorNode.id, placements),
  );
  if (preferRawDefault) {
    return {
      mode: 'raw_default',
      hasLinked: true,
      inspectorNode,
      blockedSelfSelection,
      boundNode: selectedNode,
    };
  }
  return {
    mode: 'linked',
    hasLinked: true,
    inspectorNode,
    blockedSelfSelection,
    boundNode: blockedSelfSelection ? null : selectedNode,
  };
}

/** Finds unclassified peer links (kind = 'links_to') touching nodeId for the Linkage & Triage tab. */
export function listUnclassifiedPeerLinks(nodeId, edges = []) {
  if (!nodeId) return [];
  return edges.filter((e) => !e.deleted_at && e.kind === 'links_to' && (e.from_id === nodeId || e.to_id === nodeId));
}
