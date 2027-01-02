// The command palette and its actions outside the note screen (#3425), for both the Antigravity app and the browser app.
// Each action presses the button that is there already, so it does the same and is there only when its button is.

import { appActions, isPress } from './app-actions.js';
import { createHelp, helpWords } from './app-help.js';
import { createPalette, nameKeys, usePalette } from './app-palette.js';
import { hintKeys, isOnShow, startShortcuts } from './app-shortcuts.js';
import { createWelcome } from './app-welcome.js';
import { createExportAll } from './export-all.js';
import { createFolderLoad } from './folder-load.js';
import { createKeptTyping } from './kept-typing.js';
import { lessAction, startLess } from './less-on-screen.js';
import { fieldsAction, startFieldsShown } from './note-fields-shown.js';
import { startSwipes, swipesAction } from './note-swipes.js';
import { startPlainSigns } from './plain-signs.js';
import { startProblems } from './problem-report.js';
import { createReminders, remindersAction } from './reminders.js';
import { createResearchOverview } from './research-overview.js';
import { createResearchSwitch } from './research-switch.js';
import { startSpaces } from './spaces-ui.js';
import { isMac, withKeys } from './note-screen-menus.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { actionSource, hereSource, isNote, noteSource, recordSource } from './palette-sources.js';
import { GROUPS } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('appShellActions', {
  goOpenShow: '{words} go open show screen',
  youThereNow: 'You are there now.',
  lightDark: 'Light or dark',
  themeColoursNight: 'theme colours night day mode appearance',
  light: 'Light',
  dark: 'Dark',
  sameDevice: 'The same as this device',
  researchArea: 'Topic',
  topicChangeSwitch: 'topic change switch',
  findScreen: 'Find on this screen',
  searchFilterPage: 'search filter page words',
  allShortcuts: 'All shortcuts',
  keyboardKeysHelp: 'keyboard keys help hotkeys',
  howGuideLearn: 'how to guide learn support question tour welcome',
  note: 'in this note',
  screen: 'on this screen',
});

/* eslint-disable thoughtknot/words-in-a-list -- this is the word list: `named` below makes it from these */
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
  ['go.notes', 'All notes', 'containers workspace', ['lensNotes', 'btn-view-stage2'], { isPlace: true, keys: ['g n'] }],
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
const named = wordsFor(
  'shellActions',
  Object.fromEntries(
    SHELL_ACTIONS.flatMap(([id, label, words]) => [
      [id, label],
      [`${id} words`, words],
    ]),
  ),
);
/* eslint-enable thoughtknot/words-in-a-list */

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
  // The round one stays in sight when the other is scrolled away.
  for (const id of ['btnHelp', 'btnFloatingHelp']) {
    const button = doc.getElementById(id);
    if (button) button.onclick = () => help.open();
  }
  if (globalThis.window?.__TK_UI_PREFS__) (startLess(common), startSwipes(), startFieldsShown());
  startPlainSigns(doc);
  // Asking before the user is signed in would open the sign-in window a second time.
  const offer = () => {
    if (!isReady() || prefs().isSettled?.() === false) return void setTimeout(offer, 1000);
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
function followNoteLinks(doc, { openNote, openSpot }, setStatus) {
  doc.addEventListener?.(
    'click',
    (ev) => {
      const link = ev.target?.closest?.('a[data-note]');
      if (!link) return;
      ev.preventDefault();
      ev.stopPropagation();
      const { note, at } = link.dataset;
      Promise.resolve(at && openSpot ? openSpot(note, at) : openNote(note)).catch((err) => setStatus(err.message));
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
  const make = ([id, , , buttons, { isPlace, group = GROUPS.go, isUnder, ...more } = {}]) => ({
    id,
    scope: 'app',
    group,
    get label() {
      return named(id);
    },
    get words() {
      return isPlace ? say('goOpenShow', { words: named(`${id} words`) }) : named(`${id} words`);
    },
    icon: isPlace ? 'open' : undefined,
    // The keys with Command or Ctrl are read by the screens already.
    isHandled: Boolean(more.keys?.[0].startsWith('mod+')),
    ...more,
    state: () => {
      const el = buttonOf(buttons);
      if (!el || (isUnder && isOverNotes())) return null;
      // Some of these buttons go back when they are pressed twice.
      const isHere = id === 'go.notes' ? isOverNotes() : isPlace && !isOverNotes() && el.classList.contains('active');
      return { off: isHere ? say('youThereNow') : '' };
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
    get label() {
      return say('lightDark');
    },
    get words() {
      return say('themeColoursNight');
    },
    keys: ['alt+shift+t'],
    press: () => {
      const prefs = globalThis.window.__TK_UI_PREFS__;
      const order = ['auto', 'light', 'dark'];
      prefs.setPref('themeMode', order[(order.indexOf(prefs.getPrefs().themeMode) + 1) % 3]);
    },
    icon: 'options',
    state: () => (globalThis.window?.__TK_UI_PREFS__?.setPref ? { off: '' } : null),
    choices: () => [
      { value: 'light', label: say('light') },
      { value: 'dark', label: say('dark') },
      { value: 'auto', label: say('sameDevice') },
    ],
    run: (mode) => globalThis.window.__TK_UI_PREFS__.setPref('themeMode', mode),
  };
  const areas = () => doc.getElementById('topicSelect');
  const area = {
    id: 'app.area',
    scope: 'app',
    group: 'Go to',
    get label() {
      return say('researchArea');
    },
    get words() {
      return say('topicChangeSwitch');
    },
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
    get label() {
      return say('findScreen');
    },
    get words() {
      return say('searchFilterPage');
    },
    keys: ['mod+f'],
    icon: 'search',
    isHandled: true,
    state: () => (globalThis.window?.__TK_FIND_HERE__ && !isOverNotes() ? { off: '' } : null),
    run: () => globalThis.window.__TK_FIND_HERE__(),
  };
  // In a note, the new one belongs in it.
  const withNew = (action) => {
    const { state, run } = action;
    return Object.assign(action, {
      state: () => (isOverNotes() && list.can('note.new') ? { off: '' } : state()),
      run: () => (isOverNotes() && list.can('note.new') ? list.run('note.new') : run()),
    });
  };
  const own = SHELL_ACTIONS.map(make).map((action) => (action.id === 'app.new-note' ? withNew(action) : action));
  let shortcuts = null;
  const keysAction = {
    id: 'app.keys',
    scope: 'app',
    group: 'App',
    get label() {
      return say('allShortcuts');
    },
    get words() {
      return say('keyboardKeysHelp');
    },
    icon: 'options',
    run: () => shortcuts.openSheet(),
  };
  let help = null;
  const helpAction = {
    id: 'app.help',
    scope: 'app',
    group: 'App',
    get label() {
      return helpWords().title;
    },
    get words() {
      return say('howGuideLearn');
    },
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
  // Where the user is signed in. Beside an assistant the steps can't be read as a whole.
  const steps = host.research?.ask ? [createResearchOverview({ doc, ask: host.research.ask, openNote }).action] : [];
  if (globalThis.window && host.research)
    globalThis.window.__TK_RESEARCH__ = createResearchSwitch({ doc, host: host.research, setStatus });
  const screenNow = () =>
    isOverNotes() ? 'notes' : own.find((one) => one.id.startsWith('go.') && one.state()?.off)?.id.slice(3);
  const problems = startProblems({ doc, api: host.api, callTool: host.callTool, setStatus, screenNow });
  const readKey = async (zone) => (await host.api(`/api/core/${zone}/typing-key`)).key;
  const typing = (zone) => createKeptTyping({ readKey }).all(zone);
  const folderLoad = createFolderLoad({ doc, api: host.api, openNote, setStatus, zones: host.zones, typing });
  const spaces = startSpaces({ doc, api: host.api, setStatus, saving: host.saving });
  const copyAll = createExportAll({ doc, api: host.api });
  list.set('shell', [
    ...(spaces ? [spaces.action] : []),
    ...remind,
    ...steps,
    ...own,
    folderLoad.action,
    copyAll.action,
    area,
    find,
    theme,
    lessAction(),
    swipesAction(),
    fieldsAction(),
    ...problems,
    keysAction,
    helpAction,
  ]);
  followNoteLinks(doc, host, setStatus);

  // Over a window that asks for something, such as a passphrase, it stays shut. Settings has a search of its own.
  const canOpen = () => {
    // Each of them, because the page doesn't say which one was opened last.
    const others = [...(doc.querySelectorAll?.('dialog[open]:not(.tk-palette)') || [])];
    // The full view of a drawing has keys of its own too.
    return others.every((one) => one.id === 'notesOverlayDialog') && !isOnShow(doc, '.tk-ink-full');
  };
  // On a phone the screens have no buttons in reach, so they are what it is opened for most.
  const firstGroup = () => (globalThis.window?.matchMedia?.('(max-width: 700px)').matches ? GROUPS.go : null);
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
  if (host.searchRecords) palette.addSource(recordSource({ search: host.searchRecords, open: host.openFound }));
  palette.addSource(
    hereSource({
      // Not every screen can look for words in itself.
      nameOf: () => (isOverNotes() ? say('note') : list.can('app.find') ? say('screen') : null),
      look: async (words) => {
        const why = await list.run(isOverNotes() ? 'note.search' : 'app.find');
        const box = doc.querySelector(isOverNotes() ? '.tk-find-words' : '#filterInput');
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
  for (const id of ['btnFloatingSearch', 'filterTriggerBtn']) {
    const button = doc.getElementById(id);
    if (button) withKeys(button, 'Meta+K Control+K', nameKeys('mod+k')[0].join(isMac() ? '' : '+'));
  }
  return palette;
}
