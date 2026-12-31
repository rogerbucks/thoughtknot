// "Check my app" (#3534): tests the database, the backups and the background jobs, and says which of them work.
// It changes no note, no backup and no job. Its answer is made of names from the lists below, times and counts, so it
// has no words from a note. The screen has the sentences: web/app-check.js. See docs/design/problem-log.md.
import fs from 'node:fs';
import path from 'node:path';
import { readJob } from './background-jobs.mjs';
import { measureSpace } from './backup-plan.mjs';
import { sha256File } from './backup-restore.mjs';
import { isPrivateKeyMissing } from './crypto-vault.mjs';
import { openFeedFile } from './feed-file.mjs';
import { getFeedState, listEnabledSources } from './feed-store.mjs';
import { listVaultBackups } from './vault-backup.mjs';
import { listWatchers } from './watcher-engine.mjs';

/** The job runs every 6 hours while the Mac is awake, so two days without one means that it stopped. */
const OLD_MS = 48 * 3_600_000;

const ok = (id, more = {}) => ({ id, state: 'ok', why: 'ok', ...more });
const fix = (id, why, more = {}) => ({ id, state: 'fix', why, ...more });
/** Nothing is wrong, but nothing was tested either. */
const none = (id, why, more = {}) => ({ id, state: 'none', why, ...more });

const realPath = (dir) => (fs.existsSync(dir) ? fs.realpathSync(dir) : path.resolve(dir));

/** Reads every page of the file. Damage is noted in the problem log, because a report is what a helper asks for. */
export function testDatabase(id, handle, problems) {
  if (!handle?.isOpen()) return fix(id, 'closed');
  try {
    const [first] = handle.db.pragma('quick_check(1)');
    if (first?.quick_check === 'ok') return ok(id);
    throw Object.assign(new Error('damaged'), { code: 'SQLITE_CORRUPT' });
  } catch (err) {
    problems?.record('checking the app', err);
    return fix(id, /^SQLITE_(?:CORRUPT|NOTADB)/.test(String(err?.code)) ? 'damaged' : 'failed');
  }
}

function isWhole(folder) {
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'backup-manifest.json'), 'utf8'));
  const file = path.join(folder, path.basename(String(manifest.db_file)));
  return fs.existsSync(file) && sha256File(file) === manifest.db_sha256;
}

/** Looks at the newest backup in any of the folders, and reads it to see that it is still what was saved. */
function testBackup(id, tier, { folders, vaultRoot, nowMs, isReal, isHidden }) {
  /** Without a new one here: a test copy needs none, and a job with a script may save where it can't be seen. */
  const lacking = (why, more) => (isReal && !isHidden ? fix(id, why, more) : none(id, isReal ? 'script' : 'test'));
  const [newest] = folders
    .flatMap((root) => listVaultBackups(root, { tier }).snapshots.map((one) => ({ ...one, root })))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const madeAt = Date.parse(newest?.createdAt);
  if (!Number.isFinite(madeAt)) return lacking('missing');
  const at = new Date(madeAt).toISOString();
  if (!isWhole(path.join(newest.root, path.basename(newest.name)))) return fix(id, 'damaged', { at });
  if (nowMs - madeAt > OLD_MS) return lacking('old', { at });
  const isSameDisk = fs.statSync(newest.root).dev === fs.statSync(vaultRoot).dev;
  return { ...ok(id, { at }), ...(isSameDisk ? { why: 'same-disk' } : {}) };
}

/** The room on the disk of the backups, for the ones of a whole year. */
function testSpace(id, { vaultRoot, researchDb, folder }) {
  if (folder && !fs.existsSync(folder)) return fix(id, 'gone');
  const own = path.join(vaultRoot, 'backups');
  const backupRoot = folder || (fs.existsSync(own) ? own : vaultRoot);
  const { year, free, isLow } = measureSpace({ vaultRoot, backupRoot, researchDb });
  return isLow ? fix(id, 'low', { year, free }) : ok(id, { year, free });
}

const watcherStates = (store) =>
  listWatchers(store, 'research')
    .filter((one) => one.enabled)
    .map((one) => one.last_status);

/** The public lists that are on. Read-only, because a file that is opened to write can be replaced. */
function listStates({ coordinator, vaultRoot }) {
  const { blobKey } = coordinator?.researchDb?.subkeys ?? {};
  const db = blobKey ? openFeedFile({ vaultRoot, blobKey, readonly: true }) : null;
  try {
    return db ? listEnabledSources(db).map((source) => getFeedState(db, source).status) : [];
  } finally {
    db?.close();
  }
}

function testRuns(id, states) {
  if (states.length === 0) return none(id, 'unused');
  const count = states.filter((state) => state === 'error').length;
  return count > 0 ? fix(id, 'failed', { count }) : ok(id, { count: states.length });
}

/** `isExplained`: another line says already why the last run ended badly. */
function testJob(id, job, { vaultRoot, isNeeded = true, isExplained = false }) {
  if (!isNeeded) return none(id, 'unused');
  if (!job) return none(id, 'unknown');
  if (!job.isOn) return fix(id, 'off');
  if (id === 'web') return job.isRunning ? ok(id) : fix(id, 'off');
  // A job that starts a script of its own doesn't show which vault it is for.
  if (!job.vaultRoot) return none(id, 'script');
  if (realPath(job.vaultRoot) !== realPath(vaultRoot)) return fix(id, 'elsewhere');
  // This stays until the user puts the file back, so it has an answer of its own.
  if (id === 'backupJob' && isPrivateKeyMissing(vaultRoot)) return fix(id, 'no-key');
  return job.hasFailed && !job.isRunning && !isExplained ? fix(id, 'failed') : ok(id);
}

/** `part` is 'server' or 'plugin'. The server answers for itself, so only the plugin asks if the web page runs. */
export function createAppCheck({
  vaultRoot,
  coordinator,
  store,
  problems = null,
  runtime = {},
  part = 'server',
  readJobImpl = readJob,
  now = () => new Date(),
}) {
  const isReal = runtime.mode === 'release';
  /** A test that breaks is an answer too. */
  const attempt = (id, test) => {
    try {
      return test();
    } catch (err) {
      problems?.record('checking the app', err);
      return fix(id, 'failed-check');
    }
  };

  return async () => {
    const at = now();
    const readJobs = ['backup', 'watchers', 'web'].map((name) => (isReal ? readJobImpl(name) : null));
    const [backupJob, watchersJob, web] = await Promise.all(readJobs);
    const hasPrivate = fs.existsSync(path.join(vaultRoot, 'private.sqlite'));
    const folders = [
      ...new Set([path.join(vaultRoot, 'backups'), backupJob?.backupRoot].filter(Boolean).map(realPath)),
    ];
    const isHidden = Boolean(backupJob?.isOn && !backupJob.vaultRoot);
    const where = { folders, vaultRoot, nowMs: at.getTime(), isReal, isHidden };

    const checks = [attempt('notes', () => testDatabase('notes', coordinator?.researchDb, problems))];
    if (hasPrivate) {
      const handle = coordinator?.privateDb;
      checks.push(
        handle ? attempt('private', () => testDatabase('private', handle, problems)) : none('private', 'locked'),
      );
    }
    checks.push(attempt('backup', () => testBackup('backup', 'tier2_research', where)));
    if (hasPrivate) {
      checks.push(
        attempt('privateBackup', () => {
          const answer = testBackup('privateBackup', 'tier1_private', where);
          return answer.state === 'fix' && isPrivateKeyMissing(vaultRoot) ? fix('privateBackup', 'no-key') : answer;
        }),
      );
    }
    if (isReal && !isHidden) {
      const disk = { vaultRoot, researchDb: coordinator?.researchDb, folder: backupJob?.backupRoot };
      checks.push(attempt('space', () => testSpace('space', disk)));
    }
    let [isNeeded, isExplained] = [true, false];
    checks.push(
      attempt('watchers', () => {
        const states = watcherStates(store);
        isExplained = states.includes('error');
        isNeeded = states.length > 0;
        return testRuns('watchers', states);
      }),
      attempt('lists', () => {
        const states = listStates({ coordinator, vaultRoot });
        isNeeded ||= states.length > 0;
        return testRuns('lists', states);
      }),
    );
    if (isReal) {
      checks.push(attempt('backupJob', () => testJob('backupJob', backupJob, { vaultRoot })));
      checks.push(
        attempt('watchersJob', () => testJob('watchersJob', watchersJob, { vaultRoot, isNeeded, isExplained })),
      );
      if (part === 'plugin') checks.push(attempt('web', () => testJob('web', web, { vaultRoot })));
    } else checks.push(none('jobs', 'test'));
    return { at: at.toISOString(), checks };
  };
}
