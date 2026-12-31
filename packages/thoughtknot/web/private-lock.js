// What happens on the screen when the private vault locks, by a press, after half an hour, or from another window (#3503).

const LOCKED = 'tk-private-locked';

/**
 * Watches the state of the private vault, and starts the page again when it locks while its notes are open. That is the
 * one way to be sure that no words, photos or drafts of it stay on the screen or in the memory of the page.
 */
export function watchLock({ view, isPrivateOpen }) {
  let wasOpen = false;
  return ({ unlocked }) => {
    const isLockedNow = wasOpen && !unlocked;
    wasOpen = Boolean(unlocked);
    if (!isLockedNow || !isPrivateOpen()) return;
    view.document.documentElement.hidden = true;
    try {
      view.sessionStorage.setItem(LOCKED, '1');
    } catch {
      // It only says why the page started again.
    }
    view.location.reload();
  };
}

/** What to say once after that, or null. */
export function saidLocked(view) {
  try {
    if (!view.sessionStorage.getItem(LOCKED)) return null;
    view.sessionStorage.removeItem(LOCKED);
    return 'The private vault is locked, so its notes are closed.';
  } catch {
    return null;
  }
}
