// Private notes on the screen of the browser app, and how the page lets go of them (#3503). It does so when their vault
// locks, by a press, after half an hour or from another window, when the session ends, and when the user goes to Research.

const NEXT = 'tk-after-private';

/**
 * Starting the page again is the one way to be sure that no words, photos or drafts stay on the screen or in the memory
 * of the page. `isPrivateOpen` says whether private notes are chosen, and `isInNotes` whether to come back to Notes.
 */
export function keepPrivateIn({ view, isPrivateOpen, isInNotes = () => false }) {
  let wasOpen = false;
  let isGoing = false;
  const startAgain = async (why, saved = null) => {
    if (isGoing) return;
    isGoing = true;
    try {
      view.sessionStorage.setItem(NEXT, JSON.stringify({ why, isInNotes: isInNotes() }));
    } catch {
      // It only says why the page started again, and which screen was open.
    }
    // Emptied as well, because a browser can put back what was typed after a page starts again.
    view.document.body.replaceChildren();
    await saved;
    view.location.reload();
  };
  return {
    /**
     * Private notes were just read, so their vault was open, also when another window opened it. True when that is news:
     * it can have locked again since, so the page then asks.
     */
    wasRead() {
      const isNews = !wasOpen;
      wasOpen = true;
      return isNews;
    },
    /** What the server says about the vault. */
    tell({ unlocked }) {
      const isLockedNow = wasOpen && !unlocked;
      wasOpen = Boolean(unlocked);
      if (isLockedNow && isPrivateOpen()) void startAgain('locked');
    },
    /** The session is over, so the server says no more about the vault. */
    ended() {
      if (wasOpen && isPrivateOpen()) void startAgain('ended');
    },
    /** The user goes to Research. `saved` resolves when what was just typed is saved. False when nothing was open. */
    leave(saved) {
      if (!wasOpen) return false;
      void startAgain('left', saved);
      return true;
    },
  };
}

/** The changes on their way to the server. One can wait behind another, and words or a moved drawing are sent up to 0.9 seconds later. */
export function changesOnTheirWay({ restMs = 1000, maxMs = 3000 } = {}) {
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
    /** Resolves when all of them are there and no new one came for a moment. It waits no longer than `maxMs`. */
    async allSaved() {
      const from = Date.now();
      lastAt = from;
      while (Date.now() - from < maxMs && (going.size > 0 || Date.now() - lastAt < restMs)) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(50, restMs)));
      }
    },
  };
}

const WORDS = {
  locked: 'The private vault is locked, so its notes are closed.',
  ended: 'You are signed out, so your private notes are closed.',
};

/** What to say, and whether to open Notes, once after the page started again. */
export function afterPrivate(view) {
  try {
    const { why, isInNotes } = JSON.parse(view.sessionStorage.getItem(NEXT) || '{}');
    view.sessionStorage.removeItem(NEXT);
    return { said: WORDS[why] ?? null, isInNotes: Boolean(isInNotes) };
  } catch {
    return { said: null, isInNotes: false };
  }
}
