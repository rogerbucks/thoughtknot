// What the note screen can do, for the one list of actions (#3425). Each action presses the control that is on the
// screen already. So it asks the same questions, can be undone the same way, and is there only when its control is:
// an assistant's window gets nothing here that it has no button for.
//
// To add one, give the `data-k` of its control. The test fails when a control has another name or is gone.

import { appActions } from './app-actions.js';

const CHOOSE = 'Choose an item first.';

const LAYOUT = Object.freeze(['layout', 'p-layout']);
const OPTIONS = Object.freeze({ in: ['options', 'p-options'], panel: 'options' });

/**
 * id, what it does, other words for it, its control, and more. Of several controls, the one on show is pressed.
 * `in` is the button that has to be there too, and `panel` what it opens first. `startOf` finds the rows to choose from.
 */
export const NOTE_ACTIONS = Object.freeze([
  ['undo', 'Undo', 'back mistake', 'more-undo', { keys: ['mod+z'], isHandled: true, none: 'Nothing to undo yet.' }],
  [
    'redo',
    'Redo',
    'again forward',
    'more-redo',
    { keys: ['mod+shift+z'], isHandled: true, none: 'Nothing to redo yet.' },
  ],
  ['changes', 'Recent changes', 'history earlier log', 'more-changes'],
  ['add', 'Add to this note', 'new create insert text photo group tab', ['add', 'p-add']],
  ['draw', 'Draw', 'pen ink sketch', ['pen', 'p-pen']],
  ['search', 'Search', 'find filter words', ['search', 'p-search']],
  ['layout', 'Layout', 'view arrange show as', null, { in: LAYOUT, startOf: 'layout-' }],
  ['tidy', 'Tidy up the map', 'arrange auto layout', null, { in: LAYOUT, startOf: 'tidy-' }],
  ['fields', 'Fields to show', 'columns properties', 'options-fields', OPTIONS],
  ['sort', 'Sort', 'order arrange', 'options-sort', OPTIONS],
  ['filter', 'Filter', 'show only hide', 'options-filter', OPTIONS],
  ['colours', 'Colour by', 'colors rules highlight', 'options-colours', OPTIONS],
  ['calm', 'Calm view', 'focus quiet just the words', 'look-calm'],
  ['details', 'Details', 'inspector information side panel', 'more-details'],
  ['timeline', 'Timeline', 'animate time effects', 'more-timeline'],
  ['timeline-play', 'Play or pause the timeline', 'start stop', 'tl-play', { keys: ['space'], isHandled: true }],
  ['timeline-moment', 'Add a moment to the timeline', 'stop marker present', 'tl-add-moment'],
  ['drawings', 'Show all drawings', 'ink hide', 'more-ink-all'],
  ['zoom-in', 'Zoom in on the note', 'bigger larger', 'more-zoomIn'],
  ['zoom-out', 'Zoom out of the note', 'smaller', 'more-zoomOut'],
  ['fit', 'Fit it all in', 'zoom whole', 'more-fit'],
  ['full-screen', 'Full screen', 'big maximise', 'more-fullscreen'],
  ['edit', 'Edit the words of this note', 'write change text', 'note-edit'],
  ['used', 'Where this note is used', 'links places', 'note-used'],
  ['freeze', 'Freeze a copy', 'snapshot keep', 'more-freeze', { isUserOnly: true }],
  ['export', 'Save the table as a file', 'csv export download', 'more-export', { isUserOnly: true }],
  ['archive', 'Archive this note', 'put away', 'note-archive', { isRisky: true }],
  ['delete', 'Delete this note', 'remove bin', 'note-delete', { isRisky: true }],
  ['loose', 'Not in any note', 'orphans lost unplaced', 'more-loose'],
  ['bin', 'Bin', 'deleted restore recover trash', 'more-bin'],
]);

/** The same, for the selected item. */
export const ITEM_ACTIONS = Object.freeze([
  ['edit', 'Edit the words', 'write change text rename', 'item-edit', { keys: ['enter', 'f2'], isHandled: true }],
  ['open', 'Open', 'full view', 'item-open', { keys: ['mod+enter'], isHandled: true }],
  ['check', 'Checked', 'tick approve official untick', 'item-check', { isUserOnly: true }],
  ['earlier', 'Move earlier', 'order up left', 'item-order-earlier', { keys: ['alt+arrowup'], isHandled: true }],
  ['later', 'Move later', 'order down right', 'item-order-later', { keys: ['alt+arrowdown'], isHandled: true }],
  ['select', 'Select several', 'pick many', 'item-pick', { isUserOnly: true }],
  ['used', 'Where it is used', 'links places', 'item-used'],
  ['archive', 'Archive', 'put away', 'item-archive', { isRisky: true }],
  ['delete', 'Delete', 'remove bin ungroup', 'item-bar-delete', { isRisky: true }],
]);

/** Keys that work on a selected item and have no control of their own. */
const KEYS_ONLY = Object.freeze([
  ['wider', 'Make it wider', 'alt+shift+arrowright'],
  ['narrower', 'Make it narrower', 'alt+shift+arrowleft'],
  ['taller', 'Make it taller', 'alt+shift+arrowdown'],
  ['shorter', 'Make it shorter', 'alt+shift+arrowup'],
]);

/** Gives the list what this screen can do. */
export function offerNoteActions(ctx, list = appActions) {
  const { ui, local, hostEl } = ctx;
  const isShown = () => Boolean(hostEl.getClientRects?.().length) && Boolean(ctx.screen?.lastView);
  // The rows of the last selected item stay in their closed panel after it is let go.
  const hasItem = () => Boolean(local.selectedNodeId) && !local.picked && ui.itemBar.hidden === false;
  const control = (keys) => {
    const all = [keys].flat().flatMap((key) => hostEl.querySelector?.(`[data-k="${key}"]`) || []);
    return all.find((el) => el.offsetParent) || all[0] || null;
  };
  const press = (el) => el.onclick({ stopPropagation() {}, preventDefault() {}, target: el, currentTarget: el });
  const rowsOf = (start) => {
    const all = [...(hostEl.querySelectorAll?.('.tk-nm-row') || [])];
    return all.filter((el) => el.dataset.k?.startsWith(start) && !el.disabled);
  };
  const nameOf = (el) => el.querySelector('.tk-nm-label').textContent;
  const make = (scope, group) => (row) => {
    const [name, label, words, keysOf, { startOf, panel, in: button, none, isUserOnly, ...more } = {}] = row;
    const state = () => {
      if (!isShown() || (isUserOnly && !ctx.userApi())) return null;
      if (scope === 'note.item' && !hasItem()) return { off: CHOOSE };
      if (button && !control(button)) return null;
      if (startOf) return rowsOf(startOf).length > 0 ? { off: '' } : null;
      const el = control(keysOf);
      return el ? { off: el.disabled ? none || 'Not possible just now.' : '' } : null;
    };
    const run = (choice) => {
      if (startOf) return press(rowsOf(startOf).find((el) => el.dataset.k === choice));
      if (panel && ctx.screen.panels.current() !== panel) press(control(button));
      return press(control(keysOf));
    };
    const choices = startOf && (() => rowsOf(startOf).map((el) => ({ value: el.dataset.k, label: nameOf(el) })));
    return { id: `${scope}.${name}`, scope, group, label, words, ...more, ...(choices && { choices }), state, run };
  };
  const forKeys = ([name, label, keys]) => ({
    id: `note.item.${name}`,
    scope: 'note.item',
    group: 'The selected item',
    label,
    keys: [keys],
    isHandled: true,
  });
  return list.set('note', [
    ...ITEM_ACTIONS.map(make('note.item', 'The selected item')),
    ...KEYS_ONLY.map(forKeys),
    ...NOTE_ACTIONS.map(make('note', 'This note')),
  ]);
}
