// Ending the headless Chrome that chrome.mjs starts (ES§13, capped_test_run): Chrome and its helper processes. It is
// done when asked, and also when the process that started Chrome ends, by exit or by a signal. So a test that fails,
// hangs or is stopped leaves no Chrome running.
import { execFileSync } from 'node:child_process';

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

/** How often the helpers are looked for again, as one may have been starting while the list was read. */
const SWEEPS = 5;

/**
 * Kills Chrome at once, then its helpers. Chrome goes first, so it starts no more of them. They are then looked for
 * until none is found: a list read before Chrome ends can miss one it was just starting.
 */
export function endAll(browser, profile, helpers = () => helpersOf(profile)) {
  if (browser.exitCode === null && browser.signalCode === null) {
    try {
      // Windows keeps no group of Chrome's processes: its tree is ended by name
      if (process.platform === 'win32') execFileSync('taskkill', ['/T', '/F', '/PID', String(browser.pid)]);
      else browser.kill('SIGKILL');
    } catch {
      // already gone
    }
  }
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const found = helpers();
    if (!found.length) return;
    for (const pid of found)
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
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

/** Has `kill` run if this process ends before `unwatch(kill)`. */
export function watch(kill) {
  if (!open.size) {
    process.on('exit', killOpen);
    for (const signal of SIGNALS) process.on(signal, onSignal);
  }
  open.add(kill);
}

/** Forgets `kill`: its Chrome has ended. With none left open, the process is as it was. */
export function unwatch(kill) {
  open.delete(kill);
  if (open.size) return;
  process.off('exit', killOpen);
  for (const signal of SIGNALS) process.off(signal, onSignal);
}
