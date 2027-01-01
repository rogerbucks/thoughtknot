// The one window of the app and its buttons (#3854): a box in front of everything, for a job. Help, Reminders, Workspaces and
// the jobs in steps are made of it. Extend it here for everyone, and don't build another.
// Rules: docs/design/ui-standard.md, section 3.

import { icon, mk } from './note-screen-menus.js';

/**
 * A button for a window or a card. `look` is `main` for the one thing to do, `icon` for a sign alone, and nothing for the
 * rest. `name` is what a screen reader says, when the words alone don't tell.
 */
export function windowButton(doc, words, run, { look = '', name = null, iconName = null, type = 'button' } = {}) {
  const b = mk(doc, 'button', `tk-less-btn${look ? ` is-${look}` : ''}`, words);
  b.type = type;
  if (name) b.setAttribute('aria-label', name);
  if (name && look === 'icon') b.title = name;
  if (iconName) b.append(icon(doc, iconName));
  if (run) b.onclick = run;
  return b;
}

/** The buttons under a step. What is null is left out. */
export function buttonRow(doc, ...buttons) {
  const row = mk(doc, 'div', 'tk-help-do');
  row.append(...buttons.filter(Boolean));
  return row;
}

let count = 0;

/**
 * Makes a window that is not open yet. The caller puts `shut`, the button that closes it, and the rest in `dialog`.
 *
 * - `name` is what a screen reader calls it. Without it, the one from `title()` counts.
 * - `closeWord` is the name of the button that closes it.
 * - `stays(by)` can keep it open: it gets `close`, `escape` or `outside`, does what is right instead, such as going a step
 *   back, and returns true.
 * - `closesOutside`: whether a press beside the window closes it. Not for one that holds typing.
 * - `isOnce`: it leaves the page when it closes, for one that holds something secret.
 * - `onClose` runs after it closed. When it returns true, it has put the focus somewhere itself.
 */
export function createWindow({
  doc,
  look = '',
  name = null,
  closeWord,
  stays = () => false,
  closesOutside = true,
  isOnce = false,
  onClose = () => {},
}) {
  const dialog = mk(doc, 'dialog', `tk-palette tk-help${look ? ` ${look}` : ''}`);
  if (name) dialog.setAttribute('aria-label', name);
  let opener = null;

  const ask = (by) => {
    if (!stays(by)) dialog.close();
  };
  const shut = mk(doc, 'button', 'tk-palette-close');
  shut.type = 'button';
  shut.setAttribute('aria-label', closeWord);
  shut.append(icon(doc, 'close'));
  shut.onclick = () => ask('close');

  if (closesOutside) dialog.addEventListener('click', (ev) => ev.target === dialog && ask('outside'));
  dialog.addEventListener('keydown', (ev) => {
    // The screen under it has keys of its own, and they may not hear these.
    ev.stopPropagation();
    // A browser closes a window at the second Escape, whatever `cancel` says. So the key itself is stopped.
    if (ev.key === 'Escape' && !ev.isComposing && !ev.defaultPrevented && stays('escape')) ev.preventDefault();
  });
  // The back gesture of a phone comes only here. A box to pick a file sends one of its own, which is not for the window.
  dialog.addEventListener('cancel', (ev) => {
    if ((ev.target ?? dialog) === dialog && stays('escape')) ev.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (isOnce) dialog.remove();
    if (onClose() !== true && opener?.isConnected) opener.focus?.();
  });

  return {
    dialog,
    shut,
    /** The heading, which can take the focus so that a screen reader says where the user is. */
    title(words = '') {
      const h = mk(doc, 'h2', 'tk-help-title', words);
      h.tabIndex = -1;
      if (!name) {
        h.id = `tk-window-title-${(count += 1)}`;
        dialog.setAttribute('aria-labelledby', h.id);
      }
      return h;
    },
    isOpen: () => Boolean(dialog.open),
    open() {
      if (dialog.open) return;
      opener = doc.activeElement;
      if (!dialog.isConnected) doc.body.append(dialog);
      dialog.showModal();
    },
    close: () => dialog.close(),
    /** Closes it to go somewhere else, so the focus does not go back to where it was opened. */
    leave() {
      opener = null;
      dialog.close();
    },
  };
}
