// Moves the Mac's ThoughtKnot launchd jobs to a release copy and restarts them (#3318).
// Each job keeps its own settings: only the folder its script runs from changes. Every plist gets the release's
// real path, not the `current` symlink, because the scripts do not start when they are run through a symlink.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** `web` serves the app and has to be up again; the others run on a timer. */
export const JOBS = [
  { name: 'web', label: 'com.thoughtknot.studio-pwa', script: 'packages/thoughtknot/src/server.mjs' },
  { name: 'backup', label: 'com.thoughtknot.backup', script: 'packages/thoughtknot/src/backup-cli.mjs' },
  { name: 'watchers', label: 'com.thoughtknot.watchers', script: 'packages/thoughtknot/src/watcher-daemon.mjs' },
];

const STOP_MS = 30_000;
const START_MS = 30_000;
const BUSY_MS = 60_000;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

const defaultRun = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const defaultSleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Builds the tools the functions below use. Tests pass their own `run` and `sleep`. */
export function launchdContext({
  agentsDir = path.join(os.homedir(), 'Library', 'LaunchAgents'),
  domain = `gui/${process.getuid?.() ?? 0}`,
  run = defaultRun,
  sleep = defaultSleep,
} = {}) {
  const tryRun = (cmd, args) => {
    try {
      return run(cmd, args);
    } catch {
      return null;
    }
  };
  const waitFor = (check, ms, step = 500) => {
    for (let waited = 0; ; waited += step) {
      if (check()) return true;
      if (waited >= ms) return false;
      sleep(step);
    }
  };
  return { agentsDir, domain, run, tryRun, waitFor };
}

const plistPath = (ctx, job) => path.join(ctx.agentsDir, `${job.label}.plist`);
const describe = (ctx, job) => ctx.tryRun('launchctl', ['print', `${ctx.domain}/${job.label}`]);
const pidOf = (printed) => /^\s*pid = (\d+)/m.exec(printed || '')?.[1] || null;

function readArgs(ctx, job) {
  const raw = ctx.tryRun('plutil', ['-extract', 'ProgramArguments', 'json', '-o', '-', plistPath(ctx, job)]);
  try {
    const args = JSON.parse(raw);
    return Array.isArray(args) ? args.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * Splits an argument around the job's script: a whole path to a real file, or a plain absolute path inside a shell
 * command. Returns null for a path it could only match in part, such as one that starts with `$HOME`, quoted or not.
 */
function splitAtScript(job, arg) {
  if (arg.startsWith('/') && arg.endsWith(`/${job.script}`) && fs.existsSync(arg)) {
    return { before: '', folder: arg.slice(0, -job.script.length - 1), after: '' };
  }
  const found = new RegExp(
    `(^|[\\s=]|(?<=^|[\\s=])['"])(/[^\\s'"]*)/${job.script.replaceAll('.', '\\.')}(?![\\w.])`,
  ).exec(arg);
  if (!found) return null;
  const start = found.index + found[1].length;
  return { before: arg.slice(0, start), folder: found[2], after: arg.slice(found.index + found[0].length) };
}

function folderOf(job, args) {
  for (const arg of args) {
    const split = splitAtScript(job, arg);
    if (split) return split.folder;
  }
  return null;
}

/** Lists each installed job, whether it is on, and the folder it runs from. Changes nothing. */
export function inspectServices(ctx = launchdContext()) {
  return JOBS.filter((job) => fs.existsSync(plistPath(ctx, job))).map((job) => ({
    name: job.name,
    label: job.label,
    on: describe(ctx, job) !== null,
    runsFrom: folderOf(job, readArgs(ctx, job)),
  }));
}

/** The vault the web service uses, when its job names one. Only this one setting is read, never the others. */
export function serviceVault(ctx = launchdContext()) {
  const key = 'EnvironmentVariables.THOUGHTKNOT_VAULT_ROOT';
  return ctx.tryRun('plutil', ['-extract', key, 'raw', '-o', '-', plistPath(ctx, JOBS[0])])?.trim() || '';
}

function reload(ctx, job, whileStopped = () => {}) {
  const target = `${ctx.domain}/${job.label}`;
  ctx.tryRun('launchctl', ['bootout', target]);
  if (!ctx.waitFor(() => describe(ctx, job) === null, STOP_MS)) throw new Error(`${job.label} did not stop.`);
  whileStopped();
  // launchd can refuse for a moment after a job stops, so try again before giving up.
  const started = () => ctx.tryRun('launchctl', ['bootstrap', ctx.domain, plistPath(ctx, job)]) !== null;
  if (!ctx.waitFor(started, 5_000, 1_000)) throw new Error(`launchd would not start ${job.label}.`);
}

/** Up means launchd's own process runs from this folder and is listening, not just that something answers the port. */
function waitUntilUp(ctx, job, folder) {
  ctx.tryRun('launchctl', ['kickstart', `${ctx.domain}/${job.label}`]);
  return ctx.waitFor(() => {
    const pid = pidOf(describe(ctx, job));
    // -ww: without it, macOS shortens the command and the folder is cut off.
    if (!pid || !ctx.tryRun('ps', ['-ww', '-o', 'command=', '-p', pid])?.includes(`${folder}/`)) return false;
    return Boolean(ctx.tryRun('lsof', ['-nP', '-a', '-p', pid, '-iTCP', '-sTCP:LISTEN'])?.trim());
  }, START_MS);
}

function writePlist(ctx, job, releaseDir, args) {
  const file = plistPath(ctx, job);
  // Not named *.plist, so launchd never loads a half-written copy.
  const tmp = `${file}.tmp-${process.pid}`;
  const next = args.map((arg) => {
    const split = splitAtScript(job, arg);
    return split ? `${split.before}${releaseDir}/${job.script}${split.after}` : arg;
  });
  try {
    fs.copyFileSync(file, tmp);
    ctx.run('plutil', ['-replace', 'ProgramArguments', '-json', JSON.stringify(next), tmp]);
    fs.chmodSync(tmp, fs.statSync(file).mode & 0o777);
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function plan(ctx, releaseDir) {
  const moves = [];
  const report = [];
  for (const job of JOBS) {
    if (!fs.existsSync(plistPath(ctx, job))) continue;
    if (describe(ctx, job) === null) {
      report.push({ name: job.name, label: job.label, result: 'off' });
      continue;
    }
    const args = readArgs(ctx, job);
    const folder = folderOf(job, args);
    if (!folder || !fs.existsSync(path.join(releaseDir, job.script))) {
      if (job.name === 'web') {
        const why = folder ? `The release has no ${job.script}` : `${job.label} does not start ${job.script} directly`;
        throw new Error(`${why}, so the web service was left as it was.`);
      }
      report.push({ name: job.name, label: job.label, result: 'left alone' });
      continue;
    }
    moves.push({ job, args, folder, original: fs.readFileSync(plistPath(ctx, job)) });
  }
  return { moves, report };
}

/** Never stop a backup or a watcher half-way. */
function waitUntilIdle(ctx, job) {
  if (job.name === 'web' || ctx.waitFor(() => !pidOf(describe(ctx, job)), BUSY_MS, 1_000)) return;
  throw new Error(`${job.label} is still running, so try again when it has finished.`);
}

function putBack(ctx, touched) {
  const broken = [];
  for (const { job, folder, original } of touched) {
    try {
      fs.writeFileSync(plistPath(ctx, job), original);
      waitUntilIdle(ctx, job);
      reload(ctx, job);
      if (job.name === 'web' && !waitUntilUp(ctx, job, folder)) broken.push(job.label);
    } catch {
      broken.push(job.label);
    }
  }
  return broken;
}

/**
 * Points every job that is on at `releaseDir` and restarts it. If one fails, all of them go back to where they ran
 * before, and this throws. `backup` runs while the web service is stopped, because that locks the private vault and
 * nothing is half-written. If it throws, nothing moves.
 */
export function moveServices(releaseDir, ctx = launchdContext(), backup = () => null) {
  const { moves, report } = plan(ctx, releaseDir);
  for (const { job } of moves) waitUntilIdle(ctx, job);
  const touched = [];
  let saved = null;
  const takeBackup = () => {
    saved = backup();
  };
  // Ctrl-C or a closed window must not leave the web service stopped. It ends the running command, which then fails and
  // puts everything back.
  const ignore = () => {};
  for (const signal of SIGNALS) process.on(signal, ignore);
  try {
    if (moves[0]?.job.name !== 'web') takeBackup();
    for (const move of moves) {
      // Again, because a timer can fire while the web service restarts.
      waitUntilIdle(ctx, move.job);
      touched.push(move);
      reload(ctx, move.job, () => {
        // The job points at the new release only once the backup is safe.
        if (move.job.name === 'web') takeBackup();
        writePlist(ctx, move.job, releaseDir, move.args);
      });
      if (move.job.name === 'web' && !waitUntilUp(ctx, move.job, releaseDir)) {
        throw new Error('The web service did not come up on the new release.');
      }
      report.push({ name: move.job.name, label: move.job.label, result: 'restarted', from: move.folder });
    }
  } catch (err) {
    const broken = putBack(ctx, touched);
    const after = broken.length
      ? `Putting the old release back also failed for ${broken.join(', ')}: check it by hand.`
      : 'The old release is back and running.';
    // A job that could not go back may still run from the new release, so its folder has to stay.
    const copy = saved ? ` Your vault's backup is in ${saved.snapshots.join(' and ')}.` : '';
    throw Object.assign(new Error(`${err.message} ${after}${copy}`, { cause: err }), {
      releaseInUse: broken.length > 0,
    });
  } finally {
    for (const signal of SIGNALS) process.off(signal, ignore);
  }
  return { services: report, backup: saved };
}
