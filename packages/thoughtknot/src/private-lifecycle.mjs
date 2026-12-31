// Opens the private database when its key is unlocked, and closes it before the key is thrown away.
import { forgetFiles } from './media-files.mjs';

/** `onOpening` runs once the passphrase was right and before the notes are open. When it or `onOpened` throws, all is locked again. */
export function wirePrivateSqliteLifecycle(store, coordinator, { onOpening = null, onOpened = null } = {}) {
  const openIfUnlocked = (isNew) => {
    if (!store.keyRing.isUnlocked()) return;
    try {
      onOpening?.({ isNew });
      coordinator.openPrivate(store.keyRing);
      onOpened?.({ isNew });
    } catch (err) {
      store.keyRing.lock();
      throw err;
    }
  };
  for (const method of ['init', 'unlockWithPassphrase', 'unlockWithRecoveryKey']) {
    const orig = store.keyRing[method].bind(store.keyRing);
    store.keyRing[method] = (...args) => {
      const res = orig(...args);
      openIfUnlocked(method === 'init');
      return res;
    };
  }
  for (const method of ['initAsync', 'unlockWithPassphraseAsync']) {
    const orig = store.keyRing[method].bind(store.keyRing);
    store.keyRing[method] = async (...args) => {
      const res = await orig(...args);
      openIfUnlocked(method === 'initAsync');
      return res;
    };
  }
  const origLock = store.keyRing.lock.bind(store.keyRing);
  store.keyRing.lock = () => {
    forgetFiles(store, 'private');
    coordinator.lockPrivate();
    return origLock();
  };
}
