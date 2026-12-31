// Linked Inspectors (inspector_hint -> inspector_binding='selection') with self-selection loop guard (#3115 Slice 4).
// Always preserves a 1-click "Raw / Default" tab alongside custom Linked Inspector views.

import { renderTagEditor } from './tags-ui.js';
import { wordsFor } from './words.js';

const say = wordsFor('linkedInspector', {
  linkedView: 'Linked View',
  rawDefault: 'Raw / Default',
  linkageTriage: 'Linkage & Triage ({count})',
  noUnclassifiedPeer: 'No unclassified peer links on the selected record.',
  makeChild: 'Make Child',
  makeParent: 'Make Parent',
  keepPeer: 'Keep Peer',
  setAltitude: 'Set Altitude',
  selectionInsideLinked: 'Selection is inside this Linked Inspector subtree — kept unchanged to prevent loops.',
  selectNodeOutside: 'Select a node outside the inspector to populate this Linked View.',
  boundVia: 'Bound via "{title}" · {kind} · {trust}',
  selectAnyElement: 'Select any Element or Container to inspect its properties and history.',
  rev: '{role} · {kind} · rev {rev} · {trust}',
  notChecked: 'not checked',
});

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

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

/** Renders the Linked Inspector header tabs (Custom Linked + mandatory 1-click Raw / Default + Triage) and body. */
export function renderLinkedInspector({
  doc = globalThis.document,
  targetEl,
  selectedNode = null,
  activeContainer = null,
  nodesById = new Map(),
  placements = [],
  edges = [],
  allTags = [],
  activeTab = 'auto',
  callbacks = {},
}) {
  if (!targetEl) return null;
  targetEl.textContent = '';
  const preferRaw = activeTab === 'raw_default';
  const resolved = resolveLinkedInspector({
    selectedNode,
    activeContainer,
    nodesById,
    placements,
    preferRawDefault: preferRaw,
  });

  const tabs = mk(doc, 'div', 'tk-inspector-tabs');
  tabs.setAttribute('role', 'tablist');
  if (resolved.hasLinked) {
    const btnLinked = mk(
      doc,
      'button',
      `btn-tiny${activeTab !== 'raw_default' && activeTab !== 'triage' ? ' active' : ''}`,
      resolved.inspectorNode.title || say('linkedView'),
    );
    btnLinked.type = 'button';
    btnLinked.onclick = () => callbacks.onSwitchTab?.('linked');
    tabs.appendChild(btnLinked);
  }
  const btnRaw = mk(
    doc,
    'button',
    `btn-tiny${resolved.mode === 'raw_default' && activeTab !== 'triage' ? ' active' : ''}`,
    say('rawDefault'),
  );
  btnRaw.type = 'button';
  btnRaw.onclick = () => callbacks.onSwitchTab?.('raw_default');
  tabs.appendChild(btnRaw);

  const peers = listUnclassifiedPeerLinks(selectedNode?.id, edges);
  const btnTriage = mk(
    doc,
    'button',
    `btn-tiny${activeTab === 'triage' ? ' active' : ''}`,
    say('linkageTriage', { count: peers.length }),
  );
  btnTriage.type = 'button';
  btnTriage.onclick = () => callbacks.onSwitchTab?.('triage');
  tabs.appendChild(btnTriage);
  targetEl.appendChild(tabs);

  if (activeTab === 'triage') {
    const box = mk(doc, 'div', 'tk-triage-list');
    if (peers.length === 0) {
      box.appendChild(mk(doc, 'p', 'muted', say('noUnclassifiedPeer')));
    } else {
      for (const edge of peers) {
        const otherId = edge.from_id === selectedNode.id ? edge.to_id : edge.from_id;
        const other = nodesById.get(otherId);
        const row = mk(doc, 'div', 'tk-triage-row');
        row.appendChild(mk(doc, 'span', '', other?.title || otherId));
        for (const [act, label] of [
          ['make_child', say('makeChild')],
          ['make_parent', say('makeParent')],
          ['keep_peer', say('keepPeer')],
          ['set_altitude', say('setAltitude')],
        ]) {
          const b = mk(doc, 'button', 'btn-tiny', label);
          b.type = 'button';
          b.onclick = () => callbacks.onTriageAction?.(act, edge, otherId);
          row.appendChild(b);
        }
        box.appendChild(row);
      }
    }
    targetEl.appendChild(box);
    return resolved;
  }

  if (resolved.mode === 'linked') {
    const panel = mk(doc, 'div', 'tk-linked-inspector-body');
    if (resolved.blockedSelfSelection) {
      panel.appendChild(mk(doc, 'p', 'muted', say('selectionInsideLinked')));
    } else if (!resolved.boundNode) {
      panel.appendChild(mk(doc, 'p', 'muted', say('selectNodeOutside')));
    } else {
      panel.appendChild(mk(doc, 'h4', '', resolved.boundNode.title || resolved.boundNode.id));
      panel.appendChild(
        mk(
          doc,
          'p',
          'muted',
          say('boundVia', {
            title: resolved.inspectorNode.title || resolved.inspectorNode.id,
            kind: resolved.boundNode.kind,
            trust: resolved.boundNode.trust_status,
          }),
        ),
      );
    }
    targetEl.appendChild(panel);
    return resolved;
  }

  const rawBox = mk(doc, 'div', 'tk-raw-inspector-body');
  if (!selectedNode) {
    rawBox.appendChild(mk(doc, 'p', 'muted', say('selectAnyElement')));
  } else {
    rawBox.appendChild(mk(doc, 'h4', '', selectedNode.title || selectedNode.id));
    rawBox.appendChild(
      mk(
        doc,
        'p',
        'muted',
        say('rev', {
          role: selectedNode.role,
          kind: selectedNode.kind,
          rev: selectedNode.rev || 1,
          trust: selectedNode.trust_status || say('notChecked'),
        }),
      ),
    );
    renderTagEditor({ doc, targetEl: rawBox, node: selectedNode, allTags, callbacks });
    const pre = mk(doc, 'pre', 'code-box', JSON.stringify(selectedNode, null, 2));
    rawBox.appendChild(pre);
  }
  targetEl.appendChild(rawBox);
  return resolved;
}
