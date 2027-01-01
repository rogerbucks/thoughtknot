#!/usr/bin/env node
// Immutable release manager for the ThoughtKnot Antigravity plugin.
// Subcommands: install (alias: update), rollback, status, list.
// Flips `current` and `previous` symlinks atomically for 1-step rollback.
// On the Mac, install and rollback also move the web, backup and watcher jobs to that release (#3318).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backupVault } from './plugin-backup.mjs';
import { checkInstalled } from './plugin-check.mjs';
import { findShip, shipNumber } from './ships.mjs';
import { canOpenAfter, exportCommit, findStepBetween, formatsIn } from './plugin-formats.mjs';
import { moveScratchVault, settleInterruptedMove } from './plugin-vault-move.mjs';
import { assertAccessMayReturn, sayGoingBack, whatGoingBackChanges } from './plugin-spaces.mjs';
import { inspectServices, launchdContext, moveServices, serviceVault } from './plugin-services.mjs';

const DEFAULT_SOURCE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_RELEASES_DIR = path.join(os.homedir(), '.thoughtknot', 'plugin-releases');
const SAFE_TAG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const EXCLUDED_DIRS = new Set(['test', '.git', 'node_modules']);

function readJsonOpt(fp) {
  try {
    const parsed = fs.existsSync(fp) ? JSON.parse(fs.readFileSync(fp, 'utf8')) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readGitCommit(sourceDir) {
  try {
    const args = ['-C', sourceDir, 'rev-parse', '--short', 'HEAD'];
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

function validateReleaseId(rawTag) {
  const tag = String(rawTag || '').trim();
  if (!tag || !SAFE_TAG_RE.test(tag) || tag.includes('..')) {
    throw new Error(`Invalid release tag "${tag}" (use letters, digits, dots, underscores, or hyphens).`);
  }
  return tag;
}

function copyDirClean(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const d of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (d.name === '.DS_Store' || d.isSymbolicLink()) continue;
    if (d.isDirectory() && EXCLUDED_DIRS.has(d.name)) continue;
    if (d.isFile() && /\.sqlite(?:-wal|-shm)?$/i.test(d.name)) continue;
    const [srcPath, dstPath] = [path.join(srcDir, d.name), path.join(dstDir, d.name)];
    if (d.isDirectory()) copyDirClean(srcPath, dstPath);
    else fs.copyFileSync(srcPath, dstPath);
  }
}

function installDeps({ sourceDir, stagingDir, copyNodeModules, skipNpmInstall, quietOutput }) {
  if (copyNodeModules) {
    const srcModules = path.join(sourceDir, 'node_modules');
    const dstModules = path.join(stagingDir, 'node_modules');
    if (!fs.existsSync(srcModules)) throw new Error(`Missing node_modules at ${srcModules}.`);
    if (process.platform === 'darwin') {
      try {
        execFileSync('cp', ['-cR', srcModules, dstModules], { stdio: ['ignore', 'ignore', 'pipe'] });
        return 'cow-copy';
      } catch {
        fs.rmSync(dstModules, { recursive: true, force: true });
      }
    }
    fs.cpSync(srcModules, dstModules, { recursive: true, verbatimSymlinks: true });
    return 'recursive-copy';
  }
  if (skipNpmInstall) return 'skipped';
  execFileSync('npm', ['ci', '--omit=dev'], { cwd: stagingDir, stdio: quietOutput ? 'pipe' : 'inherit' });
  return 'npm-ci';
}

function writeReleasePluginConfig(finalDir) {
  const pluginDir = path.join(finalDir, 'plugins', 'thoughtknot');
  const entry = path.join(finalDir, 'packages', 'thoughtknot', 'src', 'mcp-server.mjs');
  const cfg = {
    mcpServers: {
      thoughtknot: {
        command: '/bin/sh',
        args: ['-c', 'PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" exec node "$1" --plugin', '_', entry],
      },
    },
  };
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.writeFileSync(path.join(pluginDir, 'mcp_config.json'), JSON.stringify(cfg, null, 2) + '\n', 'utf8');
}

function atomicSymlink(linkPath, targetPath) {
  const parent = path.dirname(linkPath);
  fs.mkdirSync(parent, { recursive: true });
  const tmp = path.join(
    parent,
    `.${path.basename(linkPath)}.tmp-${process.pid}-${crypto.randomBytes(3).toString('hex')}`,
  );
  try {
    fs.symlinkSync(targetPath, tmp, 'dir');
    fs.renameSync(tmp, linkPath);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

function readLinkTarget(linkPath) {
  try {
    return fs.lstatSync(linkPath).isSymbolicLink()
      ? path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath))
      : null;
  } catch {
    return null;
  }
}

function describeLink(linkPath) {
  const target = readLinkTarget(linkPath);
  if (!target) return null;
  const exists = fs.existsSync(target);
  const release = exists ? readJsonOpt(path.join(target, 'release.json')) : null;
  return { id: path.basename(target), path: target, exists, release };
}

/** Only the real releases folder drives the real services, so a test folder can never restart them. */
export function managesServices({ releasesDir, noRestart = false }, platform = process.platform) {
  return platform === 'darwin' && !noRestart && path.resolve(releasesDir) === DEFAULT_RELEASES_DIR;
}

/** Null when it is unclear, so that the check looks at no vault rather than the wrong one. */
function liveVault(ctx) {
  try {
    return serviceVault(ctx);
  } catch {
    return null;
  }
}

/** A folder without numbered formats is not a release, so nothing is known against it. */
function canGoBackTo(folder, newerDir) {
  const formats = formatsIn(folder);
  return !formats.latest || canOpenAfter(formats, formatsIn(newerDir));
}

/** The jobs can run from another folder than `current`, such as an older checkout, and they have to work again too. */
function assertWayBack(ctx, targetDir) {
  const stuck = inspectServices(ctx).find(({ on, runsFrom }) => on && runsFrom && !canGoBackTo(runsFrom, targetDir));
  if (!stuck) return;
  throw new Error(
    `${stuck.label} runs from ${stuck.runsFrom}, which could not open the vault after this update. Nothing was installed. To install it anyway, add --no-way-back: going back then means restoring the backup that the install makes.`,
  );
}

/** The jobs that a failed install left off, so that the next one starts them again. */
const stoppedFile = (releasesDir) => path.join(releasesDir, 'stopped-jobs.json');

/** Backs up the vault, then moves the services. `backupWith` is the newer release, which can read the live vault. */
function switchServices(opts, targetDir, backupWith) {
  if (opts.moveServices) return opts.moveServices(targetDir);
  if (!opts.ctx && !managesServices({ ...opts, noRestart: false })) return { services: [], backup: null };
  const ctx = opts.ctx || launchdContext();
  const settled = settleInterruptedMove(ctx, { home: opts.home });
  const serviceEnv = opts.home ? { ...(opts.env || process.env), HOME: opts.home } : opts.env;
  let vaultRoot = '';
  const backup = () => {
    if (opts.vaultRestored) return { skipped: 'the vault was just restored', snapshots: [] };
    if (opts.noBackup) return { skipped: '--no-backup was used', snapshots: [] };
    return (
      backupVault(backupWith, {
        vaultRoot,
        backupDir: opts.backupDir,
        env: serviceEnv,
        withoutSpaces: opts.withoutSpaces,
      }) || {
        skipped: 'there is no vault yet',
        snapshots: [],
      }
    );
  };
  const releasesDir = path.resolve(opts.releasesDir);
  try {
    if (!opts.noRestart && !opts.noWayBack && !opts.vaultRestored) assertWayBack(ctx, targetDir);
    // Read before anything stops, so an unclear vault changes nothing.
    if (!opts.noBackup && !opts.vaultRestored) vaultRoot = serviceVault(ctx);
    const switched = opts.noRestart
      ? { services: [], backup: backup() }
      : moveServices(targetDir, ctx, backup, {
          evenOff: opts.vaultRestored,
          wake: readJsonOpt(stoppedFile(releasesDir))?.jobs ?? [],
          check: (at) => checkInstalled(targetDir, { vaultRoot: liveVault(ctx), at, env: serviceEnv }),
          canGoBack: (folder) => canGoBackTo(folder, targetDir),
        });
    if (!opts.noRestart) fs.rmSync(stoppedFile(releasesDir), { force: true });
    return { ...switched, settled };
  } catch (err) {
    if (settled) err.message = `${settled} ${err.message}`;
    throw err;
  }
}

function buildSwitchResult(action, releasesDir, targetDir, prevDir, extra = {}) {
  return {
    ok: true,
    action,
    releasesDir,
    releaseId: path.basename(targetDir),
    releaseDir: targetDir,
    previousReleaseId: prevDir ? path.basename(prevDir) : null,
    dailyPluginPath: path.join(releasesDir, 'current', 'plugins', 'thoughtknot'),
    release: readJsonOpt(path.join(targetDir, 'release.json')),
    ...extra,
  };
}

/**
 * Installs the release. If the current one could not open the vault afterwards, a version that can goes in first, so
 * there is always a release to go back to.
 */
export function runInstall(opts) {
  if (!opts.ship) return installWithWayBack(opts, path.resolve(opts.sourceDir));
  const repo = path.resolve(opts.sourceDir);
  const { number, commit, isReviewed } = findShip(repo, opts.ship);
  if (!isReviewed && !opts.unreviewed) {
    throw new Error(
      `Ship ${number} has not passed its review yet, so nothing was installed. To install it anyway, add --unreviewed.`,
    );
  }
  const shipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thoughtknot-ship-'));
  try {
    exportCommit(repo, commit, shipDir);
    return installWithWayBack({ ...opts, sourceDir: shipDir, commit }, repo);
  } finally {
    fs.rmSync(shipDir, { recursive: true, force: true });
  }
}

/** `repo` holds the history, and `opts.sourceDir` the files of the release. */
function installWithWayBack(opts, repo) {
  const releasesDir = path.resolve(opts.releasesDir);
  const current = readLinkTarget(path.join(releasesDir, 'current'));
  if (!current || !fs.existsSync(current)) return installOne(opts);
  const [now, next] = [formatsIn(current), formatsIn(path.resolve(opts.sourceDir))];
  if (!canOpenAfter(next, vaultFormats(releasesDir, current))) {
    throw new Error('This version is too old to open the vault, which a newer one has updated. Nothing was installed.');
  }
  if (canOpenAfter(now, next)) return installOne(opts);
  if (opts.tag) refuseTakenId(opts.releasesDir, validateReleaseId(opts.tag));
  const commit = findStepBetween(repo, now, next, opts.commit);
  if (!commit) {
    if (opts.noWayBack) return installOne(opts);
    throw new Error(
      `This release changes the vault to format ${next.latest}, and no version in between can go back from it. Nothing was installed. To install it anyway, add --no-way-back: going back then means restoring the backup that the install makes.`,
    );
  }
  const stepDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thoughtknot-step-'));
  try {
    exportCommit(repo, commit, stepDir);
    // The vault moves once, with the new release.
    const stepOpts = {
      ...opts,
      sourceDir: stepDir,
      commit,
      ship: '',
      tag: '',
      copyNodeModules: false,
      keepVault: true,
    };
    const { releaseId, settled } = installOne(stepOpts);
    try {
      return { ...installOne(opts), step: { releaseId, settled } };
    } catch (err) {
      const before = settled ? `${settled} ` : '';
      err.message = `${before}To keep a way back, ${releaseId} was installed first. Then: ${err.message}`;
      throw err;
    }
  } finally {
    fs.rmSync(stepDir, { recursive: true, force: true });
  }
}

function refuseTakenId(releasesDir, releaseId) {
  const dir = path.join(path.resolve(releasesDir), 'releases', releaseId);
  if (fs.existsSync(dir)) throw new Error(`Release "${releaseId}" already exists. Choose a new --tag.`);
  return dir;
}

const formatsFile = (releasesDir) => path.join(releasesDir, 'vault-formats.json');

/** The newest formats any installed release may have given the vault, including one that failed and was removed. */
function vaultFormats(releasesDir, dir) {
  const [here, seen] = [formatsIn(dir), readJsonOpt(formatsFile(releasesDir))];
  return seen?.latest > here.latest && Array.isArray(seen.migrations) ? seen : here;
}

/** Makes this release `current`, and the one before it `previous`. Returns the one before. */
function makeCurrent(releasesDir, finalDir) {
  const [currentLink, previousLink] = [path.join(releasesDir, 'current'), path.join(releasesDir, 'previous')];
  const before = readLinkTarget(currentLink);
  if (before && before !== finalDir && fs.existsSync(before)) atomicSymlink(previousLink, before);
  atomicSymlink(currentLink, finalDir);
  return before;
}

function installOne(opts) {
  const sourceDir = path.resolve(opts.sourceDir);
  const releasesDir = path.resolve(opts.releasesDir);
  const poolDir = path.join(releasesDir, 'releases');
  const pkgDir = path.join(sourceDir, 'packages', 'thoughtknot');
  const pluginSrc = path.join(sourceDir, 'plugins', 'thoughtknot');
  if (!fs.existsSync(pkgDir) || !fs.existsSync(pluginSrc)) {
    throw new Error(`Missing packages/thoughtknot or plugins/thoughtknot under ${sourceDir}.`);
  }
  const pkg = readJsonOpt(path.join(pkgDir, 'package.json'));
  const version = typeof pkg?.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '0.0.0';
  const commit = opts.commit?.slice(0, 9) || readGitCommit(sourceDir);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const releaseId = validateReleaseId(opts.tag || `${version}-${stamp}-${commit}`);
  const finalDir = refuseTakenId(releasesDir, releaseId);

  fs.mkdirSync(poolDir, { recursive: true });
  const stagingDir = path.join(poolDir, `.staging-${releaseId}-${process.pid}`);
  let unused = stagingDir;
  let formatsBefore;
  let result;
  try {
    copyDirClean(pkgDir, path.join(stagingDir, 'packages', 'thoughtknot'));
    copyDirClean(pluginSrc, path.join(stagingDir, 'plugins', 'thoughtknot'));
    for (const f of ['package.json', 'package-lock.json']) {
      if (fs.existsSync(path.join(sourceDir, f))) fs.copyFileSync(path.join(sourceDir, f), path.join(stagingDir, f));
    }
    const depsMode = installDeps({ ...opts, sourceDir, stagingDir, quietOutput: opts.json || opts.quiet });
    const ship = Number(shipNumber(opts.ship || '')) || undefined;
    const release = { version, tag: releaseId, commit, ship, installedAt: new Date().toISOString() };
    fs.writeFileSync(path.join(stagingDir, 'release.json'), JSON.stringify(release, null, 2) + '\n', 'utf8');
    fs.renameSync(stagingDir, finalDir);
    unused = finalDir;
    writeReleasePluginConfig(finalDir);
    // Before the new release starts, because starting it is what updates the vault.
    formatsBefore = readJsonOpt(formatsFile(releasesDir));
    fs.writeFileSync(formatsFile(releasesDir), JSON.stringify(vaultFormats(releasesDir, finalDir)) + '\n', 'utf8');
    // Services first: if they cannot run this release, `current` stays on the old one.
    const { services, backup, settled, checked } = switchServices(opts, finalDir, finalDir);
    formatsBefore = undefined;
    unused = null;
    const prevTarget = makeCurrent(releasesDir, finalDir);
    result = buildSwitchResult('install', releasesDir, finalDir, prevTarget, {
      depsMode,
      release,
      services,
      backup,
      settled,
      checked,
    });
  } catch (err) {
    // Going back starts from `previous`, once the backup is restored.
    if (err.stopped) {
      const before = makeCurrent(releasesDir, finalDir);
      if (!before)
        err.message += ' There is no earlier release, so step 3 there can’t run: install a fixed version instead.';
      fs.writeFileSync(stoppedFile(releasesDir), `${JSON.stringify({ jobs: err.stopped })}\n`, 'utf8');
    }
    if (unused && !err.releaseInUse) fs.rmSync(unused, { recursive: true, force: true });
    // No job had started the new release, so the vault is as it was.
    if (formatsBefore !== undefined && !err.releaseStarted) {
      if (formatsBefore) fs.writeFileSync(formatsFile(releasesDir), JSON.stringify(formatsBefore) + '\n', 'utf8');
      else fs.rmSync(formatsFile(releasesDir), { force: true });
    }
    throw err;
  }
  // Last, so a vault that cannot move never costs the release.
  return { ...result, vaultMove: moveVaultIfNeeded(opts, finalDir, result.settled) };
}

function moveVaultIfNeeded(opts, releaseDir, settled) {
  if (opts.keepVault || opts.moveServices || opts.noRestart || opts.noBackup || (!opts.ctx && !managesServices(opts)))
    return null;
  const { ctx = launchdContext(), backupDir, home, env } = opts;
  try {
    return moveScratchVault(releaseDir, ctx, { backupDir, home, env });
  } catch (err) {
    const before = settled ? `${settled} ` : '';
    throw new Error(`${before}The release is installed, but the vault did not move. ${err.message}`, { cause: err });
  }
}

export function runRollback(opts) {
  const releasesDir = path.resolve(opts.releasesDir);
  const [currentLink, previousLink] = [path.join(releasesDir, 'current'), path.join(releasesDir, 'previous')];
  const prevTarget = readLinkTarget(previousLink);
  if (!prevTarget || !fs.existsSync(prevTarget)) throw new Error('No previous release available to roll back to.');
  const currTarget = readLinkTarget(currentLink);
  const newer = currTarget && fs.existsSync(currTarget) ? currTarget : prevTarget;
  if (!opts.vaultRestored && !canOpenAfter(formatsIn(prevTarget), vaultFormats(releasesDir, newer))) {
    throw new Error(
      `${path.basename(prevTarget)} cannot open the vault since a newer release updated it, so nothing was changed. To go back, see "Going back after a format change" in packages/thoughtknot/README.md.`,
    );
  }
  const spaces = whatGoingBackChanges(prevTarget, newer, opts);
  if (!opts.giveAccessAgain) assertAccessMayReturn(spaces ?? {});
  if (opts.vaultRestored) fs.rmSync(formatsFile(releasesDir), { force: true });
  const { services, backup, settled, checked } = switchServices(opts, prevTarget, newer);
  atomicSymlink(currentLink, prevTarget);
  if (currTarget && currTarget !== prevTarget && fs.existsSync(currTarget)) atomicSymlink(previousLink, currTarget);
  const extra = { services, backup, settled, checked, spaces };
  return buildSwitchResult('rollback', releasesDir, prevTarget, currTarget, extra);
}

export function runStatus(opts) {
  const releasesDir = path.resolve(opts.releasesDir);
  const current = describeLink(path.join(releasesDir, 'current'));
  const previous = describeLink(path.join(releasesDir, 'previous'));
  const dailyPluginPath = path.join(releasesDir, 'current', 'plugins', 'thoughtknot');
  const ctx = opts.ctx || (managesServices(opts) ? launchdContext() : null);
  const services = ctx ? inspectServices(ctx) : [];
  let vault = '';
  let vaultUnclear = '';
  try {
    if (ctx) vault = serviceVault(ctx) || path.join(os.homedir(), '.thoughtknot', 'vault');
  } catch (err) {
    vaultUnclear = err.message;
  }
  return { ok: true, action: 'status', releasesDir, current, previous, dailyPluginPath, services, vault, vaultUnclear };
}

function runList(opts) {
  const releasesDir = path.resolve(opts.releasesDir);
  const poolDir = path.join(releasesDir, 'releases');
  const curr = readLinkTarget(path.join(releasesDir, 'current'));
  const prev = readLinkTarget(path.join(releasesDir, 'previous'));
  const releases = fs.existsSync(poolDir)
    ? fs
        .readdirSync(poolDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
        .map((d) => {
          const full = path.join(poolDir, d.name);
          const release = readJsonOpt(path.join(full, 'release.json'));
          return { id: d.name, path: full, isCurrent: full === curr, isPrevious: full === prev, release };
        })
        .sort((a, b) => String(b.release?.installedAt || b.id).localeCompare(String(a.release?.installedAt || a.id)))
    : [];
  return { ok: true, action: 'list', releasesDir, releases };
}

function parseCliArgs(argv) {
  const opts = {
    command: argv[0] || 'status',
    tag: '',
    releasesDir: DEFAULT_RELEASES_DIR,
    sourceDir: DEFAULT_SOURCE_DIR,
    copyNodeModules: false,
    skipNpmInstall: false,
    noRestart: false,
    noBackup: false,
    vaultRestored: false,
    ship: '',
    unreviewed: false,
    noWayBack: false,
    withoutSpaces: [],
    giveAccessAgain: false,
    json: false,
    quiet: false,
  };
  const flags = { '--tag': 'tag', '--releases-dir': 'releasesDir', '--source-dir': 'sourceDir', '--ship': 'ship' };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = String(argv[i]);
    if (arg === '--copy-node-modules') opts.copyNodeModules = true;
    else if (arg === '--skip-npm-install') opts.skipNpmInstall = true;
    else if (arg === '--no-restart') opts.noRestart = true;
    else if (arg === '--no-backup') opts.noBackup = true;
    else if (arg === '--vault-restored') opts.vaultRestored = true;
    else if (arg === '--unreviewed') opts.unreviewed = true;
    else if (arg === '--no-way-back') opts.noWayBack = true;
    else if (arg === '--give-access-again') opts.giveAccessAgain = true;
    else if (arg === '--without-workspace') {
      const code = String(argv[++i] ?? '');
      if (!/^[a-z0-9]{12}$/.test(code)) throw new Error('--without-workspace needs the code of a workspace.');
      opts.withoutSpaces.push(code);
    } else if (arg === '--json') opts.json = true;
    else if (arg === '--quiet') opts.quiet = true;
    else if (Object.prototype.hasOwnProperty.call(flags, arg)) {
      const next = argv[++i];
      if (!next || String(next).startsWith('--')) throw new Error(`Missing value for ${arg}.`);
      opts[flags[arg]] = String(next);
    } else throw new Error(`Unknown option: ${arg}`);
  }
  if (opts.copyNodeModules && opts.skipNpmInstall) {
    throw new Error('Cannot combine --copy-node-modules and --skip-npm-install.');
  }
  return opts;
}

function formatBackup(r) {
  if (!r.backup) return '';
  if (r.backup.skipped) return ` NO BACKUP was made: ${r.backup.skipped}.`;
  const missing = r.backup.missingFiles ? ` ${r.backup.missingFiles} file(s) were already missing from the vault.` : '';
  const unsealed = r.backup.unsealedFiles
    ? ` ${r.backup.unsealedFiles} unencrypted private file(s) were left out of the backup.`
    : '';
  return ` Vault ${r.backup.vault} backed up and checked: ${r.backup.snapshots.join(', ')}.${missing}${unsealed}`;
}

export function formatVaultMove({ settled, vaultMove, step }) {
  const between = step
    ? `${step.settled ? ` ${step.settled}` : ''} To keep a way back, ${step.releaseId} was installed first.`
    : '';
  return between + (settled ? ` ${settled}` : '') + formatMove(vaultMove);
}

function formatMove(move) {
  if (!move) return '';
  if (!move.moved) return ` VAULT NOT MOVED out of the scratch folder: ${move.why} It is still ${move.from}.`;
  return ` VAULT MOVED to ${move.to}: ${move.files} file(s) checked. The old one is kept, read-only, in ${move.from}.`;
}

function formatServices(r) {
  if (!r.services?.length) return '';
  const words = r.services.map((s) => {
    if (s.result) return `${s.name} ${s.result}`;
    if (!s.on) return `${s.name} off`;
    return `${s.name} ${s.runsFrom && s.runsFrom === r.current?.path ? 'on current' : `NOT on current (${s.runsFrom || 'unknown'})`}`;
  });
  return ` Services: ${words.join(', ')}.`;
}

function formatCheck({ checked }) {
  const words = { web: 'the app answers', vault: 'your vault opens and can be read' };
  return checked?.length ? ` Health check passed: ${checked.map((one) => words[one]).join(', and ')}.` : '';
}

export function formatSummary(r) {
  if (r.action === 'install') {
    return `Installed ${r.releaseId} (v${r.release.version}, deps: ${r.depsMode}). Daily plugin: ${r.dailyPluginPath}`;
  }
  if (r.action === 'rollback') return `Rolled back to ${r.releaseId}. Daily plugin: ${r.dailyPluginPath}`;
  if (r.action === 'list') return `Found ${r.releases.length} installed release(s) in ${r.releasesDir}.`;
  const vault = r.vaultUnclear
    ? ` Which vault PROD writes to is unclear: ${r.vaultUnclear}`
    : r.vault
      ? ` PROD writes to the vault ${r.vault}.`
      : '';
  return `current=${r.current?.id || 'none'}, previous=${r.previous?.id || 'none'} (${r.dailyPluginPath}).${vault}`;
}

function printReport(status, exitCode, summary, next) {
  const lines = [
    '',
    '=== SCRIPT REPORT ===',
    `Status: ${status} (exit ${exitCode})`,
    `Summary: ${summary}`,
    `Consider next (for Sara): ${next}`,
    '',
  ];
  process.stdout.write(lines.join('\n'));
}

/** The real releases folder takes a named ship. */
export function assertNamed({ ship, unreviewed, releasesDir, copyNodeModules }) {
  if (ship && copyNodeModules) throw new Error('A ship installs its own packages, so leave out --copy-node-modules.');
  if (ship || unreviewed || path.resolve(releasesDir) !== DEFAULT_RELEASES_DIR) return;
  throw new Error(
    'Name the ship to install, such as: npm run plugin:install -- --ship 1. To install this folder as it is, add --unreviewed.',
  );
}

function main(argv = process.argv.slice(2)) {
  const suppressReport = argv.includes('--json') || argv.includes('--quiet');
  try {
    const opts = parseCliArgs(argv);
    const cmd = opts.command === 'update' ? 'install' : opts.command;
    const handlers = { install: runInstall, rollback: runRollback, status: runStatus, list: runList };
    if (!Object.prototype.hasOwnProperty.call(handlers, cmd)) {
      throw new Error(`Unknown command "${opts.command}". Expected: install | update | rollback | status | list.`);
    }
    if (cmd === 'install') assertNamed(opts);
    const result = handlers[cmd](opts);
    const summary =
      formatSummary(result) +
      formatCheck(result) +
      formatBackup(result) +
      formatServices(result) +
      formatVaultMove(result) +
      sayGoingBack(result.spaces);
    if (opts.json) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    else if (!opts.quiet) {
      process.stdout.write(`${summary}\n`);
      const next =
        cmd === 'install'
          ? 'Restart the Antigravity MCP host to load the newly installed daily release.'
          : cmd === 'rollback'
            ? 'Verify the rolled-back version badge in the ThoughtKnot UI.'
            : 'Run `npm run plugin:install -- --ship <number>` to cut a new immutable release snapshot.';
      printReport('OK', 0, summary, next);
    }
    return 0;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (argv.includes('--json')) process.stdout.write(JSON.stringify({ ok: false, error: msg }) + '\n');
    else {
      process.stderr.write(`Error: ${msg}\n`);
      if (!suppressReport)
        printReport('ERROR', 1, msg, 'Fix the reported error and re-run scripts/plugin-release.mjs.');
    }
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
