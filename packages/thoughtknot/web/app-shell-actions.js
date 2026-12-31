// The command palette and its actions outside the note screen (#3425), for both the Antigravity app and the browser app.
// Each action presses the button that is there already, so it does the same and is there only when its button is.

import { appActions, isPress } from './app-actions.js';
import { createHelp, helpWords } from './app-help.js';
import { createPalette, drawKeys, usePalette } from './app-palette.js';
import { hintKeys, isOnShow, startShortcuts } from './app-shortcuts.js';
import { createWelcome } from './app-welcome.js';
import { createExportAll } from './export-all.js';
import { createFolderLoad } from './folder-load.js';
import { lessAction, startLess } from './less-on-screen.js';
import { icon } from './note-screen-menus.js';
import { startPlainSigns } from './plain-signs.js';
import { startProblems } from './problem-report.js';
import { createReminders, remindersAction } from './reminders.js';
import { startSpaces } from './spaces-ui.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { actionSource, hereSource, isNote, noteSource } from './palette-sources.js';

/** id, what it is, other words for it, its button in either app, and more. */
export const SHELL_ACTIONS = Object.freeze([
  ['go.dashboard', 'Dashboard', 'home overview', ['lensDashboard'], { isPlace: true, keys: ['g d'] }],
  ['go.strategy', 'Strategy', 'mission goals outcomes', ['lensMission'], { isPlace: true, keys: ['g s'] }],
  ['go.plan', 'Plan and Execute', 'tasks schedule workback kanban', ['lensPlan'], { isPlace: true, keys: ['g p'] }],
  ['go.finance', 'Finance', 'money budget costs spend bills', ['lensFinance'], { isPlace: true, keys: ['g f'] }],
  ['go.governance', 'Governance', 'risks issues decisions', ['lensGovernance'], { isPlace: true, keys: ['g v'] }],
  ['go.research', 'Research', 'areas topics', ['lensResearch', 'btn-view-research'], { isPlace: true, keys: ['g r'] }],
  ['go.references', 'References', 'sources links bibliography', ['lensReferences'], { isPlace: true, keys: ['g e'] }],
  ['go.watchers', 'Watchers', 'feeds alerts news', ['lensWatchers'], { isPlace: true, keys: ['g w'] }],
  ['go.publish', 'Publish', 'page report print', ['lensPublisher', 'btn-view-publisher'], { isPlace: true }],
  [
    'go.review',
    'Review inbox',
    'check approve new waiting',
    ['btnReview', 'btn-view-review'],
    { isPlace: true, keys: ['g i'] },
  ],
  [
    'go.notes',
    'All notes',
    'containers workspace',
    ['fnExpandAllNotesBtn', 'btn-view-stage2'],
    { isPlace: true, keys: ['g n'] },
  ],
  ['go.ideate', 'Ideate', 'whiteboard canvas sketch', ['btn-view-canvas'], { isPlace: true }],
  [
    'app.new-note',
    'New note',
    'write create capture add',
    ['btnFloatingNote'],
    { group: 'Make', icon: 'add', keys: ['n'] },
  ],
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

/** The help, the welcome and Less on screen (#3496, #3499). `isReady` says when the notes can be read. */
function startGuide({ doc, list, palette, setStatus, readNotes, openNote, isOverNotes = () => false, isReady }) {
  const prefs = () => globalThis.window.__TK_UI_PREFS__;
  const common = { doc, list, setStatus, openNote, isOverNotes, openPalette: () => palette.open() };
  const welcome = createWelcome({ ...common, prefs, readNotes, isNote: (one) => isNote(one) && one.kind !== 'topics' });
  const placeNow = () =>
    isOverNotes()
      ? 'notes'
      : doc.querySelector('.mm-tab.active, #btnReview.active, [id^="btn-view-"].active')?.id || '';
  const help = createHelp({ ...common, placeNow, showWelcome: () => welcome.show() });
  if (globalThis.window) globalThis.window.__TK_HELP__ = help;
  const button = doc.getElementById('btnHelp');
  if (button) button.onclick = () => help.open();
  if (globalThis.window?.__TK_UI_PREFS__) startLess(common);
  startPlainSigns(doc);
  // Asking before the user is signed in would open the sign-in window a second time.
  const offer = () => {
    if (!isReady()) return void setTimeout(offer, 1000);
    welcome.offer().catch(() => {});
  };
  if (isReady && prefs()) offer();
  return { help, welcome };
}

/** Where this browser keeps small choices, or null where the window has no storage. */
function storageOf({ storage = null }) {
  try {
    return storage ?? globalThis.window?.localStorage ?? null;
  } catch {
    return null;
  }
}

/** A link in the words of a note to another note opens it (#3589). Before the note's own keys and clicks, which would edit. */
function followNoteLinks(doc, openNote, setStatus) {
  doc.addEventListener?.(
    'click',
    (ev) => {
      const link = ev.target?.closest?.('a[data-note]');
      if (!link) return;
      ev.preventDefault();
      ev.stopPropagation();
      Promise.resolve(openNote(link.dataset.note)).catch((err) => setStatus(err.message));
    },
    true,
  );
}

/** Starts the palette. `host` gives how to read and open notes, and how to leave the notes that lie over a screen. */
export function startShell(host, list = appActions) {
  const { doc, readNotes, openNote, leaveNotes = () => {}, isOverNotes = () => false } = host;
  // Over the status line of the page, the notes are where it can be seen.
  const setStatus = (message) => {
    const hostEl = isOverNotes() && doc.querySelector?.('.tk-note-screen');
    if (hostEl) showUndoToast({ doc, hostEl, message });
    else host.setStatus(message);
  };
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
    // The keys with Command or Ctrl are read by the screens already.
    isHandled: Boolean(more.keys?.[0].startsWith('mod+')),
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
    keys: ['alt+shift+t'],
    press: () => {
      const prefs = globalThis.window.__TK_UI_PREFS__;
      const order = ['auto', 'light', 'dark'];
      prefs.setPref('themeMode', order[(order.indexOf(prefs.getPrefs().themeMode) + 1) % 3]);
    },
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
  // In a note, the new one belongs in it.
  const withNew = (action) => ({
    ...action,
    state: () => (isOverNotes() && list.can('note.new') ? { off: '' } : action.state()),
    run: () => (isOverNotes() && list.can('note.new') ? list.run('note.new') : action.run()),
  });
  const own = SHELL_ACTIONS.map(make).map((action) => (action.id === 'app.new-note' ? withNew(action) : action));
  let shortcuts = null;
  const keysAction = {
    id: 'app.keys',
    scope: 'app',
    group: 'App',
    label: 'All shortcuts',
    words: 'keyboard keys help hotkeys',
    icon: 'options',
    run: () => shortcuts.openSheet(),
  };
  let help = null;
  const helpAction = {
    id: 'app.help',
    scope: 'app',
    group: 'App',
    label: helpWords().title,
    words: 'how to guide learn support question tour welcome',
    keys: ['g h'],
    icon: 'details',
    run: () => help.open(),
  };
  const reminders = host.reminders
    ? createReminders({
        doc,
        setStatus,
        host: {
          isReady: host.isReady,
          openNote: (id) => openNote(id),
          openReview: () => list.run('go.review'),
          ...host.reminders,
        },
        storage: storageOf(host),
      })
    : null;
  if (reminders) {
    if (globalThis.window) globalThis.window.__TK_REMINDERS__ = reminders;
    reminders.start();
  }
  const remind = reminders ? [remindersAction(() => reminders.open())] : [];
  const screenNow = () =>
    isOverNotes() ? 'notes' : own.find((one) => one.id.startsWith('go.') && one.state()?.off)?.id.slice(3);
  const problems = startProblems({ doc, api: host.api, callTool: host.callTool, setStatus, screenNow });
  const folderLoad = createFolderLoad({ doc, api: host.api, openNote, setStatus, zones: host.zones });
  const spaces = startSpaces({ doc, api: host.api, setStatus, saving: host.saving });
  const copyAll = createExportAll({ doc, api: host.api });
  list.set('shell', [
    ...(spaces ? [spaces.action] : []),
    ...remind,
    ...own,
    folderLoad.action,
    copyAll.action,
    area,
    find,
    theme,
    lessAction(),
    ...problems,
    keysAction,
    helpAction,
  ]);
  followNoteLinks(doc, openNote, setStatus);

  // Over a window that asks for something, such as a passphrase, it stays shut. Settings has a search of its own.
  const canOpen = () => {
    // Each of them, because the page doesn't say which one was opened last.
    const others = [...(doc.querySelectorAll?.('dialog[open]:not(.tk-palette)') || [])];
    // The full view of a drawing has keys of its own too.
    return others.every((one) => one.id === 'notesOverlayDialog') && !isOnShow(doc, '.tk-ink-full');
  };
  // On a phone the screens have no buttons in reach, so they are what it is opened for most.
  const firstGroup = () => (globalThis.window?.matchMedia?.('(max-width: 700px)').matches ? 'Go to' : null);
  const storage = storageOf(host);
  const palette = usePalette(createPalette({ doc, setStatus, canOpen, storage, firstGroup }));
  palette.addSource(actionSource(list));
  const guide = startGuide({ ...host, setStatus, list, palette });
  help = guide.help;
  const openFound = (id) => {
    guide.welcome.found();
    return openNote(id);
  };
  palette.addSource(noteSource({ read: readNotes, open: openFound }));
  palette.addSource(
    hereSource({
      nameOf: () => (isOverNotes() ? 'in this note' : 'on this screen'),
      look: async (words) => {
        const why = await list.run(isOverNotes() ? 'note.search' : 'app.find');
        const box = doc.querySelector(isOverNotes() ? '.tk-find-words' : '#filterInput, #search-input');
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
      const isSlash = !isTyping && shortcuts.areLettersOn() && isPress(ev, '/');
      const isIts = isPress(ev, 'mod+k') || isSlash;
      if (palette.isOpen() || ev.isComposing || !isIts || !palette.open()) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
    },
    true,
  );
  const hasReview = Boolean(buttonOf(['btnReview', 'btn-view-review']));
  shortcuts = startShortcuts({ doc, list, palette, setStatus, canOpen, storage, hasReview });
  if (globalThis.window) globalThis.window.__TK_ALL_SHORTCUTS__ = () => shortcuts.openSheet();
  for (const [, , , buttons, { keys } = {}] of SHELL_ACTIONS) {
    const el = buttonOf(buttons);
    if (el && !keys?.[0].startsWith('mod+')) hintKeys(el, keys);
  }
  const button = doc.getElementById('btnPalette');
  if (button) {
    button.prepend(icon(doc, 'search'));
    button.append(drawKeys(doc, 'mod+k'));
    button.setAttribute('aria-keyshortcuts', 'Meta+K Control+K');
    button.onclick = () => palette.open();
  }
  return palette;
}
