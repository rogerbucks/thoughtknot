// Zero-build native ESM frontend for ThoughtKnot.
// Includes HttpOnly session auth, CSRF protection, and Undo/Redo (Cmd/Ctrl+Z).
// Supports freehand ink capture, connector editing, OCR boxes, and SSE sync.

import { routeConnector } from '/lib/router.mjs';
import { bindCanvasKeys } from './canvas-keys.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { attachContainerNav } from './container-nav-bar.js';
import {
  buildPromotedNoteRecord,
  collectTopicContainers,
  formatContainerLayoutLabel,
  listPlaceableElements,
  nextChildOrderIndex,
  renderContainersAndNarrativesSection,
  renderNoteContainerActions,
} from './containers-ui.js';
import { afterPrivate, changesOnTheirWay, keepPrivateIn, watchWork } from './private-lock.js';
import { showVersion } from './app-version.js';
import { unsent } from './unsent-files.js';
import { buildCuratedPublisherModel, buildLivePublisherModel, renderPublisherPage } from './publisher-view.js';
import {
  ALL_AREAS,
  areaLabel,
  buildAreaOptions,
  hasNoArea,
  inScope,
  isAllAreas,
  pageToShow,
  saveAreaFor,
} from './research-scope.js';
import './language-settings.js';
import { closePalette } from './app-palette.js';
import { createQuickButtons } from './quick-buttons.js';
import { bindSettingsScreen } from './settings-view.js';
import { choiceName } from './known-names.js';
import { wordsFor } from './words.js';
import { createNewCards } from './new-cards.js';
import { startShell } from './app-shell-actions.js';
import { createPageKeeping } from './page-keeping.js';
import { sayWhatLocks } from './private-one-open.js';
import { createSaveNow } from './save-now.js';
import { createRecover } from './private-recover.js';
import { createPrivateSetup } from './private-setup.js';
import { isNote, recordWords, showAsPage } from './record-page.js';
import { spaceTag } from './space-name.js';
import { createStage2Workspace } from './stage2-workspace.js';
import { allResearch, whyFailed } from './common-words.js';
import { createOwnSaves } from './own-saves.js';
import { region } from './region.js';
import { shortLine } from './short-line.js';
import { createUndoMenus } from './whiteboard-undo.js';

const say = wordsFor('app', {
  privateNotShown: 'Your private vault is ready, but Private did not open. Reload the page, then choose Private.',
  undoCount: '↩️ Undo ({number})',
  undo: '↩️ Undo',
  redoCount: '↪️ Redo ({number})',
  redo: '↪️ Redo',
  signIn: '🔑 Sign In',
  undid: 'Undid: {label}',
  undoFailed: 'Undo failed: {reason}',
  redid: 'Redid: {label}',
  redoFailed: 'Redo failed: {reason}',
  undidSeveral: { one: 'Undid {count} change.', other: 'Undid {count} changes.' },
  redidSeveral: { one: 'Redid {count} change.', other: 'Redid {count} changes.' },
  stoppedAt: '{done} It stopped at: {label}. {why}',
  changedElsewhere: 'it was changed somewhere else after that.',
  signOut: '🚪 Sign Out',
  privateTier: 'Private · Tier 1',
  researchTier: 'Research · Tier 2',
  testTitle: 'TEST · ThoughtKnot',
  lockPrivate: '🔒 Lock Private Now',
  openPrivate: '🔓 Unlock Private',
  confirms: '✅ Confirm ({number})',
  needsSetup: 'Setup & Repair required before opening your notes.',
  unlockPrivate: 'Unlock Private',
  setUp: 'Set up Private',
  noPrivate: 'This workspace has no private notes.',
  isLocked: 'Private vault is locked. Use "{actionLabel}" in the host bar.',
  notSetUp: 'Private notes are not set up yet. Open Settings, then Security, and press "{actionLabel}".',
  private: 'Private',
  research: 'Research',
  showing: '{label} notes · {topicLabel}.',
  selectedConnector: 'Selected connector "{name}" ({from} → {to}).',
  selectedInk: 'Selected ink stroke {id}. Press Delete to remove.',
  working: 'Working · Trusted',
  trustUntil: '{trustLabel} · exp {expiryStr}',
  pickedFrom: 'Source (FROM): "{name}" — now click the TARGET (TO) card.',
  linkCancelled: 'Cancelled link start.',
  move: 'Move "{name}"',
  moved: 'Moved "{name}".',
  createNote: 'Create note "{name}"',
  relatesTo: 'relates to',
  connect: 'Connect {fromId} → {toId}',
  connected: 'Connected {fromId} → {toId}. Click the link to reverse direction or delete.',
  reverseLink: 'Reverse link "{name}"',
  reversed: 'Reversed connector: {from} → {to}.',
  deleteLink: 'Delete link "{name}"',
  deletedLink: 'Deleted connector "{name}".',
  deleteNote: 'Delete note "{name}"',
  deletedNote: 'Deleted note "{name}".',
  deletedWithLinks: {
    one: 'Deleted note "{name}" and {count} link.',
    other: 'Deleted note "{name}" and {count} links.',
  },
  deleteInk: 'Delete a drawing',
  deletedInk: 'Deleted ink stroke {id}.',
  preview: 'Formatted Preview',
  nothingYet: 'Nothing to preview yet.',
  inkStroke: 'Ink Stroke · {id}',
  inkPoints: { one: '{count} point captured on canvas.', other: '{count} points captured on canvas.' },
  deleteThisInk: 'Delete Ink',
  record: 'Record',
  trustIn: 'Trust: {trust} · Collection: {collection}',
  noText: 'No additional text.',
  details: 'Details',
  pickOne: 'Select a note, connector, or ink stroke on the canvas to edit, reverse, or delete it.',
  noteNamed: 'Note · {name}',
  linkNamed: 'Connector · {name}',
  direction: 'Direction:',
  note: 'Note',
  why: 'Why / Rationale',
  titleLabel: 'Title / Label',
  trustStatus: 'Trust status',
  official: 'official (host Confirm)',
  expiryHow: 'Expiry (optional, fades to archive)',
  routing: 'Connector routing',
  goalIdsHow: 'Goal IDs (comma-separated)',
  displayKeysHow: 'Display keys (properties whitelist)',
  save: 'Save',
  reverseDirection: '⇄ Reverse Direction',
  promote: 'Promote to Note',
  delete: 'Delete',
  spans: 'Spans ({spansCount})',
  controlLayer: 'Control layer (hidden by default)',
  converted: 'Converted "{name}" to {layout} container.',
  convertedAndAdded: 'Converted "{name}" to {layout} container and added element.',
  convertFailed: 'Convert to container failed: {reason}',
  addedTo: 'Added element to container "{name}".',
  addFailed: 'Add element failed: {reason}',
  expiry: 'Expiry',
  goalIds: 'Goal IDs',
  displayKeys: 'Display keys',
  held: 'Held for host Confirm — review and confirm in the host dialog.',
  edit: 'Edit "{name}"',
  saved: 'Saved {col}/{id}.',
  noteOfLink: 'Connector Note: {name}',
  promoted: 'Promoted connector {id} to note {noteId}.',
  drawMode: 'Draw Ink mode active — drag anywhere on the canvas to sketch.',
  connectMode: 'Connect mode — click the FROM card first, then click the TO card.',
  drawInk: { one: 'Draw ink ({count} pt)', other: 'Draw ink ({count} pts)' },
  savedInk: {
    one: 'Saved freehand stroke {id} ({count} point).',
    other: 'Saved freehand stroke {id} ({count} points).',
  },
  selectMode: 'Returned to Select mode.',
  rebuilt: {
    one: 'Rebuilt {zone} search index ({count} record in {storage}).',
    other: 'Rebuilt {zone} search index ({count} records in {storage}).',
  },
  drawFirst: 'Draw at least one ink stroke before running Vision OCR.',
  reading: 'Sending rasterised ink to local oMLX Vision OCR…',
  region: 'Region {number}',
  ocrDraft: 'Ink OCR Draft (not checked)',
  ocrNothing: '(no text recognised)',
  ocrDone: {
    one: 'Created OCR draft {id} ({count} region span, marked not checked).',
    other: 'Created OCR draft {id} ({count} region spans, marked not checked).',
  },
  ocrFailed: 'OCR failed: {reason}',
  enterValue: 'Enter value',
  cancel: 'Cancel',
  valueNeeded: 'Please enter a value.',
  newTopic: 'New topic',
  topicName: 'Topic name',
  create: 'Create',
  passkeyFailed: 'Passkey sign-in failed.',
  codeNeeded: 'Enter your access code or use Passkey.',
  lockingPrivate: 'Locking Private...',
  lockedPrivate: 'Private vault locked (key and in-memory search index cleared).',
  passphraseShort: 'Passphrase must be at least 14 characters.',
  nowUnlocked: 'Private vault unlocked.',
  confirmed: 'Confirmed {collection}/{id} as official.',
  notConfirmed: 'Cancelled official promotion for {collection}/{id}.',
  review: '💬 Review ({count})',
  toReviewSnoozed: {
    one: '{count} actionable cluster · {snoozed} snoozed',
    other: '{count} actionable clusters · {snoozed} snoozed',
  },
  toReview: { one: '{count} actionable cluster', other: '{count} actionable clusters' },
  noInbox: 'Review Inbox module not loaded.',
  newSignal: 'New Signal…',
  addedSignal: 'Added signal {id}.',
  newComment: 'New {kind}…',
  added: 'Added {kind} {id}.',
  promotedSignal: 'Promoted signal to note {noteId} (not checked).',
  dismissedSignal: 'Dismissed signal {id} (reversible in Handled).',
  accepted: 'Accepted {collection}/{id} as my link.',
  markedWorking: 'Marked {collection}/{id} as Working (expires {date}).',
  waitsForConfirm: 'Pending confirmation created — click "Confirm" in the host bar to mark official.',
  needsConfirm: 'Local host Confirm dialog required to mark {collection}/{id} official.',
  confirmFailed: 'Official confirm queue failed: {reason}',
  grouped: {
    one: 'Grouped {collection}/{id} with {count} similar record.',
    other: 'Grouped {collection}/{id} with {count} similar records.',
  },
  dismissed: 'Dismissed {collection}/{id} (reversible in Handled).',
  restored: 'Restored {collection}/{id} to Review Inbox.',
  resolvedComment: 'Resolved comment {id}.',
  unsnoozed: 'Unsnoozed {collection}/{id} back to Review Inbox.',
  snoozed: 'Snoozed {collection}/{id} until {date}.',
  undidReview: 'Undid last review action.',
  queue: 'Research Queue ({open} Open) & Findings ({findings})',
  queueOf: 'Research Queue ({open} / {most} Open) & Findings ({findings})',
  addQuestion: '+ Add Question',
  questionsFull: 'Max 12 open questions reached.',
  newResearchQuestion: 'New research question…',
  noQuestions: 'No research questions or findings yet.',
  question: 'Question',
  finding: 'Finding',
  curatedPage: 'Curated Page',
  pickPage: 'Curated Publisher page',
  livePage: 'As it is now',
  onCanvas: 'Opened the canvas.',
  onPage: 'Publisher Page ({presetId}).',
  presetChanged: 'Switched Publisher preset to {presetId} (canonical content unchanged).',
  onNotes: 'Showing your notes.',
  onResearch: 'Opened Research.',
  onReview: 'Opened Review.',
  whiteboard: 'Ideate Whiteboard',
  legendSelect: 'Select / drag notes',
  legendAdd: 'Add note',
  legendConnect: 'Connect (From → To)',
  legendInk: 'Ink Review stroke',
  hintPan: 'Two fingers, right-drag or Space and drag to move',
  hintZoom: '⌘/Ctrl + scroll to zoom',
  hintReset: 'Click % to reset 100%',
  hintFit: 'Fit frames canvas in view',
  hintFull: '⤢ Full screen · Esc to exit',
  signInFirst: 'Sign in with your ThoughtKnot access code to open your notes.',
});

const state = {
  authenticated: false,
  zone: 'research',
  surface: 'stage2',
  presetId: 'tufte-doc',
  presetOverridden: false,
  activePageId: null,
  tool: 'select',
  routeMode: 'auto_orthogonal',
  topics: [],
  researchScope: ALL_AREAS, // the area chosen for every research screen
  activeTopic: null, // the area new records are saved in
  items: [],
  relations: [],
  boardels: [],
  goals: [],
  outcomes: [],
  risks: [],
  issues: [],
  schedule: [],
  spend_ongoing: [],
  spend_one_off: [],
  contracts: [],
  watchers: [],
  questions: [],
  decisions: [],
  sources: [],
  feeds: [],
  files: [],
  comments: [],
  pages: [],
  containers: [],
  sections: [],
  placements: [],
  livelists: [],
  layouts: [],
  derived: null,
  selectedId: null,
  selectedReviewRecord: null,
  connectFromId: null,
  privateStatus: { initialised: false, unlocked: false },
  pendingConfirms: [],
  activeStroke: null,
  events: null,
  undoStack: [],
  redoStack: [],
};

const space = globalThis.__TK_SPACE__;
document.getElementById('link-unified-app')?.setAttribute('href', space.page('/app'));
/** What `loadTopicData` fills. */
const LOADED = Object.keys(state).filter((key) => Array.isArray(state[key]) && !/Stack$|^pendingConfirms$/.test(key));

const el = {
  zoneSelect: document.getElementById('zone-select'),
  zoneBadge: document.getElementById('zone-badge'),
  appVersionBadge: document.getElementById('app-version-badge'),
  topicList: document.getElementById('topic-list'),
  btnNewTopic: document.getElementById('btn-new-topic'),
  btnVaultLock: document.getElementById('btn-vault-lock'),
  btnSettings: document.getElementById('btn-settings'),
  btnConfirms: document.getElementById('btn-confirms'),
  btnAuth: document.getElementById('btn-auth'),
  btnUndo: document.getElementById('btn-undo'),
  btnRedo: document.getElementById('btn-redo'),
  btnDeleteSelected: document.getElementById('btn-delete-selected'),
  btnOpenNote: document.getElementById('btn-open-note'),
  recordSaid: document.getElementById('record-said'),
  btnRecordBack: document.getElementById('btn-record-back'),
  edgeLayer: document.getElementById('edge-layer'),
  inkLayer: document.getElementById('ink-layer'),
  nodeLayer: document.getElementById('node-layer'),
  canvasWrap: document.getElementById('canvas-wrap'),
  publisherWrap: document.getElementById('publisher-wrap'),
  stage2Wrap: document.getElementById('stage2-wrap'),
  researchWrap: document.getElementById('research-wrap'),
  reviewWrap: document.getElementById('review-wrap'),
  btnViewCanvas: document.getElementById('btn-view-canvas'),
  btnViewPublisher: document.getElementById('btn-view-publisher'),
  btnViewStage2: document.getElementById('btn-view-stage2'),
  btnViewResearch: document.getElementById('btn-view-research'),
  btnViewReview: document.getElementById('btn-view-review'),
  presetSelect: document.getElementById('preset-select'),
  btnPrintPdf: document.getElementById('btn-print-pdf'),
  statusStrip: document.getElementById('status-strip'),
  inspectorTitle: document.getElementById('inspector-title'),
  inspectorBody: document.getElementById('inspector-body'),
  routeMode: document.getElementById('route-mode'),
  authDialog: document.getElementById('auth-dialog'),
  authForm: document.getElementById('auth-form'),
  authUsername: document.getElementById('auth-username'),
  authSecret: document.getElementById('auth-secret'),
  authError: document.getElementById('auth-error'),
  authPasskeyBlock: document.getElementById('auth-passkey-block'),
  authPasskeyBtn: document.getElementById('auth-passkey-btn'),
  authPasskeyHint: document.getElementById('auth-passkey-hint'),
  authCancel: document.getElementById('auth-cancel'),
  vaultDialog: document.getElementById('vault-dialog'),
  vaultForm: document.getElementById('vault-form'),
  vaultTitle: document.getElementById('vault-dialog-title'),
  vaultPass: document.getElementById('vault-passphrase'),
  vaultError: document.getElementById('vault-error'),
  vaultCancel: document.getElementById('vault-cancel'),
  confirmDialog: document.getElementById('confirm-dialog'),
  confirmPreview: document.getElementById('confirm-preview'),
  confirmAccept: document.getElementById('confirm-accept'),
  confirmReject: document.getElementById('confirm-reject'),
  settingsDialog: document.getElementById('settings-dialog'),
};

function setStatus(msg) {
  el.statusStrip.textContent = msg;
  // The page of a record lies over the line at the bottom.
  if (el.recordSaid) el.recordSaid.textContent = state.isRecordPage ? msg : '';
}

function setVaultError(msg) {
  if (!el.vaultError) return;
  el.vaultError.textContent = msg || '';
  el.vaultError.hidden = !msg;
}

const zoneSnapshots = new Map();

function saveZoneSnapshot(zone) {
  zoneSnapshots.set(zone, {
    activeTopic: state.activeTopic,
    researchScope: state.researchScope,
    selectedId: state.selectedId,
    undoStack: state.undoStack,
    redoStack: state.redoStack,
  });
}

function restoreZoneSnapshot(zone) {
  const snap = zoneSnapshots.get(zone);
  if (snap) {
    state.researchScope = snap.researchScope || ALL_AREAS;
    state.activeTopic = snap.activeTopic;
    state.selectedId = snap.selectedId;
    state.undoStack = snap.undoStack;
    state.redoStack = snap.redoStack;
  } else {
    state.researchScope = ALL_AREAS;
    state.activeTopic = null;
    state.selectedId = null;
    state.undoStack = [];
    state.redoStack = [];
  }
}

function updateHistoryButtons() {
  el.btnUndo.disabled = state.undoStack.length === 0;
  el.btnRedo.disabled = state.redoStack.length === 0;
  el.btnUndo.textContent = state.undoStack.length ? say('undoCount', { number: state.undoStack.length }) : say('undo');
  el.btnRedo.textContent = state.redoStack.length ? say('redoCount', { number: state.redoStack.length }) : say('redo');
  undoMenus.sync();
  const hasSelection = Boolean(
    state.selectedId &&
    (state.items.some((i) => i.id === state.selectedId) ||
      state.relations.some((r) => r.id === state.selectedId) ||
      state.boardels.some((b) => b.id === state.selectedId)),
  );
  // They keep their place. One that came and went would push the whiteboard down under the mouse.
  el.btnDeleteSelected.disabled = !hasSelection;
  if (el.btnOpenNote) el.btnOpenNote.disabled = !state.items.some((i) => i.id === state.selectedId);
}

const undoMenus = createUndoMenus({
  doc: document,
  hostEl: el.btnUndo.closest('.stage'),
  arrows: { undo: document.getElementById('btn-undo-list'), redo: document.getElementById('btn-redo-list') },
  stacks: () => ({ undo: state.undoStack, redo: state.redoStack }),
  take: takeSeveral,
});

/** The name of a note on the whiteboard, for the list of changes. */
const nameOfItem = (id) => state.items.find((one) => one.id === id)?.name || id;
/** The first words that differ between two versions of a record. */
function lineBetween(was, now) {
  const key = ['name', 'note', 'label', 'why'].find((one) => (was[one] ?? '') !== (now[one] ?? ''));
  return key ? shortLine(was[key], now[key]) : null;
}

function pushHistory(entry) {
  const area = state.topics.find((t) => t.id === state.activeTopic);
  state.undoStack.push(Object.assign(entry, { at: new Date().toISOString(), where: area ? areaLabel(area) : null }));
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack = [];
  updateHistoryButtons();
}

const changes = changesOnTheirWay();
/** How long locking or signing out waits for a recording to be stored. After that it stays in the page, to send again. */
const STORE_FIRST_MS = 20_000;
/** What is private goes out of sight at the press, however long storing takes. Gives what shows the page again. */
function coverPrivate(why) {
  if (state.zone !== 'private') return () => {};
  return unsent.cover(document, why);
}
const isAtWork = watchWork({
  doc: document,
  panel: el.inspectorBody,
  changes,
  unsaved: () => unsavedInResearch(),
});
const unsavedInResearch = () => [
  ...(stage2Workspace?.unsavedIn('/api/core/research/') ?? []),
  ...newCards.wordsIn('research'),
];
const privateNotes = keepPrivateIn({
  view: window,
  isPrivateOpen: () => state.zone === 'private',
  next: () => ({
    isInNotes: state.surface === 'stage2',
    area: state.zone === 'research' ? state.researchScope : zoneSnapshots.get('research')?.researchScope,
  }),
  // The one time that a recovery key is shown, here or for a new workspace.
  stays: () => privateSetup.showsKey() ?? document.querySelector('dialog.tk-spaces.is-held[open]'),
  unsaved: () => [...unsavedInResearch(), ...(state.zone === 'research' ? isAtWork.typedWords() : [])],
  letGo: (zone) => {
    newCards.forget(zone);
    stage2Workspace?.privateClosed();
    // Also after a lock from elsewhere: what was typed there is taken up again at the next unlock, not typed over.
    if (zone) keeping?.forget(zone);
    if (!zone) unsent.uncoverAll(document);
  },
  isAtWork: () => unsent.isBusy() || isAtWork(),
  files: () => unsent.allOver(),
});

let quickButtons = null;
let keeping = null;
let listened = null;
async function api(url, options = {}) {
  // Every request goes past the sign that says whether everything is saved (#3497).
  listened ??= keeping?.saving.listen(request) ?? null;
  const answer = (listened ?? request)(url, options);
  // A request about a workspace holds no words of a note, and a new private one waits until this page says it has saved.
  if (options.method && options.method !== 'GET' && !url.startsWith('/api/host/spaces')) return changes.send(answer);
  const data = await answer;
  if (/^\/api\/(core|zones)\/private\//.test(url) && privateNotes.wasRead()) void refreshStatus().catch(() => {});
  return data;
}

async function request(url, { method = 'GET', body, file, signal } = {}) {
  const headers = {};
  if (file) {
    headers['content-type'] = file.type || 'application/octet-stream';
    headers['x-thoughtknot-name'] = encodeURIComponent(file.name);
  }
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && method !== 'HEAD' && url !== '/api/auth/login') {
    headers['x-thoughtknot-csrf'] = await space.token(url);
  }
  const res = await fetch(space.at(url), {
    method,
    credentials: 'same-origin',
    headers,
    body: file ?? (body !== undefined ? JSON.stringify(body) : undefined),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && data.code === 'auth' && url !== '/api/auth/login') {
    state.authenticated = false;
    markNoteScreen();
    el.btnAuth.textContent = say('signIn');
    unsent.privateIs(false);
    privateNotes.ended();
    // The page was emptied when Private closed, and only a recording is still in it. That says where to sign in.
    if (el.authDialog.isConnected !== false) openAuthDialog();
  }
  if (!res.ok && res.status !== 202) {
    const err = new Error(whyFailed(data, res.status));
    window.__TK_PROBLEMS__?.saw(data, method !== 'GET');
    err.status = res.status;
    err.code = data.code || '';
    throw err;
  }
  return data;
}

const ownSaves = createOwnSaves();

async function putRecord(collection, record, zone = state.zone) {
  const answer = await api(`/api/zones/${zone}/collections/${collection}/${encodeURIComponent(record.id)}`, {
    method: 'PUT',
    body: record,
  });
  if (answer.status !== 'confirm_required') ownSaves.saw(zone, collection, record);
  return answer;
}

/** For Undo and Redo of a step that left the record as `left`: saves a version of it, in the vault of that step. */
function saverFor(collection, left, zone = state.zone) {
  const { id, rev } = left;
  return async (version) => {
    const next = ownSaves.next(zone, collection, { id, rev });
    if (next === null) throw Object.assign(new Error(say('changedElsewhere')), { code: 'aborted' });
    return putRecord(collection, { ...version, rev: next }, zone);
  };
}

async function deleteRecord(collection, id, zone = state.zone) {
  const answer = await api(`/api/zones/${zone}/collections/${collection}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  keeping?.forms.forget(`record/${collection}/${id}`, zone);
  return answer;
}

/** What the server says when a record was changed or removed somewhere else. */
const CANNOT_PASS = new Set(['aborted', 'not_found']);

/** Takes the next change, and gives why that failed, or an empty text. */
async function runStep(kind) {
  // Those of this vault, also when the user goes to the other one meanwhile.
  const { undoStack, redoStack } = state;
  const isUndo = kind === 'undo';
  const [from, to] = isUndo ? [undoStack, redoStack] : [redoStack, undoStack];
  const entry = from.pop();
  if (!entry) return '';
  const place = from.length;
  let why = '';
  try {
    await entry[kind]();
    to.push(entry);
  } catch (err) {
    // It can be tried again. One that someone else's change is on top of can't, and would be in the way of the older ones.
    if (!CANNOT_PASS.has(err.code)) from.splice(place, 0, entry);
    why = say(isUndo ? 'undoFailed' : 'redoFailed', { reason: err.message });
  }
  updateHistoryButtons();
  // The step is done also when the screen can't be read again now. The next change or event does that.
  if (!why) await loadTopicData().catch(() => {});
  // The names in the message belong to the vault of the step.
  if (state.undoStack === undoStack) setStatus(why || say(isUndo ? 'undid' : 'redid', { label: entry.label }));
  return why;
}
const runUndo = () => runStep('undo');
const runRedo = () => runStep('redo');

/** Takes several, the next one first. It stops when one fails, when the user goes elsewhere, or when something new came. */
async function takeSeveral(kind, count) {
  const stackNow = () => (kind === 'undo' ? state.undoStack : state.redoStack);
  const stack = stackNow();
  const entries = stack.slice(-count).reverse();
  let done = 0;
  let why = '';
  for (const entry of entries) {
    if (stackNow() !== stack || stack.at(-1) !== entry) break;
    why = await runStep(kind);
    if (why) break;
    done += 1;
  }
  if (count === 1) return;
  const words = say(kind === 'undo' ? 'undidSeveral' : 'redidSeveral', { count: done });
  // Without a reason the user went to the other vault or changed something. A name of that vault does not belong here.
  setStatus(why && stackNow() === stack ? say('stoppedAt', { done: words, label: entries[done].label, why }) : words);
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** The name of this window, for the server. Another load of the page has another one. */
const WINDOW = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

function connectEvents() {
  if (state.events) state.events.close();
  const evs = new EventSource(space.at(`/api/events?by=${WINDOW}`));
  evs.onmessage = (msg) => {
    let evt;
    try {
      evt = JSON.parse(msg.data);
    } catch {
      return;
    }
    if (evt?.type === 'save-now') return void saveNow(evt).catch(() => {});
    if (evt && ['notes_changed', 'external_change'].includes(evt.type) && evt.zone === state.zone)
      stage2Workspace?.changedElsewhere(evt);
    if (evt?.type === 'notes_changed') return;
    refreshStatus().catch(() => {});
    if (evt && (evt.type === 'save' || evt.type === 'delete') && evt.zone === state.zone && !state.activeStroke) {
      loadTopicData().catch(() => {});
    }
  };
  // After sleep, or a lost connection, the vault can have locked without a message.
  evs.onopen = evs.onerror = () => void refreshStatus().catch(() => {});
  state.events = evs;
}

unsent.lookFirst(refreshStatus);

/** There are no private notes yet, and there can be. */
const canSetUpPrivate = () => {
  const { isOff, unlocked, initialised, keyMissing } = state.privateStatus;
  return !(isOff || unlocked || initialised || keyMissing);
};

/** The words of the top bar that say how things are. They are written again when the language changes. */
function showBar() {
  quickButtons?.show();
  el.btnAuth.textContent = state.authenticated ? say('signOut') : say('signIn');
  const isPrivate = state.zone === 'private';
  el.zoneBadge.textContent = isPrivate ? say('privateTier') : say('researchTier');
  el.zoneBadge.classList.toggle('private', isPrivate);
  // Setting it up is in Settings (#3884).
  el.btnVaultLock.hidden = state.privateStatus.isOff === true || canSetUpPrivate();
  el.btnVaultLock.textContent = state.privateStatus.unlocked ? say('lockPrivate') : say('openPrivate');
  el.btnConfirms.hidden = state.pendingConfirms.length === 0;
  el.btnConfirms.textContent = say('confirms', { number: state.pendingConfirms.length });
}

async function refreshStatus() {
  const st = await api('/api/status').catch((err) => {
    // The window with the workspaces can still help, and it needs to know that somebody is signed in.
    if (err.code === 'needs_repair') void space.token('/api/host/spaces');
    throw err;
  });
  space.saw(st);
  state.authenticated = true;
  if (space.isPrivateOnly()) {
    // There is nothing else to choose here.
    state.zone = el.zoneSelect.value = 'private';
    el.zoneSelect.hidden = true;
  }
  unsent.privateIs(st.privateVault.unlocked);
  state.privateStatus = st.privateVault;
  privateNotes.tell(st.privateVault);
  state.setupStatus = st.setupStatus || null;
  showBar();
  showVersion(el.appVersionBadge, st.runtime);
  if (st.runtime?.mode === 'test') document.title = say('testTitle');
  const cf = await api('/api/host/confirms');
  state.pendingConfirms = cf.pending || [];
  showBar();
}

/** The zoom bar of the whiteboard. It is made once. */
let whiteboardNav = null;

/** The user's language and formats are asked for once they are signed in. */
function askLanguage() {
  if (!state.authenticated) return;
  void window.__TK_LANGUAGE__.connect({
    call: (body) => api('/api/host/language', { method: 'POST', body }),
    redraw: () => {
      showBar();
      updateHistoryButtons();
      whiteboardNav?.rename();
      renderAll();
      if (state.surface === 'stage2') stage2Workspace?.load();
    },
  });
}

// It is stored in English, and areaLabel() shows it in the user's language.
// eslint-disable-next-line thoughtknot/words-in-a-list
const GENERAL = 'General';

async function loadZone() {
  await refreshStatus();
  askLanguage();
  const setupDlg = document.getElementById('setup-repair-dialog');
  if (state.setupStatus?.needsSetup && setupDlg && window.__TK_SETUP_REPAIR__) {
    window.__TK_SETUP_REPAIR__.renderSetupRepairPanel(setupDlg, {
      doc: document,
      setupStatus: state.setupStatus,
      hostApiAvailable: true,
      onMigrate: () => api('/api/host/setup/migrate', { method: 'POST', body: {} }),
      onPointFolder: (vaultRoot) => api('/api/host/setup/point-folder', { method: 'POST', body: { vaultRoot } }),
      onStartFresh: () => api('/api/host/setup/start-fresh', { method: 'POST', body: { confirm: true } }),
      onRecheck: () => openHere(),
    });
    if (!setupDlg.open && typeof setupDlg.showModal === 'function') setupDlg.showModal();
    setStatus(say('needsSetup'));
    return;
  }
  if (setupDlg && setupDlg.open && typeof setupDlg.close === 'function') setupDlg.close();
  if (state.zone === 'private' && !state.privateStatus.unlocked) {
    state.topics = [];
    state.items = [];
    state.relations = [];
    state.boardels = [];
    renderAll();
    const actionLabel = state.privateStatus.initialised ? say('unlockPrivate') : say('setUp');
    const msg = state.privateStatus.isOff
      ? say('noPrivate')
      : state.privateStatus.initialised
        ? say('isLocked', { actionLabel })
        : state.privateStatus.keyMissing || say('notSetUp', { actionLabel });
    setStatus(msg);
    return;
  }
  const zone = state.zone;
  const tRes = await api(`/api/zones/${zone}/collections/topics`);
  if (zone !== state.zone) return;
  state.topics = tRes.records || [];
  if (state.topics.length === 0) {
    const starter = { id: 'workspace-main', name: GENERAL, rev: 1 };
    await putRecord('topics', starter);
    if (zone !== state.zone) return;
    state.topics = [starter];
  }
  if (!state.topics.some((t) => t.id === state.researchScope)) state.researchScope = ALL_AREAS;
  state.activeTopic = saveAreaFor(state.researchScope, state.topics);
  await loadTopicData();
  if (zone !== state.zone) return;
  const active = state.topics.find((t) => t.id === state.researchScope);
  const label = state.zone === 'private' ? say('private') : say('research');
  const topicLabel = active ? areaLabel(active) : allResearch();
  setStatus(say('showing', { label, topicLabel }));
}

async function loadTopicData() {
  if (!state.activeTopic) return;
  const zone = state.zone;
  const scope = state.researchScope;
  const q = isAllAreas(scope) ? '' : `?field=topic&value=${encodeURIComponent(scope)}`;
  const scoped = (res) => (res.records || []).filter((r) => inScope(r, scope));
  const opt = (col) => api(`/api/zones/${zone}/collections/${col}`).catch(() => ({ records: [] }));
  const [
    items,
    rels,
    boardels,
    pages,
    containers,
    sections,
    placements,
    livelists,
    layouts,
    goals,
    outcomes,
    risks,
    issues,
    schedule,
    spendOngoing,
    spendOneOff,
    contracts,
    questions,
    decisions,
    sources,
    feeds,
    files,
    comments,
  ] = await Promise.all([
    api(`/api/zones/${zone}/collections/items${q}`),
    api(`/api/zones/${zone}/collections/relations${q}`),
    api(`/api/zones/${zone}/collections/boardels${q}`),
    opt('pages'),
    opt('containers'),
    opt('sections'),
    opt('placements'),
    opt('livelists'),
    opt('layouts'),
    opt('goals'),
    opt('outcomes'),
    opt('risks'),
    opt('issues'),
    opt('schedule'),
    opt('spend_ongoing'),
    opt('spend_one_off'),
    opt('contracts'),
    opt('questions'),
    opt('decisions'),
    opt('sources'),
    opt('feeds'),
    opt('files'),
    opt('comments'),
  ]);
  // The user went to the other vault while this was on its way, and it must not be shown or saved there.
  if (zone !== state.zone) return;
  state.items = items.records || [];
  state.relations = rels.records || [];
  state.boardels = boardels.records || [];
  state.pages = pages.records || [];
  state.containers = containers.records || [];
  state.sections = sections.records || [];
  state.placements = placements.records || [];
  state.livelists = livelists.records || [];
  state.layouts = layouts.records || [];
  state.goals = goals.records || [];
  state.outcomes = outcomes.records || [];
  state.risks = risks.records || [];
  state.issues = issues.records || [];
  state.schedule = schedule.records || [];
  state.spend_ongoing = spendOngoing.records || [];
  state.spend_one_off = spendOneOff.records || [];
  state.contracts = contracts.records || [];
  state.questions = scoped(questions);
  state.decisions = decisions.records || [];
  state.sources = scoped(sources);
  state.feeds = feeds.records || [];
  state.files = files.records || [];
  state.comments = comments.records || [];
  renderAll();
  void keeping?.forms.load();
  void keeping?.look.load();
}

function itemRect(item, idx = 0) {
  const x = typeof item.x === 'number' ? item.x : 60 + (idx % 4) * 270;
  const y = typeof item.y === 'number' ? item.y : 60 + Math.floor(idx / 4) * 150;
  return { x, y, w: item.w || 220, h: item.h || 96 };
}

function currentRectsMap() {
  const rects = new Map();
  onCanvas(state.items).forEach((item, idx) => rects.set(item.id, itemRect(item, idx)));
  return rects;
}

function renderTopics() {
  el.topicList.textContent = '';
  for (const [value, label] of buildAreaOptions(state.topics)) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.classList.toggle('active', value === state.researchScope);
    btn.setAttribute('aria-pressed', String(value === state.researchScope));
    btn.onclick = () => void chooseArea(value);
    li.appendChild(btn);
    el.topicList.appendChild(li);
  }
}

const scopeLabel = () => buildAreaOptions(state.topics).find(([value]) => value === state.researchScope)?.[1] || '';

/** The canvas is one drawing surface, so it shows one area: General while All research is chosen. */
const onCanvas = (records) => records.filter((r) => inScope(r, state.activeTopic));

/** An area that is pressed in the sidebar shows what is in it, also from inside a note, and when it was chosen already. */
async function chooseArea(scope) {
  const isSame = scope === state.researchScope;
  await setResearchScope(scope);
  if (!isSame || state.surface !== 'stage2') return;
  stage2Workspace?.forgetWay();
  const notes = stage2Workspace?.inner();
  if (notes?.local.rootNodeId) notes.openNote(notes.local.rootNodeId);
}

/** One research area choice, made in the sidebar or in a container, for every research screen (#3336). */
async function setResearchScope(scope) {
  if (scope !== state.researchScope) {
    if (state.activePageId !== '__live__') state.activePageId = null;
    el.publisherWrap?.scrollTo?.({ top: 0 });
  }
  state.researchScope = scope;
  state.activeTopic = saveAreaFor(scope, state.topics);
  state.selectedId = null;
  await loadTopicData();
  if (state.surface === 'stage2') stage2Workspace?.load();
}

function buildArrowMarker(id, fill) {
  const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
  marker.setAttribute('id', id);
  marker.setAttribute('viewBox', '0 0 10 10');
  marker.setAttribute('refX', '9');
  marker.setAttribute('refY', '5');
  marker.setAttribute('markerWidth', '7');
  marker.setAttribute('markerHeight', '7');
  marker.setAttribute('orient', 'auto-start-reverse');
  const arrowPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  arrowPath.setAttribute('d', 'M 0 1 L 10 5 L 0 9 z');
  arrowPath.setAttribute('fill', fill);
  marker.appendChild(arrowPath);
  return marker;
}

function renderEdges(rects = currentRectsMap()) {
  el.edgeLayer.textContent = '';
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  defs.append(buildArrowMarker('arrow', '#38bdf8'), buildArrowMarker('arrow-sel', '#f59e0b'));
  el.edgeLayer.appendChild(defs);

  for (const rel of state.relations) {
    const fromRect = rects.get(rel.from);
    const toRect = rects.get(rel.to);
    if (!fromRect || !toRect) continue;
    const obstacles = [...rects.entries()].filter(([id]) => id !== rel.from && id !== rel.to).map(([, r]) => r);
    const routed = routeConnector({
      fromRect,
      toRect,
      obstacles,
      mode: rel.routing_mode || state.routeMode,
      waypoints: rel.waypoints || [],
    });

    const isSelected = state.selectedId === rel.id;

    // Wide invisible hit-target so clicking any connector is effortless.
    const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    hit.setAttribute('d', routed.svgPath);
    hit.setAttribute('fill', 'none');
    hit.setAttribute('stroke', 'transparent');
    hit.setAttribute('stroke-width', '18');
    hit.style.pointerEvents = 'stroke';
    hit.style.cursor = 'pointer';
    hit.addEventListener('click', (ev) => {
      ev.stopPropagation();
      state.selectedId = rel.id;
      renderAll();
      setStatus(say('selectedConnector', { name: rel.label || rel.id, from: rel.from, to: rel.to }));
    });
    el.edgeLayer.appendChild(hit);

    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', routed.svgPath);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', isSelected ? '#f59e0b' : '#38bdf8');
    p.setAttribute('stroke-width', isSelected ? '3.5' : '2.5');
    p.setAttribute('marker-end', isSelected ? 'url(#arrow-sel)' : 'url(#arrow)');
    el.edgeLayer.appendChild(p);

    if (rel.label) {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', String(routed.labelAt.x));
      t.setAttribute('y', String(routed.labelAt.y - 8));
      t.setAttribute('fill', isSelected ? '#fde68a' : '#e2e8f0');
      t.setAttribute('font-size', '12');
      t.setAttribute('text-anchor', 'middle');
      t.style.pointerEvents = 'auto';
      t.style.cursor = 'pointer';
      t.textContent = rel.label;
      t.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.selectedId = rel.id;
        renderAll();
      });
      el.edgeLayer.appendChild(t);
    }
  }
}

function renderInk() {
  el.inkLayer.textContent = '';
  for (const b of onCanvas(state.boardels)) {
    if (!Array.isArray(b.pts) || b.pts.length < 2) continue;
    const isSelected = state.selectedId === b.id;

    const hit = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    hit.setAttribute('points', b.pts.map((pt) => `${pt[0]},${pt[1]}`).join(' '));
    hit.setAttribute('fill', 'none');
    hit.setAttribute('stroke', 'transparent');
    hit.setAttribute('stroke-width', '14');
    if (state.tool !== 'ink') {
      hit.style.pointerEvents = 'stroke';
      hit.style.cursor = 'pointer';
      hit.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.selectedId = b.id;
        renderAll();
        setStatus(say('selectedInk', { id: b.id }));
      });
    }
    el.inkLayer.appendChild(hit);

    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    poly.setAttribute('points', b.pts.map((pt) => `${pt[0]},${pt[1]}`).join(' '));
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', isSelected ? '#fb923c' : b.color || '#facc15');
    poly.setAttribute('stroke-width', isSelected ? '4' : '2.5');
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');
    el.inkLayer.appendChild(poly);
  }
}

const newCards = createNewCards({
  doc: document,
  view: window,
  zoneOf: () => state.zone,
  find: (id) => state.items.find((one) => one.id === id),
  store: storeNew,
  async rename(now, name) {
    const next = { ...now, name, rev: (now.rev || 0) + 1 };
    await putRecord('items', next);
    Object.assign(now, next);
  },
  saving: () => keeping?.saving,
  tell: (what, words) => setStatus(sayCanvas(what, words)),
  draw: renderAll,
});
const renderCanvas = () => newCards.names.during(drawCanvas);

function drawCanvas() {
  el.nodeLayer.textContent = '';
  const rects = new Map();
  const cards = onCanvas(newCards.addTo(state.items));
  if (cards.length === 0 && onCanvas(state.boardels).length === 0 && state.authenticated)
    el.nodeLayer.append(emptyCanvas());
  cards.forEach((item, idx) => {
    const r = itemRect(item, idx);
    rects.set(item.id, r);
    const card = document.createElement('div');
    card.className = `card-node${state.selectedId === item.id ? ' selected' : ''}${
      state.connectFromId === item.id ? ' connect-source' : ''
    }`;
    card.style.left = `${r.x}px`;
    card.style.top = `${r.y}px`;
    card.dataset.id = item.id;

    const trust = item.trust_status || item.status || 'not checked';
    const statusSlug = trust.replace(/\s+/g, '-');
    const titleEl = document.createElement('div');
    titleEl.className = 'card-title';
    titleEl.textContent = item.name || item.title || item.id;
    const metaEl = document.createElement('div');
    metaEl.className = 'card-meta';
    const trustEl = document.createElement('span');
    trustEl.className = `trust-pill ${statusSlug}`;
    const expiryStr = trust === 'working' && item.expires_at ? region().day(String(item.expires_at).slice(0, 10)) : '';
    const trustLabel = trust === 'working' ? say('working') : trust;
    trustEl.textContent = expiryStr ? say('trustUntil', { trustLabel, expiryStr }) : trustLabel;
    const kindEl = document.createElement('span');
    kindEl.className = 'kind-pill';
    kindEl.textContent = item.kind || 'note';
    metaEl.append(trustEl, kindEl);
    card.append(titleEl, metaEl);

    el.nodeLayer.appendChild(card);
    newCards.names.place(item.id, titleEl);
    // One that is not stored yet can't be moved or linked. It can only get its name.
    if (item.isWaiting) return;
    card.addEventListener('pointerdown', (ev) => onNodePointerDown(ev, item, r, card));
    card.addEventListener('dblclick', () => {
      if (state.tool === 'select') void openRecord('items', item);
    });
  });

  renderEdges(rects);
  renderInk();
  updateHistoryButtons();
}

function onNodePointerDown(ev, item, rect, card) {
  if (state.tool === 'ink') return;
  ev.stopPropagation();

  if (state.tool === 'connect') {
    if (!state.connectFromId) {
      state.connectFromId = item.id;
      renderCanvas();
      setStatus(say('pickedFrom', { name: item.name || item.id }));
    } else if (state.connectFromId !== item.id) {
      const fromId = state.connectFromId;
      state.connectFromId = null;
      createConnector(fromId, item.id);
    } else {
      state.connectFromId = null;
      renderCanvas();
      setStatus(say('linkCancelled'));
    }
    return;
  }

  state.selectedId = item.id;
  renderInspector();
  updateHistoryButtons();
  document.querySelectorAll('.card-node').forEach((n) => n.classList.toggle('selected', n.dataset.id === item.id));

  const startX = ev.clientX;
  const startY = ev.clientY;
  const origX = rect.x;
  const origY = rect.y;
  let moved = false;
  let rafPending = false;

  const onMove = (mEv) => {
    const dx = mEv.clientX - startX;
    const dy = mEv.clientY - startY;
    if (Math.hypot(dx, dy) > 3) moved = true;
    item.x = Math.max(8, Math.round(origX + dx));
    item.y = Math.max(8, Math.round(origY + dy));
    card.style.left = `${item.x}px`;
    card.style.top = `${item.y}px`;
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        renderEdges();
      });
    }
  };

  const onUp = async () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    if (!moved) return;
    const before = { ...item, x: origX, y: origY };
    const finalX = item.x;
    const finalY = item.y;
    const next = { ...item, rev: (item.rev || 0) + 1 };
    const save = saverFor('items', next);
    try {
      await putRecord('items', next);
      item.rev = next.rev;
      pushHistory({
        label: say('move', { name: item.name || item.id }),
        undo: () => save(before),
        redo: () => save({ ...before, x: finalX, y: finalY }),
      });
      setStatus(say('moved', { name: item.name || item.id }));
    } catch (err) {
      setStatus(err.message);
    }
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

const sayCanvas = wordsFor('whiteboard', {
  newNote: 'New note',
  added: 'New note. Type its name.',
  named: 'Added "{name}".',
  failed: 'The note was not added. {why}',
  notNamed: 'The name "{name}" was not saved. Press Enter in it to try again, or empty it to let it go. {why}',
  empty: 'Nothing is on this whiteboard yet. Press + Note to begin.',
  elsewhere: 'Everything you have written is in Notes.',
  open: 'Open Notes',
});

/** What stands on an empty whiteboard. Notes that were made on another screen are not on it. */
function emptyCanvas() {
  const make = (tag, className, textContent) => Object.assign(document.createElement(tag), { className, textContent });
  const box = make('div', 'canvas-empty', '');
  const go = make('button', 'btn-secondary', sayCanvas('open'));
  Object.assign(go, { type: 'button', onclick: () => el.btnViewStage2?.click() });
  box.append(make('p', '', sayCanvas('empty')), make('p', 'muted', sayCanvas('elsewhere')), go);
  return box;
}

/** A free place, in sight where there is one, and otherwise further down. */
function freeSpot() {
  const { scrollLeft = 0, scrollTop = 0, clientWidth = 0, clientHeight = 0 } = el.canvasWrap;
  const taken = [...currentRectsMap().values()];
  const isFree = (x, y) =>
    !taken.some((r) => x < r.x + r.w + 16 && x + 236 > r.x && y < r.y + r.h + 16 && y + 112 > r.y);
  for (let y = 60; y < clientHeight + 1400; y += 40)
    for (let x = 60; x + 220 < Math.max(clientWidth, 300); x += 40)
      if (isFree(x + scrollLeft, y + scrollTop)) return [x + scrollLeft, y + scrollTop];
  return [60 + scrollLeft, 60 + scrollTop];
}

async function createNoteAt(x, y) {
  const id = makeId('note');
  const rec = {
    id,
    topic: state.activeTopic,
    kind: 'note',
    name: sayCanvas('newNote'),
    note: '',
    trust_status: 'not checked',
    status: 'not checked',
    x: Math.round(x),
    y: Math.round(y),
    rev: 1,
    properties: { display_keys: ['summary'] },
    spans: [],
  };
  state.selectedId = id;
  setTool('select');
  const isStored = newCards.begin(rec);
  renderAll();
  await isStored;
}

async function storeNew(rec) {
  const { id } = rec;
  // Undo belongs to the vault that the note was made in.
  const { undoStack } = state;
  const save = saverFor('items', rec);
  await putRecord('items', { ...rec });
  if (undoStack !== state.undoStack) return;
  if (!state.items.some((one) => one.id === id)) state.items.push(rec);
  // It gets its name after it was made, and the list of changes and Redo have to know that one.
  let latest = rec;
  const now = () => (latest = state.items.find((one) => one.id === id) ?? latest);
  pushHistory({
    get label() {
      return say('createNote', { name: now().name });
    },
    undo: async () => {
      now();
      await deleteRecord('items', id);
    },
    redo: () => save(latest),
  });
}

async function createConnector(fromId, toId) {
  const id = makeId('rel');
  const rec = {
    id,
    topic: state.activeTopic,
    from: fromId,
    to: toId,
    label: say('relatesTo'),
    why: '',
    trust_status: 'not checked',
    status: 'not checked',
    routing_mode: state.routeMode,
    rev: 1,
  };
  const save = saverFor('relations', rec);
  await putRecord('relations', rec);
  state.relations.push(rec);
  state.selectedId = id;
  pushHistory({
    label: say('connect', { fromId: nameOfItem(fromId), toId: nameOfItem(toId) }),
    undo: () => deleteRecord('relations', id),
    redo: () => save(rec),
  });
  setTool('select');
  renderAll();
  setStatus(say('connected', { fromId, toId }));
}

async function reverseConnector(rel) {
  const before = { ...rel };
  const after = { ...rel, from: rel.to, to: rel.from, rev: (rel.rev || 0) + 1 };
  const save = saverFor('relations', after);
  await putRecord('relations', after);
  pushHistory({
    label: say('reverseLink', { name: rel.label || rel.id }),
    undo: () => save(before),
    redo: () => save(after),
  });
  await loadTopicData();
  setStatus(say('reversed', { from: after.from, to: after.to }));
}

/** Says what was deleted, with Undo, as the note screen does. Only while that delete is still the last change. */
function tellDeleted(message) {
  setStatus(message);
  const entry = state.undoStack.at(-1);
  const onUndo = () => (state.undoStack.at(-1) === entry ? runUndo() : null);
  showUndoToast({ doc: document, hostEl: el.btnUndo.closest('.stage'), message, onUndo, durationMs: 10_000 });
}

async function deleteSelected() {
  if (!state.selectedId) return;
  const item = state.items.find((i) => i.id === state.selectedId);
  const rel = state.relations.find((r) => r.id === state.selectedId);
  const ink = state.boardels.find((b) => b.id === state.selectedId);

  if (rel) {
    const snap = { ...rel };
    const save = saverFor('relations', snap);
    await deleteRecord('relations', rel.id);
    state.selectedId = null;
    pushHistory({
      label: say('deleteLink', { name: snap.label || snap.id }),
      undo: () => save(snap),
      redo: () => deleteRecord('relations', snap.id),
    });
    await loadTopicData();
    tellDeleted(say('deletedLink', { name: snap.label || snap.id }));
    return;
  }

  if (item) {
    const snap = { ...item };
    const attachedRels = state.relations.filter((r) => r.from === item.id || r.to === item.id).map((r) => ({ ...r }));
    const { zone } = state;
    const save = saverFor('items', snap);
    await deleteRecord('items', item.id);
    for (const r of attachedRels) await deleteRecord('relations', r.id, zone);
    state.selectedId = null;
    pushHistory({
      label: say('deleteNote', { name: snap.name || snap.id }),
      undo: async () => {
        await save(snap);
        for (const r of attachedRels) await saverFor('relations', r, zone)(r);
      },
      redo: async () => {
        await deleteRecord('items', snap.id, zone);
        for (const r of attachedRels) await deleteRecord('relations', r.id, zone);
      },
    });
    await loadTopicData();
    tellDeleted(
      say(attachedRels.length ? 'deletedWithLinks' : 'deletedNote', {
        name: snap.name || snap.id,
        count: attachedRels.length,
      }),
    );
    return;
  }

  if (ink) {
    const snap = { ...ink };
    const save = saverFor('boardels', snap);
    await deleteRecord('boardels', ink.id);
    state.selectedId = null;
    pushHistory({
      label: say('deleteInk'),
      undo: () => save(snap),
      redo: () => deleteRecord('boardels', snap.id),
    });
    await loadTopicData();
    tellDeleted(say('deletedInk', { id: snap.id }));
  }
}

function buildSelectField(labelText, id, options) {
  const label = document.createElement('label');
  label.textContent = `${labelText} `;
  const select = document.createElement('select');
  select.id = id;
  for (const [value, text] of options) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = text;
    select.appendChild(opt);
  }
  label.appendChild(select);
  return label;
}

function buildInputField(labelText, id, tag = 'input', rows = 0) {
  const label = document.createElement('label');
  label.textContent = `${labelText} `;
  const ctrl = document.createElement(tag);
  ctrl.id = id;
  if (tag === 'textarea' && rows) ctrl.rows = rows;
  label.appendChild(ctrl);
  return label;
}

function buildDetailsBox(summaryText, preId, content) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = summaryText;
  const pre = document.createElement('pre');
  pre.className = 'code-box';
  pre.id = preId;
  pre.textContent = content;
  details.append(summary, pre);
  return details;
}

function buildMarkdownPreviewDetails(textarea, initialText) {
  const details = document.createElement('details');
  details.className = 'tk-md-preview-details';
  details.open = Boolean(String(initialText || '').trim());
  const summary = document.createElement('summary');
  summary.textContent = say('preview');
  const preview = document.createElement('div');
  preview.className = 'tk-md-preview';
  preview.id = 'ins-body-preview';
  const sync = () => {
    preview.textContent = '';
    const text = String(textarea.value || '');
    if (!text.trim()) {
      const empty = document.createElement('span');
      empty.className = 'muted';
      empty.textContent = say('nothingYet');
      preview.appendChild(empty);
      return;
    }
    if (window.__TK_MARKDOWN__ && typeof window.__TK_MARKDOWN__.renderMarkdown === 'function') {
      preview.appendChild(window.__TK_MARKDOWN__.renderMarkdown(text, { compact: true }));
    } else {
      const p = document.createElement('p');
      p.style.whiteSpace = 'pre-wrap';
      p.textContent = text;
      preview.appendChild(p);
    }
  };
  sync();
  textarea.addEventListener('input', sync);
  details.append(summary, preview);
  return { details, sync };
}

const SURFACE_BUTTONS = {
  canvas: 'btnViewCanvas',
  publisher: 'btnViewPublisher',
  stage2: 'btnViewStage2',
  research: 'btnViewResearch',
  review: 'btnViewReview',
};

/** Goes to a screen, at the place where it was left. */
function returnTo(surface, places) {
  state.surface = surface;
  syncPublisherView();
  renderInspector();
  const goThere = () => places.forEach(([one, top, left]) => one.scrollTo?.({ top, left }));
  goThere();
  // The list shows what was changed in the note.
  void loadTopicData().then(() => (state.surface === surface ? goThere() : null));
}

/** Opens a note in the note screen, front and centre. Going back returns to the same place on this one (#3675). */
function openInNotes(id, at = null) {
  const { surface } = state;
  const from = String(el[SURFACE_BUTTONS[surface]]?.textContent ?? '').replace(/^[^\p{L}]+|\s*\(\d+\)$/gu, '');
  const places = [el.canvasWrap, el.publisherWrap, el.researchWrap, el.reviewWrap, document.scrollingElement]
    .filter(Boolean)
    .map((one) => [one, one.scrollTop, one.scrollLeft]);
  closeRecordPage();
  if (surface === 'stage2') return void stage2Workspace?.focusContainer(id, at);
  state.surface = 'stage2';
  syncPublisherView({ skipStage2Load: true });
  const back = { title: from || recordWords('lastScreen'), run: () => returnTo(surface, places) };
  void stage2Workspace?.focusContainer(id, at, back);
}

/** The lists that hold notes. */
const NOTE_KINDS = ['items', 'topics', 'containers', 'pages', 'sections'];

let opening = 0;
/** What the screens call when a record is pressed. */
async function openRecord(collection, rec) {
  if (!rec?.id) return;
  const nth = (opening += 1);
  const { zone, surface } = state;
  const isInNotes = stage2Workspace && (await isNote(collection, rec, (at) => api(`/api/core/${zone}${at}`)));
  // Another one was pressed, or another screen or vault was chosen meanwhile.
  if (nth !== opening || zone !== state.zone || surface !== state.surface) return;
  if (isInNotes) return openInNotes(rec.id);
  showFields(collection, rec);
}

/** The fields of a record as a page over the screen that it was opened from. */
function showFields(collection, rec) {
  opening += 1;
  const isPicked = ['items', 'relations', 'boardels'].includes(collection);
  state.selectedId = isPicked ? rec.id : null;
  state.selectedReviewRecord = isPicked ? null : { collection, rec };
  state.pageOpener = document.activeElement;
  state.isRecordPage = true;
  if (el.recordSaid) el.recordSaid.textContent = '';
  renderInspector();
  el.btnRecordBack?.focus();
}

/** What lies under the page of a record. */
const underPage = () => [...document.querySelectorAll('.host-bar, .sidebar, .stage, #panic-banner')];

function closeRecordPage() {
  if (!state.isRecordPage) return;
  Object.assign(state, { isRecordPage: false, selectedReviewRecord: null });
  if (state.surface === 'stage2') void stage2Workspace?.load();
  else renderInspector();
  syncRecordPage();
  if (state.pageOpener?.isConnected) state.pageOpener.focus?.();
  state.pageOpener = null;
}

/** A line or a drawing has its panel beside it. A note never has. */
function syncRecordPage(isBeside = false) {
  const isPage = Boolean(state.isRecordPage);
  showAsPage(document, underPage(), isPage);
  document.body.classList.toggle('is-beside', !isPage && isBeside && state.surface === 'canvas');
  if (el.btnRecordBack) el.btnRecordBack.hidden = !isPage;
}

function renderInspector() {
  const picked = state.items.find((i) => i.id === state.selectedId);
  // On the whiteboard a note that is picked can be moved, joined and deleted. Its fields show once they are asked for.
  const item = state.isRecordPage ? picked : null;
  const rel = state.relations.find((r) => r.id === state.selectedId);
  const ink = state.boardels.find((b) => b.id === state.selectedId);
  // What was open is gone, such as after a delete, or when the private notes are locked.
  if (state.isRecordPage && !item && !rel && !ink && !state.selectedReviewRecord) return closeRecordPage();
  syncRecordPage(Boolean(rel || ink));

  if (ink) {
    el.inspectorTitle.textContent = say('inkStroke', { id: ink.id });
    el.inspectorBody.textContent = '';
    const msg = document.createElement('p');
    msg.className = 'muted';
    msg.textContent = say('inkPoints', { count: ink.pts?.length || 0 });
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;margin-top:8px;';
    const delBtn = document.createElement('button');
    delBtn.id = 'ins-delete';
    delBtn.type = 'button';
    delBtn.className = 'btn-danger';
    delBtn.textContent = say('deleteThisInk');
    delBtn.onclick = () => deleteSelected();
    actions.appendChild(delBtn);
    el.inspectorBody.append(msg, actions);
    return;
  }

  if (!item && !rel && state.selectedReviewRecord) {
    const { collection, rec } = state.selectedReviewRecord;
    el.inspectorTitle.textContent = String(rec.title || rec.name || rec.question || rec.id || say('record'));
    el.inspectorBody.textContent = '';
    const titleP = document.createElement('p');
    const strong = document.createElement('strong');
    strong.textContent = rec.title || rec.name || rec.question || rec.id || say('record');
    titleP.appendChild(strong);
    const metaP = document.createElement('p');
    metaP.className = 'muted';
    metaP.textContent = say('trustIn', {
      trust: choiceName(rec.trust_status || rec.status || 'not checked'),
      collection,
    });
    const bodyP = document.createElement('p');
    bodyP.textContent = rec.summary || rec.note || rec.body || rec.why || say('noText');
    el.inspectorBody.append(titleP, metaP, bodyP);
    return;
  }

  if (!item && !rel) {
    el.inspectorTitle.textContent = say('details');
    el.inspectorBody.textContent = '';
    const emptyMsg = document.createElement('p');
    emptyMsg.className = 'muted';
    emptyMsg.textContent = say('pickOne');
    el.inspectorBody.appendChild(emptyMsg);
    return;
  }

  const rec = item || rel;
  const col = item ? 'items' : 'relations';
  el.inspectorTitle.textContent = item
    ? say('noteNamed', { name: rec.name || rec.id })
    : say('linkNamed', { name: rec.label || rec.id });
  const goals = (rec.classification?.goal_ids || []).join(', ');
  const displayKeys = (rec.properties?.display_keys || []).join(', ');
  const spansCount = Array.isArray(rec.spans) ? rec.spans.length : 0;

  const fromName = rel ? state.items.find((i) => i.id === rel.from)?.name || rel.from : '';
  const toName = rel ? state.items.find((i) => i.id === rel.to)?.name || rel.to : '';

  el.inspectorBody.textContent = '';
  if (window.__TK_NOTE_CONTEXT__ && typeof window.__TK_NOTE_CONTEXT__.renderNoteContextCard === 'function') {
    const ctxCard = window.__TK_NOTE_CONTEXT__.renderNoteContextCard({
      collection: col,
      rec,
      state,
      onNavigate: (targetStore, targetRec) => void openRecord(targetStore, targetRec),
    });
    if (ctxCard) el.inspectorBody.appendChild(ctxCard);
  }
  if (rel) {
    const dirP = document.createElement('p');
    dirP.className = 'muted';
    const strong = document.createElement('strong');
    strong.textContent = say('direction');
    const dirSpan = document.createElement('span');
    dirSpan.id = 'ins-dir';
    dirSpan.textContent = `${fromName} → ${toName}`;
    dirP.append(strong, document.createTextNode(' '), dirSpan);
    el.inspectorBody.appendChild(dirP);
  }
  const bodyField = buildInputField(item ? say('note') : say('why'), 'ins-body', 'textarea', 4);
  const bodyTextarea = bodyField.querySelector('textarea');
  const bodyPreview = buildMarkdownPreviewDetails(bodyTextarea, item ? rec.note || '' : rec.why || '');
  el.inspectorBody.append(
    buildInputField(say('titleLabel'), 'ins-name'),
    bodyField,
    bodyPreview.details,
    buildSelectField(say('trustStatus'), 'ins-trust', [
      ['not checked', 'not checked'],
      ['my link', 'my link'],
      ['working', say('working')],
      ['official', say('official')],
    ]),
    (() => {
      const wrap = document.createElement('label');
      wrap.textContent = say('expiryHow');
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:6px;align-items:center;';
      const inp = document.createElement('input');
      inp.id = 'ins-expires';
      inp.type = 'date';
      inp.style.flex = '1';
      const btn = document.createElement('button');
      btn.id = 'ins-expires-30d';
      btn.type = 'button';
      btn.textContent = '+30d';
      btn.onclick = () => {
        inp.value = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      };
      row.append(inp, btn);
      wrap.appendChild(row);
      return wrap;
    })(),
  );
  if (rel) {
    el.inspectorBody.appendChild(
      buildSelectField(say('routing'), 'ins-route', [
        ['auto_orthogonal', 'auto_orthogonal'],
        ['auto_curved', 'auto_curved'],
        ['manual', 'manual'],
      ]),
    );
  }
  el.inspectorBody.append(
    buildInputField(say('goalIdsHow'), 'ins-goals'),
    buildInputField(say('displayKeysHow'), 'ins-dkeys'),
  );

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;';
  const saveBtn = document.createElement('button');
  saveBtn.id = 'ins-save';
  saveBtn.type = 'button';
  saveBtn.className = 'btn-primary';
  saveBtn.textContent = say('save');
  actions.appendChild(saveBtn);
  if (rel) {
    const revBtn = document.createElement('button');
    revBtn.id = 'ins-reverse';
    revBtn.type = 'button';
    revBtn.textContent = say('reverseDirection');
    actions.appendChild(revBtn);
    const promBtn = document.createElement('button');
    promBtn.id = 'ins-promote';
    promBtn.type = 'button';
    promBtn.textContent = say('promote');
    actions.appendChild(promBtn);
  }
  const delBtn = document.createElement('button');
  delBtn.id = 'ins-delete';
  delBtn.type = 'button';
  delBtn.className = 'btn-danger';
  delBtn.textContent = say('delete');
  actions.appendChild(delBtn);
  el.inspectorBody.append(
    actions,
    buildDetailsBox(say('spans', { spansCount }), 'ins-spans', JSON.stringify(rec.spans || [], null, 2)),
    buildDetailsBox(say('controlLayer'), 'ins-control', JSON.stringify(rec.control || {}, null, 2)),
  );
  if (item) {
    const allPlcs = [...state.placements, ...(stage2Workspace?.getPlacements?.() || [])];
    const candidates = listPlaceableElements({
      containerId: item.id,
      items: state.items,
      placements: allPlcs,
      activeTopic: hasNoArea(item) ? '' : item.topic,
    });
    const placeChild = async (parentId, childId) => {
      const orderIdx = nextChildOrderIndex(allPlcs, parentId);
      return putRecord('placements', {
        id: makeId('plc'),
        topic: item.topic || state.activeTopic,
        parent_id: parentId,
        child_id: childId,
        order_idx: orderIdx,
        rev: 1,
      });
    };
    el.inspectorBody.appendChild(
      renderNoteContainerActions({
        doc: document,
        rec: item,
        collection: 'items',
        candidateElements: candidates,
        placements: allPlcs,
        onPromoteNote: async (target, layoutMode, childId) => {
          try {
            const promoted = buildPromotedNoteRecord(target, layoutMode);
            await putRecord('items', promoted);
            if (childId && childId !== target.id) {
              await placeChild(target.id, childId);
            }
            await loadTopicData();
            if (state.surface === 'stage2') stage2Workspace?.load();
            setStatus(
              say(childId ? 'convertedAndAdded' : 'converted', {
                name: target.name || target.id,
                layout: formatContainerLayoutLabel(layoutMode),
              }),
            );
          } catch (err) {
            setStatus(say('convertFailed', { reason: err.message }));
          }
        },
        onAddElement: async (target, childId) => {
          try {
            await placeChild(target.id, childId);
            await loadTopicData();
            if (state.surface === 'stage2') stage2Workspace?.load();
            setStatus(say('addedTo', { name: target.name || target.id }));
          } catch (err) {
            setStatus(say('addFailed', { reason: err.message }));
          }
        },
        onOpenContainer: (target) => openInNotes(target.id),
      }),
    );
  }

  document.getElementById('ins-name').value = item ? rec.name || '' : rec.label || '';
  document.getElementById('ins-body').value = item ? rec.note || '' : rec.why || '';
  bodyPreview.sync();
  document.getElementById('ins-trust').value = rec.trust_status || rec.status || 'not checked';
  document.getElementById('ins-expires').value = typeof rec.expires_at === 'string' ? rec.expires_at.slice(0, 10) : '';
  if (rel) document.getElementById('ins-route').value = rec.routing_mode || 'auto_orthogonal';
  document.getElementById('ins-goals').value = goals;
  document.getElementById('ins-dkeys').value = displayKeys;

  document.getElementById('ins-delete').onclick = () => deleteSelected();
  if (rel) {
    document.getElementById('ins-reverse').onclick = () => reverseConnector(rel);
  }

  document.getElementById('ins-expires-30d').addEventListener('click', () => form?.typed());
  const boxes = [
    ['name', say('titleLabel'), 'ins-name'],
    ['body', item ? say('note') : say('why'), 'ins-body'],
    ['trust', say('trustStatus'), 'ins-trust'],
    ['expires', say('expiry'), 'ins-expires'],
    ...(rel ? [['route', say('routing'), 'ins-route']] : []),
    ['goals', say('goalIds'), 'ins-goals'],
    ['dkeys', say('displayKeys'), 'ins-dkeys'],
  ].map(([key, label, id]) => ({ key, label, control: document.getElementById(id) }));
  const valuesOf = (one) => ({
    name: (item ? one.name : one.label) || '',
    body: (item ? one.note : one.why) || '',
    trust: one.trust_status || one.status || 'not checked',
    expires: typeof one.expires_at === 'string' ? one.expires_at.slice(0, 10) : '',
    route: one.routing_mode || 'auto_orthogonal',
    goals: (one.classification?.goal_ids || []).join(', '),
    dkeys: (one.properties?.display_keys || []).join(', '),
  });
  // The boxes of this record, also when another one is on the screen by the time that it is saved.
  const typed = (key) => boxes.find((one) => one.key === key).control.value;
  const { zone } = state;
  let stored = rec;
  /** What is stored now, so that a change made somewhere else is not saved over without a word. */
  const readLatest = async () => {
    const got = await api(`/api/zones/${zone}/collections/${col}/${encodeURIComponent(rec.id)}`);
    stored = got.record;
    return valuesOf(stored);
  };
  const saveRecord = async () => {
    const rec = stored;
    const before = { ...rec };
    const nextTrust = typed('trust');
    const rawExpires = typed('expires').trim();
    const nextExpires = rawExpires
      ? typeof rec.expires_at === 'string' && rec.expires_at.startsWith(rawExpires)
        ? rec.expires_at
        : `${rawExpires}T00:00:00.000Z`
      : null;
    const next = {
      ...rec,
      rev: (rec.rev || 0) + 1,
      trust_status: nextTrust,
      status: nextTrust,
      expires_at: nextExpires,
      properties: {
        ...(rec.properties || {}),
        display_keys: typed('dkeys')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      },
    };
    const nextGoals = typed('goals')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    next['classification'] = {
      ...(rec.classification || { topics: [state.activeTopic], status: 'active' }),
      goal_ids: nextGoals,
    };
    if (item) {
      next.name = typed('name');
      next.note = typed('body');
    } else {
      next.label = typed('name');
      next.why = typed('body');
      next.routing_mode = typed('route');
    }
    const res = await putRecord(col, next);
    if (res.status === 'confirm_required') {
      setStatus(say('held'));
      await refreshStatus();
      openConfirmDialog();
      return;
    }
    const save = saverFor(col, next, zone);
    pushHistory({
      label: say('edit', { name: rec.name || rec.label || rec.id }),
      line: lineBetween(before, next),
      undo: () => save(before),
      redo: () => save(next),
    });
    await loadTopicData();
    setStatus(say('saved', { col, id: rec.id }));
  };
  const form = keeping?.forms.open({
    name: `record/${col}/${rec.id}`,
    title: (item ? rec.name : rec.label) || rec.id,
    host: el.inspectorBody,
    fields: boxes,
    latest: readLatest,
    save: saveRecord,
    isShown: () => (state.isRecordPage || (rel && state.surface === 'canvas')) && state.selectedId === rec.id,
  });
  document.getElementById('ins-save').onclick = async () => {
    try {
      await (form ? form.save() : saveRecord());
    } catch (err) {
      setStatus(err.message);
    }
  };

  const promoteBtn = document.getElementById('ins-promote');
  if (promoteBtn) {
    promoteBtn.onclick = async () => {
      const noteId = makeId('note');
      const promoted = {
        id: noteId,
        topic: state.activeTopic,
        kind: 'note',
        name: say('noteOfLink', { name: rel.label || rel.id }),
        note: rel.why || '',
        trust_status: 'not checked',
        status: 'not checked',
        x: 240,
        y: 220,
        rev: 1,
        properties: { promoted_from_relation: rel.id, display_keys: ['promoted_from_relation'] },
      };
      await putRecord('items', promoted);
      const updatedRel = {
        ...rel,
        rev: (rel.rev || 0) + 1,
        promoted_note_file: `items/${noteId}.json`,
      };
      await putRecord('relations', updatedRel);
      await loadTopicData();
      setStatus(say('promoted', { id: rel.id, noteId }));
    };
  }
}

function renderAll() {
  renderTopics();
  renderCanvas();
  renderInspector();
  updateReviewBadge();
  if (state.surface === 'research') renderResearchLens();
  if (state.surface === 'review') renderReviewView();
  if (state.surface === 'publisher') drawPublisherPage();
  quickButtons?.show();
}

function setTool(name) {
  state.tool = name;
  state.connectFromId = null;
  document
    .querySelectorAll('.canvas-toolbar .tool[id^="tool-"]')
    .forEach((b) => b.classList.toggle('active', b.id === `tool-${name}`));
  const inkBtn = document.getElementById('tool-ink');
  if (inkBtn) inkBtn.setAttribute('aria-pressed', name === 'ink' ? 'true' : 'false');
  quickButtons?.show();
  el.inkLayer.classList.toggle('drawing', name === 'ink');
  renderCanvas();
  if (name === 'ink') setStatus(say('drawMode'));
  else if (name === 'connect') setStatus(say('connectMode'));
}

// Freehand ink capture on top-most inkLayer -> saved as boardels.pts with Undo.
el.inkLayer.addEventListener('pointerdown', (ev) => {
  if (state.tool !== 'ink') return;
  ev.preventDefault();
  ev.stopPropagation();
  const r = el.inkLayer.getBoundingClientRect();
  state.activeStroke = [[Math.round(ev.clientX - r.left), Math.round(ev.clientY - r.top)]];
  el.inkLayer.setPointerCapture(ev.pointerId);
});

el.inkLayer.addEventListener('pointermove', (ev) => {
  if (!state.activeStroke) return;
  ev.preventDefault();
  const r = el.inkLayer.getBoundingClientRect();
  state.activeStroke.push([Math.round(ev.clientX - r.left), Math.round(ev.clientY - r.top)]);
  renderInk();
  const live = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  live.setAttribute('points', state.activeStroke.map((pt) => `${pt[0]},${pt[1]}`).join(' '));
  live.setAttribute('fill', 'none');
  live.setAttribute('stroke', '#facc15');
  live.setAttribute('stroke-width', '2.5');
  live.setAttribute('stroke-linecap', 'round');
  live.setAttribute('stroke-linejoin', 'round');
  el.inkLayer.appendChild(live);
});

el.inkLayer.addEventListener('pointerup', (ev) => {
  if (state.activeStroke?.length >= 2) ev.stopPropagation();
  void saveStroke();
});

async function saveStroke() {
  if (!state.activeStroke || state.activeStroke.length < 2) {
    state.activeStroke = null;
    return;
  }
  const id = makeId('ink');
  const rec = { id, topic: state.activeTopic, kind: 'ink', pts: state.activeStroke, rev: 1 };
  state.activeStroke = null;
  const save = saverFor('boardels', rec);
  await putRecord('boardels', rec);
  state.boardels.push(rec);
  pushHistory({
    label: say('drawInk', { count: rec.pts.length }),
    undo: () => deleteRecord('boardels', id),
    redo: () => save(rec),
  });
  renderInk();
  setStatus(say('savedInk', { id, count: rec.pts.length }));
}

// A press on a note that ends beside it is not a press on the empty whiteboard.
let pressedOn = el.canvasWrap;
el.canvasWrap.addEventListener('pointerdown', (ev) => (pressedOn = ev.target), true);
el.canvasWrap.addEventListener('click', (ev) => {
  if (state.tool === 'select' && ev.target === el.canvasWrap && pressedOn === el.canvasWrap) {
    state.selectedId = null;
    renderAll();
  }
});

// Keyboard shortcuts: Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z (Redo), Delete/Backspace (delete selected).
bindCanvasKeys(window, {
  // The page of a record covers the canvas, and what is selected under it must not be deleted.
  isShown: () => !el.canvasWrap.hidden && !state.isRecordPage,
  tool: () => state.tool,
  hasSelection: () => Boolean(state.selectedId),
  undo: runUndo,
  redo: runRedo,
  select: () => {
    setTool('select');
    setStatus(say('selectMode'));
  },
  deleteSelected,
});

document.getElementById('tool-select').onclick = () => setTool('select');
document.getElementById('tool-note').onclick = () => {
  if (state.surface !== 'canvas') el.btnViewCanvas?.click();
  void createNoteAt(...freeSpot());
};
document.getElementById('tool-connect').onclick = () => setTool('connect');
document.getElementById('tool-ink').onclick = () => setTool('ink');
el.btnUndo.onclick = () => runUndo();
el.btnRedo.onclick = () => runRedo();
el.btnDeleteSelected.onclick = () => deleteSelected();
if (el.btnOpenNote) {
  el.btnOpenNote.onclick = () => {
    const item = state.items.find((one) => one.id === state.selectedId);
    if (item) void openRecord('items', item);
  };
}
if (el.btnRecordBack) el.btnRecordBack.onclick = closeRecordPage;
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || !state.isRecordPage || document.querySelector('dialog[open]')) return;
  ev.preventDefault();
  closeRecordPage();
});

el.routeMode.onchange = () => {
  state.routeMode = el.routeMode.value;
  renderEdges();
};

document.getElementById('btn-rebuild').onclick = async () => {
  const res = await api(`/api/zones/${state.zone}/rebuild-index`, { method: 'POST' });
  setStatus(say('rebuilt', { zone: res.zone, count: res.indexed, storage: res.storage }));
};

document.getElementById('btn-ocr-ink').onclick = async () => {
  const drawn = onCanvas(state.boardels);
  const selectedStroke = drawn.find((b) => b.id === state.selectedId && Array.isArray(b.pts) && b.pts.length >= 2);
  const strokes = selectedStroke ? [selectedStroke] : drawn.filter((b) => Array.isArray(b.pts) && b.pts.length >= 2);
  if (strokes.length === 0) {
    setStatus(say('drawFirst'));
    return;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    for (const [x, y] of s.pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const pad = 24;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(320, Math.min(2048, Math.ceil(maxX - minX + pad * 2)));
  canvas.height = Math.max(240, Math.min(2048, Math.ceil(maxY - minY + pad * 2)));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 3;
  for (const b of strokes) {
    ctx.beginPath();
    b.pts.forEach(([x, y], i) => {
      const cx = x - minX + pad;
      const cy = y - minY + pad;
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  }

  setStatus(say('reading'));
  const { zone, activeTopic: topic } = state;
  try {
    const out = await api('/api/ai/ocr', {
      method: 'POST',
      body: { zone, imageDataUrl: canvas.toDataURL('image/png') },
    });
    // The words belong to the vault that the drawing is in, and that one isn't open any more.
    if (zone !== state.zone) return;
    const id = makeId('ocr');
    const spans = (out.regions || [])
      .filter((r) => r && r.box && r.box.w > 0 && r.box.h > 0)
      .map((r, i) => ({
        span_id: `ocr-region-${i + 1}`,
        type: 'region_box',
        source_file: `boardels/${strokes[0].id}.json`,
        box: { x: r.box.x, y: r.box.y, w: r.box.w, h: r.box.h, unit: r.box.unit || 'norm' },
        label: r.label || say('region', { number: i + 1 }),
        ocr_text: r.text || '',
      }));
    await putRecord('items', {
      id,
      topic,
      kind: 'note',
      name: say('ocrDraft'),
      note: out.ocrText || say('ocrNothing'),
      trust_status: 'not checked',
      status: 'not checked',
      x: Math.max(40, Math.round(minX)),
      y: Math.max(40, Math.round(maxY + 20)),
      rev: 1,
      properties: { ocr_model: out.model, stroke_ids: strokes.map((s) => s.id), display_keys: ['ocr_model'] },
      spans,
    });
    await loadTopicData();
    setStatus(say('ocrDone', { id, count: spans.length }));
  } catch (err) {
    setStatus(say('ocrFailed', { reason: err.message }));
  }
};

let zoneLoaded = null;
/** Shows the notes of the vault that is chosen by now, in place of those of the other one. */
function showZone(nextZone, { isStill = false } = {}) {
  const prevZone = state.zone;
  if (prevZone !== nextZone && (prevZone !== 'private' || state.privateStatus.unlocked)) {
    saveZoneSnapshot(prevZone);
  }
  state.zone = nextZone;
  // Nothing of the one can be drawn, sent or saved as part of the other while the new notes load.
  if (prevZone !== nextZone) {
    for (const list of LOADED) state[list] = [];
    Object.assign(state, { derived: null, selectedReviewRecord: null, connectFromId: null, activeStroke: null });
    stage2Workspace?.enterVault();
  }
  if (nextZone === 'private' && !state.privateStatus.unlocked) {
    state.activeTopic = null;
    state.selectedId = null;
    state.undoStack = [];
    state.redoStack = [];
  } else if (!isStill) {
    restoreZoneSnapshot(nextZone);
  }
  updateHistoryButtons();
  renderAll();
  const isLoaded = loadZone();
  // Whether the notes came, for whoever has to know.
  zoneLoaded = isLoaded.then(
    () => true,
    () => false,
  );
  void window.__TK_REMINDERS__?.refresh();
  if (prevZone === nextZone) return;
  closeRecordPage();
  closePalette();
  // This is not drawn again by itself.
  el.publisherWrap?.replaceChildren();
  void Promise.allSettled([isLoaded, stage2Workspace?.load()]).then(() => {
    syncPublisherView({ skipStage2Load: true });
    // Notes put their own details in the panel, also when they are not on the screen.
    if (state.surface !== 'stage2') renderInspector();
    void newCards.sendAgain();
  });
}

let isChangingZone = null;

/** Everything goes from the screen at once. What was begun is saved in its own vault before the other one opens. */
async function changeZone() {
  if (state.zone === el.zoneSelect.value) return showZone(state.zone);
  document.body.classList.add('is-changing-vault');
  try {
    await stage2Workspace?.leaveVault();
    await changes.allSent();
  } finally {
    // Another one can have been chosen since, also the one that is still open.
    showZone(el.zoneSelect.value, { isStill: el.zoneSelect.value === state.zone });
    document.body.classList.remove('is-changing-vault');
  }
}

el.zoneSelect.onchange = () => (isChangingZone ??= changeZone().finally(() => (isChangingZone = null)));

function promptTextDialog(opts) {
  if (typeof window.__TK_PROMPT__ === 'function') return window.__TK_PROMPT__(opts);
  const cfg = typeof opts === 'string' ? { title: opts } : opts || {};
  const titleText = String(cfg.title || say('enterValue'));
  const prevActive = document.activeElement;
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'host-dialog tk-prompt-dialog';
    const titleId = `tk-prompt-title-${Date.now()}`;
    dlg.setAttribute('aria-labelledby', titleId);

    const heading = document.createElement('h1');
    heading.id = titleId;
    heading.className = 'tk-dialog-title';
    heading.textContent = titleText;
    dlg.appendChild(heading);
    if (cfg.isNew) dlg.appendChild(spaceTag(document));

    const form = document.createElement('form');
    form.method = 'dialog';
    form.noValidate = true;

    const input = document.createElement('input');
    input.type = 'text';
    input.value = cfg.defaultValue !== undefined && cfg.defaultValue !== null ? String(cfg.defaultValue) : '';
    if (cfg.placeholder) input.placeholder = String(cfg.placeholder);
    input.setAttribute('aria-label', cfg.ariaLabel || titleText);
    input.autofocus = true;
    form.appendChild(input);

    const errEl = document.createElement('p');
    errEl.id = `${titleId}-err`;
    errEl.className = 'form-error';
    errEl.setAttribute('role', 'alert');
    errEl.hidden = true;
    form.appendChild(errEl);

    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-secondary';
    cancelBtn.textContent = cfg.cancelLabel || say('cancel');
    const okBtn = document.createElement('button');
    okBtn.type = 'submit';
    okBtn.className = 'btn-primary';
    okBtn.textContent = cfg.confirmLabel || 'OK';
    actions.appendChild(cancelBtn);
    actions.appendChild(okBtn);
    form.appendChild(actions);
    dlg.appendChild(form);

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      dlg.returnValue = '';
      if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
      if (prevActive && prevActive.isConnected && typeof prevActive.focus === 'function') {
        try {
          prevActive.focus();
        } catch (_) {}
      }
      resolve(value);
    };

    const submitValue = () => {
      const val = input.value;
      const err =
        cfg.required && !val.trim()
          ? cfg.requiredMessage || say('valueNeeded')
          : typeof cfg.validate === 'function'
            ? cfg.validate(val) || ''
            : '';
      if (err) {
        errEl.textContent = String(err);
        errEl.hidden = false;
        input.setAttribute('aria-describedby', errEl.id);
        input.focus();
        return;
      }
      dlg.close('ok');
      finish(val);
    };

    cancelBtn.onclick = () => {
      dlg.close('cancel');
      finish(null);
    };
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      submitValue();
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.isComposing) {
        ev.preventDefault();
        submitValue();
      }
    });
    dlg.addEventListener('close', () => {
      finish(dlg.returnValue === 'ok' ? input.value : null);
    });

    document.body.appendChild(dlg);
    dlg.showModal();
    input.focus();
    input.select();
  });
}

el.btnNewTopic.onclick = async () => {
  const name = await promptTextDialog({
    title: say('newTopic'),
    isNew: true,
    placeholder: say('topicName'),
    confirmLabel: say('create'),
    required: true,
  });
  if (!name || !name.trim()) return;
  const id = makeId('topic');
  await putRecord('topics', { id, name: name.trim(), rev: 1 });
  state.researchScope = id;
  state.activeTopic = id;
  await loadZone();
};

/** Opens what a search of the server found. */
async function openHit(hit) {
  // The canvas draws one area, so a hit from another area has to open that area to be seen.
  const drawnHere = ['items', 'boardels', 'relations'].includes(hit.collection);
  if (hit.topic && !inScope(hit, drawnHere ? state.activeTopic : state.researchScope)) {
    state.researchScope = hit.topic;
    state.activeTopic = hit.topic;
    await loadTopicData();
  }
  const id = hit.only_inside ? hit.found_inside[0].record_id : hit.record_id;
  // A search names a note by its kind.
  const isRecord = Array.isArray(state[hit.collection]) && !NOTE_KINDS.includes(hit.collection);
  const collection = hit.only_inside || !isRecord ? 'items' : hit.collection;
  const rec = (state[collection] ?? []).find((one) => one.id === id) ?? { ...hit, id };
  // A line or a drawing is shown where it is, on the whiteboard.
  if (collection !== 'relations' && collection !== 'boardels') return void openRecord(collection, rec);
  state.surface = 'canvas';
  syncPublisherView();
  state.selectedId = id;
  renderAll();
}

/** What the server finds in the open vault: goals, sources, words read from drawings and the like. */
async function searchServer(query) {
  const { zone } = state;
  if (!state.authenticated || !state.activeTopic) return [];
  const res = await api(`/api/zones/${zone}/search?q=${encodeURIComponent(query)}`);
  return zone === state.zone ? res.results || [] : [];
}

function setAuthError(msg) {
  if (!el.authError) return;
  el.authError.textContent = msg || '';
  el.authError.hidden = !msg;
}

async function finishAuthSignIn(res) {
  state.authenticated = true;
  space.signedIn(res.csrf);
  window.__TK_PASSKEYS__?.abortConditionalSignIn();
  el.authDialog.returnValue = '';
  if (el.authDialog.open) el.authDialog.close();
  connectEvents();
  await openHere();
}

/** The notes and the screen that is chosen, once the user is signed in. */
async function openHere() {
  await loadZone();
  // The Publisher view is only drawn by this. A record that lies over a screen stays where it is.
  showSurface({ skipStage2Load: true });
  if (state.surface === 'stage2') await stage2Workspace?.load();
  await newCards.sendAgain();
}

function openAuthDialog() {
  setAuthError('');
  if (el.authUsername) el.authUsername.value = '';
  el.authSecret.value = '';
  if (el.authPasskeyBlock) el.authPasskeyBlock.hidden = true;
  if (el.authPasskeyHint) el.authPasskeyHint.hidden = true;
  if (!el.authDialog.open) el.authDialog.showModal();
  const pk = window.__TK_PASSKEYS__;
  if (!pk) return;
  void pk.fetchPasskeyStatus().then((status) => {
    if (!el.authDialog.open) return;
    if (!status.supported && status.reason && el.authPasskeyHint) {
      el.authPasskeyHint.textContent = status.reason;
      el.authPasskeyHint.hidden = false;
    } else if (status.supported && status.hasPasskeys && el.authPasskeyBlock) {
      el.authPasskeyBlock.hidden = false;
      void pk.startConditionalSignIn({
        status,
        onSuccess: (verified) => void finishAuthSignIn(verified),
        onError: (err) => setAuthError(err.message || say('passkeyFailed')),
      });
    }
  });
}

el.authDialog.addEventListener('close', () => {
  window.__TK_PASSKEYS__?.abortConditionalSignIn();
  el.authDialog.returnValue = '';
});

if (el.authPasskeyBtn) {
  el.authPasskeyBtn.onclick = async () => {
    const pk = window.__TK_PASSKEYS__;
    if (!pk) return;
    setAuthError('');
    el.authPasskeyBtn.disabled = true;
    try {
      const out = await pk.signInWithPasskey();
      if (out && out.cancelled) return;
      await finishAuthSignIn(out);
    } catch (err) {
      setAuthError(err.message || say('passkeyFailed'));
    } finally {
      el.authPasskeyBtn.disabled = false;
    }
  };
}

async function signOut({ isSure = false } = {}) {
  // Private words are not shown once signed out, so a to-do that was typed and not added is asked about first.
  if (!isSure && stage2Workspace?.unsavedIn('/api/core/private/', 'toDoDrafts').length)
    return void unsent.askToDrop(document, () => signOut({ isSure: true }));
  // Everything goes from the screen at the press. What was typed or recorded is saved first.
  const uncover = unsent.cover(document, 'signOut');
  await stage2Workspace?.leaveVault();
  await unsent.finish(STORE_FIRST_MS);
  await changes.allSent();
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch (err) {
    // Still signed in, and the page says so. It is over when the server says that the session had ended.
    if (state.authenticated) {
      setStatus(err.message);
      return void uncover.failed(err, signOut);
    }
  }
  state.authenticated = false;
  markNoteScreen();
  space.signedIn('');
  if (state.events) state.events.close();
  el.btnAuth.textContent = say('signIn');
  unsent.privateIs(false);
  // This empties the page and starts it again. Words that could not be saved are shown on it first.
  privateNotes.signedOut();
  uncover();
}
el.btnAuth.onclick = async () => {
  if (state.authenticated) return void (await signOut());
  openAuthDialog();
};

el.authCancel.onclick = () => {
  window.__TK_PASSKEYS__?.abortConditionalSignIn();
  el.authDialog.returnValue = '';
  el.authDialog.close();
};

el.authForm.onsubmit = async (ev) => {
  ev.preventDefault();
  setAuthError('');
  const secret = el.authSecret.value;
  if (!secret) {
    setAuthError(say('codeNeeded'));
    el.authSecret.focus();
    return;
  }
  try {
    const res = await api('/api/auth/login', { method: 'POST', body: { secret } });
    await finishAuthSignIn(res);
  } catch (err) {
    setAuthError(err.message);
    setStatus(err.message);
  }
};

/** Shows the private notes right after they were set up, so that the next note is one of them. */
async function openNewPrivate() {
  await refreshStatus();
  if (state.zone === 'private') return openUnlocked();
  // One that is under way goes first.
  await isChangingZone;
  el.zoneSelect.value = 'private';
  await el.zoneSelect.onchange();
  // What the set-up says comes after what this says.
  // A server that stopped in between leaves no private notes on the screen, and "you are in Private" would not be true.
  const isShown = await zoneLoaded;
  if (!isShown || state.zone !== 'private') throw new Error(say('privateNotShown'));
}

/** The note screen waits on its own for a vault that was locked. */
async function openUnlocked() {
  await loadZone();
  if (state.zone === 'private') await stage2Workspace?.load();
}

const recover = createRecover({ doc: document, api, onOpened: () => openUnlocked(), tell: setStatus });
const privateSetup = createPrivateSetup({
  doc: document,
  api,
  onOpened: () => openNewPrivate(),
  onShown: (title) => void sayWhatLocks({ doc: document, title, api }),
  tell: setStatus,
});
const showRecoverButton = recover.addTo(el.vaultDialog, 'btn-secondary');

/** While Private locks, nothing of it is asked for again. */
let isLocking = false;
/** `isAgain` is when the page was covered already, and stays so in Research too. */
async function lockPrivate({ isAgain = false } = {}) {
  // What was recorded or typed just before the press is saved first.
  setStatus(say('lockingPrivate'));
  const uncover = isAgain ? unsent.cover(document, 'lock') : coverPrivate('lock');
  // What private notes say of a research note goes from the screen at the press too.
  isLocking = true;
  stage2Workspace?.privateClosed();
  try {
    await unsent.finish(STORE_FIRST_MS, { isPrivate: true });
    await changes.allSent();
    await api('/api/host/vault/lock', { method: 'POST' });
    keeping?.forget('private');
    setStatus(say('lockedPrivate'));
    await loadZone();
  } catch (err) {
    await refreshStatus().catch(() => {});
    setStatus(err.message);
    if (!state.authenticated || !state.privateStatus.unlocked) return void uncover();
    // It is still open, and the page says so.
    const cover = uncover.failed ? uncover : unsent.cover(document, 'lock');
    return void cover.failed(err, () => lockPrivate({ isAgain: true }));
  } finally {
    isLocking = false;
  }
  uncover();
  // Its reminders go from the screen with it.
  void window.__TK_REMINDERS__?.refresh();
}
el.btnVaultLock.onclick = async () => {
  if (state.privateStatus.unlocked) return void (await lockPrivate());
  // The file may have been put back since the last look.
  if (state.privateStatus.keyMissing) await refreshStatus();
  if (state.privateStatus.keyMissing) return void recover.open({ isKeyFileLost: true });
  if (!state.privateStatus.initialised) return void privateSetup.open();
  showRecoverButton(true);
  setVaultError('');
  el.vaultPass.value = '';
  el.vaultDialog.showModal();
  void sayWhatLocks({ doc: document, title: el.vaultTitle, api });
};

el.vaultPass.addEventListener('input', () => setVaultError(''));

el.vaultCancel.onclick = () => {
  setVaultError('');
  el.vaultDialog.close();
};

el.vaultForm.onsubmit = async (ev) => {
  ev.preventDefault();
  setVaultError('');
  const passphrase = el.vaultPass.value;
  if (passphrase.length < 14) {
    setVaultError(say('passphraseShort'));
    el.vaultPass.focus();
    return;
  }
  try {
    await api('/api/host/vault/unlock', {
      method: 'POST',
      body: { passphrase },
    });
    el.vaultDialog.close();
    await openUnlocked();
    setStatus(say('nowUnlocked'));
  } catch (err) {
    setVaultError(err.message);
    setStatus(err.message);
  }
};

function openConfirmDialog() {
  if (state.pendingConfirms.length === 0) return;
  const first = state.pendingConfirms[0];
  el.confirmPreview.textContent = JSON.stringify(first, null, 2);
  el.confirmDialog.showModal();
}

el.btnConfirms.onclick = openConfirmDialog;

el.confirmAccept.onclick = async () => {
  const first = state.pendingConfirms[0];
  if (!first) return;
  await api(`/api/host/confirms/${first.confirmId}`, {
    method: 'POST',
    body: { action: 'confirm', digest: first.proposedDigest },
  });
  el.confirmDialog.close();
  await loadZone();
  setStatus(say('confirmed', { collection: first.collection, id: first.id }));
};

el.confirmReject.onclick = async () => {
  const first = state.pendingConfirms[0];
  if (!first) return;
  await api(`/api/host/confirms/${first.confirmId}`, { method: 'POST', body: { action: 'cancel' } }).catch(() => {});
  el.confirmDialog.close();
  await refreshStatus();
  setStatus(say('notConfirmed', { collection: first.collection, id: first.id }));
};

function reviewBadgeTone(status) {
  const s = String(status || '').toLowerCase();
  if (/official|approved|done|resolved|ok/.test(s)) return 'ok';
  if (/working|my link|info|open/.test(s)) return 'info';
  if (/conflict|risk|urgent|critical|blocked|rejected/.test(s)) return 'risk';
  if (/not checked|warn|pending|medium/.test(s)) return 'warn';
  return 'brand';
}

function collectReviewCollectionsForHome() {
  const out = {};
  const map = {
    items: state.items,
    files: state.files,
    relations: state.relations,
    sources: state.sources,
    goals: state.goals,
    outcomes: state.outcomes,
    risks: state.risks,
    issues: state.issues,
    schedule: state.schedule,
    spend_ongoing: state.spend_ongoing,
    spend_one_off: state.spend_one_off,
    contracts: state.contracts,
    watchers: state.watchers,
    questions: state.questions,
    decisions: state.decisions,
  };
  for (const [k, list] of Object.entries(map)) {
    if (Array.isArray(list) && list.length > 0) out[k] = list;
  }
  return out;
}

function reviewPayloadArgs() {
  return {
    feeds: state.feeds,
    items: state.items,
    files: state.files,
    relations: state.relations,
    sources: state.sources,
    comments: state.comments,
    goals: state.goals,
    outcomes: state.outcomes,
    decisions: state.decisions,
    risks: state.risks,
    issues: state.issues,
    schedule: state.schedule,
    spend_ongoing: state.spend_ongoing,
    spend_one_off: state.spend_one_off,
    contracts: state.contracts,
    watchers: state.watchers,
    derived: state.derived,
    collections: collectReviewCollectionsForHome(),
  };
}

function updateReviewBadge() {
  if (!el.btnViewReview) return;
  const inbox = window.__TK_REVIEW_INBOX__;
  const summary =
    inbox && typeof inbox.computeInboxSummary === 'function' ? inbox.computeInboxSummary(reviewPayloadArgs()) : null;
  const count = summary
    ? (summary.toLookAt ?? summary.totalOpen)
    : state.comments.filter((c) => c && c.status !== 'resolved').length;
  el.btnViewReview.textContent = say('review', { count });
  el.btnViewReview.title =
    summary && summary.snoozedCount > 0
      ? say('toReviewSnoozed', { count, snoozed: summary.snoozedCount })
      : say('toReview', { count });
}

function getLatestRecordRev(collection, id, fallbackRev = 0) {
  const list = Array.isArray(state[collection]) ? state[collection] : [];
  const hit = list.find((r) => r && r.id === id);
  return Math.max(Number(hit?.rev || 0), Number(fallbackRev || 0));
}

function renderReviewView() {
  if (!el.reviewWrap) return;
  const active = document.activeElement;
  const restoreInboxFocus = Boolean(
    active &&
    typeof el.reviewWrap.contains === 'function' &&
    el.reviewWrap.contains(active) &&
    !/^(INPUT|TEXTAREA|SELECT)$/.test(String(active.tagName || '').toUpperCase()),
  );
  el.reviewWrap.textContent = '';
  const inbox = window.__TK_REVIEW_INBOX__;
  if (!inbox || typeof inbox.renderReviewInbox !== 'function') {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = say('noInbox');
    el.reviewWrap.appendChild(p);
    return;
  }

  const refreshAfterSave = async (msg) => {
    await loadTopicData();
    if (msg) setStatus(msg);
  };

  const card = inbox.renderReviewInbox({
    ...reviewPayloadArgs(),
    contextState: state,
    badgeTone: reviewBadgeTone,
    readChanges: () => api(`/api/core/${state.zone}/review`),
    openChange: ({ id, note }) => {
      const { about } = note;
      if (about && !about.isGone) return void openNoteIn(about.id, 'research', { isEvidence: true });
      return void openInNotes(about?.from ?? note.id, `review:${id}`);
    },
    onRerender: () => renderReviewView(),
    onAddSignal: async () => {
      const id = makeId('sig');
      await putRecord('feeds', {
        id,
        topic: state.activeTopic,
        title: say('newSignal'),
        channel: 'manual',
        status: 'open',
        summary: '',
        rev: 1,
      });
      await refreshAfterSave(say('addedSignal', { id }));
    },
    onAddComment: async (kind) => {
      const id = makeId('ann');
      const targetId = state.selectedId || state.goals[0]?.id || 'workspace';
      await putRecord('comments', {
        id,
        topic: state.activeTopic,
        itemId: targetId,
        kind,
        status: 'open',
        body: say('newComment', { kind }),
        assignee: '',
        rev: 1,
      });
      await refreshAfterSave(say('added', { kind, id }));
    },
    onPromoteSignal: async (sig) => {
      const noteId = makeId('note');
      await putRecord('items', {
        id: noteId,
        topic: sig.topic || state.activeTopic,
        kind: 'note',
        name: sig.title || sig.name || sig.id,
        note: sig.summary || sig.body || sig.note || '',
        properties: { copied_from: `feeds/${sig.id}` },
        trust_status: 'not checked',
        status: 'not checked',
        rev: 1,
      });
      await putRecord(
        'feeds',
        Object.assign({}, sig, { status: 'resolved', promoted_to: noteId, rev: (sig.rev || 0) + 1 }),
      );
      await refreshAfterSave(say('promotedSignal', { noteId }));
    },
    onDismissSignal: async (sig) => {
      await putRecord('feeds', Object.assign({}, sig, { status: 'dismissed', rev: (sig.rev || 0) + 1 }));
      await refreshAfterSave(say('dismissedSignal', { id: sig.id }));
    },
    onAcceptNeedsCheck: async (collection, rec) => {
      const next = Object.assign({}, rec, { trust_status: 'my link', rev: (rec.rev || 0) + 1 });
      if (next.status === 'not checked') next.status = 'my link';
      await putRecord(collection, next);
      await refreshAfterSave(say('accepted', { collection, id: rec.id }));
    },
    onMarkWorkingNeedsCheck: async (collection, rec) => {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const next = Object.assign({}, rec, {
        trust_status: 'working',
        expires_at: expiresAt,
        rev: (rec.rev || 0) + 1,
      });
      if (next.status === 'not checked') next.status = 'working';
      await putRecord(collection, next);
      await refreshAfterSave(
        say('markedWorking', { collection, id: rec.id, date: region().day(expiresAt.slice(0, 10)) }),
      );
    },
    onRequestOfficialConfirm: async (collection, rec) => {
      const next = Object.assign({}, rec, { trust_status: 'official', rev: (rec.rev || 0) + 1 });
      if (next.status === 'not checked' || next.status === 'my link' || next.status === 'working') {
        next.status = 'official';
      }
      try {
        const resp = await api(
          `/api/zones/${state.zone}/collections/${encodeURIComponent(collection)}/${encodeURIComponent(rec.id)}`,
          { method: 'PUT', body: next },
        );
        await refreshStatus();
        if (resp && resp.status === 'confirm_required') {
          setStatus(say('waitsForConfirm'));
          return;
        }
        setStatus(say('needsConfirm', { collection, id: rec.id }));
      } catch (err) {
        setStatus(say('confirmFailed', { reason: err?.message || err }));
      }
    },
    onGroupReviewItem: async (collection, rec, matches) => {
      const prevProps = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
      const prevReview = prevProps.review && typeof prevProps.review === 'object' ? prevProps.review : {};
      const prevGroup = Array.isArray(prevReview.grouped_with) ? prevReview.grouped_with : [];
      const incoming = Array.isArray(matches) ? matches.map((m) => String(m || '').trim()).filter(Boolean) : [];
      const merged = Array.from(new Set([...prevGroup, ...incoming]));
      const next = Object.assign({}, rec, {
        properties: Object.assign({}, prevProps, {
          review: Object.assign({}, prevReview, {
            grouped_with: merged,
            grouped_at: new Date().toISOString(),
          }),
        }),
        rev: (rec.rev || 0) + 1,
      });
      await putRecord(collection, next);
      await refreshAfterSave(say('grouped', { collection, id: rec.id, count: merged.length }));
    },
    onDismissNeedsCheck: async (collection, rec) => {
      const prevProps = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
      const prevReview = prevProps.review && typeof prevProps.review === 'object' ? prevProps.review : {};
      const next = Object.assign({}, rec, {
        properties: Object.assign({}, prevProps, {
          review: Object.assign({}, prevReview, {
            state: 'dismissed',
            dismissed_at: new Date().toISOString(),
          }),
        }),
        rev: (rec.rev || 0) + 1,
      });
      await putRecord(collection, next);
      await refreshAfterSave(say('dismissed', { collection, id: rec.id }));
    },
    onRestoreNeedsCheck: async (collection, rec) => {
      const prevProps = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
      const prevReview = prevProps.review && typeof prevProps.review === 'object' ? prevProps.review : {};
      const next = Object.assign({}, rec, {
        properties: Object.assign({}, prevProps, {
          review: Object.assign({}, prevReview, {
            state: 'open',
            dismissed_at: null,
          }),
        }),
        rev: (rec.rev || 0) + 1,
      });
      await putRecord(collection, next);
      await refreshAfterSave(say('restored', { collection, id: rec.id }));
    },
    onResolveComment: async (c) => {
      await putRecord('comments', Object.assign({}, c, { status: 'resolved', rev: (c.rev || 0) + 1 }));
      await refreshAfterSave(say('resolvedComment', { id: c.id }));
    },
    onSnoozeReviewItem: async (collection, rec, info) => {
      const prevProps = rec.properties && typeof rec.properties === 'object' ? rec.properties : {};
      const prevReview = prevProps.review && typeof prevProps.review === 'object' ? prevProps.review : {};
      const isUnsnooze = !info || !info.snoozed_until;
      const prevCount = Number(prevReview.snooze_count || 0) || 0;
      const nextCount = isUnsnooze ? prevCount : Math.max(prevCount + 1, Number(info.snooze_count || 0) || 0);
      const next = Object.assign({}, rec, {
        properties: Object.assign({}, prevProps, {
          review: Object.assign({}, prevReview, {
            snoozed_until: isUnsnooze ? null : String(info.snoozed_until),
            snooze_count: nextCount,
          }),
        }),
        rev: (rec.rev || 0) + 1,
      });
      await putRecord(collection, next);
      await refreshAfterSave(
        isUnsnooze
          ? say('unsnoozed', { collection, id: rec.id })
          : say('snoozed', { collection, id: rec.id, date: region().day(String(info.snoozed_until).slice(0, 10)) }),
      );
    },
    onUndoAction: async (snapshots) => {
      for (const snap of Array.isArray(snapshots) ? snapshots : []) {
        if (!snap || !snap.collection || !snap.rec || !snap.rec.id) continue;
        const nextRev = getLatestRecordRev(snap.collection, snap.rec.id, snap.rec.rev) + 1;
        await putRecord(snap.collection, Object.assign({}, snap.rec, { rev: nextRev }));
      }
      await refreshAfterSave(say('undidReview'));
    },
    onOpenRecord: (collection, rec) => void openRecord(collection, rec),
  });
  el.reviewWrap.appendChild(card);
  if (restoreInboxFocus && typeof card.focus === 'function') {
    try {
      card.focus({ preventScroll: true });
    } catch {
      card.focus();
    }
  }
}

/** A row that opens something, by pointer and by keyboard. */
function openOnPress(row, open) {
  row.tabIndex = 0;
  row.classList.add('tk-opens');
  row.onclick = open;
  row.onkeydown = (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    open();
  };
}

function renderResearchLens() {
  if (!el.researchWrap) return;
  el.researchWrap.textContent = '';
  const mergedPlacements = [...state.placements, ...(stage2Workspace?.getPlacements?.() || [])];
  const topicContainers = collectTopicContainers({
    activeTopic: isAllAreas(state.researchScope) ? '' : state.researchScope,
    containers: state.containers,
    pages: state.pages,
    sections: state.sections,
    items: state.items,
    nodes: stage2Workspace?.getNodes?.() || [],
    placements: mergedPlacements,
  });
  el.researchWrap.appendChild(
    renderContainersAndNarrativesSection({
      doc: document,
      containers: topicContainers,
      areaName: scopeLabel(),
      areaNameOf: isAllAreas(state.researchScope) ? (id) => areaLabel(state.topics.find((t) => t.id === id)) : null,
      onOpenContainer: (entry) => openInNotes(entry.id),
      onInspectContainer: (entry) => {
        if (entry?.record) showFields(entry.collection, entry.record);
      },
    }),
  );

  const qCard = document.createElement('section');
  qCard.className = 'mm-card';
  const head = document.createElement('div');
  head.className = 'mm-section-head';
  const topicQs = state.questions.filter((q) => q && inScope(q, state.researchScope));
  const openQs = topicQs.filter((q) => !q.answer);
  // The limit of 12 is for each area, so All research shows no limit and checks the area it saves to.
  const openInArea = openQs.filter((q) => inScope(q, state.activeTopic)).length;
  const h2 = document.createElement('h2');
  h2.textContent = say(isAllAreas(state.researchScope) ? 'queue' : 'queueOf', {
    open: openQs.length,
    most: 12,
    findings: state.items.length,
  });
  head.appendChild(h2);
  const addQ = document.createElement('button');
  addQ.type = 'button';
  addQ.className = 'btn-primary';
  addQ.textContent = say('addQuestion');
  addQ.onclick = async () => {
    if (openInArea >= 12) {
      setStatus(say('questionsFull'));
      return;
    }
    const id = makeId('q');
    await putRecord('questions', {
      id,
      topic: state.activeTopic,
      question: say('newResearchQuestion'),
      priority: 'medium',
      rev: 1,
    });
    await loadTopicData();
  };
  head.appendChild(addQ);
  qCard.appendChild(head);

  if (topicQs.length === 0 && state.items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = say('noQuestions');
    qCard.appendChild(empty);
  } else {
    const tbl = document.createElement('table');
    tbl.className = 'mm-table';
    const tbody = document.createElement('tbody');
    for (const q of topicQs) {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td');
      c1.textContent = say('question');
      const c2 = document.createElement('td');
      c2.textContent = q.question || q.id;
      const c3 = document.createElement('td');
      c3.textContent = choiceName(q.priority || 'medium');
      tr.append(c1, c2, c3);
      openOnPress(tr, () => showFields('questions', q));
      tbody.appendChild(tr);
    }
    for (const it of state.items) {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td');
      c1.textContent = say('finding');
      const c2 = document.createElement('td');
      c2.textContent = it.name || it.id;
      const c3 = document.createElement('td');
      c3.textContent = choiceName(it.trust_status || 'not checked');
      tr.append(c1, c2, c3);
      openOnPress(tr, () => void openRecord('items', it));
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    qCard.appendChild(tbl);
  }
  el.researchWrap.appendChild(qCard);
}

/** On a phone this leaves only the notes. Before the user has signed in there are none, nor a button to sign in. */
const markNoteScreen = () =>
  document.body.classList.toggle('is-note-screen', state.surface === 'stage2' && state.authenticated);

/** Another screen was chosen, so the record that lay over the last one goes. */
function syncPublisherView(how) {
  closeRecordPage();
  showSurface(how);
}

function showSurface({ skipStage2Load = false } = {}) {
  if (!el.publisherWrap) return;
  const isPub = state.surface === 'publisher';
  const isStage2 = state.surface === 'stage2';
  const isResearch = state.surface === 'research';
  const isReview = state.surface === 'review';
  // Before it is out of sight, because a line has its place by what is on the screen.
  if (!isStage2 && el.stage2Wrap && !el.stage2Wrap.hidden) stage2Workspace?.stopDrawing();
  el.canvasWrap.hidden = isPub || isStage2 || isResearch || isReview;
  el.publisherWrap.hidden = !isPub;
  if (el.stage2Wrap) el.stage2Wrap.hidden = !isStage2;
  markNoteScreen();
  quickButtons?.show();
  document.body.classList.toggle('is-publisher-page', isPub);
  // The canvas is under these screens, so its tools would do nothing that can be seen.
  document.body.classList.toggle('is-off-canvas', isPub || isResearch || isReview);
  if (el.researchWrap) el.researchWrap.hidden = !isResearch;
  if (el.reviewWrap) el.reviewWrap.hidden = !isReview;
  el.btnViewCanvas?.classList.toggle('active', !isPub && !isStage2 && !isResearch && !isReview);
  el.btnViewPublisher?.classList.toggle('active', isPub);
  el.btnViewStage2?.classList.toggle('active', isStage2);
  el.btnViewResearch?.classList.toggle('active', isResearch);
  el.btnViewReview?.classList.toggle('active', isReview);
  if ((isPub || isStage2 || isResearch || isReview) && state.tool === 'ink') {
    void saveStroke();
    setTool('select');
  }
  const inkBtn = document.getElementById('tool-ink');
  if (inkBtn) {
    inkBtn.setAttribute(
      'aria-pressed',
      !isPub && !isStage2 && !isResearch && !isReview && state.tool === 'ink' ? 'true' : 'false',
    );
  }
  if (isResearch) {
    renderResearchLens();
    return;
  }
  if (isReview) {
    renderReviewView();
    return;
  }
  if (isStage2) {
    if (!skipStage2Load) stage2Workspace?.load();
    return;
  }
  if (isPub) drawPublisherPage();
}

function drawPublisherPage() {
  const topic = state.activeTopic || 'workspace-main';
  const inArea = (records) => records.filter((r) => r && inScope(r, state.researchScope));
  const topicPages = inArea(state.pages);
  const activePage = pageToShow(state.pages, state.researchScope, state.activePageId);
  const effectivePresetId = state.presetOverridden
    ? state.presetId
    : activePage?.preset_id || state.presetId || 'tufte-doc';
  const recordsByStore = {
    items: state.items,
    relations: state.relations,
    boardels: state.boardels,
    goals: state.goals,
    risks: state.risks,
    questions: state.questions,
    decisions: state.decisions,
    sources: state.sources,
    pages: state.pages,
    livelists: state.livelists,
    layouts: state.layouts,
  };
  const model = activePage
    ? buildCuratedPublisherModel({
        page: activePage,
        placements: state.placements,
        livelists: state.livelists,
        layouts: state.layouts,
        recordsByStore,
        annotations: state.comments,
        presetId: effectivePresetId,
      })
    : buildLivePublisherModel({
        topic,
        title: scopeLabel(),
        presetId: effectivePresetId,
        items: state.items,
        goals: inArea(state.goals),
        risks: inArea(state.risks),
        questions: state.questions,
        boardels: onCanvas(state.boardels),
        annotations: state.comments,
      });
  renderPublisherPage(el.publisherWrap, model, {
    onSelectRecord: (store, rec) => void openRecord(store, rec),
  });
  if (topicPages.length > 0) {
    const bar = document.createElement('div');
    bar.className = 'tk-pub-page-bar tk-pub-edit-chrome';
    const label = document.createElement('label');
    label.textContent = `${say('curatedPage')} `;
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', say('pickPage'));
    for (const p of topicPages) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.title || p.id;
      opt.selected = Boolean(activePage && activePage.id === p.id);
      sel.appendChild(opt);
    }
    const liveOpt = document.createElement('option');
    liveOpt.value = '__live__';
    liveOpt.textContent = say('livePage');
    liveOpt.selected = !activePage;
    sel.appendChild(liveOpt);
    sel.onchange = () => {
      state.activePageId = sel.value;
      state.presetOverridden = false;
      syncPublisherView();
    };
    label.appendChild(sel);
    bar.appendChild(label);
    el.publisherWrap.prepend(bar);
  }
}

if (el.btnViewCanvas) {
  el.btnViewCanvas.onclick = () => {
    state.surface = 'canvas';
    syncPublisherView();
    setStatus(say('onCanvas'));
  };
}
if (el.btnViewPublisher) {
  el.btnViewPublisher.onclick = () => {
    state.surface = 'publisher';
    syncPublisherView();
    setStatus(say('onPage', { presetId: state.presetId }));
  };
}
if (el.presetSelect) {
  el.presetSelect.onchange = () => {
    state.presetId = el.presetSelect.value;
    state.presetOverridden = true;
    if (state.presetId === 'freeform-canvas') state.surface = 'canvas';
    else state.surface = 'publisher';
    syncPublisherView();
    setStatus(say('presetChanged', { presetId: state.presetId }));
  };
}
if (el.btnPrintPdf) {
  el.btnPrintPdf.onclick = () => {
    if (state.surface !== 'publisher') {
      state.surface = 'publisher';
      syncPublisherView();
    }
    window.print();
  };
}

keeping = createPageKeeping({
  doc: document,
  userApi: () => request,
  getZone: () => state.zone,
  ping: () => request(`/api/core/${state.zone}/tags?limit=1`),
  tell: setStatus,
});
const saveNow = createSaveNow({
  doc: document,
  by: WINDOW,
  saving: keeping.saving,
  finish: async () => {
    await unsent.finish(STORE_FIRST_MS, { isPrivate: true });
    await changes.allSent();
  },
  tell: (body) => request('/api/host/vault/saved', { method: 'POST', body }),
});
document.getElementById('save-sign-slot')?.append(keeping.makeSign());
keeping.saving.onBack(() => newCards.sendAgain());
keeping.forms.onReopen((name) => {
  const [, col, ...id] = name.split('/');
  const found = (state[col] ?? []).find((one) => one.id === id.join('/'));
  if (!found) return false;
  showFields(col, found);
  return true;
});

/** Every field of the note that is open, for those that the note screen does not show. */
function fieldsOfOpenNote() {
  const find = () => state.items.find((one) => one.id === stage2Workspace?.getActiveContainerId());
  if (!find()) return [];
  // The note may have been changed since the last reading, and an older copy must not be saved over it.
  const run = async () => {
    await loadTopicData();
    if (find()) showFields('items', find());
  };
  return [{ label: recordWords('allFields'), wide: true, run }];
}

/** Opens a note, in the other vault when it is there, and with `isEvidence` the panel that says what speaks against it. */
async function openNoteIn(id, zone = state.zone, { isEvidence = false, at = null } = {}) {
  if (zone !== state.zone) {
    el.zoneSelect.value = zone;
    await el.zoneSelect.onchange();
  }
  el.btnViewStage2?.click();
  if (isEvidence && stage2Workspace) stage2Workspace.inner().local.wantResearch = id;
  return stage2Workspace?.focusContainer(id, at);
}

const stage2Workspace = el.stage2Wrap
  ? createStage2Workspace({
      hostEl: el.stage2Wrap,
      inspectorEl: el.inspectorBody,
      getZone: () => state.zone,
      getTopic: () => state.researchScope,
      onAreaChange: (scope) => void setResearchScope(scope),
      api,
      setStatus,
      onBackToIdeate: () => {
        state.surface = 'canvas';
        syncPublisherView();
        setStatus(say('onCanvas'));
      },
      host: {
        saving: keeping.saving,
        kept: keeping.kept,
        isPanelTaken: () => Boolean(state.isRecordPage),
        // After the page was read again by itself, such as when private notes closed, the user stays where they were.
        startsWith: (zone) => (zone === 'private' || next.isInNotes === undefined ? 'all' : null),
        onNewTopic: () => el.btnNewTopic.click(),
        // Settings, Help and Sign out stand at the foot of it.
        onSide: (width) => {
          document.documentElement.style.setProperty('--left-bar', `${width}px`);
          document.body.classList.toggle('is-left-bar-away', width === 0);
        },
        onToggleDetails: (open) => document.body.classList.toggle('is-note-details', open),
        // What private notes say of a research note (#3573) shows only in this app, while they are open.
        privateNotes: {
          isThere: () => Boolean(state.privateStatus.initialised),
          isOpen: () => state.privateStatus.unlocked && !isLocking,
          openIn: openNoteIn,
        },
        // The other screens keep their own copies, and would be refused when saving one older than the check.
        onChecked: loadTopicData,
        unlock: () => el.btnVaultLock.click(),
        // On a phone the row of views is hidden while a note is open, so it is in the note's own menu.
        menu: () =>
          [
            ...[el.btnViewCanvas, el.btnViewPublisher, el.btnViewResearch, el.btnViewReview],
            ...[el.btnVaultLock, el.btnSettings, state.authenticated ? el.btnAuth : null],
          ]
            .filter((b) => b && !b.hidden)
            .map((b) => ({ label: b.textContent.replace('⚙ ', ''), run: () => b.click() }))
            .concat(fieldsOfOpenNote()),
      },
    })
  : null;

document.getElementById('btn-close-details')?.addEventListener('click', () => stage2Workspace?.setDetails(false));

if (el.btnViewStage2) {
  el.btnViewStage2.onclick = () => {
    stage2Workspace?.forgetWay?.();
    state.surface = 'stage2';
    syncPublisherView();
    setStatus(say('onNotes'));
  };
}

quickButtons = createQuickButtons({
  doc: document,
  tell: setStatus,
  view: () => ({
    isOn: state.authenticated && state.surface !== 'stage2',
    canWrite: Boolean(state.activeTopic),
    isOnWhiteboard: state.surface === 'canvas',
    isDrawing: state.surface === 'canvas' && state.tool === 'ink',
    // In All research only the whiteboard shows one topic.
    topic: areaLabel(
      state.topics.find((one) => one.id === (state.surface === 'canvas' ? state.activeTopic : state.researchScope)),
    ),
  }),
  toWhiteboard: () => el.btnViewCanvas?.click(),
  setPen: (isOn) => setTool(isOn ? 'ink' : 'select'),
  addNote: async () => {
    if (state.surface === 'canvas') return createNoteAt(...freeSpot());
    stage2Workspace?.forgetWay?.();
    state.surface = 'stage2';
    syncPublisherView({ skipStage2Load: true });
    await stage2Workspace?.load();
    // Its own + button, which knows where a note can go.
    el.stage2Wrap.querySelector('[data-k="new-note"]')?.click();
  },
});

if (el.btnViewResearch) {
  el.btnViewResearch.onclick = () => {
    state.surface = 'research';
    syncPublisherView();
    setStatus(say('onResearch'));
  };
}

if (el.btnViewReview) {
  el.btnViewReview.onclick = () => {
    state.surface = 'review';
    syncPublisherView();
    setStatus(say('onReview'));
  };
}

// First, because the shell reads the display settings that this loads.
bindSettingsScreen({
  dialog: el.settingsDialog,
  btnOpen: el.btnSettings,
  api,
  setStatus,
  getPrivateSetup: () => (canSetUpPrivate() ? () => privateSetup.open() : null),
});
keeping.look.watch();

startShell({
  doc: document,
  setStatus,
  api,
  saving: keeping.saving,
  searchRecords: searchServer,
  openFound: openHit,
  readNotes: (page) => (state.authenticated ? api(`/api/core/${state.zone}/nodes?${page}`) : null),
  openNote: openNoteIn,
  openSpot: (id, at) => openNoteIn(id, state.zone, { at }),
  zones: ['research', 'private'],
  isOverNotes: () => state.surface === 'stage2',
  isReady: () => Boolean(state.authenticated && document.querySelector('dialog[open]') === null),
  research: { ask: (at, options) => api(at, options), changed: () => stage2Workspace?.load() },
  reminders: {
    // A private reminder is asked for only while the private notes are open anyway.
    vaults: () => (state.privateStatus.unlocked ? ['research', 'private'] : ['research']),
    vault: () => state.zone,
    remind: async (vault, body) => {
      if (!state.authenticated) return null;
      return request(`/api/core/${vault}/reminders`, body ? { method: 'POST', body } : {});
    },
    goTo: (vault) => {
      el.zoneSelect.value = vault;
      return el.zoneSelect.onchange();
    },
  },
});

if (el.canvasWrap) {
  whiteboardNav = attachContainerNav(el.canvasWrap, {
    contentEl: el.nodeLayer,
    pan: true,
    layers: () => [el.nodeLayer, el.inkLayer, el.edgeLayer],
    onZoomChange: (z) => {
      const val = z === 1 ? '' : `scale(${z})`;
      const orig = z === 1 ? '' : '0 0';
      for (const layer of [el.edgeLayer, el.inkLayer, el.nodeLayer]) {
        if (layer && layer.style) {
          layer.style.transform = val;
          layer.style.transformOrigin = orig;
        }
      }
    },
    words: () => ({
      label: say('whiteboard'),
      legend: [
        { kind: 'badge', symbol: '↖', color: '#38bdf8', label: say('legendSelect') },
        { kind: 'badge', symbol: '+', color: '#10b981', label: say('legendAdd') },
        { kind: 'badge', symbol: '→', color: '#94a3b8', label: say('legendConnect') },
        { kind: 'badge', symbol: '✏', color: '#e11d48', label: say('legendInk') },
      ],
      hints: [say('hintPan'), say('hintZoom'), say('hintReset'), say('hintFit'), say('hintFull')],
    }),
  });
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// A browser can put back what was chosen before the page started again.
el.zoneSelect.value = state.zone;
const next = afterPrivate(window);
if (next.area) state.researchScope = next.area;
// The app opens on Notes, which has everything the user wrote.
if (next.isInNotes === false) state.surface = 'canvas';
syncPublisherView({ skipStage2Load: true });
openHere()
  .then(() => {
    connectEvents();
    if (next.said) setStatus(next.said);
  })
  .catch(() => {
    setStatus(next.said ?? say('signInFirst'));
  });
