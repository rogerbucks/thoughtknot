// Notices when a script on this page fails (#3533). It comes first, so it also sees a failure in the scripts after it.
// It keeps the kind of error and the lines of our code, never the message, because that can hold words from a note.
// `problem-report.js` sends these to the log on this computer, and tells the user when their work may be at risk.
(function () {
  const MOST = 20;
  const JUST_NOW_MS = 1000;
  const held = [];
  const heard = new Set();
  let listener = null;
  let lastAct = -Infinity;

  // The same names as in src/problem-log.mjs, which leaves out any other. They go in the log, in English.
  /* eslint-disable thoughtknot/words-in-a-list -- kept in the log, never shown from here */
  const MEANINGS = [
    ['used something that was not there', /^Cannot (read|set) propert|^(undefined|null) is not an object/],
    ['called something that is not a function', /is not a function/],
    ['used a name that does not exist', /is not defined$|Can't find variable/],
    ['went round in circles', /call stack|too much recursion/i],
    ['text that is not JSON', /JSON/],
  ];

  /* eslint-enable thoughtknot/words-in-a-list */

  /** `file:line:column` for each line of a stack that has one. The log keeps only those of our own files. */
  function framesOf(err) {
    let text = String(err.stack || '');
    const at = err.message ? text.indexOf(err.message) : -1;
    if (at >= 0) text = text.slice(at + err.message.length);
    const frames = [];
    for (const line of text.split('\n')) {
      const found = /([\w.-]+\.m?js)(?:\?[^\s:)]*)?(:\d{1,6}:\d{1,6})\)?$/.exec(line.trim());
      if (found && frames.length < 12) frames.push(found[1] + found[2]);
    }
    return frames;
  }

  /** A "no" from the server, a request that was stopped and a lost connection are not faults in a screen. */
  const isExpected = (err) =>
    err.status !== undefined || err.name === 'AbortError' || /fetch|network|load failed/i.test(err.message || '');

  function take(err, isAct) {
    if (!err || typeof err !== 'object' || isExpected(err)) return;
    const crash = {
      // eslint-disable-next-line thoughtknot/words-in-a-list -- kept in the log
      name: String(err.name || 'Error'),
      meaning: MEANINGS.find(([, pattern]) => pattern.test(err.message || ''))?.[0] ?? null,
      frames: framesOf(err),
    };
    const key = JSON.stringify(crash);
    // One that repeats on every frame is sent once from each page.
    if (heard.has(key) || heard.size >= MOST) return;
    heard.add(key);
    tell({ crash, isAct });
  }
  function tell(news) {
    if (listener) listener(news);
    else if (held.length < MOST) held.push(news);
  }

  for (const kind of ['pointerup', 'keydown']) {
    window.addEventListener(kind, () => (lastAct = performance.now()), { capture: true, passive: true });
  }
  window.addEventListener('error', (ev) => take(ev.error, performance.now() - lastAct < JUST_NOW_MS));
  window.addEventListener('unhandledrejection', (ev) => take(ev.reason, false));

  window.__TK_PROBLEMS__ = {
    /** For the answer to a request: a number in it means that the server or the plugin has noted a fault. */
    saw(answer, isWrite) {
      const said = answer?.message ?? answer?.structuredContent?.error ?? answer?.content?.[0]?.text;
      const number = answer?.problem ?? /^Something went wrong in the app\. \(Problem (\d+)\)/.exec(said || '')?.[1];
      if (isWrite && number) tell({ number: Number(number) });
    },
    listen(run) {
      listener = run;
      for (const news of held.splice(0)) run(news);
    },
  };
})();
