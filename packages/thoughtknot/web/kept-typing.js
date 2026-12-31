// What the user typed and is not saved yet, kept in this browser so that closing the app or losing the connection does
// not lose it (#3497). It is locked with a key that only the open vault has: nothing that can be read is left on the disk,
// and while the private vault is locked, what was typed there stays locked too.

const START = 'tk-kept/';
/** Of a vault that is not used here any more, such as one for a test. */
const OLD_MS = 30 * 24 * 60 * 60 * 1000;
const nameOf = (zone, id) => `${START}${zone}/${encodeURIComponent(id)}`;
const toText = (bytes) => btoa(Array.from(new Uint8Array(bytes), (one) => String.fromCharCode(one)).join(''));
const toBytes = (text) => Uint8Array.from(atob(text), (one) => one.charCodeAt(0));

function ownStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    // A window that may not keep anything.
    return null;
  }
}

/**
 * `readKey` gets the key of a vault, or null where there is none for this window. Nothing here throws: when something
 * can't be kept, `put` says so, and the words are still on the screen.
 */
export function createKeptTyping({
  readKey,
  storage = ownStorage(),
  crypto = globalThis.crypto,
  locks = globalThis.navigator?.locks,
  now = Date.now,
}) {
  const keys = new Map();
  const queues = new Map();
  const canKeep = Boolean(storage && crypto?.subtle);

  const keyOf = (zone) => {
    if (!keys.has(zone)) {
      const got = (async () => {
        const text = canKeep ? await readKey(zone) : null;
        if (!text) return null;
        return crypto.subtle.importKey('raw', toBytes(text), 'AES-GCM', false, ['encrypt', 'decrypt']);
      })().catch(() => null);
      keys.set(zone, got);
      // It is asked for again next time, because the vault may have been locked or out of reach.
      void got.then((key) => key ?? (keys.get(zone) === got && keys.delete(zone)));
    }
    return keys.get(zone);
  };

  /** One after the other for each name, so that a slow write never comes after the removal that followed it. */
  const inTurn = (name, fn) => {
    const next = (queues.get(name) ?? Promise.resolve()).then(fn).catch(() => false);
    queues.set(name, next);
    void next.then(() => queues.get(name) === next && queues.delete(name));
    return next;
  };

  const open = async (name, key) => {
    const { iv, words } = JSON.parse(storage.getItem(name));
    const how = { name: 'AES-GCM', iv: toBytes(iv), additionalData: new TextEncoder().encode(name) };
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(how, key, toBytes(words))));
  };

  const isOld = (name) => {
    try {
      return !(now() - JSON.parse(storage.getItem(name)).at < OLD_MS);
    } catch {
      return true;
    }
  };

  return {
    /** Gets the key while the server answers, and says whether typing can be kept in this vault. */
    ready: async (zone) => Boolean(await keyOf(zone)),
    /** The key of a vault that was locked must not stay in memory. */
    forget: (zone) => void keys.delete(zone),
    put(zone, id, data) {
      const name = nameOf(zone, id);
      return inTurn(name, async () => {
        const key = await keyOf(zone);
        if (!key) return false;
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const how = { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(name) };
        const words = await crypto.subtle.encrypt(how, key, new TextEncoder().encode(JSON.stringify(data)));
        storage.setItem(name, JSON.stringify({ at: now(), iv: toText(iv), words: toText(words) }));
        return true;
      });
    },
    drop(zone, id) {
      const name = nameOf(zone, id);
      return inTurn(name, () => (storage?.removeItem(name), true));
    },
    /** Everything that is kept of a vault and can be read with its key, as `{ id, data }`. */
    async all(zone) {
      const key = await keyOf(zone);
      if (!key) return [];
      const start = `${START}${zone}/`;
      const names = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((n) =>
        n?.startsWith(start),
      );
      const found = [];
      for (const name of names) {
        // What waited for a month is let go, or the sign would never say "Saved" again.
        if (isOld(name)) {
          storage.removeItem(name);
          continue;
        }
        try {
          found.push({ id: decodeURIComponent(name.slice(start.length)), data: await open(name, key) });
        } catch {
          // Another vault's, at the same address. It may come back, so it only goes when it is old.
        }
      }
      return found;
    },
    /** Says that this window is still busy with it, until the function that it gives is called. */
    hold(zone, id) {
      let letGo = () => {};
      const until = new Promise((resolve) => (letGo = resolve));
      void locks?.request?.(nameOf(zone, id), () => until).catch?.(() => {});
      return letGo;
    },
    /** Holds it as well, unless another window does: then null. Without a way to tell, it is taken as left behind. */
    async take(zone, id) {
      if (!locks?.request) return () => {};
      return new Promise((resolve) => {
        const got = (lock) => (lock ? new Promise((letGo) => resolve(letGo)) : resolve(null));
        locks.request(nameOf(zone, id), { ifAvailable: true }, got).catch(() => resolve(null));
      });
    },
  };
}
