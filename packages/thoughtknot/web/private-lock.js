// Private notes in the page of the browser app, and how it lets go of them (#3503): when their vault locks, by a press,
// after half an hour or from another window, and when the session ends.

const NEXT = 'tk-after-private';

/**
 * Starting the page again is the one way to be sure that no words, photos or drafts stay on the screen or in the memory
 * of the page. That is also needed in Research, when Private was open before. There it waits for `whenSaved`, because
 * nothing private is on the screen by then, and what is typed in Research must not be lost.
 *
 * `isPrivateOpen` says whether Private is chosen. `next` gives what the page should open again. `stays` gives a dialog
 * that has to stay until the user closes it.
 */
export function keepPrivateIn({ view, isPrivateOpen, whenSaved, next = () => ({}), stays = () => null }) {
  let isInPage = false;
  let isGoing = false;
  async function startAgain(why) {
    if (isGoing) return;
    isGoing = true;
    if (!isPrivateOpen()) await whenSaved();
    try {
      view.sessionStorage.setItem(NEXT, JSON.stringify({ why, ...next() }));
    } catch {
      // It only says why the page started again, and what was open.
    }
    // Emptied as well, because a browser can put back what was typed after a page starts again.
    const dialog = stays();
    for (const el of [...view.document.body.children]) if (el !== dialog) el.remove();
    if (dialog) await new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    view.location.reload();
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
      if (isInPage && !unlocked) void startAgain('locked');
    },
    /** The session is over, so the server says no more about the vault. */
    ended() {
      if (isInPage) void startAgain('ended');
    },
  };
}

/** The changes on their way to the server. One can wait behind another, and words or a moved drawing are sent up to 0.9 seconds later. */
export function changesOnTheirWay({ maxMs = 3000 } = {}) {
  const going = new Set();
  let lastAt = 0;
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
    /** Resolves when none is on its way, and none came for `restMs`. It waits no longer than `maxMs`. */
    async allSent(restMs = 1000) {
      const from = Date.now();
      lastAt = from;
      while (Date.now() - from < maxMs && (going.size > 0 || Date.now() - lastAt < restMs)) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    },
  };
}

const WORDS = {
  locked: 'The private vault is locked, so its notes are closed.',
  ended: 'You are signed out, so your private notes are closed.',
};

/** What to say and what to open, once after the page started again. */
export function afterPrivate(view) {
  try {
    const { why, ...open } = JSON.parse(view.sessionStorage.getItem(NEXT) || '{}');
    view.sessionStorage.removeItem(NEXT);
    return { ...open, said: WORDS[why] ?? null };
  } catch {
    return { said: null };
  }
}
