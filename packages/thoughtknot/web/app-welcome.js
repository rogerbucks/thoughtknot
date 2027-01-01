// The welcome (#3496): three things a new person does for real, one at a time. It shows by itself only while there are no
// notes yet. It can be left at any step, and Help opens it again. It never changes a note itself.

import { keepOnTop, shownLayout, startLayout, startNote } from './app-steps.js';
import { icon, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const PREF = 'welcome';
const DONE = 'done';
const EACH = 1200;
const NEWEST = 'limit=50';

const say = wordsFor('welcome', {
  didNotWork: 'That did not work: {message}',
  name: 'Welcome',
  step: 'Step {at} of {count}',
  helloTitle: 'Welcome to ThoughtKnot',
  helloText: 'Write a note, find it again, and change how it looks. Three small steps, about a minute.',
  start: 'Start',
  later: 'Not now',
  close: 'Close',
  show: 'Show me',
  next: 'Skip this step',
  writeTitle: 'Write a note',
  writeText: 'Give it a name and save it. Anything will do.',
  findTitle: 'Find it again',
  findText: 'Type a word from your note, then choose it in the list.',
  layoutTitle: 'Change how notes are laid out',
  layoutText: 'Choose another layout, such as Grid.',
  doneTitle: 'That’s it',
  doneText: 'Help is under the ? button, and in the menu of your notes. You can also have less on screen, any time.',
  finish: 'Done',
  less: 'Show less on screen',
});

/** Notes that were not there before. The list has the newest ones, and an old note that was just changed is no new one. */
export function newOnes(before, now) {
  const known = new Set(before.map(({ id }) => id));
  const last = before.reduce((max, { created_at: at }) => (at > max ? at : max), '');
  return now.filter(({ id, created_at: at }) => !known.has(id) && (!last || at >= last));
}

/** Whether to show it unasked. `saved` is where the user was, or that they have seen it. */
export const isWanted = (saved, notes) => (saved === undefined ? notes.length === 0 : Number.isInteger(saved));

export function createWelcome({
  doc,
  list,
  prefs,
  readNotes,
  isNote,
  openNote,
  openPalette,
  setStatus,
  space = globalThis.__TK_SPACE__,
}) {
  let card = null;
  let release = null;
  let timer = null;
  let at = 0;
  let turn = 0;
  let holder = null;
  let isFound = false;

  const read = async () => ((await readNotes(NEWEST))?.nodes || []).filter(isNote);
  const stop = () => {
    turn += 1;
    clearTimeout(timer);
    release?.();
    release = null;
    card = null;
    doc.documentElement.removeAttribute('data-tk-welcome');
  };
  const leave = () => {
    prefs().setPref(PREF, DONE);
    stop();
  };

  /** Each step: its words, what Show me does, and `watch`, which gives a function that tells when it is done. */
  const STEPS = [
    { key: 'hello' },
    {
      key: 'write',
      show: () => startNote(list),
      watch: async () => {
        const before = await read();
        return async () => {
          const [made] = newOnes(before, await read());
          holder = made?.topic || holder;
          return Boolean(made);
        };
      },
    },
    { key: 'find', show: () => void openPalette(), watch: () => ((isFound = false), () => isFound) },
    {
      key: 'layout',
      show: () => startLayout({ doc, list, openNote, holder }),
      watch: () => {
        let was = shownLayout(doc);
        return () => {
          const now = shownLayout(doc);
          // Another note was opened, so what counts is a change from how that one was.
          if (now?.title !== was?.title) was = now;
          return Boolean(now && was && now.layout !== was.layout);
        };
      },
    },
    { key: 'done' },
  ];
  const COUNT = STEPS.length - 2;

  const go = (next) => {
    at = next;
    prefs().setPref(PREF, at === STEPS.length - 1 ? DONE : at);
    draw();
    void follow();
  };
  const follow = async () => {
    const mine = ++turn;
    clearTimeout(timer);
    const step = STEPS[at];
    if (!step.watch) return;
    let isDone = null;
    const look = async () => {
      if (mine !== turn) return;
      try {
        isDone ??= await step.watch();
        if ((await isDone()) && mine === turn) return go(at + 1);
      } catch {
        // The vault may be locked or busy for a moment. It looks again.
      }
      if (mine === turn) timer = setTimeout(look, EACH);
    };
    await look();
  };
  const run = async (what) => {
    try {
      const why = await what();
      if (typeof why === 'string' && why) setStatus(why);
    } catch (err) {
      setStatus(say('didNotWork', { message: err.message }));
    }
  };

  function draw() {
    const { key, show } = STEPS[at];
    if (!card) {
      card = mk(doc, 'section', 'tk-welcome');
      card.setAttribute('aria-label', say('name'));
      // Escape would close the window it lies over, and a key would reach the screen below.
      card.addEventListener('keydown', (ev) => ev.stopPropagation());
      doc.documentElement.setAttribute('data-tk-welcome', '');
      release = keepOnTop(doc, card);
    }
    card.textContent = '';
    card.classList.toggle('is-end', !show);
    const button = (label, cls, press) => {
      const b = mk(doc, 'button', `tk-less-btn ${cls}`, label);
      b.type = 'button';
      b.onclick = press;
      return b;
    };
    const title = mk(doc, 'h2', '', say(`${key}Title`));
    title.tabIndex = -1;
    const words = mk(doc, 'div', '');
    words.setAttribute('role', 'status');
    if (show) words.append(mk(doc, 'p', 'tk-welcome-step', say('step', { at, count: COUNT })));
    words.append(title, mk(doc, 'p', '', say(`${key}Text`)));
    const foot = mk(doc, 'div', 'tk-help-do');
    if (key === 'hello') {
      foot.append(
        button(say('start'), 'is-main', () => {
          go(1);
          void run(STEPS[1].show);
        }),
        button(say('later'), '', leave),
      );
    } else if (key === 'done') {
      foot.append(
        button(say('finish'), 'is-main', leave),
        // Everyone is offered it, whatever they did.
        button(say('less'), '', () => {
          prefs().setPref('less', true);
          leave();
        }),
      );
    } else {
      foot.append(
        button(say('show'), 'is-main', () => void run(show)),
        button(say('next'), '', () => go(at + 1)),
      );
    }
    const shut = button('', 'is-icon tk-welcome-close', leave);
    shut.setAttribute('aria-label', say('close'));
    shut.append(icon(doc, 'close'));
    card.append(shut, words, foot);
  }

  return {
    /** From the start, when the user asks for it. */
    show() {
      stop();
      go(0);
    },
    /** Once the notes can be read: for someone with none, or who was halfway. */
    async offer() {
      const saved = prefs().getPrefs()[PREF];
      if (saved === DONE || card) return;
      const notes = await read();
      // A new workspace is empty, and whoever made it is no new person. Help still opens the welcome there.
      if (space?.isFirst() === false) return;
      if (!card && isWanted(saved, notes)) go(Math.min(saved ?? 0, COUNT));
    },
    /** A note was opened from the search. */
    found: () => void (isFound = true),
    isOpen: () => Boolean(card),
  };
}
