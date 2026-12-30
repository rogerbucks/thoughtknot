#!/usr/bin/env node
// Automated dual-tier encrypted SQLCipher backup CLI, retention pruner, and LaunchAgent generator (#3188).
// Backs up Tier 2 research.sqlite (checkpointed) and Tier 1 private.sqlite (locked ciphertext, zero passphrase).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createResearchKeyProvider } from './key-ring.mjs';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';
import { Refusal } from './schema.mjs';
import { openResearchDb } from './sqlite-engine.mjs';
import { createVaultBackup, listVaultBackups } from './vault-backup.mjs';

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
  keep = 30,
  intervalSeconds = 21_600,
  logPath = path.join(os.homedir(), '.thoughtknot', 'backup.log'),
} = {}) {
  const secs = Math.max(300, Math.round(Number(intervalSeconds) || 21_600));
  const keepCount = Math.max(1, Math.round(Number(keep) || 30));
  const args = [nodePath, scriptPath, '--once', '--keep', String(keepCount), '--vault', vaultRoot];
  if (backupRoot) args.push('--backup-root', backupRoot);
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

/** Prunes oldest snapshots for a single privacy tier beyond `keep`, returning deleted snapshot names. */
export function pruneTierSnapshots(backupRoot, tier, keep) {
  const maxKeep = Math.max(1, Math.floor(Number(keep) || 30));
  const listed = listVaultBackups(backupRoot, { tier });
  const toDrop = listed.snapshots.slice(maxKeep);
  const pruned = [];
  for (const snap of toDrop) {
    const full = path.join(path.resolve(backupRoot), snap.name);
    fs.rmSync(full, { recursive: true, force: true });
    pruned.push(snap.name);
  }
  return pruned;
}

/** Runs one dual-tier encrypted backup pass across research.sqlite and private.sqlite with retention pruning. */
export function runDualTierBackup({
  vaultRoot,
  backupRoot = null,
  keep = 30,
  keyProvider = null,
  env = process.env,
  now = new Date(),
} = {}) {
  const absVault = path.resolve(vaultRoot);
  const absBackupRoot = path.resolve(backupRoot || path.join(absVault, 'backups'));
  const stamp = timestampSlug(now);
  fs.mkdirSync(absBackupRoot, { recursive: true, mode: 0o700 });

  const results = { research: null, private: null };
  const pruned = { research: [], private: [] };

  // Tier 2: research.sqlite (opened via keyProvider and checkpointed cleanly).
  const researchPath = path.join(absVault, 'research.sqlite');
  if (fs.existsSync(researchPath)) {
    const kp = keyProvider || createResearchKeyProvider({ env });
    const db = openResearchDb({ dbPath: researchPath, keyProvider: kp });
    try {
      const snapName = `research-${stamp}`;
      const { manifest } = createVaultBackup({
        vaultRoot: absVault,
        backupDir: path.join(absBackupRoot, snapName),
        tier: 'tier2_research',
        studioDb: db,
        now,
      });
      results.research = {
        snapshot: snapName,
        dbSha256: manifest.db_sha256,
        dbByteSize: manifest.db_byte_size,
        blobCount: Object.keys(manifest.blob_files || {}).length,
      };
      pruned.research = pruneTierSnapshots(absBackupRoot, 'tier2_research', keep);
    } finally {
      db.close();
    }
  } else {
    results.research = { skipped: true, reason: 'research.sqlite not found' };
  }

  // Tier 1: private.sqlite (locked ciphertext backup — zero passphrase required).
  const privatePath = path.join(absVault, 'private.sqlite');
  const privateWal = `${privatePath}-wal`;
  if (!fs.existsSync(privatePath)) {
    results.private = { skipped: true, reason: 'private.sqlite not found' };
  } else if (fs.existsSync(privateWal) && fs.statSync(privateWal).size > 0) {
    results.private = { skipped: true, reason: 'private.sqlite has active WAL (unlocked); lock cleanly before backup' };
  } else {
    const snapName = `private-${stamp}`;
    const { manifest } = createVaultBackup({
      vaultRoot: absVault,
      backupDir: path.join(absBackupRoot, snapName),
      tier: 'tier1_private',
      studioDb: null,
      now,
    });
    results.private = {
      snapshot: snapName,
      dbSha256: manifest.db_sha256,
      dbByteSize: manifest.db_byte_size,
      blobCount: Object.keys(manifest.blob_files || {}).length,
      lockedCiphertextBackup: true,
    };
    pruned.private = pruneTierSnapshots(absBackupRoot, 'tier1_private', keep);
  }

  return { ok: true, vaultRoot: absVault, backupRoot: absBackupRoot, keep, stamp, results, pruned };
}

function parseCliArgs(argv) {
  const opts = {
    vault: '',
    backupRoot: '',
    keep: 30,
    once: false,
    launchdPlist: false,
    intervalSeconds: 21_600,
    json: false,
    quiet: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--vault') opts.vault = argv[++i] || '';
    else if (a === '--backup-root') opts.backupRoot = argv[++i] || '';
    else if (a === '--keep') opts.keep = Number(argv[++i]);
    else if (a === '--once') opts.once = true;
    else if (a === '--launchd-plist') opts.launchdPlist = true;
    else if (a === '--interval-seconds') opts.intervalSeconds = Number(argv[++i]);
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
      'Usage: node src/backup-cli.mjs [--once] [--keep 30] [--launchd-plist] [--interval-seconds 21600] [--vault <dir>] [--backup-root <dir>] [--json] [--quiet]',
    );
    return 0;
  }
  if (opts.launchdPlist) {
    console.log(
      buildBackupLaunchdPlist({
        vaultRoot: opts.vault,
        backupRoot: opts.backupRoot,
        keep: opts.keep,
        intervalSeconds: opts.intervalSeconds,
      }),
    );
    return 0;
  }
  const out = runDualTierBackup({
    vaultRoot: opts.vault,
    backupRoot: opts.backupRoot || null,
    keep: opts.keep,
    env,
  });
  const t2 = out.results.research?.skipped ? `skipped (${out.results.research.reason})` : out.results.research.snapshot;
  const t1 = out.results.private?.skipped ? `skipped (${out.results.private.reason})` : out.results.private.snapshot;
  const privateWalSkipped = Boolean(
    out.results.private?.skipped && String(out.results.private.reason || '').includes('active WAL'),
  );
  const hasWarn = Boolean(out.results.research?.skipped || privateWalSkipped);
  const next = out.results.research?.skipped
    ? 'Verify research.sqlite path before installing the LaunchAgent plist.'
    : privateWalSkipped
      ? 'Lock the private vault cleanly and re-run backup to include private.sqlite.'
      : 'Use --launchd-plist to inspect or install automated 6-hour backups.';
  printReport({
    status: hasWarn ? 'WARN' : 'OK',
    exitCode: 0,
    summary: `Backup done (keep=${opts.keep}): research=${t2}, private=${t1}, pruned=${out.pruned.research.length + out.pruned.private.length}.`,
    next,
    data: out,
    json: opts.json,
    quiet: opts.quiet,
  });
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const code = runBackupCli();
    if (code) process.exitCode = code;
  } catch (err) {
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
