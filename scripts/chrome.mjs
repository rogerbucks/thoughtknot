// A headless Chrome driven over the DevTools protocol with Node's own WebSocket, so no browser library is installed.
// The user guide's screenshots (wiki-screens.mjs) and the checks run in a real browser (spec §41:
// a11y_targets_reflow_auto) share it. Chrome is the one given, the first of the usual names on the PATH, or where a Mac
// or a Windows PC installs it.
//
// No Chrome is left open (spec §13, capped_test_run). Each call to it has a time limit, and so has its whole life.
// A call also fails once Chrome is gone. So a hung page fails its check, and the check's `finally` runs. Stopping it
// ends its helper processes too. So does the end of the process that started it, by exit or by a signal.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Where a Mac or a Windows PC installs Chrome. Neither puts it on the PATH. */
export const INSTALLED = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ],
};

/** The Chrome to run: the one given, the first of the usual names found on the PATH, or the first one installed. */
export function findChrome(
  given,
  which = (n) => execFileSync('which', [n], { encoding: 'utf8' }).trim(),
  { platform = process.platform, exists = existsSync } = {},
) {
  if (given) return given;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'])
    try {
      const found = which(name);
      if (found) return found;
    } catch {
      // not this one
    }
  const installed = (INSTALLED[platform] ?? []).find((path) => exists(path));
  if (installed) return installed;
  throw new Error('no Chrome found: give one with --chrome PATH');
}

/** How long one call to Chrome may go unanswered: 3 minutes, well over the slowest on a busy machine. */
export const CALL_MS = 180_000;
/** How long one Chrome may stay open: 10 minutes, twice the slowest file of the suite, and under the run's 20. */
export const LIFE_MS = 600_000;
/** How long Chrome has to end when asked, before it is killed. */
const END_MS = 5_000;

/** How often a start is checked on, 100 ms apart: 30 seconds, as a busy test runner can be slow to start Chrome. */
const START_TRIES = 300;

/**
 * Chrome's first page, from `list`, its list of pages. The list is asked again, up to `tries` times, while it cannot be
 * read or holds no page yet: Chrome answers with an empty list before its first page is open.
 */
export async function firstPage(
  list,
  { tries = START_TRIES, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {},
) {
  for (let i = 0; i < tries; i++) {
    const pages = await list().catch(() => null);
    const page = Array.isArray(pages) ? pages.find((p) => p.type === 'page') : undefined;
    if (page) return page;
    await wait(100);
  }
  throw new Error('Chrome opened no page');
}

/**
 * The port Chrome's DevTools took, from the file it writes in its profile once it listens. Chrome is asked for any free
 * port, so two Chromes started at once never pick the same one. The file is read again, up to `tries` times, until then.
 */
export async function portOf(
  profile,
  {
    tries = START_TRIES,
    wait = (ms) => new Promise((r) => setTimeout(r, ms)),
    read = () => readFileSync(join(profile, 'DevToolsActivePort'), 'utf8'),
  } = {},
) {
  for (let i = 0; i < tries; i++) {
    let text = '';
    try {
      text = read();
    } catch {
      // not written yet
    }
    const port = Number.parseInt(text.split('\n')[0] ?? '', 10);
    if (port > 0) return port;
    await wait(100);
  }
  throw new Error('Chrome opened no DevTools port');
}

/**
 * A DevTools session on Chrome's first page: send(method, params) resolves with the result, or throws its error. It also
 * throws when no answer comes in `callMs`, and once the connection is closed, with `gone()` as the reason. on(event,
 * handler) hands each event of that name to the handler, with its params.
 */
async function devtools(port, { callMs, gone }) {
  const list = () => fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(END_MS) });
  const page = await firstPage(() => list().then((r) => r.json()));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let timer;
  await new Promise((done, fail) => {
    timer = setTimeout(() => fail(new Error('Chrome opened no page')), START_TRIES * 100);
    ws.onopen = done;
    ws.onerror = fail;
  }).finally(() => clearTimeout(timer));
  let id = 0;
  let closed = false;
  const waiting = new Map();
  const handlers = new Map();
  const close = () => {
    closed = true;
    for (const [, fail] of waiting.values()) fail(new Error(gone()));
    waiting.clear();
    ws.close();
  };
  ws.onclose = close;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method) for (const handler of handlers.get(m.method) ?? []) handler(m.params);
    if (!waiting.has(m.id)) return;
    const [done, fail] = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) fail(new Error(m.error.message));
    else done(m.result);
  };
  const send = (method, params = {}) => {
    const answer = new Promise((done, fail) => {
      if (closed) return fail(new Error(gone()));
      const call = ++id;
      const late = setTimeout(() => {
        waiting.delete(call);
        fail(new Error(`Chrome gave no answer to ${method} in ${callMs / 1000} s`));
      }, callMs);
      const settle = (give) => (value) => (clearTimeout(late), give(value));
      waiting.set(call, [settle(done), settle(fail)]);
      ws.send(JSON.stringify({ id: call, method, params }));
    });
    answer.catch(() => {}); // a call nobody waits for must not fail the process when Chrome closes
    return answer;
  };
  const on = (event, handler) => handlers.set(event, [...(handlers.get(event) ?? []), handler]);
  return { send, on, close };
}

/** Runs a line of script in the page and gives back its value. */
export async function run(send, expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description ?? 'failed'}`);
  return r.result.value;
}

/**
 * Removes a Chrome profile folder, trying again for two seconds while Chrome's helpers still write to it. A folder still
 * busy after that (ENOTEMPTY or EBUSY) is left in the temporary folder for the system to clear. Any other error is thrown.
 */
export function removeProfile(profile, remove = rmSync) {
  try {
    remove(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } catch (e) {
    if (e?.code !== 'ENOTEMPTY' && e?.code !== 'EBUSY') throw e;
  }
}

/** The processes that name `profile`, from the output of `ps -A -ww -o pid=,command=`. */
export function processesOn(listing, profile) {
  return listing
    .split('\n')
    .filter((line) => line.includes(`--user-data-dir=${profile}`))
    .map((line) => Number.parseInt(line, 10))
    .filter((pid) => pid > 0);
}

/**
 * Chrome's helpers as they run now. Each names Chrome's profile, so one is found even once Chrome has died and it has no
 * parent left to name.
 */
function helpersOf(profile) {
  if (process.platform === 'win32') return [];
  try {
    const options = { encoding: 'utf8', maxBuffer: 1 << 24 };
    return processesOn(execFileSync('ps', ['-A', '-ww', '-o', 'pid=,command='], options), profile);
  } catch {
    return []; // a sandbox that refuses ps: Chrome itself is still ended
  }
}

/** Kills Chrome and its `helpers` at once. */
function killAll(browser, helpers) {
  if (browser.exitCode === null && browser.signalCode === null) {
    try {
      // Windows keeps no group of Chrome's processes: its tree is ended by name
      if (process.platform === 'win32') execFileSync('taskkill', ['/T', '/F', '/PID', String(browser.pid)]);
      else browser.kill('SIGKILL');
    } catch {
      // already gone
    }
  }
  for (const pid of helpers)
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
}

/** Every Chrome this process has open, each as the function that kills it at once. */
const open = new Set();
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const killOpen = () => {
  for (const kill of open) kill();
  open.clear();
};
/** Kills what is open, then lets the signal end the process as it would have, unless something else handles it. */
const onSignal = (signal) => {
  killOpen();
  unwatch();
  if (!process.listenerCount(signal)) process.kill(process.pid, signal);
};
function watch(kill) {
  if (!open.size) {
    process.on('exit', killOpen);
    for (const signal of SIGNALS) process.on(signal, onSignal);
  }
  open.add(kill);
}
function unwatch(kill) {
  open.delete(kill);
  if (open.size) return;
  process.off('exit', killOpen);
  for (const signal of SIGNALS) process.off(signal, onSignal);
}

/**
 * Runs `start` again, up to `attempts` times in all, when Chrome did not come up: it opened no DevTools port or no page.
 * Each try starts a fresh Chrome. Any other error is thrown at once, as a retry would not help.
 */
export async function startAgainIfStuck(start, attempts = 2) {
  for (let i = 1; ; i++) {
    try {
      return await start();
    } catch (e) {
      if (i >= attempts || !/^Chrome opened no (page|DevTools port)$/.test(e?.message ?? '')) throw e;
    }
  }
}

/** How many headless Chromes may be open at once across all the test processes of a machine (about 1.5 GB each). */
export const CHROME_SLOTS = Number(process.env.THOUGHTKNOT_CHROME_SLOTS) || 2;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM';
  }
};

/** How long a reaper's lock may stand before it is taken to be left by a process that died while reaping. */
const REAP_LOCK_MS = 10_000;

/**
 * Removes the slot left by `owner`, a process that is gone, and says whether it did. Two processes can both find the
 * same slot left behind. If both removed it, the second could remove the slot the first had just taken. Or it could
 * fail with ENOTEMPTY as the first wrote its pid. So only the process holding the slot's reap lock removes it, and only once
 * it has read the dead owner's pid again under the lock.
 */
function reap(slot, owner) {
  const lock = `${slot}.reap`;
  try {
    mkdirSync(lock);
  } catch (e) {
    if (e?.code !== 'EEXIST') throw e;
    try {
      if (Date.now() - statSync(lock).mtimeMs > REAP_LOCK_MS) rmSync(lock, { recursive: true, force: true });
    } catch {
      // the lock went while it was looked at
    }
    return false;
  }
  try {
    let now = 0;
    try {
      now = Number(readFileSync(join(slot, 'pid'), 'utf8'));
    } catch {
      return false; // already removed, or taken again by a process that has not written its pid yet
    }
    if (now !== owner || alive(now)) return false;
    rmSync(slot, { recursive: true, force: true });
    return true;
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/**
 * Waits for one of `limit` slots and returns the function that frees it. A slot is a folder made in `dir`. It holds the
 * pid of the process using it. Test files run as separate processes, so the folders are how they count each other.
 * Four browser-heavy files in one CI shard once peaked at 8.1 GB. So no more than `limit` Chromes run at once, and the
 * others wait their turn. A slot whose process is gone is taken over.
 */
export async function takeChromeSlot({
  dir = join(tmpdir(), 'thoughtknot-chrome-slots'),
  limit = CHROME_SLOTS,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
} = {}) {
  mkdirSync(dir, { recursive: true });
  for (;;) {
    for (let i = 0; i < limit; i++) {
      const slot = join(dir, `slot-${i}`);
      try {
        mkdirSync(slot);
      } catch (e) {
        if (e?.code !== 'EEXIST') throw e;
        let owner = 0;
        try {
          owner = Number(readFileSync(join(slot, 'pid'), 'utf8'));
        } catch {
          continue; // just made by another process, which has not written its pid yet
        }
        if (alive(owner)) continue;
        if (reap(slot, owner)) i--; // try this slot again, now it is free
        continue;
      }
      writeFileSync(join(slot, 'pid'), String(process.pid));
      return () => rmSync(slot, { recursive: true, force: true });
    }
    await sleep(250);
  }
}

/**
 * Starts a headless Chrome on a fresh profile, its page `width` by `height` CSS pixels at `scale`.
 * - send speaks the DevTools protocol, and on hears its events.
 * - run runs a line of script in the page.
 * - resize sets a new width.
 * - stop ends it all.
 * `flags` are more of Chrome's switches, such as those that let it paint with WebGL and WebGPU in software. `callMs`
 * is how long one call may go unanswered, and `lifeMs` how long this Chrome may stay open. `pid` and `profile` name it.
 */
export async function startChrome(options) {
  const release = await takeChromeSlot();
  try {
    const started = await startAgainIfStuck(() => startOnce(options));
    let freed = false;
    const free = () => {
      if (!freed) release();
      freed = true;
    };
    started.exited.then(free); // a Chrome that ended by itself, or at its time limit, holds no slot
    return {
      ...started,
      stop: async () => {
        try {
          await started.stop();
        } finally {
          free();
        }
      },
    };
  } catch (e) {
    release();
    throw e;
  }
}

/**
 * The media features every check starts from, whatever the machine is set to. A Mac can ask for reduced motion, and
 * then every glide jumps to its end: the checks of a glide would fail there only. A check may still ask for it.
 */
export const SETTLED_MEDIA = [{ name: 'prefers-reduced-motion', value: 'no-preference' }];

/** One try at starting Chrome, as `startChrome` describes. */
async function startOnce({
  chrome,
  width = 1400,
  height = 1000,
  scale = 2,
  flags = [],
  callMs = CALL_MS,
  lifeMs = LIFE_MS,
} = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'thoughtknot-chrome-'));
  const browser = spawn(
    findChrome(chrome),
    [
      '--headless=new',
      '--no-sandbox',
      ...(flags.length ? [] : ['--disable-gpu']),
      '--no-proxy-server',
      '--hide-scrollbars',
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      ...flags,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  // a Chrome that could not be started says `error` and never `exit`
  const exited = new Promise((done) => (browser.once('exit', done), browser.once('error', done)));
  let why = 'Chrome closed';
  const kill = () => {
    killAll(browser, helpersOf(profile));
    removeProfile(profile);
  };
  watch(kill);
  const life = setTimeout(() => {
    why = `Chrome was stopped: open longer than ${lifeMs / 1000} s`;
    kill();
  }, lifeMs);
  life.unref(); // Chrome itself keeps the process going while it is open
  exited.then(() => {
    clearTimeout(life);
    killAll(browser, helpersOf(profile)); // a Chrome that died by itself can leave a helper running
  });
  const stop = async () => {
    browser.kill();
    const stubborn = setTimeout(() => killAll(browser, helpersOf(profile)), END_MS);
    await exited;
    clearTimeout(stubborn);
    // Chrome's helpers may still write to the profile for a moment after it exits, so its removal is tried again for two
    // seconds. A profile still busy after that is left in the temporary folder, which is no reason to fail a check.
    removeProfile(profile);
    unwatch(kill);
  };
  try {
    const { send, on, close } = await devtools(await portOf(profile), { callMs, gone: () => why });
    await send('Page.enable');
    await send('Emulation.setEmulatedMedia', { features: SETTLED_MEDIA });
    const resize = (w, h = height) =>
      send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false });
    await resize(width);
    return {
      pid: browser.pid,
      profile,
      exited,
      send,
      on,
      run: (expression) => run(send, expression),
      resize,
      stop: () => {
        close();
        return stop();
      },
    };
  } catch (e) {
    await stop();
    throw e;
  }
}
