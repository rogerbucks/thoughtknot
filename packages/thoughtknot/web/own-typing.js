// Which window has which words (#3497). Two windows can type in the same place, such as New Note, and each keeps its own.
// What a window left behind when it closed is taken over by one other window, never by two.

/** `kept` is web/kept-typing.js or web/vault-typing.js, where each name is one place. */
export function createOwnTyping(kept) {
  const mine = Math.random().toString(36).slice(2, 12);
  /** What this window has, by vault and name: where it is kept, and how to let go of it. */
  const own = new Map();
  /** Names for which something else was left behind too, which waits until this window's own is saved. */
  const left = new Set();
  /** What this window had when its vault was locked. Words that were on their way then can still turn out to be saved. */
  const before = new Map();
  const nameIn = (id) => id.replace(/~[a-z0-9]+$/, '');
  /** It is this window's from now on, until it is dropped or the window closes. */
  const hold = (zone, name) => {
    const at = `${zone}/${name}`;
    before.delete(at);
    if (!own.has(at)) {
      const id = `${name}~${mine}`;
      own.set(at, { id, letGo: kept.hold(zone, id) });
    }
    return own.get(at);
  };
  return {
    ready: (zone) => kept.ready(zone),
    hold: (zone, name) => void hold(zone, name),
    put: (zone, name, data) => kept.put(zone, hold(zone, name).id, data),
    /** Says whether something else under this name still waits, for `claim` to get. */
    async drop(zone, name) {
      const at = `${zone}/${name}`;
      const one = own.get(at);
      own.delete(at);
      if (one) {
        await kept.drop(zone, one.id);
        one.letGo();
      } else if (before.has(at)) {
        const id = before.get(at);
        before.delete(at);
        await kept.drop(zone, id);
      }
      return left.delete(at);
    },
    /**
     * Takes over what closed windows left, of the names that `isWanted` picks, as `found`. `isElsewhere` says that an
     * open window still has some.
     */
    async claim(zone, isWanted) {
      const taken = [];
      let isElsewhere = false;
      for (const { id } of await kept.all(zone)) {
        const name = nameIn(id);
        const at = `${zone}/${name}`;
        if (!isWanted(name) || own.get(at)?.id === id) continue;
        const letGo = own.has(at) ? null : await kept.take(zone, id);
        if (own.has(at)) {
          letGo?.();
          left.add(at);
        } else if (letGo) {
          own.set(at, { id, letGo });
          before.delete(at);
          taken.push({ at, name, id });
        } else isElsewhere = true;
      }
      if (taken.length === 0) return { found: [], isElsewhere };
      // Its own window may have saved or changed it just before it closed.
      const now = new Map((await kept.all(zone)).map(({ id, data }) => [id, data]));
      const found = [];
      for (const { at, name, id } of taken) {
        if (own.get(at)?.id !== id) continue;
        if (now.has(id)) found.push({ name, data: now.get(id) });
        else {
          own.get(at).letGo();
          own.delete(at);
        }
      }
      return { found, isElsewhere };
    },
    /** For a vault that was locked. What is kept stays where it is, for when it is opened again. */
    forget(zone) {
      for (const [at, one] of [...own])
        if (at.startsWith(`${zone}/`)) (own.delete(at), before.set(at, one.id), one.letGo());
      kept.forget(zone);
    },
  };
}
