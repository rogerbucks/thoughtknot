// What the note screen can do, for the one list of actions (#3425). Each action presses the control that is on the
// screen already. So it asks the same questions, can be undone the same way, and is there only when its control is:
// an assistant's window gets nothing here that it has no button for.
//
// To add one, give the `data-k` of its control. The test fails when a control has another name or is gone.

import { appActions } from './app-actions.js';
import { hintKeys } from './app-shortcuts.js';
import { GROUPS } from './common-words.js';
import { changeSort } from './note-options.js';
import { CHECKED, NAME } from './note-rules.js';
import { SLASH_COMMANDS } from './slash-commands.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteActionsSay', {
  choose: 'Choose an item first.',
  notNow: 'Not possible just now.',
  sort: 'Sort by',
  sortWords: 'order arrange',
});

const LAYOUT = Object.freeze(['layout', 'p-layout']);
const OPTIONS = Object.freeze({ in: ['options', 'p-options'], panel: 'options' });

/* eslint-disable thoughtknot/words-in-a-list -- this is the word list: `named` below makes it from these */
/**
 * id, what it does, other words for it, its control, and more. Of several controls, the one on show is pressed.
 * `in` is the button that has to be there too, and `panel` what it opens first. `startOf` finds the rows to choose from.
 */
export const NOTE_ACTIONS = Object.freeze([
  ['new', 'New note in this note', 'create write', 'add-note'],
  ['add', 'Add to this note', 'new create insert text photo group tab', ['add', 'p-add']],
  [
    'place',
    'Show a note in the words',
    'embed insert table chart note view',
    'add-place',
    { in: ['add', 'p-add'], panel: 'add' },
  ],
  ['draw', 'Draw', 'pen ink sketch', ['pen', 'p-pen'], { keys: ['d'] }],
  // On a phone the other search button opens the palette, so it is not pressed from there. Its key is with `app.find`.
  ['search', 'Search in this note', 'find words match', 'search'],
  ['search-all', 'Search all notes', 'find filter everywhere', 'find-all'],
  ['layout', 'Layout', 'view arrange show as', null, { in: LAYOUT, startOf: 'layout-', keys: ['l'] }],
  ['tidy', 'Tidy up the canvas', 'arrange auto layout', null, { in: LAYOUT, startOf: 'tidy-' }],
  ['undo', 'Undo', 'back mistake', 'more-undo', { keys: ['mod+z'], isHandled: true, none: 'Nothing to undo yet.' }],
  [
    'redo',
    'Redo',
    'again forward',
    'more-redo',
    { keys: ['mod+shift+z'], isHandled: true, none: 'Nothing to redo yet.' },
  ],
  ['steps', 'Undo or redo several', 'back far list changes', 'more-steps', { none: 'Nothing to undo yet.' }],
  ['review', 'Check what assistants changed', 'approve accept waiting keep reject baseline', 'more-review'],
  ['history', 'History', 'recent changes earlier log who when why version', 'more-history'],
  ['note-history', 'History of this note', 'changes earlier versions who when', 'note-history'],
  ['fields', 'Fields to show', 'columns properties', 'options-fields', OPTIONS],
  ['sort', 'Sorting rules', 'order arrange sort then by', 'options-sort', OPTIONS],
  ['filter', 'Filter', 'show only hide', 'options-filter', { ...OPTIONS, keys: ['f'] }],
  ['theme', 'Theme', 'style look colors chalkboard notebook blueprint', 'look-theme', OPTIONS],
  [
    'background',
    'Background',
    'paint colour color fade sky behind dark light night',
    'look-ground',
    { ...OPTIONS, keys: ['b'] },
  ],
  ['colours', 'Colour by', 'colors rules highlight', 'options-colours', OPTIONS],
  ['calm', 'Calm view', 'focus quiet just the words', 'look-calm'],
  ['details', 'Details', 'inspector information side panel', 'more-details'],
  ['timeline', 'Timeline', 'animate time effects', 'more-timeline'],
  ['timeline-play', 'Play or pause the timeline', 'start stop', 'tl-play', { keys: ['space'], isHandled: true }],
  ['timeline-moment', 'Add a moment to the timeline', 'stop marker present', 'tl-add-moment'],
  ['motion', 'Pause or play what moves', 'stop animation still moving lines', 'motion'],
  ['present', 'Present', 'show slides tour moments full screen', ['present', 'p-present']],
  [
    'join',
    'Join the picked drawings',
    'group combine one drawing',
    'ink-join',
    { keys: ['mod+g'], isHandled: true, isUserOnly: true },
  ],
  [
    'split',
    'Split the drawing into parts',
    'cut fragment separate ungroup loop',
    ['full-split', 'ink-split'],
    { keys: ['mod+shift+g'], isHandled: true, isUserOnly: true },
  ],
  [
    'merge',
    'Merge the picked shapes',
    'union fragment overlap intersect subtract cut out exclude combine',
    'ink-merge',
    { isUserOnly: true },
  ],
  ['drawings', 'Show all drawings', 'ink hide', 'more-ink-all'],
  ['zoom-in', 'Zoom in on the note', 'bigger larger', 'more-zoomIn'],
  ['zoom-out', 'Zoom out of the note', 'smaller', 'more-zoomOut'],
  ['fit', 'Fit it all in', 'zoom whole see all of it canvas', 'more-fit'],
  ['full-screen', 'Full screen', 'big maximise', 'more-fullscreen'],
  ['edit', 'Edit the words of this note', 'write change text', 'note-edit'],
  ['used', 'Where this note is used', 'links places', 'note-used'],
  ['link', 'Copy link to this note', 'share address url', 'note-link', { keys: ['alt+shift+c'] }],
  ['freeze', 'Freeze a copy', 'snapshot keep', 'more-freeze', { isUserOnly: true }],
  ['copy', 'Print or save a copy', 'pdf markdown image png export download paper', 'more-copy', { isUserOnly: true }],
  ['export', 'Save the table as a file', 'csv export download', 'more-export', { isUserOnly: true }],
  ['archive', 'Archive this note', 'put away', 'note-archive', { isRisky: true }],
  ['delete', 'Delete this note', 'remove bin', 'note-delete', { isRisky: true }],
  [
    'reason',
    'Add a reason to this note',
    'why how we got here source evidence companion',
    'note-reason',
    { isUserOnly: true },
  ],
  ['reasons', 'How we got here: beside the note', 'why companion reasons side by side show', 'why-where-beside'],
  ['reasons-inside', 'How we got here: inside the note', 'why companion reasons show', 'why-where-inside'],
  ['reasons-off', 'How we got here: off', 'why companion reasons hide', 'why-where-none'],
  ['comments', 'Comment on this note', 'remark annotate discuss reply', 'note-comments'],
  ['remind', 'Remind me about this note', 'reminder later nudge bell review', 'note-remind'],
  ['to-do', 'Still to do', 'tasks todo open list tick checklist', 'more-to-do'],
  ['loose', 'Not in any note', 'orphans lost unplaced', 'more-loose'],
  ['bin', 'Bin', 'deleted restore recover trash', 'more-bin'],
]);

/** The same, for the selected item. */
export const ITEM_ACTIONS = Object.freeze([
  ['slides', 'On slides', 'present skip start keep', 'item-slides', { isUserOnly: true }],
  ['edit', 'Edit the words', 'write change text rename', 'item-edit', { keys: ['f2'], isHandled: true }],
  ['open', 'Open', 'full view', 'item-open', { keys: ['enter', 'mod+enter'], isHandled: true }],
  ['check', 'Checked', 'tick approve official untick', 'item-check', { isUserOnly: true, keys: ['c'] }],
  ['style', 'Style', 'colour color fill size look', 'item-style', { isUserOnly: true }],
  ['paint', 'Copy this style to other items', 'format painter brush look', 'item-paint', { isUserOnly: true }],
  ['earlier', 'Move earlier', 'order up left', 'item-order-earlier', { keys: ['alt+arrowup'], isHandled: true }],
  ['later', 'Move later', 'order down right', 'item-order-later', { keys: ['alt+arrowdown'], isHandled: true }],
  [
    'move',
    'Move to another note',
    'put inside into folder take',
    'item-inside',
    { isUserOnly: true, in: 'item-more', panel: 'item', keys: ['m'] },
  ],
  ['select', 'Select several', 'pick many', 'item-pick', { isUserOnly: true }],
  ['comment', 'Comment on it', 'remark annotate discuss reply', 'item-comments'],
  ['used', 'Where it is used', 'links places', 'item-used'],
  ['link', 'Copy link to this item', 'share address url', 'item-link'],
  ['export', 'Save the table as a file', 'csv export download data', 'item-export', { isUserOnly: true }],
  ['archive', 'Archive', 'put away', 'item-archive', { isRisky: true }],
  ['delete', 'Delete', 'remove bin ungroup', 'item-bar-delete', { isRisky: true, keys: ['backspace', 'delete'] }],
]);

/** Pictures for the list, by the last part of the id. */
const PICTURES = Object.freeze({
  undo: 'back',
  review: 'check',
  history: 'restart',
  'note-history': 'restart',
  add: 'add',
  insert: 'add',
  draw: 'pen',
  search: 'search',
  layout: 'layout',
  tidy: 'layout',
  fields: 'options',
  sort: 'options',
  'sort-by': 'options',
  new: 'add',
  filter: 'options',
  colours: 'highlight',
  details: 'details',
  drawings: 'pen',
  join: 'join',
  merge: 'merge',
  split: 'split',
  edit: 'edit',
  open: 'open',
  check: 'check',
  'to-do': 'check',
  remind: 'bell',
  comments: 'comment',
  comment: 'comment',
  earlier: 'up',
  later: 'down',
  move: 'open',
  used: 'link',
  link: 'link',
  span: 'size',
  theme: 'style',
  background: 'style',
  style: 'style',
  paint: 'painter',
  archive: 'bin',
  delete: 'bin',
  bin: 'bin',
  drop: 'bin',
});

/** Keys that work on a selected item and have no control of their own. */
const KEYS_ONLY = Object.freeze([
  ['wider', 'Make it wider', 'alt+shift+arrowright'],
  ['narrower', 'Make it narrower', 'alt+shift+arrowleft'],
  ['taller', 'Make it taller', 'alt+shift+arrowdown'],
  ['shorter', 'Make it shorter', 'alt+shift+arrowup'],
  ['turn-right', 'Turn it to the right on a canvas', '.'],
  ['turn-left', 'Turn it to the left on a canvas', ','],
  ['order-forward', 'Bring a drawing forward', ']'],
  ['order-backward', 'Send a drawing backward', '['],
  ['order-front', 'Bring a drawing to the front', '}'],
  ['order-back', 'Send a drawing to the back', '{'],
]);

/**
 * What the older list of / commands does and no button does: id, what it does, other words for it, and the command. Of
 * several commands one is chosen, each with its name here.
 */
export const COMMAND_ACTIONS = Object.freeze([
  [
    'note.insert',
    'Add',
    'new create insert make',
    {
      text: 'Text',
      note: 'A note inside this one',
      group: 'A group with a heading',
      media: 'A photo, video or sound',
      data: 'Data',
      map: 'A canvas',
      'tab-add': 'A tab',
    },
  ],
  [
    'note.look',
    'How items look',
    'chrome frame border style nesting',
    { unbounded: 'Plain', whisper: 'Thin lines', boxed: 'Boxes', flush: 'Full width', indented: 'Set in' },
  ],
  [
    'note.item.span',
    'Size in the grid',
    'span width wide big',
    { 'span-1x1': 'One square', 'span-2x1': 'Two squares wide', 'span-2x2': 'Two by two squares' },
  ],
  ['note.tab-out', 'Take the open tab out', 'tear off column split', 'tab-tearoff'],
  ['note.keep', 'Keep this temporary note', 'save promote', 'save'],
  ['note.drop', 'Put this temporary note in the bin', 'close discard', 'close', { isRisky: true }],
  ['note.revert', 'Go back to the version before', 'revert earlier restore', 'revert', { isRisky: true }],
]);

const wordsIn = (scope, rows) =>
  rows.flatMap(([id, label, words, , { none } = {}]) => [
    [`${scope}${id}`, label],
    [`${scope}${id} words`, words],
    ...(none ? [[`${scope}${id} none`, none]] : []),
  ]);
const named = wordsFor(
  'noteActions',
  Object.fromEntries([
    ...wordsIn('note.', NOTE_ACTIONS),
    ...wordsIn('note.item.', ITEM_ACTIONS),
    ...KEYS_ONLY.map(([id, label]) => [`note.item.${id}`, label]),
    ...wordsIn('', COMMAND_ACTIONS),
    ...COMMAND_ACTIONS.flatMap(([id, , , which]) =>
      typeof which === 'string' ? [] : Object.entries(which).map(([value, name]) => [`${id} ${value}`, name]),
    ),
  ]),
);
/** Gives an action its label and its other words, in the language of the user each time they are read. */
const withWords = (action) =>
  Object.defineProperties(action, {
    label: { enumerable: true, get: () => named(action.id) },
    words: {
      enumerable: true,
      get: () => (named.has(`${action.id} words`) ? named(`${action.id} words`) : undefined),
    },
  });
/* eslint-enable thoughtknot/words-in-a-list */

/** Gives the list what this screen can do. */
export function offerNoteActions(ctx, list = appActions) {
  const { ui, local, hostEl } = ctx;
  const isShown = () => Boolean(hostEl.getClientRects?.().length) && Boolean(ctx.screen?.lastView);
  // The rows of the last selected item stay in their closed panel after it is let go.
  const hasItem = () => Boolean(local.selectedNodeId) && !local.picked && ui.itemBar.hidden === false;
  /** The rows of the More menu can be from before the last change, because it is filled when it is needed. */
  const fillMore = () => ctx.screen?.isMoreOld && ctx.screen.fill.more();
  const control = (keys) => {
    fillMore();
    const all = [keys].flat().flatMap((key) => hostEl.querySelector?.(`[data-k="${key}"]`) || []);
    return all.find((el) => el.offsetParent) || all[0] || null;
  };
  const press = (el) => {
    const { panels } = ctx.screen;
    // The search button opens the palette, and here the search in this note is asked for.
    if (el.dataset.k === 'search') return ctx.screen.find.open();
    // Its button closes a panel that is open already, and here it is asked for.
    if (el.dataset.panel && el.dataset.panel === panels.current()) panels.close({ refocus: false });
    return el.onclick({ stopPropagation() {}, preventDefault() {}, target: el, currentTarget: el });
  };
  const rowsOf = (start) => {
    fillMore();
    const all = [...(hostEl.querySelectorAll?.('.tk-nm-row') || [])];
    return all.filter((el) => el.dataset.k?.startsWith(start) && !el.disabled);
  };
  const nameOf = (el) => el.querySelector('.tk-nm-label').textContent;
  const make = (scope, group) => (row) => {
    const [name, , , keysOf, { startOf, panel, in: button, none, isUserOnly, ...more } = {}] = row;
    const id = `${scope}.${name}`;
    const state = () => {
      if (!isShown() || (isUserOnly && !ctx.userApi())) return null;
      if (scope === 'note.item' && !hasItem()) return { off: say('choose') };
      if (button && !control(button)) return null;
      if (startOf) return rowsOf(startOf).length > 0 ? { off: '' } : null;
      const el = control(keysOf);
      return el ? { off: el.disabled ? (none ? named(`${id} none`) : say('notNow')) : '' } : null;
    };
    const run = (choice) => {
      if (startOf) return press(rowsOf(startOf).find((el) => el.dataset.k === choice));
      if (panel && ctx.screen.panels.current() !== panel) press(control(button));
      return press(control(keysOf));
    };
    const choices = startOf && (() => rowsOf(startOf).map((el) => ({ value: el.dataset.k, label: nameOf(el) })));
    return withWords({ id, scope, group, ...more, ...(choices && { choices }), state, run });
  };
  const forKeys = ([name, , keys]) =>
    withWords({
      id: `note.item.${name}`,
      scope: 'note.item',
      group: 'The selected item',
      keys: [keys],
      isHandled: true,
    });
  const forCommand = ([id, , , which, more]) => {
    const isOfItem = id.startsWith('note.item.');
    const isList = typeof which !== 'string';
    return withWords({
      id,
      scope: isOfItem ? 'note.item' : 'note',
      group: isOfItem ? 'The selected item' : 'This note',
      ...more,
      ...(isList && { choices: () => Object.keys(which).map((value) => ({ value, label: named(`${id} ${value}`) })) }),
      state: () => {
        if (!isShown()) return null;
        return { off: isOfItem && !hasItem() ? say('choose') : '' };
      },
      run: (choice) => ctx.slashPalette.run(SLASH_COMMANDS.find((one) => one.id === (isList ? choice : which))),
    });
  };
  const sortFields = () => [NAME, ...(local.fields || []), CHECKED];
  const sort = {
    id: 'note.sort-by',
    scope: 'note',
    group: 'This note',
    get label() {
      return say('sort');
    },
    get words() {
      return say('sortWords');
    },
    keys: ['s'],
    state: () => (isShown() && control(OPTIONS.in) ? { off: '' } : null),
    choices: () => sortFields().map(({ id, name }) => ({ value: id, label: name })),
    run: (id) => {
      const field = sortFields().find((one) => one.id === id);
      return changeSort(ctx, local.activeContainerId, () => [{ field, part: null, down: false }]);
    },
  };
  const all = [
    ...ITEM_ACTIONS.map(make('note.item', GROUPS.item)),
    ...KEYS_ONLY.map(forKeys),
    ...NOTE_ACTIONS.map(make('note', GROUPS.note)),
    sort,
    ...COMMAND_ACTIONS.map(forCommand),
  ];
  return list.set(
    'note',
    all.map((action) => Object.assign(action, { icon: action.icon ?? PICTURES[action.id.split('.').at(-1)] })),
  );
}

/** Shows the keys on the controls of this screen that have one, each time they are drawn. */
export function hintNoteKeys({ hostEl }) {
  for (const [, , , controls, { keys, in: button, isHandled } = {}] of [...NOTE_ACTIONS, ...ITEM_ACTIONS]) {
    if (!keys || isHandled) continue;
    for (const key of [controls ?? button].flat()) hintKeys(hostEl.querySelector?.(`[data-k="${key}"]`), keys);
  }
}
