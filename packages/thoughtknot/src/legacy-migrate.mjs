#!/usr/bin/env node
// Deterministic legacy JSON & :8788 LIVE_MISSION_STORES migration, verification, and rollback (#3115 Slice 3).
// Routes records through the Canonical Interchange Bundle, verifies counts, FTS5, and PRAGMAs, then archives JSON folders.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrivateBlobStore, ResearchBlobStore } from './blob-store.mjs';
import { AppSettingsStore } from './app-settings.mjs';
import { zeroWipeDir } from './db-rehearsal.mjs';
import { importCanonicalBundle } from './exit-hatch.mjs';
import { createResearchKeyProvider, deriveSubkeys } from './key-ring.mjs';
import { buildCanonicalBundleFromLegacy } from './legacy-migrate-map.mjs';
import { LIVE_MISSION_STORES } from './mcp-tools-schema.mjs';
import { loadUserConfig, readKeychainSecret, resolveConfigDir, resolveDefaultVaultRoot } from './mcp-html.mjs';
import { assertCliSetupReady } from './setup-repair.mjs';
import { ALL_COLLECTIONS, Refusal } from './schema.mjs';
import { resolveConfiguredSqlCipherAdapter } from './sqlcipher-adapter.mjs';
import { openPrivateDb, openResearchDb, zeroizeSidecars } from './sqlite-engine.mjs';

const ROLLBACK_DIR_NAME = '.legacy-rollback';
const COUNT_TABLES = Object.freeze(['nodes', 'edges', 'placements', 'spans', 'blobs', 'node_blobs', 'node_goals']);
const timestampSlug = (date = new Date()) => date.toISOString().replace(/[:.]/g, '-');
const fmtCounts = (c) =>
  COUNT_TABLES.filter((t) => c[t] !== undefined)
    .map((t) => `${t}=${c[t]}`)
    .join(', ');

/** Verifies PRAGMA integrity_check, foreign_key_check, FTS5 integrity + search parity, and exact counts. */
export function verifyMigratedDb(studioDb, { expectedCounts = null, sampleTokens = [] } = {}) {
  const integrity = studioDb.db.pragma('integrity_check');
  if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok')
    throw new Refusal('corrupt', 'PRAGMA integrity_check failed on migrated database.');
  const fkViolations = studioDb.db.pragma('foreign_key_check');
  if (fkViolations.length > 0)
    throw new Refusal('corrupt', `PRAGMA foreign_key_check found ${fkViolations.length} violations.`);
  studioDb.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");
  const actualCounts = {};
  for (const table of COUNT_TABLES) {
    actualCounts[table] = studioDb.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
    if (expectedCounts && expectedCounts[table] !== undefined && actualCounts[table] !== expectedCounts[table])
      throw new Refusal(
        'corrupt',
        `Count mismatch on ${table}: expected ${expectedCounts[table]}, got ${actualCounts[table]}.`,
      );
  }
  let ftsVerified = 0;
  const ftsStmt = studioDb.db.prepare(
    'SELECT n.id FROM nodes_fts f JOIN nodes n ON n.rowid=f.rowid WHERE nodes_fts MATCH ? AND n.id=? AND n.deleted_at IS NULL',
  );
  for (const { nodeId, token } of sampleTokens) {
    const safeToken = String(token || '').replace(/[^A-Za-z0-9]/g, '');
    if (safeToken && !ftsStmt.get(`"${safeToken}"`, nodeId))
      throw new Refusal('corrupt', `FTS5 search parity check missed migrated node ${nodeId}.`);
    if (safeToken) ftsVerified += 1;
  }
  return { integrityOk: true, fkViolations: 0, ftsOk: true, ftsVerified, counts: actualCounts };
}

async function fetchMissionStoresFromAdapter(sqlcipherAdapter) {
  if (!sqlcipherAdapter) return null;
  const out = {};
  for (const storeName of LIVE_MISSION_STORES) {
    const rows = await sqlcipherAdapter.list({ zone: 'research', store: storeName });
    if (Array.isArray(rows) && rows.length > 0) out[storeName] = rows;
  }
  return out;
}

function archiveLegacyZoneCollections(zoneDir, archiveZoneDir) {
  if (!fs.existsSync(zoneDir)) return [];
  const moved = [];
  fs.mkdirSync(archiveZoneDir, { recursive: true, mode: 0o700 });
  for (const col of ALL_COLLECTIONS) {
    const src = path.join(zoneDir, col);
    if (!fs.existsSync(src)) continue;
    fs.renameSync(src, path.join(archiveZoneDir, col));
    moved.push(col);
  }
  return moved;
}

function migrateSingleTier({
  vaultRoot,
  privacyTier,
  dryRun,
  keyProvider,
  keyRing,
  missionStores,
  archiveDir,
  fallbackTs,
}) {
  const isPrivate = privacyTier === 'tier1_private';
  const zoneName = isPrivate ? 'private' : 'research';
  const zoneDir = path.join(vaultRoot, zoneName);
  const targetDbPath = path.join(vaultRoot, isPrivate ? 'private.sqlite' : 'research.sqlite');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `tk-migrate-${zoneName}-`));
  fs.chmodSync(tmpDir, 0o700);
  const bundleDir = path.join(tmpDir, 'bundle');
  const stagingDbPath = dryRun ? path.join(tmpDir, `${zoneName}.sqlite`) : `${targetDbPath}.staging-${process.pid}`;
  const blobsRoot = dryRun ? path.join(tmpDir, 'blobs') : path.join(vaultRoot, 'blobs');

  let stagingHandle = null;
  let subkeys = null;
  try {
    let masterKey = null;
    if (isPrivate) {
      masterKey = keyRing.requireKey();
      subkeys = deriveSubkeys(masterKey, 'tier1_private');
    }
    const { manifest, rowCounts, sampleTokens } = buildCanonicalBundleFromLegacy({
      zoneDir,
      bundleDir,
      privacyTier,
      masterKey,
      blobIdKey: subkeys?.blobIdKey || null,
      missionStores: isPrivate ? null : missionStores,
      fallbackTs,
    });

    stagingHandle = isPrivate
      ? openPrivateDb({ dbPath: stagingDbPath, keyRing, ownerRole: 'server' })
      : openResearchDb({ dbPath: stagingDbPath, keyProvider });

    const blobStore = isPrivate
      ? new PrivateBlobStore(blobsRoot, { blobKey: subkeys.blobKey, blobIdKey: subkeys.blobIdKey })
      : new ResearchBlobStore(blobsRoot);

    importCanonicalBundle(bundleDir, stagingHandle, { blobStore });
    const verification = verifyMigratedDb(stagingHandle, { expectedCounts: rowCounts, sampleTokens });
    stagingHandle.close();
    stagingHandle = null;

    let archivedCollections = [];
    if (!dryRun) {
      archivedCollections = archiveLegacyZoneCollections(zoneDir, path.join(archiveDir, zoneName));
      zeroizeSidecars(targetDbPath);
      fs.renameSync(stagingDbPath, targetDbPath);
      zeroizeSidecars(stagingDbPath);
    }

    return {
      tier: privacyTier,
      zone: zoneName,
      dryRun,
      bundleSha256: manifest.bundle_sha256,
      counts: verification.counts,
      ftsVerified: verification.ftsVerified,
      archivedCollections,
      dbPath: dryRun ? null : targetDbPath,
    };
  } finally {
    try {
      stagingHandle?.close();
    } catch {
      // Ignore close error during cleanup.
    }
    if (!dryRun && fs.existsSync(stagingDbPath)) {
      fs.rmSync(stagingDbPath, { force: true });
      zeroizeSidecars(stagingDbPath);
    }
    subkeys?.zeroize();
    if (isPrivate) zeroWipeDir(tmpDir);
    else fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Deterministically migrates legacy JSON folders and optional :8788 LIVE_MISSION_STORES into
 * research.sqlite (and private.sqlite when keyRing is unlocked), verifying before cutover.
 */
export async function migrateLegacyVault({
  vaultRoot,
  keyProvider = null,
  keyRing = null,
  includePrivate = false,
  missionStores = null,
  sqlcipherAdapter = null,
  dryRun = false,
  now = new Date(),
  fallbackTs = '2026-01-01T00:00:00.000Z',
} = {}) {
  const absRoot = path.resolve(vaultRoot);
  if (!fs.existsSync(absRoot)) throw new Refusal('not_found', `Vault root does not exist: ${absRoot}`);
  const resolvedMissionStores = missionStores || (await fetchMissionStoresFromAdapter(sqlcipherAdapter));
  const stamp = timestampSlug(now);
  const archiveDir = path.join(absRoot, ROLLBACK_DIR_NAME, stamp);

  const tiers = [];
  if (keyProvider) {
    tiers.push(
      migrateSingleTier({
        vaultRoot: absRoot,
        privacyTier: 'tier2_research',
        dryRun,
        keyProvider,
        keyRing: null,
        missionStores: resolvedMissionStores,
        archiveDir,
        fallbackTs,
      }),
    );
  }
  if (includePrivate) {
    if (!keyRing || !keyRing.isUnlocked()) {
      throw new Refusal('locked', 'Unlock PrivateKeyRing before migrating Tier 1 private/ vault.');
    }
    tiers.push(
      migrateSingleTier({
        vaultRoot: absRoot,
        privacyTier: 'tier1_private',
        dryRun,
        keyProvider: null,
        keyRing,
        missionStores: null,
        archiveDir,
        fallbackTs,
      }),
    );
  }
  let rollbackArchive = null;
  if (!dryRun && tiers.length > 0) {
    fs.mkdirSync(archiveDir, { recursive: true, mode: 0o700 });
    const tierList = tiers.map((t) => ({
      tier: t.tier,
      zone: t.zone,
      bundle_sha256: t.bundleSha256,
      counts: t.counts,
      archived_collections: t.archivedCollections,
    }));
    const manifest = { format_version: 1, created_at: now.toISOString(), stamp, tiers: tierList };
    fs.writeFileSync(path.join(archiveDir, 'rollback-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, {
      mode: 0o600,
    });
    rollbackArchive = archiveDir;
  }
  return { dryRun, stamp, rollbackArchive, tiers };
}

/** Restores archived legacy JSON folders from a rollback archive without deleting SQLite files. */
export function rollbackLegacyMigration({ vaultRoot, archiveStamp = null } = {}) {
  const absRoot = path.resolve(vaultRoot);
  const rollbackRoot = path.join(absRoot, ROLLBACK_DIR_NAME);
  if (!fs.existsSync(rollbackRoot)) throw new Refusal('not_found', 'No legacy rollback archive found.');
  const stamps = fs
    .readdirSync(rollbackRoot)
    .filter((d) => fs.existsSync(path.join(rollbackRoot, d, 'rollback-manifest.json')))
    .sort();
  if (stamps.length === 0) throw new Refusal('not_found', 'No valid rollback-manifest.json found.');
  const chosen = archiveStamp || stamps[stamps.length - 1];
  const archiveDir = path.join(rollbackRoot, chosen);
  const manifestPath = path.join(archiveDir, 'rollback-manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Refusal('not_found', `Rollback archive not found: ${chosen}`);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const stashedDbDir = path.join(archiveDir, 'rolled-back-db');
  fs.mkdirSync(stashedDbDir, { recursive: true, mode: 0o700 });

  const restoredZones = [];
  for (const t of manifest.tiers || []) {
    const dbName = t.zone === 'private' ? 'private.sqlite' : 'research.sqlite';
    const dbPath = path.join(absRoot, dbName);
    if (fs.existsSync(dbPath)) {
      zeroizeSidecars(dbPath);
      fs.renameSync(dbPath, path.join(stashedDbDir, dbName));
    }
    const srcZone = path.join(archiveDir, t.zone);
    const dstZone = path.join(absRoot, t.zone);
    fs.mkdirSync(dstZone, { recursive: true, mode: t.zone === 'private' ? 0o700 : 0o755 });
    let restoredCount = 0;
    for (const col of t.archived_collections || []) {
      const from = path.join(srcZone, col);
      const to = path.join(dstZone, col);
      if (fs.existsSync(from) && !fs.existsSync(to)) {
        fs.renameSync(from, to);
        restoredCount += 1;
      }
    }
    restoredZones.push({ zone: t.zone, restoredCollections: restoredCount });
  }
  return { rolledBack: true, stamp: chosen, restoredZones };
}

function parseCliArgs(argv) {
  const opts = { vault: '', mode: 'migrate', archiveStamp: null, fromSqlCipher: false, json: false, quiet: false };
  const modes = { '--dry-run': 'dry-run', '--verify': 'verify', '--rollback': 'rollback' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--vault') opts.vault = argv[++i] || '';
    else if (modes[a]) opts.mode = modes[a];
    else if (a === '--from-sqlcipher') opts.fromSqlCipher = true;
    else if (a === '--archive') opts.archiveStamp = argv[++i] || null;
    else if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else throw new Refusal('schema', `Unknown option: ${a}`);
  }
  return { ...opts, vault: opts.vault || resolveDefaultVaultRoot(os.homedir()) };
}

function resolveFromSqlCipher(configDir, env) {
  const appSettings = new AppSettingsStore({ configDir });
  const userCfg = loadUserConfig(undefined, os.homedir());
  const adapter = resolveConfiguredSqlCipherAdapter({ userCfg, appSettings, readKeychainSecret, env });
  if (!adapter) throw new Refusal('auth', '--from-sqlcipher requested, but no SQLCipher URL/token could be loaded.');
  return adapter;
}

function printReport({ status, exitCode, summary, next, data, json, quiet }) {
  if (json) return void console.log(JSON.stringify({ status, exitCode, summary, ...(data || {}) }));
  if (!quiet)
    console.log(
      `\n=== SCRIPT REPORT ===\nStatus: ${status} (exit ${exitCode})\nSummary: ${summary}\nConsider next (for Sara): ${next}`,
    );
}

export async function runLegacyMigrateCli(argv = process.argv.slice(2), env = process.env) {
  const opts = parseCliArgs(argv);
  const configDir = resolveConfigDir(os.homedir(), env);
  assertCliSetupReady({ vaultRoot: opts.vault, configDir, env });
  const rpt = (summary, next, data) =>
    printReport({ status: 'OK', exitCode: 0, summary, next, data, json: opts.json, quiet: opts.quiet });
  if (opts.mode === 'rollback') {
    const res = rollbackLegacyMigration({ vaultRoot: opts.vault, archiveStamp: opts.archiveStamp });
    const cols = res.restoredZones.reduce((s, z) => s + z.restoredCollections, 0);
    return (
      rpt(
        `Rolled back archive ${res.stamp}: restored ${cols} collection folder(s) across ${res.restoredZones.length} zone(s).`,
        'Verify legacy JSON vault state before re-attempting migration.',
        res,
      ),
      0
    );
  }
  const keyProvider = createResearchKeyProvider({ env });
  if (opts.mode === 'verify') {
    const dbPath = path.join(path.resolve(opts.vault), 'research.sqlite');
    if (!fs.existsSync(dbPath)) throw new Refusal('not_found', `Migrated database not found: ${dbPath}`);
    const handle = openResearchDb({ dbPath, keyProvider });
    try {
      const c = verifyMigratedDb(handle);
      return (
        rpt(
          `Verified research.sqlite: ${fmtCounts(c.counts)}, integrity/FK/FTS5 OK.`,
          'Safe to keep SQLite3MC storage active.',
          c,
        ),
        0
      );
    } finally {
      handle.close();
    }
  }
  const sqlcipherAdapter = opts.fromSqlCipher ? resolveFromSqlCipher(configDir, env) : null;
  const res = await migrateLegacyVault({
    vaultRoot: opts.vault,
    keyProvider,
    sqlcipherAdapter,
    dryRun: opts.mode === 'dry-run',
  });
  const c = res.tiers[0].counts;
  const label = opts.mode === 'dry-run' ? 'Dry-run' : 'Cutover';
  const next =
    opts.mode === 'dry-run'
      ? 'Re-run without --dry-run to cut over with rollback archive.'
      : 'Run --verify or db:rehearsal to confirm cutover health.';
  return (rpt(`${label} passed: ${fmtCounts(c)}, fts_verified=${res.tiers[0].ftsVerified}.`, next, res), 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runLegacyMigrateCli().then(
    (code) => (process.exitCode = code),
    (err) => {
      printReport({
        status: 'FAIL',
        exitCode: 1,
        summary: `Legacy migration failed: ${err?.code || 'error'} (${err?.message || 'unknown failure'}).`,
        next: 'Fix the reported legacy vault issue or run --rollback if needed.',
        json: process.argv.includes('--json'),
        quiet: process.argv.includes('--quiet'),
      });
      process.exitCode = 1;
    },
  );
}
