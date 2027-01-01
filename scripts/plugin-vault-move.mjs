// Moves the live vault out of Antigravity's scratch folder, which is for temporary work, to ~/.thoughtknot/vault (#3338).
// `plugin-release.mjs install` calls this last. The old vault is kept, but made read-only so that a program that still
// names it gets an error and does not quietly collect notes there. A journal on disk lets the next install or rollback
// tidy up a move that a crash or power cut stopped half-way.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appPlaces } from '../packages/thoughtknot/src/space-keys.mjs';
import { planFirstRoot } from '../packages/thoughtknot/src/space-move.mjs';
import { checkInstalled } from './plugin-check.mjs';
import { backupVault, runCli } from './plugin-backup.mjs';
import {
  JOBS,
  SIGNALS,
  describe,
  isComment,
  plistPath,
  readLaunchScript,
  serviceVault,
  addressOf,
  startJob,
  stopJob,
  waitUntilIdle,
  waitUntilUp,
} from './plugin-services.mjs';

const SETTING = 'THOUGHTKNOT_VAULT_ROOT';
const DATABASES = ['research.sqlite', 'private.sqlite'];
const DATA_DIRS = ['research', 'private', 'blobs'];
const SCRATCH = path.join('.gemini', 'antigravity', 'scratch');
const SEALED = '.sealed.json';
const BACKUP_FLAGS = ['--backup-dir', '--backup-root'];

const isInside = (parent, child) => child.startsWith(`${parent}${path.sep}`);
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function listFiles(root, rel = '') {
  const dir = path.join(root, rel);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const child = path.join(rel, entry.name);
    if (entry.isDirectory()) return listFiles(root, child);
    return entry.name === '.DS_Store' ? [] : [child];
  });
}

/** Process ids that have one of the vault's databases open. Throws if lsof cannot tell. */
function whoHasOpen(ctx, vault) {
  const files = DATABASES.map((name) => path.join(vault, name)).filter((file) => fs.existsSync(file));
  if (!files.length) throw new Error(`There is no database in ${vault}.`);
  const self = String(process.pid);
  // One at a time, because lsof fails if any file it is asked about is not open.
  return files.flatMap((file) => {
    // lsof says nothing both when no program has the file open and when it fails, so this program opens the file too and
    // has to see itself in the answer.
    const fd = fs.openSync(file, 'r');
    try {
      const pids = (ctx.tryRun('lsof', ['-t', '--', file]) || '').split(/\s+/).filter(Boolean);
      if (!pids.includes(self)) throw new Error('lsof could not show which programs use the vault.');
      return pids.filter((pid) => pid !== self);
    } finally {
      fs.closeSync(fd);
    }
  });
}

function listFolders(root) {
  if (!fs.existsSync(root)) return [];
  const inside = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  return [root, ...inside.flatMap((entry) => listFolders(path.join(root, entry.name)))];
}

const jobPid = (ctx, job) => /^\s*pid = (\d+)/m.exec(describe(ctx, job) || '')?.[1];

function readPlist(ctx, file) {
  try {
    return JSON.parse(ctx.run('plutil', ['-convert', 'json', '-o', '-', file]));
  } catch (err) {
    throw new Error(`${file} cannot be read.`, { cause: err });
  }
}

/** The new text of a launch script. Only its vault line changes, so any other link to the old folder is refused. */
function moveScript({ file, lines }, { names, to }) {
  const text = lines.map((line) => {
    if (isComment(line) || !new RegExp(`^(?:export\\s+)?${SETTING}=`).test(line)) return line;
    return `export ${SETTING}="${Buffer.from(to, 'utf8').toString('latin1')}"`;
  });
  const latin = names.map((name) => Buffer.from(name, 'utf8').toString('latin1'));
  // A path below the vault may name a file that only the old folder has, such as settings beside the script.
  const below = new RegExp(`\\$(?:${SETTING}|\\{${SETTING}\\})["']?/`);
  for (const line of text.filter((each) => !isComment(each))) {
    const old = below.test(line) || [SCRATCH, ...latin].some((name) => line.includes(name));
    if (old || /BASH_SOURCE|\$\{?0|(?:^|[\s"'=;(])\.{1,2}\//.test(line)) {
      throw new Error(`${file} depends on the folder it is in, so it cannot be moved.`);
    }
  }
  return Buffer.from(text.join('\n'), 'latin1');
}

/** Changes one job's settings. Returns null when it does not name the old vault. */
function planJob(ctx, job, where) {
  const { names, to, home } = where;
  const file = plistPath(ctx, job);
  const before = readPlist(ctx, file);
  const after = structuredClone(before);
  const extra = [];
  const args = (before.ProgramArguments || []).map(String);
  const web = job.name === 'web';
  // Another job's script can come after shell options, and it only has to be read, so look at every argument.
  const launch = web ? readLaunchScript(args) : args.map((arg) => readLaunchScript([arg])).find(Boolean);
  const script = web ? launch : null;
  if (launch && !script) {
    const text = [launch.file, ...launch.lines.filter((line) => !isComment(line))].join('\n');
    if (names.some((name) => text.includes(Buffer.from(name, 'utf8').toString('latin1'))) || text.includes(SCRATCH)) {
      throw new Error(
        `${job.label} is started by ${launch.file}, which names the old vault. Change that script first.`,
      );
    }
  }
  let scriptTo = null;
  if (script) {
    scriptTo = names.some((name) => isInside(name, script.file))
      ? path.join(home, '.thoughtknot', 'bin', path.basename(script.file))
      : script.file;
    const data = moveScript(script, where);
    if (scriptTo !== script.file && fs.existsSync(scriptTo) && !fs.readFileSync(scriptTo).equals(data)) {
      throw new Error(`${scriptTo} already exists.`);
    }
    if (scriptTo !== script.file || !data.equals(fs.readFileSync(scriptTo))) {
      extra.push({ file: scriptTo, data, mode: fs.statSync(script.file).mode & 0o777 });
    }
  }
  const moved = (value) => {
    if (names.includes(value)) return to;
    const name = names.find((each) => isInside(each, value));
    return name ? path.join(to, path.relative(name, value)) : value;
  };
  after.ProgramArguments = args.map((arg, i) => {
    if (script && arg.startsWith('/') && fs.existsSync(arg) && fs.realpathSync(arg) === script.file) return scriptTo;
    const [, flag, value] = /^(--[a-z-]+)=(.*)$/.exec(arg) || [null, args[i - 1], arg];
    if (flag !== '--vault' && !BACKUP_FLAGS.includes(flag)) return arg;
    if (flag === '--vault' && !names.includes(value)) throw new Error(`${job.label} uses another vault, ${value}.`);
    // Only the usual folder is copied, so another one would lose its history.
    if (flag !== '--vault' && moved(value) !== value && moved(value) !== path.join(to, 'backups')) {
      throw new Error(`${job.label} keeps its backups in ${value}, which does not move with the vault.`);
    }
    return arg.slice(0, arg.length - value.length) + moved(value);
  });
  if (names.includes(before.EnvironmentVariables?.[SETTING])) after.EnvironmentVariables[SETTING] = to;
  const inOld = (value) => typeof value === 'string' && moved(value) !== value;
  if (inOld(before.WorkingDirectory)) after.WorkingDirectory = to;
  for (const key of ['StandardOutPath', 'StandardErrorPath']) {
    if (inOld(before[key])) after[key] = path.join(home, '.thoughtknot', path.basename(before[key]));
  }
  if (names.some((name) => JSON.stringify(after).includes(name))) {
    throw new Error(`${job.label} names the old vault in a setting that cannot be moved.`);
  }
  const changes = [];
  const compare = (key, was, now) => {
    if (JSON.stringify(was) !== JSON.stringify(now)) changes.push([key, now]);
  };
  for (const key of ['ProgramArguments', 'WorkingDirectory', 'StandardOutPath', 'StandardErrorPath']) {
    compare(key, before[key], after[key]);
  }
  compare(
    `EnvironmentVariables.${SETTING}`,
    before.EnvironmentVariables?.[SETTING],
    after.EnvironmentVariables?.[SETTING],
  );
  if (changes.length) extra.push({ file, changes, mode: fs.statSync(file).mode & 0o777 });
  return extra;
}

/** The plugin reads its vault from the saved settings, so they have to move too. */
function planSettings({ names, to, home }) {
  const file = path.join(home, '.config', 'thoughtknot', 'thoughtknot.json');
  if (!fs.existsSync(file)) return [];
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  const full = (value) => path.resolve(String(value).replace(/^~(?=\/|$)/, () => home));
  for (const [key, value] of Object.entries(settings)) {
    if (typeof value === 'string' && value && names.some((name) => isInside(name, full(value)))) {
      throw new Error(`The saved setting ${key} names a file inside the old vault.`);
    }
  }
  if (!settings.vaultRoot || full(settings.vaultRoot) === to) return [];
  if (!names.includes(full(settings.vaultRoot))) {
    throw new Error(`The saved settings use another vault, ${settings.vaultRoot}.`);
  }
  const data = Buffer.from(`${JSON.stringify({ ...settings, vaultRoot: to }, null, 2)}\n`);
  return [{ file, data, mode: fs.statSync(file).mode & 0o777 }];
}

function writeEdit(ctx, { file, data, changes, mode }) {
  // Not named *.plist, so launchd never loads a half-written copy.
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (data) fs.writeFileSync(tmp, data);
    else fs.copyFileSync(file, tmp);
    for (const [key, value] of changes || []) {
      const typed = typeof value === 'string' ? ['-string', value] : ['-json', JSON.stringify(value)];
      ctx.run('plutil', ['-replace', key, ...typed, tmp]);
    }
    fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** Restores the checked copies into `dir`, adds files a backup leaves out, and compares every file. */
function fillVault(releaseDir, { snapshots, from, dir, env }) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  let files = 0;
  const same = (source, dest) => {
    if (!fs.existsSync(dest) || hash(source) !== hash(dest)) throw new Error(`${path.basename(dest)} did not copy.`);
    files += 1;
  };
  for (const snapshot of snapshots) {
    // --force only because the second database goes into the folder that the first one started.
    const done = runCli(releaseDir, ['restore', '--from', snapshot, '--to', dir, '--force'], env);
    if (!done.ok || !done.restored) throw new Error(`The backup could not be restored. ${done.summary}`);
    for (const rel of listFiles(snapshot).filter((each) => each !== 'backup-manifest.json')) {
      same(path.join(snapshot, rel), path.join(dir, rel));
    }
  }
  // Such as a file still waiting in the inbox, or the backup job's own copies. These stay exactly as they were, so a
  // plain file stays plain.
  for (const rel of [...DATA_DIRS, 'backups'].flatMap((name) => listFiles(from, name))) {
    const dest = path.join(dir, rel);
    if (fs.existsSync(dest) || fs.existsSync(`${dest}${SEALED}`)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    fs.copyFileSync(path.join(from, rel), dest, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
    same(path.join(from, rel), dest);
  }
  return files;
}

/** Changes when anything is written to a database, even if it is still in the write-ahead log. */
function fingerprint(vault) {
  return DATABASES.flatMap((name) => [name, `${name}-wal`])
    .map((name) => fs.statSync(path.join(vault, name), { throwIfNoEntry: false }))
    .map((stat) => (stat?.size ? `${stat.size}:${stat.mtimeMs}` : '-'))
    .join();
}

const journalFile = (home) => path.join(home, '.thoughtknot', 'vault-move.json');

function writeJournal(home, journal) {
  const file = journalFile(home);
  // It holds the old settings, which can include secrets, so only this user may read it. It goes when the move ends.
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(journal), { mode: 0o600, flush: true });
  fs.renameSync(`${file}.tmp`, file);
}

/** What a move needs to undo itself, now or after a crash. */
function startJournal(home, { edits, from, to, on, releaseDir }) {
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  const locked = [
    ...DATABASES.map((name) => path.join(from, name)).filter((file) => fs.existsSync(file)),
    ...DATA_DIRS.flatMap((name) => listFolders(path.join(from, name))),
  ];
  const journal = {
    from,
    to,
    stamp,
    releaseDir,
    staging: `${to}.new-${stamp}`,
    jobs: on.map((job) => job.name),
    modes: locked.map((file) => ({ file, mode: fs.statSync(file).mode & 0o777 })),
    originals: edits.map(({ file, mode }) => ({
      file,
      mode,
      data: fs.existsSync(file) ? fs.readFileSync(file, 'base64') : null,
    })),
    settled: false,
  };
  writeJournal(home, journal);
  return journal;
}

function planEdits(ctx, installed, where) {
  const { names, to, home, env } = where;
  return [
    ...installed.flatMap((job) => planJob(ctx, job, where)),
    ...planSettings(where),
    ...planFirstRoot(appPlaces({ homeDir: home, env }), { names, to }),
  ];
}

/**
 * Moves the vault if the web service uses one inside the scratch folder. Returns null when there is nothing to move,
 * and `{ moved: false, why }` when it must wait; neither stops anything. If the move itself fails, it puts everything
 * back and throws. `releaseDir` is the release that the services already run from.
 */
export function moveScratchVault(releaseDir, ctx, { home, backupDir, env = process.env } = {}) {
  const childEnv = home ? { ...env, HOME: home } : env;
  home ||= os.homedir();
  const named = serviceVault(ctx);
  const scratch = path.join(home, SCRATCH);
  if (!named || !fs.existsSync(named) || !fs.existsSync(scratch)) return null;
  const from = fs.realpathSync(named);
  if (!isInside(fs.realpathSync(scratch), from)) return null;

  const to = path.join(home, '.thoughtknot', 'vault');
  const where = { names: [...new Set([path.resolve(named), from])], to, home, env: childEnv };
  const wait = (why) => ({ moved: false, why, from, to });
  const installed = JOBS.filter((job) => fs.existsSync(plistPath(ctx, job)));
  const on = installed.filter((job) => describe(ctx, job) !== null);
  const [web] = JOBS;
  if (!on.includes(web)) return wait('The web service is off.');
  // Beside the new folder, the app would take this for older data and stop at its Setup & Repair page.
  const older = path.join(home, '.thoughtknot', 'studio-vault');
  if (fs.existsSync(older)) return wait(`An older vault is in ${older}. Move that folder elsewhere first.`);
  try {
    if (listFiles(to).length) return wait(`${to} already has files in it.`);
    planEdits(ctx, installed, where);
    const ours = on.map((job) => jobPid(ctx, job));
    if (whoHasOpen(ctx, from).some((pid) => !ours.includes(pid))) {
      return wait('Another program has it open. Quit Antigravity, then run the install again.');
    }
    for (const job of on) waitUntilIdle(ctx, job);
  } catch (err) {
    return wait(err.message);
  }

  let saved = null;
  // As in moveServices: Ctrl-C ends the running command, which then fails and puts everything back.
  const ignore = () => {};
  for (const signal of SIGNALS) process.on(signal, ignore);
  let journal = null;
  try {
    journal = startJournal(home, { edits: planEdits(ctx, installed, where), from, to, on, releaseDir });
    // The timers first, so none can start while the web service stops.
    for (const job of [...on].reverse()) {
      waitUntilIdle(ctx, job);
      stopJob(ctx, job);
    }
    // Again, because a setting could be saved until the web service stopped.
    const edits = planEdits(ctx, installed, where);
    journal = startJournal(home, { edits, from, to, on, releaseDir });
    const before = fingerprint(from);
    saved = backupVault(releaseDir, { vaultRoot: from, backupDir, env: childEnv });
    for (const { file, mode } of journal.modes) fs.chmodSync(file, mode & 0o500);
    const files = fillVault(releaseDir, { snapshots: saved.snapshots, from, dir: journal.staging, env: childEnv });
    if (whoHasOpen(ctx, from).length || fingerprint(from) !== before) {
      throw new Error('Another program used the vault during the move. Quit Antigravity, then try again.');
    }
    // Only empty folders are here, as checked above.
    if (fs.existsSync(to)) fs.renameSync(to, `${to}.empty-${journal.stamp}`);
    fs.renameSync(journal.staging, to);
    for (const edit of edits) writeEdit(ctx, edit);
    writeJournal(home, { ...journal, settled: true });
    // The web service last, so nobody can add a note before everything else has worked.
    for (const job of [...on].reverse()) startJob(ctx, job);
    if (!waitUntilUp(ctx, web, releaseDir)) throw new Error('The web service did not start with the moved vault.');
    checkInstalled(releaseDir, { vaultRoot: to, at: addressOf(ctx, web), env: childEnv });
    fs.rmSync(journalFile(home), { force: true });
    return { moved: true, from, to, files, snapshots: saved.snapshots };
  } catch (err) {
    const copy = saved ? ` Its backup is in ${saved.snapshots.join(' and ')}.` : '';
    throw new Error(`${err.message} ${journal ? putBack(ctx, home, journal) : 'Nothing changed.'}${copy}`, {
      cause: err,
    });
  } finally {
    for (const signal of SIGNALS) process.off(signal, ignore);
  }
}

/**
 * Finishes or undoes a move that never ended, such as after a power cut. Call it before anything reads the live vault.
 * Throws if that fails, and keeps the journal so the next try can do it. Returns what it did, or ''.
 */
export function settleInterruptedMove(ctx, { home = os.homedir() } = {}) {
  const file = journalFile(home);
  if (!fs.existsSync(file)) return '';
  const journal = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!journal.settled) {
    const result = putBack(ctx, home, journal);
    if (fs.existsSync(file)) throw new Error(`An earlier vault move stopped half-way. ${result}`);
    return `An earlier vault move had stopped half-way, so it was undone. ${result}`;
  }
  // Every setting already names the new vault, so only the services may be missing.
  for (const job of JOBS.filter(({ name }) => journal.jobs.includes(name)).reverse()) {
    if (describe(ctx, job) === null) startJob(ctx, job);
  }
  fs.rmSync(file, { force: true });
  return `An earlier vault move had stopped just before its end, so it was finished. The vault is ${journal.to}.`;
}

/** Every step runs even if an earlier one fails, because the services have to come back. Returns what to report. */
function putBack(ctx, home, journal) {
  const { to, staging, stamp, modes, originals, releaseDir } = journal;
  const jobs = JOBS.filter(({ name }) => journal.jobs.includes(name));
  const problems = [];
  const attempt = (step) => {
    try {
      step();
    } catch (err) {
      problems.push(err.message);
    }
  };
  // A crash from here on has to undo the move, even if every setting had already moved.
  attempt(() => writeJournal(home, { ...journal, settled: false }));
  for (const job of jobs) {
    attempt(() => {
      if (describe(ctx, job) !== null) stopJob(ctx, job);
    });
  }
  for (const { file, mode, data } of originals) {
    attempt(() => {
      if (data === null) fs.rmSync(file, { force: true });
      else writeEdit(ctx, { file, data: Buffer.from(data, 'base64'), mode });
    });
  }
  for (const { file, mode } of modes) attempt(() => fs.chmodSync(file, mode));
  attempt(() => fs.rmSync(staging, { recursive: true, force: true }));
  // The folder was empty before the move, so any files are from it. Kept, in case a service already wrote to them.
  const failed = `${to}.failed-${stamp}`;
  attempt(() => {
    if (listFiles(to).length) fs.renameSync(to, failed);
  });
  for (const job of jobs) attempt(() => startJob(ctx, job));
  attempt(() => {
    if (!waitUntilUp(ctx, JOBS[0], releaseDir)) throw new Error('the web service did not start');
  });
  if (!problems.length) attempt(() => fs.rmSync(journalFile(home), { force: true }));
  const kept = fs.existsSync(failed) ? ` The new copy is kept in ${failed}, and may hold notes added since.` : '';
  if (problems.length) return `Putting it back also failed (${problems.join('; ')}): check it by hand.${kept}`;
  return `The old set-up is back and running.${kept}`;
}
