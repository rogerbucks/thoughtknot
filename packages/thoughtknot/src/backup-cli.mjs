#!/usr/bin/env node
// Automated dual-tier encrypted SQLCipher backup, verify & restore CLI, retention pruner, and LaunchAgent generator (#3188, #3231).
// Tier 2 research.sqlite is opened read-only (never auto-migrated); Tier 1 private.sqlite copies locked ciphertext + wrapped .vault-key.json.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertRoom, pruneTierSnapshots, sayBytes } from './backup-plan.mjs';
import { isPrivateKeyMissing } from './crypto-vault.mjs';
import { noteJobFailure } from './job-problems.mjs';
import { createResearchKeyProvider } from './key-ring.mjs';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';
import { askRecoveryKey, openTerminal } from './recovery-key.mjs';
import { takeForRestore } from './safe-restore.mjs';
import { Refusal } from './schema.mjs';
import { openResearchDb } from './sqlite-engine.mjs';
import { createVaultBackup, restoreVaultBackup, verifyVaultBackup } from './vault-backup.mjs';

function escapeXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function timestampSlug(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

/** Builds a macOS LaunchAgent plist for scheduled dual-tier encrypted backups. */
export function buildBackupLaunchdPlist({
  label = 'com.thoughtknot.backup',
  nodePath = process.execPath,
  scriptPath = fileURLToPath(import.meta.url),
  vaultRoot = resolveDefaultVaultRoot(),
  backupRoot = '',
  backupDir = '',
  keep = 30,
  intervalSeconds = 21_600,
  logPath = path.join(os.homedir(), '.thoughtknot', 'backup.log'),
} = {}) {
  const secs = Math.max(300, Math.round(Number(intervalSeconds) || 21_600));
  const keepCount = Math.max(1, Math.round(Number(keep) || 30));
  const targetDir = backupDir || backupRoot;
  const args = [nodePath, scriptPath, '--once', '--keep', String(keepCount), '--vault', vaultRoot];
  if (targetDir) args.push('--backup-root', targetDir);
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

/** Runs one dual-tier encrypted backup pass across research.sqlite (read-only) and private.sqlite with retention pruning. */
export function runDualTierBackup({
  vaultRoot,
  backupRoot = null,
  backupDir = null,
  keep = 30,
  keyProvider = null,
  env = process.env,
  now = new Date(),
} = {}) {
  const absVault = path.resolve(vaultRoot);
  if (!fs.existsSync(absVault))
    throw new Refusal('not_found', `The vault folder is missing: ${absVault}. No backup was made.`);
  const absBackupRoot = path.resolve(backupDir || backupRoot || path.join(absVault, 'backups'));
  const stamp = timestampSlug(now);
  fs.mkdirSync(absBackupRoot, { recursive: true, mode: 0o700 });

  let space = null;
  const checkSpace = (researchDb = null) =>
    (space = assertRoom({ vaultRoot: absVault, backupRoot: absBackupRoot, researchDb, keep }));
  /** Half a backup is of no use, and nothing would ever delete it. */
  const copyOrClear = (given) => {
    const isNew = !fs.existsSync(given.backupDir);
    try {
      return createVaultBackup({ vaultRoot: absVault, now, ...given });
    } catch (err) {
      if (isNew) fs.rmSync(given.backupDir, { recursive: true, force: true });
      throw err;
    }
  };

  const results = { research: null, private: null };
  const pruned = { research: [], private: [] };

  // Tier 2: research.sqlite opened read-only so backups never auto-migrate or mutate the live DB.
  const researchPath = path.join(absVault, 'research.sqlite');
  if (fs.existsSync(researchPath)) {
    const kp = keyProvider || createResearchKeyProvider({ env });
    const db = openResearchDb({ dbPath: researchPath, keyProvider: kp, readonly: true });
    try {
      checkSpace(db);
      const snapName = `research-${stamp}`;
      const { manifest } = copyOrClear({
        backupDir: path.join(absBackupRoot, snapName),
        tier: 'tier2_research',
        studioDb: db,
      });
      results.research = {
        snapshot: snapName,
        dbSha256: manifest.db_sha256,
        dbByteSize: manifest.db_byte_size,
        blobCount: Object.keys(manifest.blob_files || {}).length,
        storedFileCount: Object.keys(manifest.stored_files || {}).length,
        missingStoredFiles: manifest.missing_stored_files || [],
      };
      pruned.research = pruneTierSnapshots(absBackupRoot, 'tier2_research', keep);
    } finally {
      db.close();
    }
  } else {
    checkSpace();
    results.research = { skipped: true, reason: 'research.sqlite not found' };
  }

  // Tier 1: private.sqlite (locked ciphertext backup + wrapped .vault-key.json — zero passphrase required).
  const privatePath = path.join(absVault, 'private.sqlite');
  const privateWal = `${privatePath}-wal`;
  if (fs.existsSync(privatePath) && fs.existsSync(privateWal) && fs.statSync(privateWal).size > 0) {
    results.private = { skipped: true, reason: 'private.sqlite has active WAL (unlocked); lock cleanly before backup' };
  } else if (isPrivateKeyMissing(absVault)) {
    // A copy without the key can't be opened, and it would push out the older ones that can.
    results.private = { skipped: true, keyMissing: true, reason: 'the key file of the private notes is missing' };
  } else if (!fs.existsSync(privatePath)) {
    results.private = { skipped: true, reason: 'private.sqlite not found' };
  } else {
    const snapName = `private-${stamp}`;
    const { manifest } = copyOrClear({
      backupDir: path.join(absBackupRoot, snapName),
      tier: 'tier1_private',
      studioDb: null,
    });
    results.private = {
      snapshot: snapName,
      dbSha256: manifest.db_sha256,
      dbByteSize: manifest.db_byte_size,
      blobCount: Object.keys(manifest.blob_files || {}).length,
      storedFileCount: Object.keys(manifest.stored_files || {}).length,
      unsealedFilesSkipped: manifest.unsealed_files_skipped || 0,
      vaultKeyIncluded: Boolean(manifest.vault_key_file),
      lockedCiphertextBackup: true,
    };
    pruned.private = pruneTierSnapshots(absBackupRoot, 'tier1_private', keep);
  }

  const sameDisk = fs.statSync(absVault).dev === fs.statSync(absBackupRoot).dev;
  return { ok: true, vaultRoot: absVault, backupRoot: absBackupRoot, sameDisk, keep, space, stamp, results, pruned };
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
    const kp = resolveCliKeyProvider(opts, env);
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
    const kp = resolveCliKeyProvider(opts, env);
    // Before anything changes, so the way back is on the screen even if the power goes.
    const onKept = (dir) => console.error(`The files that will be replaced are kept in ${dir}.`);
    const release = takeForRestore(opts.to);
    let out;
    try {
      out = restoreVaultBackup(opts.from, opts.to, { overwrite: opts.force, keyProvider: kp, onKept });
    } finally {
      release();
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
        keep: opts.keep,
        intervalSeconds: opts.intervalSeconds,
      }),
    );
    return 0;
  }
  const out = runDualTierBackup({
    vaultRoot: opts.vault,
    backupDir: opts.backupRoot || null,
    keep: opts.keep,
    env,
  });
  const t2 = out.results.research?.skipped ? `skipped (${out.results.research.reason})` : out.results.research.snapshot;
  const t1 = out.results.private?.skipped ? `skipped (${out.results.private.reason})` : out.results.private.snapshot;
  const privateWalSkipped = Boolean(
    out.results.private?.skipped && String(out.results.private.reason || '').includes('active WAL'),
  );
  const missingFiles = out.results.research?.missingStoredFiles?.length || 0;
  const unsealedSkipped = out.results.private?.unsealedFilesSkipped || 0;
  const keyMissing = Boolean(out.results.private?.keyMissing);
  const hasWarn = Boolean(
    out.results.research?.skipped ||
    privateWalSkipped ||
    keyMissing ||
    missingFiles ||
    unsealedSkipped ||
    out.space.isLow,
  );
  const exitCode = privateWalSkipped || keyMissing ? 1 : 0;
  const next = keyMissing
    ? 'Put private/.vault-key.json back from any older copy of the vault folder. Backups of the private notes hold it too, and none is deleted.'
    : out.results.research?.skipped
      ? 'Verify research.sqlite path before installing the LaunchAgent plist.'
      : privateWalSkipped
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
    summary: `Backup done (keep=${opts.keep}): research=${t2}, private=${t1}, pruned=${out.pruned.research.length + out.pruned.private.length}. A year of backups needs up to ${sayBytes(out.space.year)}, and ${sayBytes(out.space.free)} is free.${out.sameDisk ? ' Warning: same disk as the vault.' : ''}`,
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
