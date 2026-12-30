// Shared helpers for legacy JSON & :8788 LIVE_MISSION_STORES migration and bundle mapping.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppSettingsStore } from './app-settings.mjs';
import { sha256Hex } from './blob-store.mjs';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { BUNDLE_FORMAT_VERSION, CANONICAL_TABLES } from './exit-hatch.mjs';
import { loadUserConfig, readKeychainSecret, resolveDefaultVaultRoot } from './mcp-html.mjs';
import { Refusal } from './schema.mjs';
import { resolveConfiguredSqlCipherAdapter } from './sqlcipher-adapter.mjs';

export const COUNT_TABLES = Object.freeze([
  'nodes',
  'edges',
  'placements',
  'spans',
  'blobs',
  'node_blobs',
  'node_goals',
  'node_tags',
  'revisions',
]);

export const timestampSlug = (date = new Date()) => date.toISOString().replace(/[:.]/g, '-');

export const fmtCounts = (counts) =>
  COUNT_TABLES.filter((t) => counts[t] !== undefined)
    .map((t) => `${t}=${counts[t]}`)
    .join(', ');

/** Resolves legacy record ids keyed by `${collection}:${id}` without cross-collection collisions. */
export function makeLegacyIdResolver(idByLegacy, nodeIds, containerCols) {
  return (raw, preferredCol = null, preferContainer = false) => {
    if (typeof raw !== 'string' || !raw) return null;
    if (preferredCol && idByLegacy.has(`${preferredCol}:${raw}`)) return idByLegacy.get(`${preferredCol}:${raw}`);
    const matches = [];
    for (const [key, nodeId] of idByLegacy.entries()) {
      const sep = key.indexOf(':');
      if (sep !== -1 && key.slice(sep + 1) === raw) matches.push([key.slice(0, sep), nodeId]);
    }
    if (matches.length === 1) return matches[0][1];
    if (matches.length > 1) {
      const pick = matches.find(([col]) => containerCols.has(col) === preferContainer);
      return (pick || matches[0])[1];
    }
    return nodeIds.has(raw) ? raw : null;
  };
}

export function writeCanonicalBundleFiles({
  absOut,
  isPrivate,
  privacyTier,
  stableVaultId,
  schemaVersion,
  tables,
  blobBytesMap,
}) {
  const dirMode = isPrivate ? 0o700 : 0o755;
  const fileMode = isPrivate ? 0o600 : 0o644;
  for (const sub of ['tables', 'datasets', 'blobs']) {
    fs.mkdirSync(path.join(absOut, sub), { recursive: true, mode: dirMode });
  }
  const tableHashes = {};
  const rowCounts = {};
  for (const { name } of CANONICAL_TABLES) {
    const rows = tables.get(name) || [];
    const buf = Buffer.from(rows.map((r) => `${canonicalJson(r)}\n`).join(''), 'utf8');
    fs.writeFileSync(path.join(absOut, 'tables', `${name}.jsonl`), buf, { mode: fileMode });
    tableHashes[name] = sha256Hex(buf);
    rowCounts[name] = rows.length;
  }
  const blobHashes = {};
  for (const sha of [...blobBytesMap.keys()].sort()) {
    fs.writeFileSync(path.join(absOut, 'blobs', `${sha}.bin`), blobBytesMap.get(sha), { mode: fileMode });
    blobHashes[sha] = sha;
  }
  const manifestBody = {
    format_version: BUNDLE_FORMAT_VERSION,
    privacy_tier: privacyTier,
    vault_id: stableVaultId,
    schema_version: schemaVersion,
    table_hashes: tableHashes,
    dataset_hashes: {},
    blob_hashes: blobHashes,
    row_counts: rowCounts,
  };
  const manifest = { ...manifestBody, bundle_sha256: sha256Canonical(manifestBody) };
  fs.writeFileSync(path.join(absOut, 'manifest.json'), `${canonicalJson(manifest)}\n`, { mode: fileMode });
  return { manifest, rowCounts };
}

export function parseLegacyMigrateArgs(argv) {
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

export function resolveFromSqlCipher(configDir, env) {
  const appSettings = new AppSettingsStore({ configDir });
  const userCfg = loadUserConfig(undefined, os.homedir());
  const adapter = resolveConfiguredSqlCipherAdapter({ userCfg, appSettings, readKeychainSecret, env });
  if (!adapter) throw new Refusal('auth', '--from-sqlcipher requested, but no SQLCipher URL/token could be loaded.');
  return adapter;
}

export function printLegacyMigrateReport({ status, exitCode, summary, next, data, json, quiet }) {
  if (json) return void console.log(JSON.stringify({ status, exitCode, summary, ...(data || {}) }));
  if (!quiet) {
    console.log(
      `\n=== SCRIPT REPORT ===\nStatus: ${status} (exit ${exitCode})\nSummary: ${summary}\nConsider next (for Sara): ${next}`,
    );
  }
}
