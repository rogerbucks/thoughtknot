// Zero-dependency Research Groupings / Working Sets UI (#3119).
// Bundles elements, pages, and references non-destructively (kind='grouping' + placements)
// and integrates with Focus Filter scoping and Ephemeral Surfaces Medium-ref protection (paused_linked).
import { wordsFor } from './words.js';

const say = wordsFor('researchGroupingsUi', {
  researchGroupings: 'Research Groupings',
  groupings: 'Groupings:',
  saved: 'Saved',
  adHoc: 'Ad-hoc',
  newGroupingName: 'New grouping name…',
  newResearchGrouping: 'New research grouping name',
  adHoc2: '+ Ad-hoc',
  saveSet: 'Save Set',
  promoteAdHoc: 'Promote ad-hoc grouping to Saved (protects bundled ephemeral surfaces as paused_linked)',
  remove: 'Remove "{title}"',
  add: '+ Add "{title}"',
  annotate: 'Annotate "{title}"…',
  addGroupingAnnotation: 'Add grouping annotation',
  exitGrouping: 'Exit Grouping',
});

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

/** Extracts all active Research Groupings and their non-destructive member IDs from workspace state. */
export function listGroupingsFromState(nodes = [], placements = []) {
  const groupings = nodes.filter((n) => !n.deleted_at && n.kind === 'grouping');
  const membersByGroup = new Map();
  for (const p of placements) {
    if (p.deleted_at) continue;
    if (!membersByGroup.has(p.parent_id)) membersByGroup.set(p.parent_id, []);
    membersByGroup.get(p.parent_id).push(p.child_id);
  }
  return groupings.map((g) => {
    const memberIds = membersByGroup.get(g.id) || [];
    return { ...g, member_ids: memberIds, member_count: memberIds.length };
  });
}

/** Returns the Set of member node IDs for an active Research Grouping, or null if no grouping is active. */
export function getGroupingMemberSet(activeGroupingId, placements = []) {
  if (!activeGroupingId) return null;
  const set = new Set();
  for (const p of placements) {
    if (!p.deleted_at && p.parent_id === activeGroupingId) set.add(p.child_id);
  }
  return set;
}

/** Renders the Research Groupings strip: list/open groupings, create/save, add/remove selected, and annotate. */
export function renderResearchGroupingsBar({
  doc = globalThis.document,
  targetEl,
  groupings = [],
  activeGroupingId = null,
  selectedNode = null,
  callbacks = {},
}) {
  if (!targetEl) return null;
  const bar = mk(doc, 'div', `tk-groupings-bar${activeGroupingId ? ' is-scoped' : ''}`);
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', say('researchGroupings'));

  const activeGrouping = groupings.find((g) => g.id === activeGroupingId) || null;
  const label = mk(doc, 'span', 'tk-pill-label', say('groupings'));
  bar.appendChild(label);

  for (const g of groupings) {
    const isActive = g.id === activeGroupingId;
    const modeTag = g.persistence === 'saved' ? say('saved') : say('adHoc');
    const chip = mk(
      doc,
      'button',
      `tk-grouping-chip${isActive ? ' active' : ''}`,
      `${g.title || g.id} (${g.member_count}) · ${modeTag}`,
    );
    chip.type = 'button';
    chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    chip.onclick = () => callbacks.onSelectGrouping?.(isActive ? null : g.id);
    bar.appendChild(chip);
  }

  const newInput = mk(doc, 'input', 'tk-tag-input');
  newInput.type = 'text';
  newInput.placeholder = say('newGroupingName');
  newInput.setAttribute('aria-label', say('newResearchGrouping'));

  const addBtn = mk(doc, 'button', 'btn-tiny', say('adHoc2'));
  addBtn.type = 'button';
  addBtn.onclick = () => {
    const name = newInput.value.trim();
    if (!name) return;
    newInput.value = '';
    callbacks.onCreateGrouping?.({
      title: name,
      persistence: 'ephemeral',
      member_ids: selectedNode ? [selectedNode.id] : [],
    });
  };
  bar.append(newInput, addBtn);

  if (activeGrouping) {
    if (activeGrouping.persistence !== 'saved') {
      const saveBtn = mk(doc, 'button', 'btn-tiny', say('saveSet'));
      saveBtn.type = 'button';
      saveBtn.title = say('promoteAdHoc');
      saveBtn.onclick = () => callbacks.onSaveGrouping?.(activeGrouping);
      bar.appendChild(saveBtn);
    }

    if (selectedNode && selectedNode.id !== activeGrouping.id) {
      const inSet = activeGrouping.member_ids.includes(selectedNode.id);
      const memBtn = mk(
        doc,
        'button',
        'btn-tiny',
        inSet
          ? say('remove', { title: selectedNode.title || selectedNode.id })
          : say('add', { title: selectedNode.title || selectedNode.id }),
      );
      memBtn.type = 'button';
      memBtn.onclick = () =>
        inSet
          ? callbacks.onRemoveMember?.(activeGrouping.id, selectedNode.id)
          : callbacks.onAddMember?.(activeGrouping.id, selectedNode.id);
      bar.appendChild(memBtn);
    }

    const annInput = mk(doc, 'input', 'tk-tag-input');
    annInput.type = 'text';
    annInput.placeholder = say('annotate', { title: activeGrouping.title });
    annInput.setAttribute('aria-label', say('addGroupingAnnotation'));
    annInput.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const text = annInput.value.trim();
      if (!text) return;
      annInput.value = '';
      callbacks.onAnnotateGrouping?.(activeGrouping.id, text);
    };
    bar.appendChild(annInput);

    const exitBtn = mk(doc, 'button', 'btn-tiny', say('exitGrouping'));
    exitBtn.type = 'button';
    exitBtn.onclick = () => callbacks.onSelectGrouping?.(null);
    bar.appendChild(exitBtn);
  }

  targetEl.appendChild(bar);
  return bar;
}
