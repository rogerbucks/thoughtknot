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

/** Matches the job's script wherever it sits in an argument, and captures the folder in front of it. */
function scriptPattern(job) {
  return new RegExp(`(/[^\\s'"]*)/${job.script.replaceAll('.', '\\.')}(?![\\w.])`);
}

function folderOf(job, args) {
  for (const arg of args) {
    const found = scriptPattern(job).exec(arg);
    if (found) return found[1];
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

function reload(ctx, job) {
  const target = `${ctx.domain}/${job.label}`;
  ctx.tryRun('launchctl', ['bootout', target]);
  if (!ctx.waitFor(() => describe(ctx, job) === null, STOP_MS)) throw new Error(`${job.label} did not stop.`);
  // launchd can refuse for a moment after a job stops, so try again before giving up.
  const started = () => ctx.tryRun('launchctl', ['bootstrap', ctx.domain, plistPath(ctx, job)]) !== null;
  if (!ctx.waitFor(started, 5_000, 1_000)) throw new Error(`launchd would not start ${job.label}.`);
}

/** Up means launchd's own process runs from this folder and is listening, not just that something answers the port. */
function waitUntilUp(ctx, job, folder) {
  ctx.tryRun('launchctl', ['kickstart', `${ctx.domain}/${job.label}`]);
  return ctx.waitFor(() => {
    const pid = pidOf(describe(ctx, job));
    if (!pid || !ctx.tryRun('ps', ['-o', 'command=', '-p', pid])?.includes(`${folder}/`)) return false;
    return Boolean(ctx.tryRun('lsof', ['-nP', '-a', '-p', pid, '-iTCP', '-sTCP:LISTEN'])?.trim());
  }, START_MS);
}

function writePlist(ctx, job, releaseDir, args) {
  const file = plistPath(ctx, job);
  // Not named *.plist, so launchd never loads a half-written copy.
  const tmp = `${file}.tmp-${process.pid}`;
  const next = args.map((arg) => arg.replace(scriptPattern(job), () => `${releaseDir}/${job.script}`));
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

function putBack(ctx, touched) {
  const broken = [];
  for (const { job, folder, original } of touched) {
    try {
      fs.writeFileSync(plistPath(ctx, job), original);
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
 * before, and this throws.
 */
export function moveServices(releaseDir, ctx = launchdContext()) {
  const { moves, report } = plan(ctx, releaseDir);
  // Never stop a backup or a watcher half-way.
  for (const { job } of moves.filter((move) => move.job.name !== 'web')) {
    if (!ctx.waitFor(() => !pidOf(describe(ctx, job)), BUSY_MS, 1_000)) {
      throw new Error(`${job.label} is still running. Nothing was changed; try again when it has finished.`);
    }
  }
  const touched = [];
  try {
    for (const move of moves) {
      touched.push(move);
      writePlist(ctx, move.job, releaseDir, move.args);
      reload(ctx, move.job);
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
    throw new Error(`${err.message} ${after}`, { cause: err });
  }
  return report;
}
