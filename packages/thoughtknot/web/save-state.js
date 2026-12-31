// Whether what the user typed is saved (#3497). One of these serves a whole page, so every screen says the same thing.
// It knows nothing of notes or of the server: it hears of each request, and works out what to say.

/** How long a save may take before the screen says so. Most are quicker, and a sign that flickers is no help. */
const SHOWN_AFTER_MS = 300;
const FIRST_TRY_MS = 1500;
const LAST_TRY_MS = 30_000;
/** What browsers and the bridge to an assistant's app say when there is no answer at all. */
const NO_ANSWER =
  /failed to fetch|load failed|networkerror|network error|connection (?:closed|refused|lost)|not connected|request timed out/i;

/** Whether a request failed because nothing answered. A refusal is an answer. */
export const isOffline = (err) =>
  Boolean(err) && !err.status && (err.isOffline === true || NO_ANSWER.test(String(err.message ?? err)));

const isChange = (opts) => Boolean(opts?.method) && opts.method !== 'GET';

/** `ping` asks the server for something small. It fails as any other request does when nothing answers. */
export function createSaveState({ ping = null, later = setTimeout, cancel = clearTimeout } = {}) {
  const typed = new Map();
  const refused = new Map();
  const listeners = new Set();
  const onBack = new Set();
  let isAway = false;
  let isKept = false;
  let tries = 0;
  /** How often it went away since something was saved. A connection that comes and goes is asked less often. */
  let times = 0;
  let isSoon = false;
  let timer = null;
  let shown = 'saved';

  const now = () => {
    if (isAway) return 'offline';
    if (refused.size > 0) return 'failed';
    const waits = [...typed.values()];
    if (waits.some((one) => one.isSlow)) return 'saving';
    return waits.some((one) => one.isUnsaved) ? 'waiting' : 'saved';
  };
  const tell = () => {
    const next = now();
    if (next === shown) return;
    shown = next;
    for (const fn of listeners) fn(next);
  };
  const stopWaiting = (key) => {
    cancel(typed.get(key)?.timer);
    typed.delete(key);
  };

  const back = async () => {
    if (!isAway) return;
    isAway = false;
    cancel(timer);
    tell();
    for (const fn of onBack) await Promise.resolve(fn()).catch(() => {});
  };
  const askIn = (step) => {
    cancel(timer);
    timer = later(lookAgain, Math.min(LAST_TRY_MS, FIRST_TRY_MS * 2 ** step));
    // Only a browser waits for it. A test that has ended does not.
    timer?.unref?.();
  };
  /** Something was read while it was away, so it is worth asking soon, but not at once: writing may still fail. */
  const askSoon = () => {
    if (isSoon) return;
    isSoon = true;
    askIn(times - 1);
  };
  const lookAgain = async () => {
    cancel(timer);
    isSoon = false;
    if (!isAway || !ping) return;
    try {
      await ping();
    } catch (err) {
      if (isOffline(err)) {
        tries += 1;
        if (isAway) askIn(tries);
        return;
      }
    }
    await back();
  };
  const lost = () => {
    if (isAway) return;
    isAway = true;
    times += 1;
    tries = times - 1;
    isSoon = true;
    askIn(tries);
    tell();
  };

  return {
    state: () => shown,
    /** Why something was not saved, for the user to read. */
    why: () => [...refused.values()].at(-1) ?? '',
    /** Something was typed that is not saved yet. With `isSlow` the screen says so at once. */
    typed(key, { isSlow = false } = {}) {
      refused.delete(key);
      if (typed.has(key)) {
        if (isSlow) Object.assign(typed.get(key), { isSlow: true, isUnsaved: false });
      } else {
        const one = { isSlow, timer: null };
        one.timer = later(() => ((one.isSlow = true), tell()), SHOWN_AFTER_MS);
        typed.set(key, one);
      }
      tell();
    },
    /** Something was typed that is only saved when the user presses Save. */
    unsaved(key) {
      stopWaiting(key);
      refused.delete(key);
      typed.set(key, { isUnsaved: true });
      tell();
    },
    saved(key) {
      times = 0;
      stopWaiting(key);
      refused.delete(key);
      tell();
    },
    /** It is not on its way any more, and was not saved. Whoever sent it says why. */
    gone(key) {
      stopWaiting(key);
      tell();
    },
    refused(key, why) {
      stopWaiting(key);
      refused.set(key, why);
      tell();
    },
    /** Whether what is typed while offline would still be there after the app was closed. */
    isKept: () => isKept,
    setKept: (is) => (isKept = is),
    /** Passes a request on, and notices whether there was an answer. */
    listen: (door) =>
      door &&
      (async (...given) => {
        try {
          const out = await door(...given);
          if (isAway && isChange(given[1])) void back();
          else if (isAway) askSoon();
          return out;
        } catch (err) {
          if (isOffline(err)) lost();
          else if (isAway && err?.status) askSoon();
          throw err;
        }
      }),
    lookAgain,
    onBack: (fn) => (onBack.add(fn), () => onBack.delete(fn)),
    watch: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
  };
}
