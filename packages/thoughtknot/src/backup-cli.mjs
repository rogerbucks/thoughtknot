#!/usr/bin/env node
// Automated dual-tier encrypted SQLCipher backup, verify & restore CLI, retention pruner, and LaunchAgent generator (#3188, #3231).
// Tier 2 research.sqlite is opened read-only (never auto-migrated); Tier 1 private.sqlite copies locked ciphertext + wrapped .vault-key.json.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sayBytes } from './backup-plan.mjs';
import { canWait, runDualTierBackup } from './backup-run.mjs';
import { noteJobFailure, openJobLog } from './job-problems.mjs';
import { createResearchKeyProvider } from './key-ring.mjs';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';
import { askRecoveryKey, openTerminal } from './recovery-key.mjs';
import { Refusal } from './schema.mjs';
import { backUpSpaces, keyInside } from './space-backup.mjs';
import { appPlaces } from './space-keys.mjs';
import { guardPlace } from './space-restore.mjs';
import { listVaultBackups, restoreVaultBackup, verifyVaultBackup } from './vault-backup.mjs';

export { runDualTierBackup };

function escapeXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Builds a macOS LaunchAgent plist for scheduled dual-tier encrypted backups. */
export function buildBackupLaunchdPlist({
  label = 'com.thoughtknot.backup',
  nodePath = process.execPath,
  scriptPath = fileURLToPath(import.meta.url),
  vaultRoot = resolveDefaultVaultRoot(),
  backupRoot = '',
  backupDir = '',
  configDir = '',
  keep = 30,
  intervalSeconds = 21_600,
  logPath = path.join(os.homedir(), '.thoughtknot', 'backup.log'),
} = {}) {
  const secs = Math.max(300, Math.round(Number(intervalSeconds) || 21_600));
  const keepCount = Math.max(1, Math.round(Number(keep) || 30));
  const targetDir = backupDir || backupRoot;
  const args = [nodePath, scriptPath, '--once', '--keep', String(keepCount), '--vault', vaultRoot];
  if (targetDir) args.push('--backup-root', targetDir);
  if (configDir) args.push('--config-dir', configDir);
  args.push('--json');
  const argLines = args.map((a) => `    <string>${escapeXml(a)}</string>`).join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key><string>${escapeXml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    argLines,
    '  </array>',
    `  <key>StartInterval</key><integer>${secs}</integer>`,
    '  <key>RunAtLoad</key><false/>',
    `  <key>StandardOutPath</key><string>${escapeXml(logPath)}</string>`,
    `  <key>StandardErrorPath</key><string>${escapeXml(logPath)}</string>`,
    '</dict>',
    '</plist>',
  ].join('\n');
}

function resolveOptionalKeyProvider(env = process.env) {
  if (env.THOUGHTKNOT_RESEARCH_KEY) return createResearchKeyProvider({ env });
  if (process.platform === 'darwin' && env.THOUGHTKNOT_DISABLE_KEYCHAIN !== '1') {
    return createResearchKeyProvider({ env });
  }
  return null;
}

/** With --recovery-key the person types the key in the terminal, so no Keychain item is needed. */
function resolveCliKeyProvider(opts, env) {
  if (!opts.askRecoveryKey) return resolveOptionalKeyProvider(env);
  const terminal = openTerminal();
  try {
    return askRecoveryKey(terminal);
  } finally {
    terminal.close();
  }
}

function takeOptValue(argv, i, flag) {
  const next = argv[i + 1];
  if (!next || next.startsWith('--')) throw new Refusal('schema', `${flag} requires a value.`);
  return next;
}

function parseCliArgs(argv) {
  const opts = {
    command: 'backup',
    vault: '',
    configDir: '',
    backupRoot: '',
    from: '',
    to: '',
    force: false,
    askRecoveryKey: false,
    keep: 30,
    once: false,
    launchdPlist: false,
    intervalSeconds: 21_600,
    json: false,
    quiet: false,
    help: false,
  };
  let start = 0;
  if (argv[0] && !argv[0].startsWith('-')) {
    if (argv[0] === 'verify' || argv[0] === 'restore' || argv[0] === 'backup') {
      opts.command = argv[0];
      start = 1;
    } else {
      throw new Refusal('schema', `Unknown subcommand: ${argv[0]}`);
    }
  }
  for (let i = start; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--vault') opts.vault = takeOptValue(argv, i++, '--vault');
    else if (a.startsWith('--vault=')) opts.vault = a.slice('--vault='.length);
    else if (a === '--config-dir') opts.configDir = takeOptValue(argv, i++, '--config-dir');
    else if (a === '--backup-root') opts.backupRoot = takeOptValue(argv, i++, '--backup-root');
    else if (a.startsWith('--backup-root=')) opts.backupRoot = a.slice('--backup-root='.length);
    else if (a === '--backup-dir') opts.backupRoot = takeOptValue(argv, i++, '--backup-dir');
    else if (a.startsWith('--backup-dir=')) opts.backupRoot = a.slice('--backup-dir='.length);
    else if (a === '--from') opts.from = takeOptValue(argv, i++, '--from');
    else if (a.startsWith('--from=')) opts.from = a.slice('--from='.length);
    else if (a === '--to') opts.to = takeOptValue(argv, i++, '--to');
    else if (a.startsWith('--to=')) opts.to = a.slice('--to='.length);
    else if (a === '--force') opts.force = true;
    else if (a === '--recovery-key') opts.askRecoveryKey = true;
    else if (a === '--keep') opts.keep = Number(takeOptValue(argv, i++, '--keep'));
    else if (a.startsWith('--keep=')) opts.keep = Number(a.slice('--keep='.length));
    else if (a === '--once') opts.once = true;
    else if (a === '--launchd-plist') opts.launchdPlist = true;
    else if (a === '--interval-seconds') opts.intervalSeconds = Number(takeOptValue(argv, i++, '--interval-seconds'));
    else if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Refusal('schema', `Unknown option: ${a}`);
  }
  if (!Number.isFinite(opts.keep) || opts.keep < 1) throw new Refusal('schema', '--keep must be >= 1.');
  opts.vault = opts.vault || resolveDefaultVaultRoot(os.homedir());
  return opts;
}

function printReport({ status, exitCode, summary, next, data, json, quiet }) {
  if (json) {
    console.log(JSON.stringify({ status, exitCode, summary, ...(data || {}) }, null, 2));
    return;
  }
  if (quiet) return;
  console.log('\n=== SCRIPT REPORT ===');
  console.log(`Status: ${status} (exit ${exitCode})`);
  console.log(`Summary: ${summary}`);
  console.log(`Consider next (for Sara): ${next}`);
}

const hasGaps = ({ missingFiles, unsealedFiles }) => Boolean(missingFiles || unsealedFiles);
const sayGaps = ({ missingFiles, unsealedFiles }) =>
  `${missingFiles} missing file(s), ${unsealedFiles} unencrypted private file(s)`;

/** The other workspaces in one line, by their codes, because a name can be private. */
function saySpaces(spaces) {
  if (!spaces?.length) return '';
  const failed = spaces.filter((one) => !one.ok).map(({ code, reason }) => `${code ?? 'the list'} (${reason})`);
  const good = ` ${spaces.length - failed.length} of ${spaces.length} other workspace(s) are safe.`;
  const gaps = spaces.filter(hasGaps).map((one) => `${one.code} (${sayGaps(one)})`);
  const more = gaps.length ? ` Left out: ${gaps.join(', ')}.` : '';
  return `${good}${failed.length ? ` NOT backed up: ${failed.join(', ')}.` : ''}${more}`;
}

/** The first workspace, and then each of the others (#3553). One that fails doesn't stop the rest. */
function backUpAll(opts, env) {
  let first = null;
  let failure = null;
  try {
    const { vault: vaultRoot, keep } = opts;
    first = runDualTierBackup({ vaultRoot, backupDir: opts.backupRoot || null, keep, env });
  } catch (err) {
    failure = err;
  }
  let spaces = null;
  // Without the folder of the first one, its own folder for backups must not be made again.
  if (opts.backupRoot || fs.existsSync(opts.vault)) {
    const backupRoot = path.resolve(opts.backupRoot || path.join(opts.vault, 'backups'));
    try {
      const app = appPlaces({ env, configDir: opts.configDir });
      spaces = backUpSpaces(app, {
        firstRoot: opts.vault,
        backupRoot,
        keep: opts.keep,
        isSet: env.THOUGHTKNOT_BACKUP_SET === '1',
      });
    } catch (err) {
      spaces = [{ code: null, ok: false, snapshots: [], reason: err.message }];
    }
  }
  if (failure) throw failure;
  return { ...first, ...(spaces ? { spaces } : {}) };
}

/** For the problem log, because nobody reads the output of a job. That the private notes are open now is no problem yet. */
function whatFailed({ vaultRoot, backupRoot, results }, { isLost, keyMissing, badSpaces }) {
  const { snapshots } = listVaultBackups(backupRoot, { tier: 'tier1_private' });
  const { private: hidden } = results;
  const isOld = hidden.notCopied && !hidden.notClosed && !canWait(vaultRoot, hidden, snapshots[0]?.createdAt);
  // Its key is there and it had backups, so it was not left out on purpose.
  const isGone = hidden.skipped && !hidden.notCopied && !hidden.keyMissing && snapshots.length > 0;
  return [
    isLost && 'backing up the research notes, which are missing',
    keyMissing && 'backing up the private notes, whose key file is missing',
    results.private.notClosed && 'backing up the private notes, which were not closed cleanly',
    isGone && 'backing up the private notes, which are missing',
    isOld && 'backing up the private notes, which was not possible for a week',
    ...badSpaces
      .filter((one) => !one.canWait)
      .map(({ code }) => (code ? 'backing up a workspace' : 'reading the list of workspaces for a backup')),
  ].filter(Boolean);
}

export function runBackupCli(argv = process.argv.slice(2), env = process.env) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    console.log(
      'Usage: node src/backup-cli.mjs [backup | verify --from <dir> | restore --from <dir> --to <dir> [--force]] [--recovery-key] [--once] [--keep 30] [--launchd-plist] [--interval-seconds 21600] [--vault <dir>] [--config-dir <dir>] [--backup-dir <dir>] [--backup-root <dir>] [--json] [--quiet]',
    );
    return 0;
  }
  if (opts.command === 'verify') {
    if (!opts.from) throw new Refusal('schema', 'verify requires --from <snapshotDir>.');
    const app = appPlaces({ env, configDir: opts.configDir });
    const kp = keyInside(opts.from, app) ?? resolveCliKeyProvider(opts, env);
    const out = verifyVaultBackup(opts.from, { keyProvider: kp });
    printReport({
      status: 'OK',
      exitCode: 0,
      summary: `Verified ${out.privacyTier} snapshot: blobs=${out.blobFileCount}, files=${out.storedFilesIncluded ? out.storedFileCount : 'not in this older backup'}, vault_key=${out.vaultKeyIncluded}, deep=${out.deep ? 'ok' : 'skipped'}.`,
      next: 'Use restore --from <snapshotDir> --to <targetVaultRoot> to recover into a clean directory.',
      data: out,
      json: opts.json,
      quiet: opts.quiet,
    });
    return 0;
  }
  if (opts.command === 'restore') {
    if (!opts.from || !opts.to)
      throw new Refusal('schema', 'restore requires --from <snapshotDir> and --to <targetVaultRoot>.');
    const app = appPlaces({ env, configDir: opts.configDir });
    const place = guardPlace(app, opts.to);
    // Before anything changes, so the way back is on the screen even if the power goes.
    const onKept = (dir) => console.error(`The files that will be replaced are kept in ${dir}.`);
    let out;
    try {
      const keyProvider = keyInside(opts.from, app) ?? resolveCliKeyProvider(opts, env);
      out = restoreVaultBackup(opts.from, opts.to, { overwrite: opts.force, keyProvider, onKept, check: place.check });
    } finally {
      place.release();
    }
    printReport({
      status: 'OK',
      exitCode: 0,
      summary: `Restored ${out.privacyTier} snapshot to ${out.dbPath}: blobs=${out.restoredBlobCount}, files=${out.restoredStoredFileCount}, missing_files=${out.missingStoredFiles.length}, vault_key=${out.restoredVaultKey}.${out.replacedDir ? ` The files it replaced are kept in ${out.replacedDir}.` : ''}`,
      next: 'Open the restored vault in ThoughtKnot and verify records before replacing any live vault.',
      data: out,
      json: opts.json,
      quiet: opts.quiet,
    });
    return 0;
  }
  if (opts.launchdPlist) {
    console.log(
      buildBackupLaunchdPlist({
        vaultRoot: opts.vault,
        backupDir: opts.backupRoot,
        configDir: opts.configDir,
        keep: opts.keep,
        intervalSeconds: opts.intervalSeconds,
      }),
    );
    return 0;
  }
  const out = backUpAll(opts, env);
  const badSpaces = (out.spaces ?? []).filter((one) => !one.ok);
  const t2 = out.results.research?.skipped ? `skipped (${out.results.research.reason})` : out.results.research.snapshot;
  const t1 = out.results.private?.skipped ? `skipped (${out.results.private.reason})` : out.results.private.snapshot;
  const privateNotCopied = Boolean(out.results.private?.notCopied);
  const missingFiles = out.results.research?.missingStoredFiles?.length || 0;
  const unsealedSkipped = out.results.private?.unsealedFilesSkipped || 0;
  const keyMissing = Boolean(out.results.private?.keyMissing);
  const hasWarn = Boolean(
    out.results.research?.skipped ||
    privateNotCopied ||
    keyMissing ||
    missingFiles ||
    unsealedSkipped ||
    badSpaces.length ||
    out.spaces?.some(hasGaps) ||
    out.space.isLow,
  );
  const isLost = Boolean(out.results.research?.isLost);
  const exitCode = privateNotCopied || keyMissing || isLost || badSpaces.length ? 1 : 0;
  if (opts.once && env.THOUGHTKNOT_BACKUP_SET !== '1') {
    for (const doing of whatFailed(out, { isLost, keyMissing, badSpaces })) {
      openJobLog('backup', opts.configDir).record(doing, new Refusal('unavailable', doing));
    }
  }
  const next = keyMissing
    ? 'Put private/.vault-key.json back from any older copy of the vault folder. Backups of the private notes hold it too, and none is deleted.'
    : out.results.research?.skipped
      ? 'Verify research.sqlite path before installing the LaunchAgent plist.'
      : privateNotCopied
        ? 'Lock the private vault cleanly and re-run backup to include private.sqlite.'
        : missingFiles || unsealedSkipped
          ? `Check the vault: ${missingFiles} file(s) a record needs are missing and ${unsealedSkipped} unsealed private file(s) were left out.`
          : out.space.isLow
            ? 'Make room on the disk of the backups soon, or the next ones will fail.'
            : out.sameDisk
              ? 'This backup is on the same disk as the vault, so one disk failure loses both. Use --backup-dir on another disk.'
              : 'Use --launchd-plist to inspect or install automated 6-hour backups.';
  printReport({
    status: hasWarn ? 'WARN' : 'OK',
    exitCode,
    summary: `Backup done (keep=${opts.keep}): research=${t2}, private=${t1}, pruned=${out.pruned.research.length + out.pruned.private.length}. A year of backups needs up to ${sayBytes(out.space.year)}, and ${sayBytes(out.space.free)} is free.${out.sameDisk ? ' Warning: same disk as the vault.' : ''}${saySpaces(out.spaces)}`,
    next,
    data: out,
    json: opts.json,
    quiet: opts.quiet,
  });
  return exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const code = runBackupCli();
    if (code) process.exitCode = code;
  } catch (err) {
    // A person who started it has just seen it fail.
    if (process.argv.includes('--once')) noteJobFailure('backup', 'making a backup', err);
    printReport({
      status: 'FAIL',
      exitCode: 1,
      summary: `Dual-tier backup failed: ${err?.code || 'error'} (${err?.message || 'unknown failure'}).`,
      next: 'Check vault path, Keychain/THOUGHTKNOT_RESEARCH_KEY access, and backup destination permissions.',
      json: process.argv.includes('--json'),
      quiet: process.argv.includes('--quiet'),
    });
    process.exitCode = 1;
  }
}
