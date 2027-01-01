// Private notes in the page of the browser app, and how it lets go of them (#3503): when their vault locks, by a press,
// after half an hour or from another window, and when the session ends.

import { wordsFor } from './words.js';

const say = wordsFor('privateLock', {
  unsaved: 'Words that are not saved',
  done: 'Done',
  closed: 'Your private notes are closed',
  signedOut: 'You are signed out',
  copy: 'These words from Research could not be saved. Copy what you still need.',
  reload: 'Reload the page',
});
/** Why they are closed. */
const sayWhy = wordsFor('privateClosed', {
  locked: 'The private vault is locked, so its notes are closed.',
  ended: 'You are signed out, so your private notes are closed.',
  signedOut: 'You are signed out, so your notes are closed.',
});

const NEXT = 'tk-after-private';

/**
 * Starting the page again is the one way to be sure that no words, photos or drafts stay on the screen or in the memory
 * of the page. Words from Research that are not saved yet are never dropped by that. In Research, where nothing private
 * is on the screen, it waits until the user is done (`isAtWork`). In Private it can't wait, so it shows them to copy.
 *
 * `isPrivateOpen` says whether Private is chosen, `unsaved` gives the words from Research that could not be saved, `next`
 * what the page should open again, and `stays` a dialog that has to stay until the user closes it. `files` resolves when
 * no recording is left that is stored nowhere: that one can't be shown to copy. `letGo('private')` is for what else holds
 * private words in the page, at once when the vault locks, and `letGo()` for everything, right before the page starts again.
 */
export function keepPrivateIn({
  view,
  isPrivateOpen,
  isAtWork,
  unsaved = () => [],
  next = () => ({}),
  stays = () => null,
  files = async () => {},
  letGo = () => {},
  waitMs = 1000,
}) {
  let isInPage = false;
  /** Why the page has to start again, while it has to. */
  let why = null;
  let isGoing = false;
  let timer = null;

  async function startAgain() {
    isGoing = true;
    // The microphone goes off at once, whatever else has to wait.
    const isStored = files();
    try {
      view.sessionStorage.setItem(NEXT, JSON.stringify({ why, ...next() }));
    } catch {
      // It only says why the page started again, and what was open.
    }
    const words = unsaved();
    letGo();
    const { body } = view.document;
    // Emptied as well, because a browser can put back what was typed after a page starts again.
    const dialog = stays();
    for (const el of [...body.children]) if (el !== dialog) el.remove();
    if (dialog) await new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    // The words first: a recording can wait for as long as Private is closed.
    if (words.length > 0) await showWords(view.document, words, why);
    await isStored;
    view.location.reload();
    // The browser may ask before it leaves. If the user stays, the emptied page needs a way on.
    setTimeout(() => offerReload(view), waitMs);
  }

  function check() {
    clearTimeout(timer);
    if (!why || isGoing) return;
    if (isPrivateOpen()) return void startAgain();
    timer = setTimeout(() => {
      // Going to Private asks for the state of its vault, which decides it.
      if (!why || isPrivateOpen()) return;
      if (isAtWork()) check();
      else void startAgain();
    }, waitMs);
  }

  return {
    /** Private notes were just read. True when they are the first, because their vault can have locked again since. */
    wasRead() {
      const isFirst = !isInPage;
      isInPage = true;
      return isFirst;
    },
    /** What the server says about the vault. */
    tell({ unlocked }) {
      if (unlocked) why = null;
      else letGo('private');
      if (isInPage && !unlocked) why ??= 'locked';
      check();
    },
    /** The session is over, so the server says no more about the vault. */
    ended() {
      letGo('private');
      if (isInPage && why !== 'signedOut') why = 'ended';
      check();
    },
    /** The user pressed Sign Out. Nothing may stay on the screen for who comes next, from Research either. */
    signedOut() {
      why = 'signedOut';
      if (!isGoing) void startAgain();
    },
  };
}

/** One button on the emptied page, which starts it again. */
function offerReload(view) {
  const doc = view.document;
  const button = Object.assign(doc.createElement('button'), { type: 'button', textContent: say('reload') });
  Object.assign(button, { className: 'btn-primary', onclick: () => view.location.reload() });
  button.style.margin = '24px';
  button.style.minHeight = '44px';
  doc.body.append(button);
  button.focus?.();
}

/** The words that could not be saved, for the user to copy. Resolves when they are done. */
function showWords(doc, words, why) {
  const make = (tag, text = '') => Object.assign(doc.createElement(tag), { textContent: text });
  const dialog = make('dialog');
  dialog.className = 'host-dialog';
  dialog.setAttribute('aria-labelledby', 'unsaved-words-title');
  const box = make('textarea');
  Object.assign(box, { value: words.join('\n\n'), readOnly: true, rows: 8, dir: 'auto' });
  box.setAttribute('aria-label', say('unsaved'));
  const done = make('button', say('done'));
  Object.assign(done, { type: 'button', className: 'btn-primary', onclick: () => dialog.close() });
  const foot = make('div');
  foot.className = 'dialog-actions';
  foot.append(done);
  // The box is as wide as the dialog, and the button as high as a finger needs.
  box.style.width = '100%';
  done.style.minHeight = '44px';
  dialog.append(
    Object.assign(make('h3', say(why === 'signedOut' ? 'signedOut' : 'closed')), { id: 'unsaved-words-title' }),
    make('p', say('copy')),
    box,
    foot,
  );
  // Escape is pressed easily when a dialog appears by itself, and the words would be gone.
  dialog.addEventListener('cancel', (ev) => ev.preventDefault());
  dialog.addEventListener('keydown', (ev) => ev.key === 'Escape' && ev.preventDefault());
  doc.body.append(dialog);
  dialog.showModal();
  box.select();
  return new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
}

/**
 * Whether the user is in the middle of something: a change is on its way or just was, a box has the focus, a dialog is
 * open, words could not be saved, or something was typed in the panel beside the notes and not saved yet.
 */
export function watchWork({ doc, panel, changes, unsaved }) {
  const typed = new Set();
  panel.addEventListener('input', ({ target }) => typed.add(target));
  // The panel is drawn again after a save, so what was typed in is gone then.
  const sweep = () => {
    for (const el of typed) if (!el.isConnected) typed.delete(el);
  };
  const isAtWork = () => {
    sweep();
    return (
      !changes.isQuiet() ||
      typed.size > 0 ||
      unsaved().length > 0 ||
      Boolean(doc.activeElement?.matches('input, textarea, [contenteditable]')) ||
      Boolean(doc.querySelector('.tk-edit-box, dialog[open]:not(#auth-dialog)'))
    );
  };
  /** The words in that panel that are not saved yet. */
  const typedWords = () => {
    sweep();
    return [...typed].filter(({ type }) => /^(?:text|textarea|url|number)$/.test(type)).map(({ value }) => value);
  };
  return Object.assign(isAtWork, { typedWords: () => typedWords().filter((words) => words.trim()) });
}

/** The changes on their way to the server. One can wait behind another, so it is quiet only after a second. */
export function changesOnTheirWay({ maxMs = 3000, quietMs = 1000 } = {}) {
  const going = new Set();
  let lastAt = -Infinity;
  return {
    async send(answer) {
      going.add(answer);
      try {
        return await answer;
      } finally {
        going.delete(answer);
        lastAt = Date.now();
      }
    },
    isQuiet: () => going.size === 0 && Date.now() - lastAt >= quietMs,
    /** Resolves when none is on its way. It waits no longer than `maxMs`. */
    async allSent() {
      const from = Date.now();
      // Looked at after a moment too, because what waited for the last answer goes on only then.
      do await new Promise((resolve) => setTimeout(resolve, going.size > 0 ? 20 : 0));
      while (going.size > 0 && Date.now() - from < maxMs);
    },
  };
}

/** What to say and what to open, once after the page started again. */
export function afterPrivate(view) {
  try {
    const { why, ...open } = JSON.parse(view.sessionStorage.getItem(NEXT) || '{}');
    view.sessionStorage.removeItem(NEXT);
    return { ...open, said: sayWhy.has(why) ? sayWhy(why) : null };
  } catch {
    return { said: null };
  }
}
