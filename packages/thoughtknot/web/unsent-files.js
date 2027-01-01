// Files that are not stored yet (#3503): a recording that runs, a file on its way, and one that could not be sent. The
// page is the only place that has them, so it asks before it closes, and keeps each one until it is stored or the user
// throws it away. One list for the whole page, because a note can be closed long before its file has arrived.

import { saveFile } from './note-export.js';
import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('unsent-files', {
  title: 'Not stored yet',
  notStored: '"{name}" is not stored yet. {why}',
  closed:
    'A file from Private is not stored yet, and Private is closed. Open ThoughtKnot in another tab, sign in and unlock Private there. Then press Try again here.',
  sending: 'Storing "{name}"...',
  sendingPrivate: 'Storing a file from Private...',
  again: 'Try again',
  save: 'Save to this device',
  saved: 'There is a copy on this device now.',
  started: 'The copy went to the downloads of your browser. Look if it is there before you throw this one away.',
  open: 'A copy on this device is not locked. Anyone who can use the device can open it.',
  notSaved: 'It was not saved to this device. {why}',
  drop: 'Throw away',
  sure: 'Yes, throw it away',
  lock: 'Locking Private. What is on its way is stored first.',
  signOut: 'Signing out. What is on its way is stored first.',
  lockFailed: 'Private is still open. {why}',
  signOutFailed: 'You are still signed in. {why}',
  unadded: 'A new to-do is typed and not added.',
  unaddedFailed: 'A new private to-do that you typed was not added. Signing out loses it.',
  signOutAnyway: 'Sign out anyway',
  noAnswer: 'ThoughtKnot did not answer.',
  showNotes: 'Show my notes',
});

/** Two presses closer together than this are one, for a finger that taps twice. */
const SAME_PRESS_MS = 600;

/** What the button says that throws something away, once it was pressed. */
export const sureWords = () => say('sure');

/**
 * What a press on a button that throws something away means: 'ask' the first time, 'throw' the next, and 'same' for the
 * second click of a double-click. `one.isSure` holds when it asked.
 */
export function pressToThrow(one, ev) {
  if (one.isSure) return ev?.detail > 1 || Date.now() - one.isSure < SAME_PRESS_MS ? 'same' : 'throw';
  one.isSure = Date.now();
  return 'ask';
}

/** A key that is held down is one press. */
export const oncePerPress = (button) => (button.onkeydown = (ev) => ev.repeat && ev.preventDefault());

/** An older browser doesn't know the word, and then an open dialog counts as one. */
const isModal = (dialog) => {
  try {
    return dialog.matches(':modal');
  } catch {
    return true;
  }
};

export function createUnsent() {
  /** What is on its way or being recorded: `over` resolves at the end, and `stop` ends a recording. */
  const going = new Set();
  /** What could not be sent. */
  const held = new Set();
  let isPrivateOpen = true;
  /** What covers the page now. Meanwhile private names are not shown, whatever the server says about Private. */
  const covers = new Set();
  /** Who has to take private names off the screen when Private closes. */
  const onClosed = new Set();
  /** Where the user was before a cover asked something, by the button that has the focus now. */
  const cameFrom = new WeakMap();
  let bar = null;
  let watcher = null;
  let view = null;
  const whenOver = [];
  let look = async () => {};

  const ask = (ev) => ev.preventDefault();
  const isHidden = ({ isPrivate }) => isPrivate && (covers.size > 0 || !isPrivateOpen);
  const isBusy = () => going.size + held.size > 0;

  /** Closing the page asks first for as long as something is not stored. */
  function update(doc) {
    const next = isBusy() ? (doc?.defaultView ?? view) : null;
    if (next !== view) {
      view?.removeEventListener?.('beforeunload', ask);
      next?.addEventListener?.('beforeunload', ask);
      view = next;
    }
    if (isBusy()) return;
    for (const done of whenOver.splice(0)) done();
  }

  /** Behind an open dialog nothing can be pressed or seen, so then it is in there. */
  const homeOf = (doc) => [...(doc.querySelectorAll?.('dialog[open]') ?? [])].findLast(isModal) ?? doc.body;

  function place(doc) {
    const home = homeOf(doc);
    if (bar && home && bar.parentNode !== home) home.append(bar);
  }

  function letGo(one) {
    const hadFocus = one.el?.contains(one.doc.activeElement);
    held.delete(one);
    one.saving?.saved(one.key);
    one.el?.remove();
    if (held.size === 0) {
      bar?.remove();
      watcher?.disconnect();
      bar = watcher = null;
    } else if (hadFocus) focusIn([...held].at(-1), 'again');
    update();
  }

  const focusIn = ({ el }, key) => el?.querySelector?.(`[data-k="unsent-${key}"]`)?.focus();

  /** Draws one of them again, and leaves the others as they are, so that no screen reader says those again. */
  function redraw(one, focus = null) {
    const next = row(one);
    if (one.el) one.el.replaceWith(next);
    else bar?.append(next);
    one.el = next;
    if (focus) focusIn(one, focus);
  }

  async function sendAgain(one) {
    if (one.isSending) return;
    one.isSending = true;
    redraw(one, 'sending');
    // When it fails again it comes back as a new one, so there is never a moment without it.
    await look().catch(() => {});
    await one.again().catch((err) => hold({ ...one, why: err.message }));
    letGo(one);
  }

  async function saveCopy(one) {
    const { doc, file } = one;
    const view = doc.defaultView ?? globalThis;
    // Only when the user chose the place is it known that the copy is there.
    const isKnown = Boolean(view.showSaveFilePicker) && view.self === view.top;
    try {
      const data = async () => file;
      if (!(await saveFile({ doc }, file.name, data, { label: say('title'), type: file.type }))) return;
      Object.assign(one, { isSaved: isKnown, note: say(isKnown ? 'saved' : 'started') });
    } catch (err) {
      one.note = say('notSaved', { why: err.message });
    }
    redraw(one, 'save');
  }

  /** What stands there for one of them. Nothing of a private one is named or saved while Private is closed. */
  function row(one) {
    const { doc, file, why, isPrivate, isOnly, isSending } = one;
    const el = mk(doc, 'div', 'tk-unsent-one');
    const isClosed = isHidden(one);
    const about = { name: file.name, why };
    const button = (key, words, run) => {
      const b = mk(doc, 'button', 'tk-unsent-button', words);
      Object.assign(b, { type: 'button', onclick: run });
      b.dataset.k = `unsent-${key}`;
      oncePerPress(b);
      return b;
    };
    if (isSending) {
      const words = mk(doc, 'p', '', isClosed ? say('sendingPrivate') : say('sending', about));
      words.tabIndex = -1;
      words.dataset.k = 'unsent-sending';
      el.append(words);
      return el;
    }
    const words = mk(doc, 'p', '', isClosed ? say('closed') : say('notStored', about));
    words.setAttribute('role', 'alert');
    words.dir = 'auto';
    const buttons = mk(doc, 'div', 'tk-unsent-buttons');
    buttons.append(button('again', say('again'), () => void sendAgain(one)));
    if (isOnly && !isClosed) buttons.append(button('save', say('save'), () => void saveCopy(one)));
    buttons.append(
      button('drop', one.isSure ? say('sure') : say('drop'), (ev) => {
        // A recording is nowhere else, so one press by accident doesn't lose it.
        if (one.isSaved || !isOnly) return letGo(one);
        const means = pressToThrow(one, ev);
        if (means === 'throw') letGo(one);
        if (means === 'ask') redraw(one, 'drop');
      }),
    );
    el.append(words);
    if (isPrivate && isOnly && !isClosed) el.append(mk(doc, 'p', '', say('open')));
    if (one.note && !isClosed) el.append(mk(doc, 'p', '', one.note));
    el.append(buttons);
    return el;
  }

  /** Puts it on the page. Dialogs open and close while it is there. */
  function show(doc) {
    if (!doc.body) return;
    if (!bar) {
      bar = mk(doc, 'div', 'tk-unsent');
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', say('title'));
      const { MutationObserver } = doc.defaultView ?? {};
      watcher = MutationObserver ? new MutationObserver(() => place(doc)) : null;
      watcher?.observe(doc.body, { subtree: true, attributeFilter: ['open'] });
    }
    place(doc);
  }

  /** The sign beside the title says no more about it than its row does. */
  function tellSign(one) {
    const { saving, key, file, why } = one;
    saving?.refused(key, isHidden(one) ? say('closed') : say('notStored', { name: file.name, why }));
  }

  /** What is said about the files from Private, after that can have changed. */
  function tellPrivate() {
    for (const one of held) {
      if (!one.isPrivate) continue;
      tellSign(one);
      redraw(one);
    }
  }

  /**
   * Keeps a file that could not be sent, and gives whether it did. `again` sends it, and `isOnly` says that it is
   * nowhere else.
   */
  function hold({ doc, file, why, isPrivate = false, isOnly = false, saving = null, again }) {
    // The user still has what was dropped. Nothing private stays in the page when Private is closed.
    if (isPrivate && !isPrivateOpen && !isOnly) return false;
    const one = { doc, file, why, isPrivate, isOnly, saving, again, key: {} };
    held.add(one);
    tellSign(one);
    update(doc);
    show(doc);
    redraw(one);
    return true;
  }

  /** Something that begins now. Gives what to call when it is over. */
  function begin(doc, { stop = null, isPrivate = false } = {}) {
    const one = { stop, isPrivate };
    one.over = new Promise((resolve) => {
      one.end = () => {
        going.delete(one);
        update();
        resolve();
      };
    });
    going.add(one);
    update(doc);
    return one.end;
  }

  return {
    /** `fn` asks the server how things are, before each new try: the user can have signed in again in another tab. */
    lookFirst: (fn) => (look = fn),
    begin,
    hold,
    isBusy,
    /**
     * Ends each recording, and waits until all that is on its way was sent or has failed. No longer than `maxMs`. Only
     * what is for Private when `isPrivate` is set, because locking it changes nothing for the rest.
     */
    async finish(maxMs = Infinity, { isPrivate = false } = {}) {
      const all = [...going].filter((one) => one.isPrivate || !isPrivate);
      for (const { stop } of all) stop?.();
      const over = Promise.all(all.map((one) => one.over));
      if (maxMs === Infinity) return void (await over);
      let timer;
      await Promise.race([over, new Promise((resolve) => (timer = setTimeout(resolve, maxMs)))]);
      clearTimeout(timer);
    },
    onPrivateClosed: (fn) => onClosed.add(fn),
    /** Whether Private is open, which decides what is said about what came from there. */
    privateIs(isOpen) {
      if (isOpen === isPrivateOpen) return;
      isPrivateOpen = isOpen;
      for (const one of [...held]) if (!isOpen && one.isPrivate && !one.isOnly) letGo(one);
      tellPrivate();
      if (!isOpen) for (const fn of onClosed) fn();
    },
    /**
     * Hides the page at once while locking Private or signing out waits for a file. `why` is 'lock' or 'signOut'. Gives
     * what takes the cover off, whose `failed` is for when it did not work. What is under it is hidden in
     * web/save-sign.css.
     */
    cover(doc, why) {
      // A second try begins on the button of the first one.
      const from = cameFrom.get(doc.activeElement ?? doc) ?? doc.activeElement;
      const el = mk(doc, 'div', 'tk-closing', say(why));
      el.setAttribute('role', 'status');
      // First out of sight, and shown again only when nothing covers it any more.
      covers.add(el);
      doc.body.dataset.tkCovered = '';
      doc.body.append(el);
      tellPrivate();
      const uncover = () => {
        covers.delete(el);
        el.remove();
        if (covers.size === 0) delete doc.body.dataset.tkCovered;
        tellPrivate();
      };
      /** The notes stay covered, and the user chooses: `again` does it once more. */
      const failed = (err, again, { label = say('again'), isRisky = false } = {}) => {
        const button = (label, look, run) => {
          const one = mk(doc, 'button', `tk-less-btn${look}`, label);
          return Object.assign(one, { type: 'button', onclick: run });
        };
        const words = say(`${why}Failed`, { why: err?.status ? err.message : say('noAnswer') });
        const retry = button(label, ' is-main', () => {
          // Covered again before this one goes.
          void again();
          uncover();
        });
        if (from) cameFrom.set(retry, from);
        const show = button(say('showNotes'), '', () => {
          uncover();
          if (from?.isConnected) from.focus?.();
        });
        const box = mk(doc, 'div', 'tk-closing-ask');
        const row = mk(doc, 'div', 'tk-closing-row');
        row.append(retry, show);
        box.append(mk(doc, 'p', '', words), row);
        el.setAttribute('role', 'alertdialog');
        el.setAttribute('aria-label', words);
        // The keys of the screen under it do nothing here.
        el.addEventListener('keydown', (ev) => ev.stopPropagation());
        el.textContent = '';
        el.append(box);
        // Where going on loses something, a key that is still held from Sign Out must land on the way back.
        (isRisky ? show : retry).focus?.();
      };
      return Object.assign(uncover, { failed });
    },
    /** Before a Sign Out that loses something typed. `goOn` runs only if the user says so. */
    askToDrop(doc, goOn) {
      this.cover(doc, 'unadded').failed(null, goOn, { label: say('signOutAnyway'), isRisky: true });
    },
    /** The page is emptied, with every cover on it, and what comes next has to be seen. */
    uncoverAll(doc) {
      for (const el of covers) el.remove();
      covers.clear();
      delete doc.body.dataset.tkCovered;
    },
    /** Resolves when nothing is left. Recordings are ended first. */
    async allOver() {
      await this.finish();
      if (!isBusy()) return;
      // The page was emptied in the meantime.
      const [first] = held;
      if (first) show(first.doc);
      await new Promise((resolve) => whenOver.push(resolve));
    },
  };
}

export const unsent = createUnsent();
