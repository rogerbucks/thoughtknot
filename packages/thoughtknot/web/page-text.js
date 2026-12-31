// The words that are written in the two pages themselves, index.html and mcp-shell.html (#3470). The pages keep the English, so
// they can be read before any code runs. A mark on an element names its words here, and fillPage() puts in the user's language.
//
//   <button data-say="cancel">Cancel</button>          the words in it. A sign before them or an arrow after them stays.
//   data-say-title, data-say-label, data-say-hint      its title, its aria-label and its placeholder
import { wordsFor } from './words.js';

const say = wordsFor('page', {
  skip: 'Skip to content',
  hostControls: 'Host controls',
  searchOrDo: 'Search or do anything',
  help: 'Help',
  attach: 'Attach',
  settingsHow: 'Settings: Appearance, General, Workspace and backup, Connectors & Security (⌘, / ⌥⇧T)',
  settings: 'Settings',
  needsAttention: 'Your workspace needs attention',
  uiZoom: 'UI zoom',
  zoomOutKey: 'Zoom out (⌘-)',
  zoomOut: 'Zoom out',
  zoomResetKey: 'Reset zoom (⌘0)',
  zoomInKey: 'Zoom in (⌘+)',
  zoomIn: 'Zoom in',
  pages: 'ThoughtKnot Publisher Pages',
  dashboard: 'Dashboard',
  strategy: 'Strategy',
  plan: 'Plan & Execute',
  finance: 'Finance',
  governance: 'Governance',
  research: 'Research',
  references: 'References',
  watchers: 'Watchers',
  publishHow: 'Publish current mode in context',
  publish: 'Publish',
  topic: 'Topic',
  publisherPreset: 'Publisher preset',
  tufteDocNotes: 'Tufte Doc (Margin Notes)',
  magazineWrap: '2-Col Magazine Wrap',
  executiveGrid: 'Executive Grid',
  customPreset: 'Custom Preset',
  presentSlides: 'Present Slides',
  print: 'Print',
  draftMission: 'Draft Mission',
  hideInk: 'Hide Ink',
  done: 'Done',
  historyHow: 'Version History & Semantic Diffs',
  connecting: 'Connecting to ThoughtKnot…',
  tier: 'Tier 2 · Zero Tier 1 Egress',
  backHow: 'Back to the last screen',
  back: 'Back',
  details: 'Details',
  unlockPrivate: 'Unlock Private Vault',
  passphraseHow: 'Enter your passphrase to open your private notes.',
  passphrase: 'Passphrase',
  cancel: 'Cancel',
  unlock: 'Unlock',
  confirmTitle: 'Confirm Official Record',
  confirmHow: 'Only a person may mark a record as official. Review the queued change:',
  cancelChange: 'Cancel Change',
  confirmOfficial: 'Confirm Official',
  workspaceAndBackup: 'Workspace and backup',
  checking: 'Checking your workspace…',
  backup: 'Backup',
  sync: 'Sync',
  passkeysHow: 'Manage WebAuthn Passkeys',
  passkeys: 'Passkeys',
  secrets: 'Fastmail & oMLX secrets sealed in secrets.sealed.json',
  close: 'Close',
  allNotesAndContainers: 'All Notes & Containers',
  allNotesHow: 'Organize notes into named containers and layouts · closing returns to your exact scroll position',
  newNote: 'New Note',
  closeAllNotes: 'Close All Notes and Containers',
  allNotes: 'All notes',
  quickIdeate: 'Quick Ideate',
  select: 'Select',
  note: 'Note',
  connect: 'Connect',
  freehandInk: 'Freehand Ink',
  lasso: 'Lasso → Spawn Goal',
  contextHow: 'Click to change or detach note context',
  context: 'Context',
  closeNote: 'Close note composer',
  topicOfNote: 'Topic of the note',
  screen: 'Screen',
  screenOfNote: 'Note screen context',
  apply: 'Apply',
  resetAuto: 'Reset Auto',
  detach: 'Detach',
  noteTitle: 'Note title',
  titleHint: 'Title (optional)',
  noteBody: 'Note body',
  bodyHint: 'Write a note… paste or drop images & files here (⌘Enter to save)',
  fileHow: 'Attach image or file',
  file: 'File',
  sketchHow: 'Add inline Ink sketch',
  sketch: 'Sketch',
  fieldHow: 'Add key-value structured data field',
  field: 'Field',
  noteTags: 'Note tags',
  tagsHint: 'tags, comma-separated',
  allNotesOpen: 'Open full All Notes & Containers',
  saveKeys: '⌘Enter to save · Esc to close',
  saveNote: 'Save Note',
  quickTools: 'Quick tools',
  newNoteHow: 'New Note (floating quick capture)',
  newNoteHere: 'New contextual note',
  inkHow: 'Draw Ink annotations over any screen (Esc to exit)',
  inkToggle: 'Toggle Ink Review overlay',
  filterPage: 'Filter across page',
  filterKey: 'Filter & Search (⌘F)',
  searchFilter: 'Search and filter',
  filterText: 'Filter text',
  filterHint: 'Filter… (⌘F)',
  previousHit: 'Previous hit',
  previousSearchMatch: 'Previous search match',
  nextHit: 'Next hit',
  nextSearchMatch: 'Next search match',
  closeKey: 'Close (Esc)',
  closeSearchFilter: 'Close search filter',
  researchOrPrivate: 'Research or private notes',
  researchTier: 'Research (Tier 2 · SQLCipher 4)',
  privateTier: 'Private (Tier 1 · AES-256-GCM)',
  search: 'Search',
  searchNotes: 'Search notes',
  searchHint: 'Search notes, OCR, goals…',
  settingsKey: 'Settings (⌘, / Ctrl+,)',
  openApp: 'Open ThoughtKnot',
  topicsAndSearch: 'Topics and search',
  topics: 'Topics',
  new: 'New',
  searchHits: 'Search Hits',
  whiteboard: 'Visual whiteboard',
  canvasTools: 'Canvas tools',
  ideate: 'Ideate',
  publisherPage: 'Publisher Page',
  notes: 'Notes',
  preset: 'Preset',
  tufteDoc: 'Tufte Doc',
  magazineBrief: 'Magazine Brief',
  dashboardGrid: 'Dashboard Grid',
  freeformCanvas: 'Freeform Canvas',
  connectHow: 'Connect (From → To)',
  inkReview: 'Ink Review',
  undoKey: 'Undo (Cmd/Ctrl+Z)',
  redoKey: 'Redo (Cmd/Ctrl+Shift+Z)',
  openNote: 'Open note',
  deleteSelected: 'Delete Selected',
  route: 'Route',
  orthogonal: 'Orthogonal',
  curved: 'Curved',
  manual: 'Manual',
  ocr: 'OCR Ink (oMLX)',
  printOrPdf: 'Print / PDF',
  rebuildIndex: 'Rebuild Index',
  signInFirst: 'Sign in to connect to your vault.',
  pickOne: 'Select a note or connector on the canvas to inspect its properties, spans, and trust status.',
  signInTitle: 'Sign In to ThoughtKnot',
  signInPasskey: 'Sign in with Passkey',
  signInHow:
    'Use a saved Passkey (1Password, iCloud Keychain, or hardware key) or enter the host access code printed when ThoughtKnot started (THOUGHTKNOT_SESSION_SECRET).',
  passkeyAccount: 'Passkey account (optional)',
  accessCode: 'Access code',
  signIn: 'Sign In',
  confirmHowWeb: 'Only a person may mark an item or connector as official. Review the queued change:',
});

const PLACES = Object.freeze({
  'data-say-title': 'title',
  'data-say-label': 'aria-label',
  'data-say-hint': 'placeholder',
});
const LETTERS = /[\p{L}\p{N}]/u;
/** What was last put on each element, so words that other code has put there since are left alone. */
const shown = new WeakMap();

/** The text of a node with `next` in place of `last`, or null when it says something else by now. */
function swap(text, last, next) {
  const flat = text.replace(/\s+/g, ' ');
  const at = flat.indexOf(last);
  if (at < 0) return null;
  const [before, after] = [flat.slice(0, at), flat.slice(at + last.length)];
  return LETTERS.test(before + after) ? null : before + next + after;
}

function fillWords(el, last, next) {
  const node = [...el.childNodes].find((n) => n.nodeType === 3 && LETTERS.test(n.data));
  const text = node ? swap(node.data, last, next) : null;
  if (text !== null) node.data = text;
}

/** Writes the page's own words in the user's language. Called when the page opens, and each time the language changes. */
export function fillPage(doc) {
  for (const mark of ['data-say', ...Object.keys(PLACES)]) {
    for (const el of doc.querySelectorAll?.(`[${mark}]`) ?? []) {
      const key = el.getAttribute(mark);
      const put = shown.get(el) ?? {};
      const last = put[mark] ?? say.everywhere(key)[0];
      const next = say(key);
      if (last === next) continue;
      if (mark === 'data-say') fillWords(el, last, next);
      else if (el.getAttribute(PLACES[mark]) === last) el.setAttribute(PLACES[mark], next);
      shown.set(el, { ...put, [mark]: next });
    }
  }
}
