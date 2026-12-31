// Moves the Mac's ThoughtKnot launchd jobs to a release copy and restarts them (#3318).
// Each job keeps its own settings: only the folder its script runs from changes, in its plist or in the launch script
// that the plist starts. Every plist gets the release's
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
export const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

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

export const plistPath = (ctx, job) => path.join(ctx.agentsDir, `${job.label}.plist`);
export const describe = (ctx, job) => ctx.tryRun('launchctl', ['print', `${ctx.domain}/${job.label}`]);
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

const LAUNCH_SCRIPT_MAX = 64 * 1024;

/** The shell script a job starts, such as `/bin/bash /path/run.sh`, as its real path and lines. */
export function readLaunchScript(args) {
  for (const arg of args.slice(0, 2)) {
    if (!arg.startsWith('/') || !fs.existsSync(arg)) continue;
    const file = fs.realpathSync(arg);
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > LAUNCH_SCRIPT_MAX) continue;
    // latin1 keeps every byte as it is, whatever the script's own encoding.
    const text = fs.readFileSync(file, 'latin1');
    if (!text.includes('\0') && !/\.[cm]?js$/.test(file)) return { file, lines: text.split('\n') };
  }
  return null;
}

export const isComment = (line) => /^\s*#/.test(line);
const isExec = (line) => /^\s*exec\s/.test(line);

/** Finds where a job says which folder it runs from: its own plist, or one line of its launch script. */
function findTarget(ctx, job) {
  const args = readArgs(ctx, job);
  const inArgs = args.map((arg) => splitAtScript(job, arg)).find(Boolean);
  if (inArgs) return { kind: 'plist', file: plistPath(ctx, job), folder: inArgs.folder, args };
  const script = readLaunchScript(args);
  // Without `exec`, launchd sees the shell and not the server, so its start could never be confirmed.
  const found = (script?.lines || []).filter((line) => isExec(line) && splitAtScript(job, line));
  if (found.length !== 1) return null;
  return { kind: 'script', ...script, folder: splitAtScript(job, found[0]).folder };
}

/** Lists each installed job, whether it is on, and the folder it runs from. Changes nothing. */
export function inspectServices(ctx = launchdContext()) {
  return JOBS.filter((job) => fs.existsSync(plistPath(ctx, job))).map((job) => ({
    name: job.name,
    label: job.label,
    on: describe(ctx, job) !== null,
    runsFrom: findTarget(ctx, job)?.folder ?? null,
  }));
}

function webVault(ctx) {
  const [web] = JOBS;
  const setting = 'THOUGHTKNOT_VAULT_ROOT';
  const args = readArgs(ctx, web);
  const unclear = (what) => new Error(`${what} ${setting} in a way that cannot be read, so the live vault is unclear.`);
  if (args.some((arg) => arg.includes(setting))) throw unclear(`${web.label} sets`);
  const script = readLaunchScript(args);
  const code = (script?.lines || []).filter((line) => !isComment(line));
  // Reading the setting is fine. Every other mention, such as `unset`, could change it.
  const reads = new RegExp(`\\$(?:${setting}\\b|\\{${setting}\\})`, 'g');
  const set = code.filter((line) => line.replace(reads, '').includes(setting));
  if (set.length) {
    // The script's value wins over the plist's. Only a plain, unconditional path can be read safely.
    const plain = new RegExp(`^(?:export\\s+)?${setting}=(?:"(/[^"$\`\\\\]+)"|'(/[^']+)'|(/[^\\s"'$\`\\\\;&|]+))\\s*$`);
    const match = set.length === 1 ? plain.exec(set[0]) : null;
    if (!match) throw unclear(`${script.file} sets`);
    return Buffer.from(match[1] || match[2] || match[3], 'latin1').toString('utf8');
  }
  // Another file that the script loads could set it.
  if (code.some((line) => /(?:^|[\s;&|])(?:source|\.)\s+\S/.test(line))) {
    throw unclear(`${script.file} loads another file, which may set`);
  }
  const key = `EnvironmentVariables.${setting}`;
  return ctx.tryRun('plutil', ['-extract', key, 'raw', '-o', '-', plistPath(ctx, web)])?.trim() || '';
}

/**
 * The vault the web service names, or '' when it uses the default. Only this one setting is read, never the others.
 * Throws when it is unclear, because backing up the wrong vault is worse than not updating.
 */
export function serviceVault(ctx = launchdContext()) {
  const vault = webVault(ctx);
  const args = readArgs(ctx, JOBS[1]);
  const joined = args.find((arg) => arg.startsWith('--vault='))?.slice('--vault='.length);
  const backedUp = joined ?? (args.includes('--vault') ? args[args.indexOf('--vault') + 1] : '');
  const real = (dir) => (fs.existsSync(dir) ? fs.realpathSync(dir) : path.resolve(dir));
  const live = vault || path.join(os.homedir(), '.thoughtknot', 'vault');
  if (backedUp && real(live) !== real(backedUp)) {
    throw new Error(`The web service uses ${live} but the backup job uses ${backedUp}, so the live vault is unclear.`);
  }
  return vault;
}

export function stopJob(ctx, job) {
  ctx.tryRun('launchctl', ['bootout', `${ctx.domain}/${job.label}`]);
  if (!ctx.waitFor(() => describe(ctx, job) === null, STOP_MS)) throw new Error(`${job.label} did not stop.`);
}

export function startJob(ctx, job) {
  // launchd can refuse for a moment after a job stops, so try again before giving up.
  const started = () => ctx.tryRun('launchctl', ['bootstrap', ctx.domain, plistPath(ctx, job)]) !== null;
  if (!ctx.waitFor(started, 5_000, 1_000)) throw new Error(`launchd would not start ${job.label}.`);
}

function reload(ctx, job, whileStopped = () => {}) {
  stopJob(ctx, job);
  whileStopped();
  startJob(ctx, job);
}

/** Up means launchd's own process runs from this folder and is listening, not just that something answers the port. */
export function waitUntilUp(ctx, job, folder) {
  ctx.tryRun('launchctl', ['kickstart', `${ctx.domain}/${job.label}`]);
  return ctx.waitFor(() => {
    const pid = pidOf(describe(ctx, job));
    // -ww: without it, macOS shortens the command and the folder is cut off.
    if (!pid || !ctx.tryRun('ps', ['-ww', '-o', 'command=', '-p', pid])?.includes(`${folder}/`)) return false;
    return Boolean(ctx.tryRun('lsof', ['-nP', '-a', '-p', pid, '-iTCP', '-sTCP:LISTEN'])?.trim());
  }, START_MS);
}

function pointAt(ctx, job, releaseDir, { kind, file, args, lines }) {
  // Not named *.plist, so launchd never loads a half-written copy.
  const tmp = `${file}.tmp-${process.pid}`;
  const move = (text) => {
    const split = splitAtScript(job, text);
    return split ? `${split.before}${releaseDir}/${job.script}${split.after}` : text;
  };
  try {
    fs.copyFileSync(file, tmp);
    if (kind === 'script') {
      fs.writeFileSync(tmp, lines.map((line) => (isExec(line) ? move(line) : line)).join('\n'), 'latin1');
    } else {
      ctx.run('plutil', ['-replace', 'ProgramArguments', '-json', JSON.stringify(args.map(move)), tmp]);
    }
    fs.chmodSync(tmp, fs.statSync(file).mode & 0o777);
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function plan(ctx, releaseDir, evenOff) {
  const moves = [];
  const report = [];
  for (const job of JOBS) {
    if (!fs.existsSync(plistPath(ctx, job))) continue;
    const off = describe(ctx, job) === null;
    if (off && !evenOff) {
      report.push({ name: job.name, label: job.label, result: 'off' });
      continue;
    }
    const target = findTarget(ctx, job);
    if (!target || !fs.existsSync(path.join(releaseDir, job.script))) {
      if (job.name === 'web') {
        const why = target
          ? `The release has no ${job.script}`
          : `Neither ${job.label} nor its launch script starts ${job.script} in a way that can be read`;
        throw new Error(`${why}, so the web service was left as it was.`);
      }
      report.push({ name: job.name, label: job.label, result: 'left alone' });
      continue;
    }
    moves.push({ job, target, folder: target.folder, original: fs.readFileSync(target.file), off });
  }
  return { moves, report };
}

/** Never stop a backup or a watcher half-way. */
export function waitUntilIdle(ctx, job) {
  if (job.name === 'web' || ctx.waitFor(() => !pidOf(describe(ctx, job)), BUSY_MS, 1_000)) return;
  throw new Error(`${job.label} is still running, so try again when it has finished.`);
}

function putBack(ctx, touched) {
  const broken = [];
  for (const { job, target, folder, original, off } of touched) {
    try {
      fs.writeFileSync(target.file, original);
      if (off) continue;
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
 * nothing is half-written. If it throws, nothing moves. `evenOff` also points a job that is off, and leaves it off.
 */
export function moveServices(releaseDir, ctx = launchdContext(), backup = () => null, { evenOff = false } = {}) {
  const { moves, report } = plan(ctx, releaseDir, evenOff);
  for (const { job, off } of moves) if (!off) waitUntilIdle(ctx, job);
  const touched = [];
  let started = false;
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
      if (move.off) {
        touched.push(move);
        pointAt(ctx, move.job, releaseDir, move.target);
        report.push({ name: move.job.name, label: move.job.label, result: 'moved, still off' });
        continue;
      }
      // Again, because a timer can fire while the web service restarts.
      waitUntilIdle(ctx, move.job);
      touched.push(move);
      reload(ctx, move.job, () => {
        // The job points at the new release only once the backup is safe.
        if (move.job.name === 'web') takeBackup();
        started = true;
        pointAt(ctx, move.job, releaseDir, move.target);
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
    const copy = saved?.snapshots.length ? ` Your vault's backup is in ${saved.snapshots.join(' and ')}.` : '';
    throw Object.assign(new Error(`${err.message} ${after}${copy}`, { cause: err }), {
      releaseInUse: broken.length > 0,
      releaseStarted: started,
    });
  } finally {
    for (const signal of SIGNALS) process.off(signal, ignore);
  }
  return { services: report, backup: saved };
}
