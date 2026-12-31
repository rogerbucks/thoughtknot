// "Check my app" (#3534): tests the database, the backups and the background jobs, and says which of them work.
// It changes no note, no backup and no job. Its answer is made of names from the lists below, times and counts, so it
// has no words from a note. The screen has the sentences: web/app-check.js. See docs/design/problem-log.md.
import fs from 'node:fs';
import path from 'node:path';
import { readJob } from './background-jobs.mjs';
import { sha256File } from './backup-restore.mjs';
import { openFeedFile } from './feed-file.mjs';
import { getFeedState, listEnabledSources } from './feed-store.mjs';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';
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
function testDatabase(id, handle, problems) {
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
function testBackup(id, tier, { folders, vaultRoot, nowMs, isReal }) {
  const [newest] = folders
    .flatMap((root) => listVaultBackups(root, { tier }).snapshots.map((one) => ({ ...one, root })))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const madeAt = Date.parse(newest?.createdAt);
  if (!Number.isFinite(madeAt)) return isReal ? fix(id, 'missing') : none(id, 'test');
  const at = new Date(madeAt).toISOString();
  if (!isWhole(path.join(newest.root, path.basename(newest.name)))) return fix(id, 'damaged', { at });
  if (nowMs - madeAt > OLD_MS) return isReal ? fix(id, 'old', { at }) : none(id, 'test');
  const isSameDisk = fs.statSync(newest.root).dev === fs.statSync(vaultRoot).dev;
  return { ...ok(id, { at }), ...(isSameDisk ? { why: 'same-disk' } : {}) };
}

/** Watchers and public lists that are on, and how many of them failed the last time. */
function countWatchers({ store, coordinator, vaultRoot }) {
  const states = listWatchers(store, 'research')
    .filter((one) => one.enabled)
    .map((one) => one.last_status);
  const { blobKey } = coordinator?.researchDb?.subkeys ?? {};
  const db = blobKey ? openFeedFile({ vaultRoot, blobKey, readonly: true }) : null;
  try {
    if (db) for (const source of listEnabledSources(db)) states.push(getFeedState(db, source).status);
  } finally {
    db?.close();
  }
  return { count: states.length, failed: states.filter((state) => state === 'error').length };
}

function testWatchers({ count, failed }) {
  if (count === 0) return none('watchers', 'unused');
  return failed > 0 ? fix('watchers', 'failed', { count: failed }) : ok('watchers', { count });
}

/** `isExplained`: another line says already why the last run ended badly. */
function testJob(id, job, { vaultRoot, isNeeded = true, isExplained = false }) {
  if (!isNeeded) return none(id, 'unused');
  if (!job) return none(id, 'unknown');
  if (!job.isOn) return fix(id, 'off');
  if (id === 'web') return job.isRunning ? ok(id) : fix(id, 'off');
  if (realPath(job.vaultRoot || resolveDefaultVaultRoot()) !== realPath(vaultRoot)) return fix(id, 'elsewhere');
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
    const where = { folders, vaultRoot, nowMs: at.getTime(), isReal };

    const checks = [attempt('notes', () => testDatabase('notes', coordinator?.researchDb, problems))];
    if (hasPrivate) {
      const handle = coordinator?.privateDb;
      checks.push(
        handle ? attempt('private', () => testDatabase('private', handle, problems)) : none('private', 'locked'),
      );
    }
    checks.push(attempt('backup', () => testBackup('backup', 'tier2_research', where)));
    if (hasPrivate) checks.push(attempt('privateBackup', () => testBackup('privateBackup', 'tier1_private', where)));
    let [isNeeded, isExplained] = [true, false];
    checks.push(
      attempt('watchers', () => {
        const counts = countWatchers({ store, coordinator, vaultRoot });
        [isNeeded, isExplained] = [counts.count > 0, counts.failed > 0];
        return testWatchers(counts);
      }),
    );
    if (isReal) {
      checks.push(testJob('backupJob', backupJob, { vaultRoot }));
      checks.push(testJob('watchersJob', watchersJob, { vaultRoot, isNeeded, isExplained }));
      if (part === 'plugin') checks.push(testJob('web', web, { vaultRoot }));
    } else checks.push(none('jobs', 'test'));
    return { at: at.toISOString(), checks };
  };
}
