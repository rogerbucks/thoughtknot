// Keeps typing that is not saved yet in the research vault (#3497), for a window that may keep nothing itself, such as
// the app in Antigravity. It does the same jobs as web/kept-typing.js. It needs an answer from the vault, so it keeps
// typing when the window closes, and not when the connection has dropped first.

/** How often a window says that it is still typing. The server takes it as closed after a few of these. */
const BEAT_MS = 30_000;

export function createVaultTyping({ api }) {
  const at = '/api/core/research/drafts';
  const by = Math.random().toString(36).slice(2);
  /** What this window is typing now, each with its timer. */
  const held = new Map();
  let isReady = null;
  let turn = Promise.resolve();
  /** One after the other, so that a slow one never puts back what was dropped after it. */
  const send = (body) => {
    const next = turn
      .then(() => api(at, { method: 'POST', body }))
      .then(
        () => true,
        () => false,
      );
    turn = next;
    return next;
  };
  const ready = (zone) => {
    if (zone !== 'research') return Promise.resolve(false);
    isReady ??= api(at).then(
      () => true,
      () => ((isReady = null), false),
    );
    return isReady;
  };
  const letGo = (id) => {
    if (!held.has(id)) return;
    clearInterval(held.get(id));
    held.delete(id);
    void send({ id, by, hold: false });
  };
  // A window that closes says so, where it still can. Otherwise the server finds out in a few minutes.
  globalThis.window?.addEventListener?.('pagehide', () => [...held.keys()].forEach(letGo));
  return {
    ready,
    forget() {},
    put: async (zone, id, data) => (await ready(zone)) && send({ id, data, ...(held.has(id) && { by }) }),
    drop: async (zone, id) => (await ready(zone)) && send({ id, drop: true }),
    all: async (zone) => ((await ready(zone)) ? (await api(at)).drafts : []),
    hold(zone, id) {
      if (zone !== 'research') return () => {};
      letGo(id);
      const beat = setInterval(() => void send({ id, by, hold: true }), BEAT_MS);
      beat?.unref?.();
      held.set(id, beat);
      return () => held.get(id) === beat && letGo(id);
    },
    async isHeld(zone, id) {
      if (!(await ready(zone))) return false;
      const one = (await api(at)).drafts.find((draft) => draft.id === id);
      return Boolean(one?.held_by) && one.held_by !== by;
    },
  };
}

/** The first of these that works in this window, for each vault. */
export function firstThatKeeps(...ways) {
  const chosen = new Map();
  const pick = async (zone) => {
    if (chosen.has(zone)) return chosen.get(zone);
    for (const way of ways) {
      if (!(await way.ready(zone))) continue;
      chosen.set(zone, way);
      return way;
    }
    return null;
  };
  return {
    ready: async (zone) => Boolean(await pick(zone)),
    forget: (zone) => {
      chosen.delete(zone);
      for (const way of ways) way.forget(zone);
    },
    put: async (zone, ...more) => (await pick(zone))?.put(zone, ...more) ?? false,
    drop: async (zone, ...more) => (await pick(zone))?.drop(zone, ...more) ?? false,
    all: async (zone) => (await pick(zone))?.all(zone) ?? [],
    // Before the first words are kept it is not known yet which one it will be, so each of them is told.
    hold: (...given) => {
      const letGo = ways.map((way) => way.hold(...given));
      return () => letGo.forEach((one) => one());
    },
    isHeld: async (zone, ...more) => (await pick(zone))?.isHeld(zone, ...more) ?? false,
  };
}
