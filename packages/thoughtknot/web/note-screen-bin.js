// The Bin, and the items that are not in any note (#3359). Only the user can see them, never an assistant.

import { countParts, linksLost, partRow, saidAfterEmptying, sizeOfParts, stillEmptying } from './note-data-bin.js';
import { addExisting, listExistingToAdd } from './note-screen-add.js';
import { barButton, mk, renderElsewhere } from './note-screen-menus.js';
import { putBack } from './note-screen-remove.js';
import { isAllAreas } from './research-scope.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { region } from './region.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenBin', {
  ofRow: 'The note of {title}',
  deletedItemsStay: 'Deleted items stay here with their links, highlights and drawings.',
  binEmpty: 'The Bin is empty.',
  theseUsedInside: 'These used to be inside a note and now are in none.',
  everythingNoteStill: 'Everything that was in a note still is.',
  onlyItemItself: 'Only the item itself can come back.',
  show: 'Show',
  couldNotPut: 'That could not be put back: {message}',
  putBack: 'Put back {what}',
  putBack2: 'Put back',
  putFieldBack: 'Put the field {name} back.',
  putFieldBack2: 'Put the field {name} back',
  lastChanged: 'Last changed {day}.',
  open: 'Open {title}',
  open2: 'Open',
  putNote: 'Put {what} in this note',
  putHere: 'Put here',
  emptyBin: 'Empty the Bin',
  binCouldNot: 'The Bin could not be emptied: {message}',
  keepThem: 'Keep them',
  onlyYouCan: 'Only you can see this, so it opens in ThoughtKnot and not beside an assistant.',
  gettingList: 'Getting the list.',
  listCouldNot: 'The list could not be opened: {message}',
  from: 'From {notes}.',
  fromMore: 'From {one}, {two} and others.',
  deleted: 'Deleted {day}.',
  deletedByAi: 'Deleted {day} by an AI tool.',
  held: { one: 'Held {count} item.', other: 'Held {count} items.' },
  items: { one: '{count} item', other: '{count} items' },
  fields: { one: '{count} field', other: '{count} fields' },
  fieldDeleted: 'Field. Deleted {day}.',
  heldValues: { one: 'Held values of {count} note.', other: 'Held values of {count} notes.' },
  removedGood: '{what} removed for good.',
  stayed: {
    one: '{count} item stayed, because a frozen copy in another note still shows it.',
    other: '{count} items stayed, because a frozen copy in another note still shows them.',
  },
  mediaStayed: {
    one: '{count} of their photos or files stayed, because a frozen copy may need it.',
    other: '{count} of their photos or files stayed, because a frozen copy may need them.',
  },
  filesLeft: {
    one: '{count} file could not be removed. Opening the Bin tries again.',
    other: '{count} files could not be removed. Opening the Bin tries again.',
  },
  removeGood: 'Remove {what} for good',
  removeGoodCan: 'Remove {what} for good? This can’t be undone.',
  backups: 'Backups and exports made before now still hold them, until you delete those.',
  look: 'Look in {places}.',
  frozen: 'Frozen copies of other notes keep what they showed.',
  lost: {
    one: 'A note shows a frozen copy of a table that is in the Bin. That copy goes too.',
    other: 'Notes show {count} frozen copies of tables that are in the Bin. Those copies go too.',
  },
  old: {
    one: 'A frozen copy of a table that no note shows any more goes too. Undo can’t bring it back after that.',
    other: '{count} frozen copies of tables that no note shows any more go too. Undo can’t bring them back after that.',
  },
  views: {
    one: 'A saved view in another note shows what is in one of these. That view goes too, with changes to it that you have not saved.',
    other:
      '{count} saved views in other notes show what is in these. Those views go too, with changes to them that you have not saved.',
  },
  olderOnesNot: { one: '{count} older one not shown.', other: '{count} older ones not shown.' },
});

const LISTS = Object.freeze({
  bin: {
    path: '/bin',
    get intro() {
      return say('deletedItemsStay');
    },
    get empty() {
      return say('binEmpty');
    },
  },
  loose: {
    path: '/bin/not-in-any-note',
    get intro() {
      return say('theseUsedInside');
    },
    get empty() {
      return say('everythingNoteStill');
    },
  },
});

const day = (iso) => region().dayOfInstant(iso);

/** Says where a deleted item was and when it went, so two with one name can be told apart. */
export function describeDeleted(item) {
  const from = [...new Set((item.was_in || []).map((n) => n.title || untitled()))];
  const words = [];
  if (from.length > 2) words.push(say('fromMore', { one: from[0], two: from[1] }));
  else if (from.length > 0) words.push(say('from', { notes: region().list(from) }));
  words.push(say(item.deleted_by === 'ai' ? 'deletedByAi' : 'deleted', { day: day(item.deleted_at) }));
  if (item.held > 0) words.push(say('held', { count: item.held }));
  if (!item.complete) words.push(say('onlyItemItself'));
  return words.join(' ');
}

function itemRow(doc, { title, hint, button }) {
  const row = mk(doc, 'li', 'tk-bin-row');
  const words = mk(doc, 'div', 'tk-bin-words');
  words.append(mk(doc, 'span', 'tk-bin-title', title || untitled()), mk(doc, 'span', 'tk-bin-hint', hint));
  row.append(words, ...(button ? [button] : []));
  return row;
}

function deletedRow(ctx, screen, item) {
  const { doc, hostEl } = ctx;
  const press = async () => {
    try {
      const message = await putBack(ctx, item);
      const more = [{ label: say('show'), run: () => screen.run(() => ctx.openNote(item.id)) }];
      showUndoToast({ doc, hostEl, message, more, durationMs: 10_000 });
    } catch (err) {
      ctx.setStatus(say('couldNotPut', { message: err.message }));
    }
    await openList(ctx, screen, 'bin');
  };
  const label = say('putBack', { what: item.title || untitled() });
  const button = barButton(doc, { key: `back-${item.id}`, label, text: say('putBack2'), run: () => void press() });
  const title = item.kind === 'row_note' ? say('ofRow', { title: item.title || untitled() }) : item.title;
  return itemRow(doc, { title, hint: describeDeleted(item), button });
}

/** A deleted field, with what it had on every note. */
function fieldRow(ctx, screen, field) {
  const { doc, hostEl } = ctx;
  const press = async () => {
    try {
      const url = `${ctx.coreBase()}/fields/${encodeURIComponent(field.id)}/put-back`;
      const out = await ctx.userApi()(url, { method: 'POST', body: {} });
      await ctx.loadStage();
      showUndoToast({ doc, hostEl, message: say('putFieldBack', { name: out.field.name }), durationMs: 10_000 });
    } catch (err) {
      ctx.setStatus(say('couldNotPut', { message: err.message }));
    }
    await openList(ctx, screen, 'bin');
  };
  const label = say('putFieldBack2', { name: field.name });
  const button = barButton(doc, { key: `back-${field.id}`, label, text: say('putBack2'), run: () => void press() });
  const gone = say('fieldDeleted', { day: day(field.deleted_at) });
  const hint = field.used > 0 ? `${gone} ${say('heldValues', { count: field.used })}` : gone;
  return itemRow(doc, { title: field.name, hint, button });
}

function looseRow(ctx, screen, item) {
  const { doc, local } = ctx;
  const row = itemRow(doc, { title: item.title, hint: say('lastChanged', { day: day(item.updated_at) }) });
  const open = () => screen.run(() => ctx.openNote(item.id));
  row.append(
    barButton(doc, {
      key: `loose-open-${item.id}`,
      label: say('open', { title: item.title }),
      text: say('open2'),
      run: open,
    }),
  );
  const here = local.activeContainerId;
  const node = isAllAreas(here) ? null : listExistingToAdd(local, here).find((n) => n.id === item.id);
  if (node && screen.canHoldHere()) {
    const add = () => screen.run(() => addExisting(ctx, node));
    const label = say('putNote', { what: item.title || untitled() });
    row.append(barButton(doc, { key: `loose-add-${item.id}`, label, text: say('putHere'), run: add }));
  }
  return row;
}

const some = (count) => say('items', { count });
const both = (items, fields, parts = {}) => {
  const words = fields > 0 ? say('fields', { count: fields }) : '';
  const more = countParts(parts);
  return region().list([items > 0 || (!words && more.length === 0) ? some(items) : '', words, ...more].filter(Boolean));
};

/** What to say after the bin was emptied. */
export function describeEmptied(out) {
  const { removed, kept, media_kept: media = 0, files_left: left, fields = 0 } = out;
  const words = [say('removedGood', { what: both(removed, fields, out) })];
  if (kept > 0) words.push(say('stayed', { count: kept }));
  if (media > 0) words.push(say('mediaStayed', { count: media }));
  if (left > 0) words.push(say('filesLeft', { count: left }));
  words.push(...saidAfterEmptying(out));
  return words.join(' ');
}

/** The one thing that can’t be undone, so the first press only asks, and the second is on another button. */
function emptyRow(
  ctx,
  screen,
  { count, as_at, fields = [], parts = [], links = 0, views = 0, backups = [], ...copies },
) {
  const { frozen_copies: frozen = 0, lost_copies: lost = 0, old_copies: old = 0 } = copies;
  const { doc, hostEl } = ctx;
  const all = both(count, fields.length, sizeOfParts(parts));
  const box = mk(doc, 'div', 'tk-bin-empty');
  const start = () => {
    box.textContent = '';
    box.removeAttribute('role');
    box.append(barButton(doc, { key: 'bin-empty', label: say('emptyBin'), text: say('emptyBin'), run: () => ask() }));
  };
  const empty = async () => {
    try {
      const url = `${ctx.coreBase()}/bin/empty`;
      const out = await ctx.userApi()(url, { method: 'POST', body: { as_at } });
      showUndoToast({ doc, hostEl, message: describeEmptied(out), durationMs: 10_000 });
      // A column that is gone takes its filter with it, so the notes are read again.
      await ctx.loadStage();
    } catch (err) {
      ctx.setStatus(say('binCouldNot', { message: err.message }));
    }
    await openList(ctx, screen, 'bin');
  };
  const ask = () => {
    box.textContent = '';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', say('emptyBin'));
    const note = [say('backups')];
    if (backups.length > 0) note.push(say('look', { places: region().list(backups) }));
    if (links > 0) note.push(linksLost(links));
    if (views > 0) note.push(say('views', { count: views }));
    if (frozen > 0) note.push(say('frozen'));
    if (lost > 0) note.push(say('lost', { count: lost }));
    if (old > 0) note.push(say('old', { count: old }));
    const sure = say('removeGood', { what: all });
    const keep = barButton(doc, { key: 'bin-empty-keep', label: say('keepThem'), text: say('keepThem'), run: start });
    box.append(
      mk(doc, 'p', 'tk-bin-ask', say('removeGoodCan', { what: all })),
      mk(doc, 'p', 'tk-nm-note', note.join(' ')),
      barButton(doc, { key: 'bin-empty-yes', label: sure, text: sure, cls: 'tk-bin-sure', run: () => void empty() }),
      keep,
    );
    keep.focus?.();
  };
  start();
  return box;
}

/** Opens one of the two lists, and reads it afresh each time. */
export async function openList(ctx, screen, key) {
  const { doc } = ctx;
  const { path, intro, empty } = LISTS[key];
  const body = screen.body[key];
  const again = screen.panels.current() === key;
  if (!again) body.textContent = '';
  if (!ctx.userApi()) {
    const text = say('onlyYouCan');
    renderElsewhere(doc, body, { text, url: ctx.checkUrl(ctx.local.activeContainerId), key: `${key}-open` });
    return void screen.panels.open(key, screen.moreButton());
  }
  if (!again) {
    body.append(mk(doc, 'p', 'tk-nm-note', say('gettingList')));
    screen.panels.open(key, screen.moreButton());
  }
  const parts = [];
  try {
    const base = ctx.coreBase();
    const answer = await ctx.userApi()(`${base}${path}`);
    if (base !== ctx.coreBase()) return;
    const { count, items, fields = [], parts: inTables = [], emptying = false } = answer;
    const list = mk(doc, 'ul', 'tk-bin-list');
    list.append(...items.map((item) => (key === 'bin' ? deletedRow : looseRow)(ctx, screen, item)));
    list.append(...fields.map((field) => fieldRow(ctx, screen, field)));
    const how = { row: itemRow, again: () => openList(ctx, screen, key) };
    list.append(...inTables.map((part) => partRow(ctx, part, how)));
    const shown = items.length + fields.length + inTables.length;
    parts.push(mk(doc, 'p', 'tk-nm-note', shown > 0 ? intro : empty), list);
    if (count > items.length)
      parts.push(mk(doc, 'p', 'tk-nm-note', say('olderOnesNot', { count: count - items.length })));
    if (emptying) parts.unshift(stillEmptying(doc));
    if (key === 'bin' && count + fields.length + inTables.length > 0) parts.push(emptyRow(ctx, screen, answer));
  } catch (err) {
    parts.push(mk(doc, 'p', 'tk-nm-note', say('listCouldNot', { message: err.message })));
  }
  body.textContent = '';
  body.append(...parts);
  screen.panels.holdFocus();
}
