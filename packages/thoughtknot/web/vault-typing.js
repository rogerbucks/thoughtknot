// Keeps typing that is not saved yet in the research vault (#3497), for a window that may keep nothing itself, such as
// the app in Antigravity. It does the same jobs as web/kept-typing.js. It needs an answer from the vault, so it keeps
// typing when the window closes, and not when the connection has dropped first.

export function createVaultTyping({ api }) {
  const at = '/api/core/research/drafts';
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
  return {
    ready,
    forget() {},
    put: async (zone, id, data) => (await ready(zone)) && send({ id, data }),
    drop: async (zone, id) => (await ready(zone)) && send({ id, drop: true }),
    all: async (zone) => ((await ready(zone)) ? (await api(at)).drafts : []),
    hold: () => () => {},
    isHeld: async () => false,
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
    hold: (...given) => ways[0].hold(...given),
    isHeld: async (zone, ...more) => (await pick(zone))?.isHeld(zone, ...more) ?? false,
  };
}
