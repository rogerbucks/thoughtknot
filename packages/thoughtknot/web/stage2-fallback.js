// In-panel fallback & initial local state for Stage 2 Layouts when SQLite3MC is closed or unavailable (HTTP 503).

import { wordsFor } from './words.js';

const say = wordsFor('cannotOpenNotes', {
  title: "Your notes can't be opened yet",
  why: 'The key that opens your research notes is missing or does not fit. Nothing is lost. Set {setting} and restart ThoughtKnot, then try again.',
  again: 'Try again',
  back: 'Go back',
});

const HERE = '\u0000';

function createInkLocalState() {
  return {
    queue: Promise.resolve(),
    waiting: 0,
    unseen: [],
    last: null,
    live: null,
    isDown: false,
    isHeld: false,
    isOwed: false,
    picked: null,
    also: [],
    cameFrom: null,
    isAdding: false,
    looped: 0,
    draft: null,
    isRubbing: false,
    isSaving: false,
    saving: null,
    draftAt: null,
    copy: 0,
    full: null,
    resting: null,
    began: 0,
  };
}

export function createStage2LocalState() {
  return {
    nodes: [],
    placements: [],
    edges: [],
    viewOverrides: [],
    dataTables: new Map(),
    calcExplorer: new Map(),
    calcPayloads: new Map(),
    inkStrokes: [],
    ink: createInkLocalState(),
    isHolding: false,
    timelines: [],
    timelineCues: [],
    tags: [],
    rootNodeId: null,
    activeContainerId: null,
    selectedNodeId: null,
    lastPreferredTopic: '',
    pendingFocusContainerId: null,
    pendingStart: null,
    /** The spot that an opened link names, until the note is drawn. */
    wantSpot: null,
    activeOverride: null,
    // The level that zooming out came to, and where from: `{ id, from: { id, zoomed } }`.
    zoomed: null,
    activeTabByContainer: new Map(),
    collapsedIds: new Set(),
    unrolledMirrorPaths: new Set(),
    steppedInIds: new Set(),
    inkVisibility: { globalVisible: true, containerVisible: {} },
    focusFilter: null,
    peekingAll: false,
    searchQuery: '',
    renderer: null,
    leftAt: new Map(),
    returnTop: null,
    steps: [],
    unsaved: new Map(),
    fields: [],
    fieldDrafts: new Map(),
    ownWrites: new Map(),
    asking: null,
    blankFields: new Map(),
    noteOptions: [],
    views: [],
    viewDrafts: [],
    firstTabs: [],
    pins: [],
    savedHere: [],
    lastViews: null,
    openViews: new Map(),
    goneFields: new Map(),
    columnFind: '',
    ruleDraft: null,
    newItems: new Set(),
    changedRow: null,
    arrangedIn: null,
    optionsSaved: Promise.resolve(),
    itemsIn: new Map(),
    // The month that each calendar shows, and what to look for in it. Neither is kept.
    monthIn: new Map(),
    datesIn: new Map(),
    lookFor: new Map(),
    treeItems: new Map(),
    showsOrder: new Set(),
    beforeCalm: null,
    pivotAt: new Map(),
    places: new Map(),
    placesDrawn: new Map(),
    foldedGroups: new Set(),
    wantEmbed: null,
    formulaDrafts: new Map(),
    triedOptions: new Map(),
    timelineOpen: false,
    timelineSets: [],
    inkFrames: [],
    timelineSaved: Promise.resolve(),
    timelineTyping: new Map(),
    triedTimelines: new Map(),
  };
}

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

export function isStage2UnavailableError(err) {
  if (!err) return false;
  if (err.status === 503 || err.code === 'unavailable') return true;
  const msg = String(err.message || err);
  return /\b503\b|not open|not configured|unavailable/i.test(msg);
}

export function setStage2ChromeHidden(ui, hidden) {
  const keys = ['toolbar', 'tabs', 'subline', 'timelineHost', 'zoomHost', 'floats', 'phoneBar', 'itemBar', 'pressHost'];
  for (const k of keys) {
    if (ui[k]) ui[k].hidden = hidden;
  }
  if (hidden && ui.minimapHost) ui.minimapHost.textContent = '';
}

export function renderStage2Unavailable({ doc, targetEl, error, onRetry, onBackToIdeate }) {
  targetEl.textContent = '';
  const box = mk(doc, 'div', 'tk-stage2-unavailable');
  box.setAttribute('role', 'status');

  const heading = mk(doc, 'h3', 'tk-stage2-unavailable-title', say('title'));
  const desc = mk(doc, 'p', 'tk-stage2-unavailable-desc');
  // The name of the setting stands where the language puts it.
  const [before, after = ''] = say('why', { setting: HERE }).split(HERE);
  const setting = mk(doc, 'code', '', 'THOUGHTKNOT_RESEARCH_KEY');
  desc.append(doc.createTextNode(before), setting, doc.createTextNode(after));

  box.append(heading, desc);
  const detailText = error?.message ? String(error.message) : '';
  if (detailText) {
    box.appendChild(mk(doc, 'p', 'muted tk-stage2-unavailable-detail', detailText));
  }

  const actions = mk(doc, 'div', 'tk-stage2-unavailable-actions');
  const retryBtn = mk(doc, 'button', 'btn-primary tk-stage2-retry', say('again'));
  retryBtn.type = 'button';
  retryBtn.onclick = () => {
    if (typeof onRetry === 'function') onRetry();
  };
  actions.appendChild(retryBtn);

  const backBtn = mk(doc, 'button', 'btn-secondary tk-stage2-back', say('back'));
  backBtn.type = 'button';
  backBtn.onclick = () => {
    if (typeof onBackToIdeate === 'function') onBackToIdeate();
  };
  actions.appendChild(backBtn);

  box.appendChild(actions);
  targetEl.appendChild(box);
  return box;
}
