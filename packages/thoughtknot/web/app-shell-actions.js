// The command palette and its actions outside the note screen (#3425), for both the Antigravity app and the browser app.
// Each action presses the button that is there already, so it does the same and is there only when its button is.

import { appActions, isPress } from './app-actions.js';
import { createPalette, drawKeys, usePalette } from './app-palette.js';
import { icon } from './note-screen-menus.js';
import { actionSource, hereSource, noteSource } from './palette-sources.js';

/** id, what it is, other words for it, its button in either app, and more. */
export const SHELL_ACTIONS = Object.freeze([
  ['go.dashboard', 'Dashboard', 'home overview', ['lensDashboard'], { isPlace: true }],
  ['go.strategy', 'Strategy', 'mission goals outcomes', ['lensMission'], { isPlace: true }],
  ['go.plan', 'Plan and Execute', 'tasks schedule workback kanban', ['lensPlan'], { isPlace: true }],
  ['go.finance', 'Finance', 'money budget costs spend bills', ['lensFinance'], { isPlace: true }],
  ['go.governance', 'Governance', 'risks issues decisions', ['lensGovernance'], { isPlace: true }],
  ['go.research', 'Research', 'areas topics', ['lensResearch', 'btn-view-research'], { isPlace: true }],
  ['go.references', 'References', 'sources links bibliography', ['lensReferences'], { isPlace: true }],
  ['go.watchers', 'Watchers', 'feeds alerts news', ['lensWatchers'], { isPlace: true }],
  ['go.publish', 'Publish', 'page report print', ['lensPublisher', 'btn-view-publisher'], { isPlace: true }],
  ['go.review', 'Review inbox', 'check approve new waiting', ['btnReview', 'btn-view-review'], { isPlace: true }],
  ['go.notes', 'All notes', 'containers workspace', ['fnExpandAllNotesBtn', 'btn-view-stage2'], { isPlace: true }],
  ['go.ideate', 'Ideate', 'whiteboard canvas sketch', ['btn-view-canvas'], { isPlace: true }],
  ['app.new-note', 'New note', 'write create capture add', ['btnFloatingNote'], { group: 'Make', icon: 'add' }],
  [
    'app.ink',
    'Draw over this screen',
    'ink pen annotate review',
    ['btnFloatingInk'],
    { group: 'Make', isUnder: true, icon: 'pen' },
  ],
  ['app.mission', 'Draft a mission', 'goal plan intent', ['btnDraftMission'], { group: 'Make' }],
  ['app.print', 'Print', 'pdf paper', ['btnPrint', 'btn-print-pdf'], { group: 'Make' }],
  ['app.slides', 'Present as slides', 'deck show', ['btnPresentSlides'], { group: 'Make' }],
  [
    'app.zoom-in',
    'Make everything larger',
    'zoom in bigger text',
    ['zoomInBtn'],
    { group: 'View', icon: 'size', keys: ['mod++'] },
  ],
  [
    'app.zoom-out',
    'Make everything smaller',
    'zoom out text',
    ['zoomOutBtn'],
    { group: 'View', icon: 'size', keys: ['mod+-'] },
  ],
  [
    'app.zoom-reset',
    'Usual size',
    'zoom reset 100',
    ['zoomResetBtn'],
    { group: 'View', icon: 'size', keys: ['mod+0'] },
  ],
  [
    'app.settings',
    'Settings',
    'preferences options',
    ['themeMenuBtn', 'btn-settings'],
    { group: 'App', keys: ['mod+,'], icon: 'options' },
  ],
]);

/** Starts the palette. `host` gives how to read and open notes, and how to leave the notes that lie over a screen. */
export function startShell(host, list = appActions) {
  const { doc, setStatus, readNotes, openNote, leaveNotes = () => {}, isOverNotes = () => false } = host;
  const buttonOf = (ids) => {
    const el = ids.map((id) => doc.getElementById(id)).find(Boolean);
    return el && !el.hidden ? el : null;
  };
  const make = ([id, label, words, buttons, { isPlace, group = 'Go to', isUnder, ...more } = {}]) => ({
    id,
    scope: 'app',
    group,
    label,
    words: isPlace ? `${words} go open show screen` : words,
    icon: isPlace ? 'open' : undefined,
    isHandled: true,
    ...more,
    state: () => {
      const el = buttonOf(buttons);
      if (!el || (isUnder && isOverNotes())) return null;
      // Some of these buttons go back when they are pressed twice.
      const isHere = id === 'go.notes' ? isOverNotes() : isPlace && !isOverNotes() && el.classList.contains('active');
      return { off: isHere ? 'You are there now.' : '' };
    },
    run: () => {
      if (isPlace) leaveNotes();
      buttonOf(buttons).click();
    },
  });
  const theme = {
    id: 'app.theme',
    scope: 'app',
    group: 'View',
    label: 'Light or dark',
    words: 'theme colours night day mode appearance',
    icon: 'options',
    state: () => (globalThis.window?.__TK_UI_PREFS__?.setPref ? { off: '' } : null),
    choices: () => [
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
      { value: 'auto', label: 'The same as this device' },
    ],
    run: (mode) => globalThis.window.__TK_UI_PREFS__.setPref('themeMode', mode),
  };
  const areas = () => doc.getElementById('topicSelect');
  const area = {
    id: 'app.area',
    scope: 'app',
    group: 'Go to',
    label: 'Research area',
    words: 'topic change switch',
    icon: 'group',
    state: () => (areas()?.options?.length > 1 && !isOverNotes() ? { off: '' } : null),
    choices: () => [...areas().options].map(({ value, text }) => ({ value, label: text })),
    run: (value) => {
      areas().value = value;
      areas().dispatchEvent(new Event('change', { bubbles: true }));
    },
  };
  const find = {
    id: 'app.find',
    scope: 'app',
    group: 'View',
    label: 'Find on this screen',
    words: 'search filter page words',
    keys: ['mod+f'],
    icon: 'search',
    isHandled: true,
    state: () => (globalThis.window?.__TK_FIND_HERE__ && !isOverNotes() ? { off: '' } : null),
    run: () => globalThis.window.__TK_FIND_HERE__(),
  };
  list.set('shell', [...SHELL_ACTIONS.map(make), area, find, theme]);

  // Over a window that asks for something, such as a passphrase, it stays shut. Settings has a search of its own.
  const canOpen = () => {
    const top = [...(doc.querySelectorAll?.('dialog[open]:not(.tk-palette)') || [])].at(-1);
    return !top || top.id === 'notesOverlayDialog';
  };
  // On a phone the screens have no buttons in reach, so they are what it is opened for most.
  const firstGroup = () => (globalThis.window?.matchMedia?.('(max-width: 700px)').matches ? 'Go to' : null);
  let storage = null;
  try {
    storage = globalThis.window?.localStorage;
  } catch {}
  const palette = usePalette(createPalette({ doc, setStatus, canOpen, storage, firstGroup }));
  palette.addSource(actionSource(list));
  palette.addSource(noteSource({ read: readNotes, open: openNote }));
  palette.addSource(
    hereSource({
      nameOf: () => (isOverNotes() ? 'in this note' : 'on this screen'),
      look: async (words) => {
        const why = await list.run(isOverNotes() ? 'note.search' : 'app.find');
        const box = doc.querySelector(isOverNotes() ? '.tk-search-input' : '#filterInput, #search-input');
        if (!box) return why;
        box.value = words;
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.focus();
        return '';
      },
    }),
  );
  (doc.defaultView || doc).addEventListener?.(
    'keydown',
    (ev) => {
      const at = ev.target;
      const isTyping = /INPUT|TEXTAREA|SELECT/.test(at?.tagName || '') || at?.isContentEditable;
      const isIts = isPress(ev, 'mod+k') || (!isTyping && !ev.shiftKey && isPress(ev, '/'));
      if (palette.isOpen() || ev.isComposing || !isIts || !palette.open()) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
    },
    true,
  );
  const button = doc.getElementById('btnPalette');
  if (button) {
    button.prepend(icon(doc, 'search'));
    button.append(drawKeys(doc, 'mod+k'));
    button.setAttribute('aria-keyshortcuts', 'Meta+K Control+K');
    button.onclick = () => palette.open();
  }
  return palette;
}
