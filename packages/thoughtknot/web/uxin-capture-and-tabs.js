// UXIN C (Drag-or-Paste Drop-to-Capture with Undo Toast) & UXIN E (Drag-to-Tear-Off Tabs) (#3115 Slice 5).
// Zero-dependency ES module. Ethos Principle 8 compliant: only moves/creates items on explicit user gesture.

import { keepToastClear } from './toast-place.js';
import { applyFocusFilterToCreate } from './focus-filter.js';
import { wordsFor } from './words.js';

const say = wordsFor('capture', {
  undo: 'Undo',
  file: 'Dropped file',
  note: 'Captured note',
  item: 'Captured item',
});

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

/** UXIN C: Extracts normalized capture items from a DragEvent/ClipboardEvent DataTransfer object. */
export function extractCaptureItems(dataTransfer) {
  if (!dataTransfer) return [];
  const items = [];
  const files = dataTransfer.files ? [...dataTransfer.files] : [];
  for (const f of files) {
    const mime = String(f.type || 'application/octet-stream');
    items.push({
      kind: 'media',
      file: f,
      title: f.name || say('file'),
      mime,
      content_json: { filename: f.name || 'unnamed', mime, size: Number(f.size) || 0 },
    });
  }
  if (items.length > 0) return items;

  const text = typeof dataTransfer.getData === 'function' ? dataTransfer.getData('text/plain') : '';
  const trimmed = String(text || '').trim();
  if (trimmed) {
    const firstLine = trimmed.split(/\r?\n/)[0].slice(0, 80);
    items.push({
      kind: 'text',
      title: firstLine || say('note'),
      mime: 'text/plain',
      content_json: { note: trimmed },
    });
  }
  return items;
}

/**
 * UXIN C: Builds a Drop-to-Capture plan for a target Container:
 * creates flat Element(s), places them in containerId, and inherits the active Focus Filter (#3117). A file comes along
 * with its item, so that it is kept (#3345).
 */
export function buildCapturePlan({
  containerId,
  items = [],
  activeFocusFilter = null,
  defaultTopic = 'workspace-main',
  dropCoords = null,
}) {
  return items.map((item, idx) => {
    const baseNode = {
      role: 'element',
      kind: item.kind || 'text',
      title: item.title || say('item'),
      topic: defaultTopic,
      context_id: null,
      content_json: item.content_json || {},
      properties_json: {
        mime: item.mime || 'text/plain',
        captured_via: 'drop_or_paste',
      },
    };
    const { nodePayload, inheritedTags, inheritedChips } = applyFocusFilterToCreate(baseNode, activeFocusFilter);
    return {
      file: item.file ?? null,
      nodePayload,
      inheritedTags,
      inheritedChips,
      placementPayload: {
        parent_id: containerId,
        order_idx: Date.now() + idx,
        ...(dropCoords ? { x: Math.round(dropCoords.x + idx * 24), y: Math.round(dropCoords.y + idx * 24) } : {}),
      },
    };
  });
}

/** UXIN C: Displays an accessible live-region toast with a 1-click Undo button. */
/** Says what was done, with Undo. `more` adds other buttons, or links when they have an `href`. */
export function showUndoToast({
  doc = globalThis.document,
  hostEl,
  message,
  onUndo = null,
  more = [],
  durationMs = 6000,
}) {
  if (!hostEl) return null;
  const existing = hostEl.querySelector?.('.tk-undo-toast');
  if (existing) existing.remove?.();
  const toast = mk(doc, 'div', 'tk-undo-toast');
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.appendChild(mk(doc, 'span', '', message));
  const undoBtn = mk(doc, 'button', 'btn-tiny', say('undo'));
  undoBtn.type = 'button';
  let timer = null;
  const dismiss = () => {
    if (timer) clearTimeout(timer);
    toast.remove?.();
  };
  undoBtn.onclick = () => {
    dismiss();
    onUndo?.();
  };
  if (onUndo) toast.appendChild(undoBtn);
  for (const { label, run, href } of more) {
    const b = mk(doc, href ? 'a' : 'button', 'btn-tiny', label);
    if (href) Object.assign(b, { href, target: '_blank', rel: 'noopener noreferrer' });
    else b.type = 'button';
    b.onclick = () => {
      dismiss();
      run?.();
    };
    toast.appendChild(b);
  }
  hostEl.appendChild(toast);
  keepToastClear(doc, hostEl, toast);
  // It stays while the user is in it, or the focus would be lost.
  const leave = () => {
    if (toast.contains?.(doc.activeElement)) timer = setTimeout(leave, durationMs);
    else dismiss();
  };
  if (durationMs > 0) timer = setTimeout(leave, durationMs);
  return { toast, dismiss };
}

/** UXIN C: Wires Drag-and-Drop and Paste capture listeners onto a Container DOM element. */
export function bindDropAndPasteCapture({
  containerEl,
  containerId,
  defaultTopic,
  getFocusFilter,
  onCapture,
  getTarget = () => ({ containerId, defaultTopic }),
  onRefused = null,
}) {
  if (!containerEl) return;
  const capture = (ev, transfer, { dropCoords = null, isOnly = false } = {}) => {
    const items = extractCaptureItems(transfer);
    if (items.length === 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const target = getTarget();
    if (!target) return void onRefused?.();
    const activeFocusFilter = getFocusFilter?.() || null;
    onCapture?.(buildCapturePlan({ ...target, items, activeFocusFilter, dropCoords }), { isOnly });
  };
  const isTyping = ({ target }) => target?.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target?.tagName);
  // Text can be dragged within a text box. A file can't go in one, and the browser would leave the app to open it.
  const isMovingText = (ev) => isTyping(ev) && !ev.dataTransfer?.types?.includes('Files');
  containerEl.addEventListener('dragover', (ev) => {
    if (isMovingText(ev)) return containerEl.classList.remove('is-drop-target');
    // A note inside this one has already said it will take it.
    if (ev.defaultPrevented) return containerEl.classList.remove('is-drop-target');
    if (
      ev.dataTransfer?.types?.includes('application/x-tk-tab') ||
      ev.dataTransfer?.types?.includes('application/x-tk-card')
    ) {
      return;
    }
    ev.preventDefault();
    if (getTarget()) containerEl.classList.add('is-drop-target');
  });
  containerEl.addEventListener('dragleave', () => containerEl.classList.remove('is-drop-target'));
  containerEl.addEventListener('drop', (ev) => {
    containerEl.classList.remove('is-drop-target');
    if (isMovingText(ev)) return;
    if (ev.dataTransfer?.getData?.('application/x-tk-tab') || ev.dataTransfer?.getData?.('application/x-tk-card')) {
      return;
    }
    const rect = containerEl.getBoundingClientRect?.() || { left: 0, top: 0 };
    const dropCoords = { x: (ev.clientX || 0) - rect.left, y: (ev.clientY || 0) - rect.top };
    capture(ev, ev.dataTransfer, { dropCoords });
  });
  containerEl.addEventListener('paste', (ev) => {
    if (isTyping(ev)) return;
    // A picture that was copied can be nowhere else.
    capture(ev, ev.clipboardData, { isOnly: true });
  });
}

/**
 * UXIN E: Computes placement updates to tear a tab out of a Tabbed Container into a side-by-side Column
 * or a Spatial Frame on the parent surface.
 */
export function computeTearOffPlan({
  tabsContainerId,
  tabPlacement,
  targetMode = 'columns',
  dropCoords = null,
  existingSiblingPlacements = [],
}) {
  if (!tabPlacement) throw new Error('tabPlacement is required to tear off a tab.');
  if (targetMode === 'spatial') {
    return {
      containerLayoutPatch: { default_layout: 'spatial' },
      placementId: tabPlacement.id,
      expectedRev: tabPlacement.rev,
      placementPatch: {
        tab_order: null,
        x: Math.round(dropCoords?.x ?? 320),
        y: Math.round(dropCoords?.y ?? 60),
        w: tabPlacement.w || 280,
        h: tabPlacement.h || 220,
      },
      sourceTabsContainerId: tabsContainerId,
    };
  }
  const maxCol = existingSiblingPlacements.reduce((m, p) => Math.max(m, Number.isInteger(p.col) ? p.col : 0), 0);
  return {
    containerLayoutPatch: { default_layout: 'columns' },
    placementId: tabPlacement.id,
    expectedRev: tabPlacement.rev,
    placementPatch: {
      tab_order: null,
      col: maxCol + 1,
    },
    sourceTabsContainerId: tabsContainerId,
  };
}

/**
 * UXIN E: Computes placement update to drag a card onto a Tabbed Container's tab strip to add it as a tab.
 */
export function computeAddToTabStripPlan({ tabsContainerId, cardPlacement, existingTabPlacements = [] }) {
  if (!cardPlacement) throw new Error('cardPlacement is required to add a card to a tab strip.');
  const maxOrder = existingTabPlacements.reduce((m, p) => Math.max(m, Number(p.tab_order ?? p.order_idx ?? 0)), 0);
  return {
    tabsContainerId,
    cardNodeId: cardPlacement.child_id,
    sourcePlacementId: cardPlacement.id,
    newPlacementPayload: {
      parent_id: tabsContainerId,
      child_id: cardPlacement.child_id,
      tab_order: maxOrder + 1,
      order_idx: maxOrder + 1,
    },
  };
}

/** UXIN E: Wires drag-to-tear-off on tab buttons and drop-card-to-add-tab on a tab strip. */
export function bindTabStripDragDrop({ stripEl, tabsContainerId, tabPlacements = [], onTearOff, onDropCardToTab }) {
  if (!stripEl) return;
  for (const btn of stripEl.querySelectorAll?.('.tk-tab-btn') || []) {
    btn.draggable = true;
    btn.addEventListener('dragstart', (ev) => {
      ev.dataTransfer?.setData('application/x-tk-tab', JSON.stringify({ tabsContainerId, tabId: btn.dataset.tabId }));
    });
    btn.addEventListener('dragend', (ev) => {
      const rect = stripEl.getBoundingClientRect?.();
      if (!rect) return;
      const outside =
        ev.clientX < rect.left - 24 ||
        ev.clientX > rect.right + 24 ||
        ev.clientY < rect.top - 24 ||
        ev.clientY > rect.bottom + 24;
      if (!outside) return;
      const tabPlacement = tabPlacements.find((p) => p.child_id === btn.dataset.tabId);
      if (tabPlacement) {
        onTearOff?.(
          computeTearOffPlan({
            tabsContainerId,
            tabPlacement,
            targetMode: ev.shiftKey ? 'spatial' : 'columns',
            dropCoords: { x: ev.clientX, y: ev.clientY },
            existingSiblingPlacements: tabPlacements,
          }),
        );
      }
    });
  }
  stripEl.addEventListener('dragover', (ev) => {
    if (ev.dataTransfer?.types?.includes('application/x-tk-card')) {
      ev.preventDefault();
      stripEl.classList.add('is-drop-target');
    }
  });
  stripEl.addEventListener('dragleave', () => stripEl.classList.remove('is-drop-target'));
  stripEl.addEventListener('drop', (ev) => {
    stripEl.classList.remove('is-drop-target');
    const raw = ev.dataTransfer?.getData?.('application/x-tk-card');
    if (!raw) return;
    ev.preventDefault();
    try {
      const cardPlacement = JSON.parse(raw);
      onDropCardToTab?.(
        computeAddToTabStripPlan({
          tabsContainerId,
          cardPlacement,
          existingTabPlacements: tabPlacements,
        }),
      );
    } catch {
      // Ignore malformed drag payload.
    }
  });
}
