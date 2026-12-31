// Keeps how the app looks in the research vault (#3595), for a window that may keep nothing itself, such as the app in
// Antigravity. Any other window keeps it in the browser (web/mm-chrome.js), and then nothing here does anything.

const AT = '/api/core/research/look';

/** `prefs` gives `window.__TK_UI_PREFS__`, or nothing on a page without it. */
export function createKeptLook({ api, prefs }) {
  let loading = null;
  let isLoaded = false;
  let hasFailed = false;
  /** What the vault has, as text, and what the window started with. */
  let kept = '';
  let start = null;
  let turn = Promise.resolve();

  const send = () => {
    turn = turn.then(async () => {
      const look = prefs().getPrefs();
      const next = JSON.stringify(look);
      if (next === kept) return;
      try {
        const answer = await api(AT, { method: 'POST', body: { look } });
        if (answer?.ok !== true) throw new Error('It was not kept.');
        kept = next;
        prefs().keptInVault(true);
      } catch {
        // Settings says so. The next change tries again.
        prefs().keptInVault(false);
      }
    });
    return turn;
  };

  async function read() {
    try {
      const { look } = await api(AT);
      const now = prefs().getPrefs();
      // What the user changed before the vault answered stays.
      const mine = Object.entries(now).filter(([name, value]) => value !== start[name]);
      kept = JSON.stringify(look);
      isLoaded = true;
      if (look) prefs().usePrefs({ ...look, ...Object.fromEntries(mine) });
      prefs().keptInVault(true);
      if (mine.length) await send();
    } catch {
      hasFailed = true;
      prefs().keptInVault(false);
    } finally {
      loading = null;
    }
  }

  /** The main page makes its display settings after this. */
  const watch = () => {
    if (start || !prefs()) return;
    start = prefs().getPrefs();
    prefs().subscribe(() => {
      if (isLoaded) void send();
      else if (hasFailed) void load();
    });
  };

  /** Once the vault answers. Safe to call again: after a failure it tries once more, and so does the next change. */
  function load() {
    watch();
    if (isLoaded || prefs()?.isKeptHere?.() !== false) return Promise.resolve();
    loading ??= read();
    return loading;
  }
  watch();
  return { load };
}
