#!/usr/bin/env node
// Local-only DB migration & exit-hatch rehearsal script (#3115 Slice 2).
// Runs strictly on disposable 0700 copies, verifies SQLite integrity + FKs + FTS5 +
// Canonical Bundle round-trip parity, and prints only aggregate pass/fail counts.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppSettingsStore } from './app-settings.mjs';
import { newKey } from './bundle-lines.mjs';
import { CANONICAL_TABLES, exportCanonicalBundle, importCanonicalBundle } from './exit-hatch.mjs';
import { createResearchKeyProvider } from './key-ring.mjs';
import { Refusal } from './schema.mjs';
import { openPrivateDb, openResearchDb } from './sqlite-engine.mjs';

/** Overwrites every regular file under dirPath with zeroes before recursively removing it. */
export function zeroWipeDir(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  const walk = (p) => {
    const stat = fs.lstatSync(p);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(p)) walk(path.join(p, entry));
    } else if (stat.isFile() && stat.size > 0) {
      const fd = fs.openSync(p, 'r+');
      try {
        const zeros = Buffer.alloc(Math.min(stat.size, 65536), 0);
        let pos = 0;
        while (pos < stat.size) {
          const len = Math.min(zeros.length, stat.size - pos);
          fs.writeSync(fd, zeros, 0, len, pos);
          pos += len;
        }
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
  };
  try {
    walk(dirPath);
  } finally {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }
}

function copyDbWithSidecars(srcDbPath, destDbPath, mode) {
  fs.copyFileSync(srcDbPath, destDbPath);
  fs.chmodSync(destDbPath, mode);
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${srcDbPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.copyFileSync(sidecar, `${destDbPath}${suffix}`);
      fs.chmodSync(`${destDbPath}${suffix}`, mode);
    }
  }
}

/**
 * Rehearses migrations, SQLite integrity/FK/FTS5 checks, and Canonical Bundle round-trip parity
 * on a disposable 0700 copy of a database. Never modifies the source DB.
 */
export function rehearseDbFile({
  dbPath,
  privacyTier = 'tier2_research',
  keyProvider = null,
  keyRing = null,
  zeroWipe = privacyTier === 'tier1_private',
} = {}) {
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { status: 'skipped', reason: 'no_db', privacyTier };
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-rehearsal-'));
  fs.chmodSync(tmpDir, 0o700);
  const copyPath = path.join(tmpDir, path.basename(dbPath));
  const reimportPath = path.join(tmpDir, `reimport-${path.basename(dbPath)}`);
  const bundleA = path.join(tmpDir, 'bundle-a');
  const bundleB = path.join(tmpDir, 'bundle-b');
  let copyHandle = null;
  let reimportHandle = null;

  try {
    copyDbWithSidecars(dbPath, copyPath, privacyTier === 'tier1_private' ? 0o600 : 0o644);
    const open = (targetPath) =>
      privacyTier === 'tier1_private'
        ? openPrivateDb({ dbPath: targetPath, keyRing, ownerRole: 'server' })
        : openResearchDb({ dbPath: targetPath, keyProvider });

    copyHandle = open(copyPath);

    // 1. PRAGMA integrity_check
    const integrity = copyHandle.db.pragma('integrity_check');
    const integrityOk = integrity.length === 1 && integrity[0].integrity_check === 'ok';
    if (!integrityOk) throw new Refusal('corrupt', 'PRAGMA integrity_check failed during DB rehearsal.');

    // 2. PRAGMA foreign_key_check
    const fkViolations = copyHandle.db.pragma('foreign_key_check');
    if (fkViolations.length > 0) {
      throw new Refusal('corrupt', `PRAGMA foreign_key_check found ${fkViolations.length} violations.`);
    }

    // 3. FTS5 nodes_fts integrity check
    copyHandle.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");

    // 4. Canonical Bundle round-trip parity: copy -> bundleA -> reimportDB -> bundleB
    //    The files are locked with a key that is only in memory, so notes are never readable on the disk.
    const key = newKey();
    const manifestA = exportCanonicalBundle(copyHandle, bundleA, { key });
    reimportHandle = open(reimportPath);
    importCanonicalBundle(bundleA, reimportHandle, { key });
    const manifestB = exportCanonicalBundle(reimportHandle, bundleB, { key });

    if (manifestA.bundle_sha256 !== manifestB.bundle_sha256) {
      throw new Refusal('corrupt', 'Canonical Interchange Bundle round-trip hash parity mismatch.');
    }

    const totalRows = CANONICAL_TABLES.reduce((sum, t) => sum + (manifestA.row_counts[t.name] || 0), 0);
    return {
      status: 'ok',
      privacyTier,
      schemaVersion: manifestA.schema_version,
      integrityOk: true,
      fkViolations: 0,
      ftsOk: true,
      bundleParityOk: true,
      tableCount: CANONICAL_TABLES.length,
      totalRows,
    };
  } finally {
    try {
      copyHandle?.close();
    } catch {
      // Ignore close error during cleanup.
    }
    try {
      reimportHandle?.close();
    } catch {
      // Ignore close error during cleanup.
    }
    if (zeroWipe) zeroWipeDir(tmpDir);
    else fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function discoverVaultRoot(env = process.env) {
  if (env.THOUGHTKNOT_VAULT_ROOT) return path.resolve(env.THOUGHTKNOT_VAULT_ROOT);
  try {
    const store = new AppSettingsStore();
    const cfg = store.getSettings();
    if (cfg.vaultRoot) return path.resolve(cfg.vaultRoot);
  } catch {
    // Missing or unreadable config means no local vault configured.
  }
  return null;
}

function printReport({ status, exitCode, summary, next, json, quiet }) {
  if (json) {
    console.log(JSON.stringify({ status, summary, exitCode }));
    return;
  }
  if (quiet) return;
  console.log('\n=== SCRIPT REPORT ===');
  console.log(`Status: ${status} (exit ${exitCode})`);
  console.log(`Summary: ${summary}`);
  console.log(`Consider next (for Sara): ${next}`);
}

function parseRehearsalArgs(argv) {
  const opts = { json: false, quiet: false, includeTier1: false, vault: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--tier1') opts.includeTier1 = true;
    else if (a === '--vault') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) throw new Refusal('schema', '--vault requires a directory path.');
      opts.vault = argv[++i];
    } else if (a.startsWith('--vault=')) {
      opts.vault = a.slice('--vault='.length);
      if (!opts.vault) throw new Refusal('schema', '--vault= requires a directory path.');
    } else {
      throw new Refusal('schema', `Unknown option: ${a}`);
    }
  }
  return opts;
}

export function runCli(argv = process.argv.slice(2), env = process.env) {
  const { json, quiet, includeTier1, vault } = parseRehearsalArgs(argv);

  if (env.CI === 'true' || env.CI === '1') {
    printReport({
      status: 'OK',
      exitCode: 0,
      summary: 'Skipped local DB rehearsal in CI environment.',
      next: 'No local action required in CI; unit tests verify migrations and bundle parity.',
      json,
      quiet,
    });
    return 0;
  }

  if (includeTier1) {
    printReport({
      status: 'WARN',
      exitCode: 1,
      summary: 'Tier 1 private.sqlite rehearsal requires an explicit interactive unlock and never caches passphrases.',
      next: 'Unlock the private vault locally via the ThoughtKnot host and invoke rehearseDbFile with an unlocked PrivateKeyRing.',
      json,
      quiet,
    });
    return 1;
  }

  const vaultRoot = vault ? path.resolve(vault) : discoverVaultRoot(env);
  const researchDbPath = vaultRoot ? path.join(vaultRoot, 'research.sqlite') : null;
  if (!researchDbPath || !fs.existsSync(researchDbPath)) {
    printReport({
      status: 'OK',
      exitCode: 0,
      summary: 'Skipped local DB rehearsal (no local Tier 2 research.sqlite found).',
      next: 'Rehearsal will run automatically once a local Tier 2 SQLite vault is initialized.',
      json,
      quiet,
    });
    return 0;
  }

  const keyProvider = createResearchKeyProvider({ env });
  const result = rehearseDbFile({ dbPath: researchDbPath, privacyTier: 'tier2_research', keyProvider });
  const summary = `Tier 2 rehearsal passed: schema v${result.schemaVersion}, ${result.tableCount} tables, ${result.totalRows} rows, integrity/FK/FTS5/bundle parity OK.`;
  printReport({
    status: 'OK',
    exitCode: 0,
    summary,
    next: 'Safe to push migration and storage engine changes.',
    json,
    quiet,
  });
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = runCli();
  } catch (err) {
    const json = process.argv.includes('--json');
    const quiet = process.argv.includes('--quiet');
    printReport({
      status: 'FAIL',
      exitCode: 1,
      summary: `Local DB rehearsal failed: ${err?.code || 'error'} (${err?.message || 'unknown failure'}).`,
      next: 'Inspect the failing migration or integrity constraint before pushing.',
      json,
      quiet,
    });
    process.exitCode = 1;
  }
}
