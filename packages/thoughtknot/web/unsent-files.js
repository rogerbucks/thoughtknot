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
    'A recording from Private is not stored yet, and Private is closed. Open ThoughtKnot in another tab, sign in and unlock Private there. Then press Try again here.',
  sending: 'Storing "{name}"...',
  sendingPrivate: 'Storing a recording from Private...',
  again: 'Try again',
  save: 'Save to this device',
  saved: 'There is a copy on this device now.',
  open: 'A copy on this device is not locked. Anyone who can use the device can open it.',
  notSaved: 'It was not saved to this device. {why}',
  drop: 'Throw away',
  sure: 'Yes, throw it away',
});

export function createUnsent() {
  /** What is on its way or being recorded: `over` resolves at the end, and `stop` ends a recording. */
  const going = new Set();
  /** What could not be sent. */
  const held = new Set();
  let isPrivateOpen = true;
  let bar = null;
  let view = null;
  const whenOver = [];
  let look = async () => {};

  const ask = (ev) => ev.preventDefault();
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

  function letGo(one) {
    held.delete(one);
    one.saving?.saved(one.key);
    draw(one.doc);
    update();
  }

  async function sendAgain(one) {
    if (one.isSending) return;
    one.isSending = true;
    draw(one.doc);
    // When it fails again it comes back as a new one, so there is never a moment without it.
    await look().catch(() => {});
    await one.again().catch((err) => hold({ ...one, why: err.message }));
    letGo(one);
  }

  async function saveCopy(one) {
    const { doc, file } = one;
    try {
      const data = async () => file;
      if (!(await saveFile({ doc }, file.name, data, { label: say('title'), type: file.type }))) return;
      Object.assign(one, { isSaved: true, note: say('saved') });
    } catch (err) {
      one.note = say('notSaved', { why: err.message });
    }
    draw(doc);
  }

  /** What stands there for one of them. Nothing of a private one is named or saved while Private is closed. */
  function row(one) {
    const { doc, file, why, isPrivate, isOnly, isSending } = one;
    const el = mk(doc, 'div', 'tk-unsent-one');
    const isClosed = isPrivate && !isPrivateOpen;
    const about = { name: file.name, why };
    const button = (key, words, run) => {
      const b = mk(doc, 'button', 'tk-unsent-button', words);
      Object.assign(b, { type: 'button', onclick: run });
      b.dataset.k = `unsent-${key}`;
      return b;
    };
    if (isSending) {
      el.append(mk(doc, 'p', '', isClosed ? say('sendingPrivate') : say('sending', about)));
      return el;
    }
    const words = mk(doc, 'p', '', isClosed ? say('closed') : say('notStored', about));
    words.setAttribute('role', 'alert');
    words.dir = 'auto';
    const buttons = mk(doc, 'div', 'tk-unsent-buttons');
    buttons.append(button('again', say('again'), () => void sendAgain(one)));
    if (isOnly && !isClosed) buttons.append(button('save', say('save'), () => void saveCopy(one)));
    buttons.append(
      button('drop', one.isSure ? say('sure') : say('drop'), () => {
        // A recording is nowhere else, so one press by accident doesn't lose it.
        if (one.isSure || one.isSaved || !isOnly) return letGo(one);
        one.isSure = true;
        draw(doc);
        bar?.querySelector?.('[data-k="unsent-drop"]')?.focus();
      }),
    );
    el.append(words);
    if (isPrivate && isOnly && !isClosed) el.append(mk(doc, 'p', '', say('open')));
    if (one.note && !isClosed) el.append(mk(doc, 'p', '', one.note));
    el.append(buttons);
    return el;
  }

  function draw(doc) {
    bar?.remove();
    bar = null;
    if (held.size === 0 || !doc.body) return;
    bar = mk(doc, 'div', 'tk-unsent');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', say('title'));
    bar.append(...[...held].map(row));
    doc.body.append(bar);
  }

  /** Keeps a file that could not be sent. `again` sends it, and `isOnly` says that it is nowhere else. */
  function hold({ doc, file, why, isPrivate = false, isOnly = false, saving = null, again }) {
    // The user still has what was dropped. Nothing private stays in the page when Private is closed.
    if (isPrivate && !isPrivateOpen && !isOnly) return;
    const one = { doc, file, why, isPrivate, isOnly, saving, again, key: {} };
    held.add(one);
    saving?.refused(one.key, say('notStored', { name: file.name, why }));
    update(doc);
    draw(doc);
  }

  /** Something that begins now. Gives what to call when it is over. */
  function begin(doc, stop = null) {
    const one = { stop };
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
    /** Ends each recording, and waits until all that is on its way was sent or has failed. No longer than `maxMs`. */
    async finish(maxMs = Infinity) {
      const all = [...going];
      for (const { stop } of all) stop?.();
      const over = Promise.all(all.map((one) => one.over));
      if (maxMs === Infinity) return void (await over);
      let timer;
      await Promise.race([over, new Promise((resolve) => (timer = setTimeout(resolve, maxMs)))]);
      clearTimeout(timer);
    },
    /** Whether Private is open, which decides what is said about what came from there. */
    privateIs(isOpen) {
      if (isOpen === isPrivateOpen) return;
      isPrivateOpen = isOpen;
      for (const one of [...held]) if (!isOpen && one.isPrivate && !one.isOnly) letGo(one);
      const [first] = held;
      if (first) draw(first.doc);
    },
    /** Resolves when nothing is left. Recordings are ended first. */
    async allOver() {
      await this.finish();
      if (!isBusy()) return;
      // The page was emptied in the meantime.
      const [first] = held;
      if (first) draw(first.doc);
      await new Promise((resolve) => whenOver.push(resolve));
    },
  };
}

export const unsent = createUnsent();
