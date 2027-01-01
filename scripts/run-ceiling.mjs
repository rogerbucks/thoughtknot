#!/usr/bin/env node
// Runs a test command under a memory ceiling and a time ceiling (spec §13, capped_test_run). So a runaway test is
// stopped, with one line saying why, long before it can exhaust the machine. A single `node --test` run once grew to
// hundreds of gigabytes of swap in minutes, and the machine stopped dozens of other processes to survive it.
//
// The command runs in its own process group. About every 500 ms the resident memory of every process in the group is
// added up (`ps -A -o pgid=,rss=`, on macOS and Linux). Windows has no process groups. There the working set of the
// command and every process under it is added up, from PowerShell's list of processes, as often as it answers. And the
// tree is killed by `taskkill /T`. Over the memory ceiling, or past the time ceiling, the whole group is killed. One
// line is written to stderr, and the exit status is 1. Otherwise the command's output and exit status pass through
// unchanged. The command also gets a JavaScript heap limit (`--max-old-space-size`) in NODE_OPTIONS, unless one is
// already set. So a heap runaway fails fast with a stack.
//
// Defaults. First measured on 11 Oct 2026 with the whole suite (`node --test`, about 700 tests): 1.3 GB resident across
// 21 processes, 64 s, on a 10-core machine. More cores run more test files at once, and use more memory; fewer take
// longer. The slowest single test took 23 s. The suite outgrew 4 GB on 21 Oct 2026, and CI's runs got 8 GB. On 8 Nov
// 2026 the same machine ran about 10,900 tests, browser drawing included. They peaked at about 5.8 GB and took about 8
// minutes. So:
//   THOUGHTKNOT_TEST_MEMORY_MB   memory ceiling for the whole run, in MB: default 8192, CI's own. That is about 1.4
//                               times the measured peak, and inside a CI runner's 7 to 16 GB.
//   THOUGHTKNOT_TEST_MINUTES     time ceiling for the whole run, in minutes (a fraction is allowed): default 20.
//   the heap limit              3072 MB for each Node process, under the memory ceiling.
//   --test-timeout=300000       each test's own limit, set in package.json: 5 minutes, well over the slowest test.
//
// Usage:
//   node scripts/run-ceiling.mjs node --test                       (npm test; npm run test:ai and test:changed too).
//   THOUGHTKNOT_TEST_MEMORY_MB=8192 npm test                         a run that really needs more memory.
//   THOUGHTKNOT_TEST_MINUTES=40 npm test                             or longer.
//
// A run that is stopped also names the test files still running (1 Dec 2026). So a test that hangs is found, even a
// synchronous loop that no test timeout can break. The command is given THOUGHTKNOT_RUNNING_FILE. It may fill that file
// with the names of the files it runs, one a line, each time they change. scripts/suite-run.mjs does. After the
// one line, each file is named on a line of its own, indented, so none begins with `run-ceiling:`.
//
// Writes: nothing but a small temporary file for that list, removed when the run ends.
import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withoutGitHookEnv } from './git-env.mjs';

/** The memory ceiling, in MB, when THOUGHTKNOT_TEST_MEMORY_MB is not set. */
export const DEFAULT_MEMORY_MB = 8192;
/** The time ceiling, in minutes, when THOUGHTKNOT_TEST_MINUTES is not set. */
export const DEFAULT_MINUTES = 20;
/** The JavaScript heap limit each Node process gets, in MB, when NODE_OPTIONS sets none. */
export const HEAP_MB = 3072;
const POLL_MS = 500;
const SAY = 'run-ceiling:';
/** How the one line begins when a run is stopped at a ceiling, for a caller that reads it from the run's stderr. */
export const STOPPED = `${SAY} stopped the run`;

/**
 * The ceilings from the environment: `{ memoryMb, minutes }`, or `{ error }`, one line, when a setting is not a
 * positive number.
 */
export function ceilings(env) {
  const read = (name, fallback) => {
    const text = env[name];
    if (text === undefined || text === '') return fallback;
    const value = Number(text);
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  const memoryMb = read('THOUGHTKNOT_TEST_MEMORY_MB', DEFAULT_MEMORY_MB);
  const minutes = read('THOUGHTKNOT_TEST_MINUTES', DEFAULT_MINUTES);
  const bad =
    memoryMb === undefined ? 'THOUGHTKNOT_TEST_MEMORY_MB' : minutes === undefined ? 'THOUGHTKNOT_TEST_MINUTES' : '';
  if (bad) return { error: `${SAY} ${bad} must be a positive number, not ${JSON.stringify(env[bad])}` };
  return { memoryMb, minutes };
}

/** NODE_OPTIONS with the heap limit added, unless it already sets one. */
export const withHeapLimit = (options = '') =>
  /--max-old-space-size\b/.test(options) ? options : `${options} --max-old-space-size=${HEAP_MB}`.trim();

/** The total resident memory, in KB, of the processes in this group, from the output of `ps -A -o pgid=,rss=`. */
export function groupMemoryKb(psOutput, group) {
  let kb = 0;
  for (const line of psOutput.split('\n')) {
    const [pgid, rss] = line.trim().split(/\s+/).map(Number);
    if (pgid === group && Number.isFinite(rss)) kb += rss;
  }
  return kb;
}

/** PowerShell's arguments to list every process on Windows: its number, its parent's and its working set in bytes. */
const WINDOWS_PROCESSES = [
  '-NoProfile',
  '-NonInteractive',
  '-Command',
  'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.WorkingSetSize)" }',
];

/** The total working set, in KB, of process `root` and every process under it, from the lines WINDOWS_PROCESSES prints. */
export function treeMemoryKb(listing, root) {
  const children = new Map();
  const bytes = new Map();
  for (const line of listing.split('\n')) {
    const [pid, parent, size] = line.trim().split(/\s+/).map(Number);
    if (!Number.isFinite(pid) || !Number.isFinite(parent)) continue;
    bytes.set(pid, Number.isFinite(size) ? size : 0);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(pid);
  }
  // a number Windows has given again may name a parent that is not the one it was: each process is counted once
  const seen = new Set();
  const todo = [root];
  let total = 0;
  while (todo.length) {
    const pid = todo.pop();
    if (seen.has(pid)) continue;
    seen.add(pid);
    total += bytes.get(pid) ?? 0;
    todo.push(...(children.get(pid) ?? []));
  }
  return Math.round(total / 1024);
}

/** The file names the command last gave in `file`, or none. */
export function still(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

/** The lines that name `files` as still running when a run was stopped, each ending in a newline; '' for none. */
export const stillRunning = (files) =>
  files.length ? `  still running when it stopped: ${files.length}\n${files.map((f) => `    ${f}\n`).join('')}` : '';

function main(argv) {
  const limits = ceilings(process.env);
  if (limits.error) {
    process.stderr.write(`${limits.error}\n`);
    return Promise.resolve(2);
  }
  if (!argv.length) {
    process.stderr.write(`${SAY} give the command to run, such as: node scripts/run-ceiling.mjs node --test\n`);
    return Promise.resolve(2);
  }
  const [command, ...args] = argv;
  const windows = process.platform === 'win32';
  const listDir = mkdtempSync(join(tmpdir(), 'run-ceiling-'));
  const listFile = join(listDir, 'running');
  const child = spawn(command === 'node' ? process.execPath : command, args, {
    stdio: 'inherit',
    detached: !windows,
    // git's hook variables stay out: a test that runs git in a folder of its own would write to this repository
    env: {
      ...withoutGitHookEnv(process.env),
      NODE_OPTIONS: withHeapLimit(process.env.NODE_OPTIONS),
      THOUGHTKNOT_RUNNING_FILE: listFile,
      // a test that starts the app must never read or make a key in the real Keychain of a Mac
      THOUGHTKNOT_DISABLE_KEYCHAIN: '1',
    },
  });
  const started = Date.now();
  let stopped = '';
  // one listing of the processes at a time: PowerShell can take longer to answer than the time between two looks
  let measuring = false;
  const killGroup = (signal) => {
    try {
      // Windows sends no signal a process can catch: the tree is ended at once
      if (windows) execFile('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }, () => {});
      else process.kill(-child.pid, signal);
    } catch {
      /* already gone */
    }
  };
  const stop = (why) => {
    if (stopped) return;
    stopped = why;
    killGroup('SIGKILL');
  };
  // An interrupt reaches only the foreground group, which the command has left: pass it on.
  const forward = (signal) => {
    stopped ||= ' ';
    killGroup(signal);
  };
  process.on('SIGINT', forward);
  process.on('SIGTERM', forward);

  const timer = setInterval(() => {
    const seconds = (Date.now() - started) / 1000;
    if (seconds > limits.minutes * 60) {
      const ceiling = `${limits.minutes}-minute`;
      return stop(
        `${STOPPED} after ${seconds.toFixed(1)} s, over its ${ceiling} time ceiling. ` +
          `If it really needs longer, set THOUGHTKNOT_TEST_MINUTES (default ${DEFAULT_MINUTES}).`,
      );
    }
    if (child.pid === undefined || measuring) return;
    try {
      measuring = true;
      const [lister, listArgs, kbOf] = windows
        ? ['powershell', WINDOWS_PROCESSES, treeMemoryKb]
        : ['ps', ['-A', '-o', 'pgid=,rss='], groupMemoryKb];
      execFile(lister, listArgs, { maxBuffer: 1 << 24, windowsHide: true }, (error, out) => {
        measuring = false;
        if (error || stopped) return;
        const mb = Math.round(kbOf(out, child.pid) / 1024);
        if (mb > limits.memoryMb)
          stop(
            `${STOPPED} at ${mb} MB of memory, over its ${limits.memoryMb} MB ceiling. ` +
              `A test is probably growing without bound; if the run really needs more, set THOUGHTKNOT_TEST_MEMORY_MB ` +
              `(default ${DEFAULT_MEMORY_MB}).`,
          );
      });
    } catch {
      measuring = false;
      /* a sandbox that refuses ps keeps the time and heap ceilings */
    }
  }, POLL_MS);

  return new Promise((resolve) => {
    child.on('error', (error) => {
      clearInterval(timer);
      rmSync(listDir, { recursive: true, force: true });
      process.stderr.write(`${SAY} could not run ${command}: ${error.message}\n`);
      resolve(2);
    });
    child.on('exit', (code, signal) => {
      clearInterval(timer);
      const running = still(listFile);
      rmSync(listDir, { recursive: true, force: true });
      if (stopped.trim()) {
        process.stderr.write(`\n${stopped}\n${stillRunning(running)}`);
        return resolve(1);
      }
      resolve(code ?? 128 + (signal === 'SIGINT' ? 2 : signal === 'SIGTERM' ? 15 : 9));
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).then((status) => (process.exitCode = status));
