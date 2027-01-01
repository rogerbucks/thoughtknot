// A window that takes the user through a job in steps: a choice, a list, the work, and how it ended. Loading a folder
// (#3589) and saving a copy of everything (#3590) use it. Each step takes the place of the one before.

import { mk } from './note-screen-menus.js';
import { buttonRow, createWindow, windowButton } from './window-parts.js';

/** How long the number that shows how far the work is stays at least. */
const DRAW_MS = 200;

/** `title` and `close` are words. `onOpen` shows the first step. */
export function createStepWindow({ doc, title: name, close: closeWord, onOpen, onClose = () => {} }) {
  let ui = null;
  /** What Close does now. While there is work, that is to stop it first. */
  let busy = null;
  /** The last number of the work, while it waits to be shown. */
  let drawing = null;

  const row = (...buttons) => buttonRow(doc, ...buttons);
  const text = (words, cls = '') => mk(doc, 'p', cls, words);
  const plain = (label, act) => windowButton(doc, label, act);
  const tell = (words) => void (ui.said.textContent = words);

  /** Shows one step. The title keeps the focus, so that a screen reader says where the user is. */
  const show = (...parts) => {
    busy = null;
    clearTimeout(drawing);
    drawing = null;
    tell('');
    ui.step.replaceChildren(...parts.filter(Boolean));
    if (ui.win.isOpen()) ui.title.focus();
  };

  /** Shows how far the work is. `words({ at, of })` says it, and what this returns takes the next number. */
  const showWork = ({ label, words, stop = null }) => {
    const bar = mk(doc, 'progress', 'tk-load-bar');
    bar.setAttribute('aria-label', label);
    const line = text('');
    show(line, bar, stop && row(plain(stop.label, stop.run)));
    busy = stop?.run ?? (() => {});
    let [told, drawn, now] = [0, 0, null];
    const draw = () => {
      drawing = null;
      drawn = Date.now();
      Object.assign(bar, { max: Math.max(1, now.of), value: now.at });
      const said = words(now);
      // Only the letters change. For new text the browser works out the styles of the whole page behind this again, and with
      // many notes there that takes longer than reading a file.
      if (line.firstChild) line.firstChild.data = said;
      else line.textContent = said;
      // A screen reader says it now and then, not for each file.
      if (drawn - told < 5000) return;
      told = drawn;
      tell(said);
    };
    return ({ at, of }) => {
      now = { at, of };
      const wait = drawn + DRAW_MS - Date.now();
      if (wait <= 0 && drawing === null) draw();
      else drawing ??= setTimeout(draw, Math.max(0, wait));
    };
  };

  /** One choice of a few, each with a line that says what it means. Nothing is chosen for the user. */
  const choices = ({ legend, name: group, options, pick }) => {
    const set = mk(doc, 'fieldset', 'tk-load-where');
    set.append(mk(doc, 'legend', '', legend));
    for (const { value, label, hint } of options) {
      const line = mk(doc, 'label', 'tk-load-zone');
      const radio = mk(doc, 'input');
      Object.assign(radio, { type: 'radio', name: group, value });
      radio.onchange = () => pick(value);
      const words = mk(doc, 'span');
      words.append(mk(doc, 'strong', '', label), mk(doc, 'span', 'tk-load-hint', hint));
      line.append(radio, words);
      set.append(line);
    }
    return set;
  };

  const build = () => {
    const win = createWindow({
      doc,
      look: 'tk-load',
      name,
      closeWord,
      closesOutside: false,
      stays: () => {
        if (!busy) return false;
        busy();
        return true;
      },
      onClose: () => void onClose(),
    });
    const title = win.title(name);
    const said = mk(doc, 'p', 'tk-load-said');
    said.setAttribute('role', 'status');
    const step = mk(doc, 'div', 'tk-load-step');
    const body = mk(doc, 'div', 'tk-help-body');
    body.append(title, step, said);
    win.dialog.append(win.shut, body);
    ui = { win, title, step, said };
  };

  return {
    show,
    showWork,
    choices,
    tell,
    row,
    text,
    main: (label, act) => windowButton(doc, label, act, { look: 'main' }),
    plain,
    isOpen: () => Boolean(ui?.win.isOpen()),
    open() {
      if (!ui) build();
      if (ui.win.isOpen()) return;
      ui.win.open();
      onOpen();
      ui.title.focus();
    },
    close: () => ui.win.close(),
    /** Closes it to go somewhere else, so the focus does not go back to where it was opened. */
    leave: () => ui.win.leave(),
  };
}
