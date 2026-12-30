// The Bin, and the items that are not in any note (#3359). Only the user can see them, never an assistant.

import { addExisting, listExistingToAdd } from './note-screen-add.js';
import { barButton, mk, renderElsewhere } from './note-screen-menus.js';
import { putBack } from './note-screen-remove.js';
import { isAllAreas } from './research-scope.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const LISTS = Object.freeze({
  bin: {
    path: '/bin',
    intro: 'Deleted items stay here with their links, highlights and drawings.',
    empty: 'The Bin is empty.',
  },
  loose: {
    path: '/bin/not-in-any-note',
    intro: 'These used to be inside a note and now are in none.',
    empty: 'Everything that was in a note still is.',
  },
});

const day = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/** Says where a deleted item was and when it went, so two with one name can be told apart. */
export function describeDeleted(item) {
  const from = [...new Set((item.was_in || []).map((n) => n.title || 'Untitled'))];
  const words = [];
  if (from.length > 0) words.push(`From ${from.slice(0, 2).join(' and ')}${from.length > 2 ? ' and others' : ''}.`);
  words.push(`Deleted ${day(item.deleted_at)}${item.deleted_by === 'ai' ? ' by an AI tool' : ''}.`);
  if (item.held > 0) words.push(`Held ${item.held} ${item.held === 1 ? 'item' : 'items'}.`);
  if (!item.complete) words.push('Only the item itself can come back.');
  return words.join(' ');
}

function itemRow(doc, { title, hint, button }) {
  const row = mk(doc, 'li', 'tk-bin-row');
  const words = mk(doc, 'div', 'tk-bin-words');
  words.append(mk(doc, 'span', 'tk-bin-title', title || 'Untitled'), mk(doc, 'span', 'tk-bin-hint', hint));
  row.append(words, ...(button ? [button] : []));
  return row;
}

function deletedRow(ctx, screen, item) {
  const { doc, hostEl } = ctx;
  const press = async () => {
    try {
      const message = await putBack(ctx, item);
      const more = [{ label: 'Show', run: () => screen.run(() => ctx.openNote(item.id)) }];
      showUndoToast({ doc, hostEl, message, more, durationMs: 10_000 });
    } catch (err) {
      ctx.setStatus(`That could not be put back: ${err.message}`);
    }
    await openList(ctx, screen, 'bin');
  };
  const label = `Put back ${item.title || 'Untitled'}`;
  const button = barButton(doc, { key: `back-${item.id}`, label, text: 'Put back', run: () => void press() });
  return itemRow(doc, { title: item.title, hint: describeDeleted(item), button });
}

function looseRow(ctx, screen, item) {
  const { doc, local } = ctx;
  const row = itemRow(doc, { title: item.title, hint: `Last changed ${day(item.updated_at)}.` });
  const open = () => screen.run(() => ctx.openNote(item.id));
  row.append(barButton(doc, { key: `loose-open-${item.id}`, label: `Open ${item.title}`, text: 'Open', run: open }));
  const here = local.activeContainerId;
  const node = isAllAreas(here) ? null : listExistingToAdd(local, here).find((n) => n.id === item.id);
  if (node && screen.canHoldHere()) {
    const add = () => screen.run(() => addExisting(ctx, node));
    const label = `Put ${item.title || 'Untitled'} in this note`;
    row.append(barButton(doc, { key: `loose-add-${item.id}`, label, text: 'Put here', run: add }));
  }
  return row;
}

/** Opens one of the two lists, and reads it afresh each time. */
export async function openList(ctx, screen, key) {
  const { doc } = ctx;
  const { path, intro, empty } = LISTS[key];
  const body = screen.body[key];
  const again = screen.panels.current() === key;
  if (!again) body.textContent = '';
  if (!ctx.userApi()) {
    const text = 'Only you can see this, so it opens in ThoughtKnot and not beside an assistant.';
    renderElsewhere(doc, body, { text, url: ctx.checkUrl(ctx.local.activeContainerId), key: `${key}-open` });
    return void screen.panels.open(key, screen.moreButton());
  }
  if (!again) {
    body.append(mk(doc, 'p', 'tk-nm-note', 'Getting the list.'));
    screen.panels.open(key, screen.moreButton());
  }
  const parts = [];
  try {
    const { count, items } = await ctx.userApi()(`${ctx.coreBase()}${path}`);
    const list = mk(doc, 'ul', 'tk-bin-list');
    list.append(...items.map((item) => (key === 'bin' ? deletedRow : looseRow)(ctx, screen, item)));
    parts.push(mk(doc, 'p', 'tk-nm-note', items.length > 0 ? intro : empty), list);
    if (count > items.length) parts.push(mk(doc, 'p', 'tk-nm-note', `${count - items.length} older ones not shown.`));
  } catch (err) {
    parts.push(mk(doc, 'p', 'tk-nm-note', `The list could not be opened: ${err.message}`));
  }
  body.textContent = '';
  body.append(...parts);
  screen.panels.holdFocus();
}
