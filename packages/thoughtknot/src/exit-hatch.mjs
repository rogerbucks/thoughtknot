// Zero-Lock-In Canonical Interchange Bundle (#3115 Slice 2).
// Exports and imports a deterministic bundle (manifest.json + RFC 8785 sorted .jsonl tables +
// datasets/*.jsonl + blobs/) verified through dbA -> bundle -> dbB exact hash parity.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { endEmptying } from './core-repo-bin-empty.mjs';
import { readLines, sumOfFile, writeLines } from './bundle-lines.mjs';
import { linesOfData, loadData } from './core-data-bundle.mjs';
import { rebuildOldTables } from './core-data-store.mjs';
import { DATASET_TABLE_RE } from './core-repo-dataset-columns.mjs';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { Refusal } from './schema.mjs';
import { assertWholeSchemaKnown, getLatestSchemaVersion } from './sqlite-migrations.mjs';
import { isOfThisCopy } from './kept-drafts.mjs';
import { writingAs } from './who-writes.mjs';

export const BUNDLE_FORMAT_VERSION = 2;

/** FK-safe topological order for deterministic export and transactional import. */
export const CANONICAL_TABLES = Object.freeze([
  { name: 'vault_meta', orderBy: 'key ASC' },
  { name: 'blobs', orderBy: 'blob_id ASC' },
  { name: 'nodes', orderBy: 'id ASC' },
  { name: 'snapshots', orderBy: 'id ASC' },
  { name: 'placements', orderBy: 'id ASC' },
  { name: 'edges', orderBy: 'id ASC' },
  { name: 'node_blobs', orderBy: 'node_id ASC, blob_id ASC' },
  { name: 'node_goals', orderBy: 'node_id ASC, goal_id ASC' },
  { name: 'node_tags', orderBy: 'node_id ASC, tag ASC' },
  { name: 'datasets', orderBy: 'dataset_id ASC' },
  { name: 'data_changes', orderBy: 'dataset_id ASC, rev_id ASC, part ASC' },
  { name: 'data_pastes', orderBy: 'actor_kind ASC, actor_id ASC, paste_id ASC, part ASC' },
  { name: 'spans', orderBy: 'span_id ASC' },
  { name: 'ink_strokes', orderBy: 'stroke_id ASC' },
  { name: 'baselines', orderBy: 'id ASC' },
  { name: 'timeline_tracks', orderBy: 'id ASC' },
  { name: 'timeline_cues', orderBy: 'id ASC' },
  { name: 'view_overrides', orderBy: 'id ASC' },
  { name: 'fields', orderBy: 'id ASC' },
  { name: 'revisions', orderBy: 'rev_id ASC' },
]);

/** What came with format 10. */
const FORMAT_10 = ['data_changes', 'data_pastes'];

function sha256Buf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readBlobFromStore(blobStore, blobRow) {
  if (!blobStore) return null;
  if (typeof blobStore.get === 'function' && blobStore.root?.endsWith(`${path.sep}private`)) {
    return blobStore.get(blobRow.blob_id, { expectedSha256: blobRow.sha256 });
  }
  const bucketDir = path.join(blobStore.root, blobRow.sha256.slice(0, 2));
  if (!fs.existsSync(bucketDir)) {
    throw new Refusal('not_found', `Missing Tier 2 blob file for ${blobRow.sha256}`);
  }
  const match = fs.readdirSync(bucketDir).find((f) => f.startsWith(`${blobRow.sha256}.`));
  if (!match) throw new Refusal('not_found', `Missing Tier 2 blob file for ${blobRow.sha256}`);
  const ext = match.slice(blobRow.sha256.length + 1);
  return blobStore.get(blobRow.sha256, { ext });
}

function* linesOf(rows, goes) {
  for (const row of rows.iterate()) if (goes(row)) yield canonicalJson(row);
}

/**
 * Exports an encrypted SQLite3MC database to a deterministic Canonical Interchange Bundle directory. With a `key` its rows
 * can't be read without it, for a bundle that is only a check. It has the same sums, and holds no stored files.
 */
export function exportCanonicalBundle(studioDb, outDir, { blobStore = null, key = null } = {}) {
  if (key && blobStore) throw new Refusal('schema', 'A bundle with a key holds no stored files.');
  assertWholeSchemaKnown(studioDb.db);
  if (!studioDb.db.readonly) rebuildOldTables(studioDb.db);
  endEmptying(studioDb);
  // One moment for all files, also when another program saves something in between.
  return studioDb.db.transaction(() => writeBundle(studioDb, outDir, blobStore, key)).deferred();
}

function writeBundle(studioDb, outDir, blobStore, key) {
  const absOut = path.resolve(outDir);
  const tablesDir = path.join(absOut, 'tables');
  const datasetsDir = path.join(absOut, 'datasets');
  const blobsDir = path.join(absOut, 'blobs');
  const dirMode = studioDb.privacyTier === 'tier1_private' ? 0o700 : 0o755;
  const fileMode = studioDb.privacyTier === 'tier1_private' ? 0o600 : 0o644;

  fs.mkdirSync(tablesDir, { recursive: true, mode: dirMode });
  fs.mkdirSync(datasetsDir, { recursive: true, mode: dirMode });
  fs.mkdirSync(blobsDir, { recursive: true, mode: dirMode });

  const meta = studioDb.meta();
  const tableHashes = {};
  const rowCounts = {};

  const datasetHashes = {};
  for (const { name, orderBy } of CANONICAL_TABLES) {
    const rows = studioDb.db.prepare(`SELECT * FROM ${name} ORDER BY ${orderBy}`);
    // The count of changes is left out, so that a vault filled from this export gives the same export again.
    const goes = ({ key }) => name !== 'vault_meta' || !(key === 'change_seq' || isOfThisCopy(key));
    const { sha256, count } = writeLines(path.join(tablesDir, `${name}.jsonl`), linesOf(rows, goes), fileMode, key);
    tableHashes[name] = sha256;
    rowCounts[name] = count;
  }
  for (const { dataset_id: id } of studioDb.db.prepare('SELECT dataset_id FROM datasets ORDER BY table_name').all()) {
    const { table, lines } = linesOfData(studioDb.db, id);
    datasetHashes[table] = writeLines(path.join(datasetsDir, `${table}.jsonl`), lines, fileMode, key).sha256;
  }

  const blobHashes = {};
  if (blobStore) {
    const blobs = studioDb.db.prepare('SELECT * FROM blobs ORDER BY sha256 ASC, blob_id ASC').all();
    for (const b of blobs) {
      const data = readBlobFromStore(blobStore, b);
      const actualSha = sha256Buf(data);
      if (actualSha !== b.sha256) {
        throw new Refusal('corrupt', `Blob ${b.blob_id} failed SHA-256 verification during export.`);
      }
      fs.writeFileSync(path.join(blobsDir, `${b.sha256}.bin`), data, { mode: fileMode });
      blobHashes[b.sha256] = actualSha;
    }
  }

  const manifestBody = {
    format_version: BUNDLE_FORMAT_VERSION,
    privacy_tier: meta.privacy_tier || studioDb.privacyTier,
    vault_id: meta.vault_id || '',
    schema_version: Number(meta.schema_version || 1),
    table_hashes: tableHashes,
    dataset_hashes: datasetHashes,
    blob_hashes: blobHashes,
    row_counts: rowCounts,
  };
  const manifest = {
    ...manifestBody,
    bundle_sha256: sha256Canonical(manifestBody),
  };
  fs.writeFileSync(path.join(absOut, 'manifest.json'), `${canonicalJson(manifest)}\n`, { mode: fileMode });
  return manifest;
}

function upcastBundleManifest(manifest) {
  const ver = manifest.format_version;
  if (ver === BUNDLE_FORMAT_VERSION) {
    return { manifest, upcastedFrom: null, optionalMissingTables: new Set() };
  }
  if (ver === 1) {
    const optionalMissingTables = new Set();
    const rowCounts = { ...(manifest.row_counts || {}) };
    if (!manifest.table_hashes || manifest.table_hashes.node_tags === undefined) {
      optionalMissingTables.add('node_tags');
      if (rowCounts.node_tags === undefined) rowCounts.node_tags = 0;
    }
    return {
      manifest: { ...manifest, format_version: BUNDLE_FORMAT_VERSION, row_counts: rowCounts },
      upcastedFrom: 1,
      optionalMissingTables,
    };
  }
  throw new Refusal('schema', `Unsupported canonical bundle format_version: ${String(ver)}`);
}

/** Checks each file of a bundle against its sum, and says how to read them. Nothing is changed before all are right. */
function verifyBundleFiles(absIn, manifest, { blobStore, key, optionalMissingTables }) {
  const files = new Map();
  const add = (id, rel, sha256, missing) => {
    const file = path.join(absIn, rel);
    if (!fs.existsSync(file)) throw new Refusal('corrupt', missing);
    if (sumOfFile(file, key) !== sha256) throw new Refusal('corrupt', `Hash mismatch on ${rel}.`);
    files.set(id, { file, sha256, name: rel, key });
  };
  for (const { name } of CANONICAL_TABLES) {
    const rel = `tables/${name}.jsonl`;
    if (optionalMissingTables.has(name) && !fs.existsSync(path.join(absIn, rel))) continue;
    add(name, rel, manifest.table_hashes?.[name], `Missing table file: ${rel}`);
  }
  for (const [table, sha256] of Object.entries(manifest.dataset_hashes || {})) {
    if (!DATASET_TABLE_RE.test(table)) throw new Refusal('schema', `Unsafe dataset table in bundle: ${table}`);
    // Before format 10 these were files with commas.
    const lines = `datasets/${table}.jsonl`;
    const isOlder = Number(manifest.schema_version) < 10 && !fs.existsSync(path.join(absIn, lines));
    const rel = isOlder ? `datasets/${table}.csv` : lines;
    add(table, rel, sha256, `Missing dataset file: ${rel}`);
  }
  const rowsOf = function* rowsOf(name) {
    if (files.has(name)) for (const line of readLines(files.get(name).file, files.get(name))) yield JSON.parse(line);
  };

  if (blobStore) {
    const bySha = new Map([...rowsOf('blobs')].map((b) => [b.sha256, b]));
    for (const [sha, expectedSha] of Object.entries(manifest.blob_hashes || {})) {
      const blobFile = path.join(absIn, 'blobs', `${sha}.bin`);
      if (!fs.existsSync(blobFile)) throw new Refusal('corrupt', `Missing blob file: blobs/${sha}.bin`);
      const buf = fs.readFileSync(blobFile);
      if (sha256Buf(buf) !== expectedSha || expectedSha !== sha) {
        throw new Refusal('corrupt', `Hash mismatch on blobs/${sha}.bin.`);
      }
      const metaRow = bySha.get(sha);
      blobStore.put(buf, { mime: metaRow?.mime || 'application/octet-stream' });
    }
  }
  return { files, rowsOf };
}

/** A vault keeps its own format details, because its tables stay as they are whatever format the bundle came from. */
const describesFormat = (key) =>
  key === 'schema_version' || key === 'oldest_reader_version' || key.startsWith('migration_checksum_');
const staysHere = (key) => describesFormat(key) || isOfThisCopy(key);

function clearImportedMeta(db) {
  for (const { key } of db.prepare('SELECT key FROM vault_meta').all()) {
    if (key !== 'change_seq' && !staysHere(key)) db.prepare('DELETE FROM vault_meta WHERE key = ?').run(key);
  }
}

/** The columns to fill. Each must be one that the table has, because the names become part of the statement. */
function columnsToFill(db, name, row) {
  const known = db.prepare(`SELECT name FROM pragma_table_info('${name}')`).all();
  const odd = Object.keys(row).find((col) => !known.some((c) => c.name === col));
  if (odd !== undefined) throw new Refusal('corrupt', `Unexpected column "${odd}" in tables/${name}.jsonl.`);
  return Object.keys(row);
}

/** Verifies manifest hashes and imports a Canonical Interchange Bundle into a target StudioSqliteDb. */
export function importCanonicalBundle(bundleDir, studioDb, { blobStore = null, key = null } = {}) {
  assertWholeSchemaKnown(studioDb.db);
  const absIn = path.resolve(bundleDir);
  const manifestPath = path.join(absIn, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Refusal('not_found', 'Bundle manifest.json not found.');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const { bundle_sha256: expectedBundleSha, ...manifestBody } = manifest;
  if (sha256Canonical(manifestBody) !== expectedBundleSha) {
    throw new Refusal('corrupt', 'Bundle manifest bundle_sha256 verification failed.');
  }
  if (manifest.privacy_tier !== studioDb.privacyTier) {
    throw new Refusal(
      'privacy',
      `Bundle privacy_tier "${manifest.privacy_tier}" does not match target DB "${studioDb.privacyTier}".`,
    );
  }

  const latest = getLatestSchemaVersion();
  if (Number(manifest.schema_version) > latest) {
    throw new Refusal(
      'schema_too_new',
      `This bundle came from a newer ThoughtKnot (format ${manifest.schema_version}; this copy knows ${latest}). Update ThoughtKnot, then import it again. Nothing was changed.`,
    );
  }

  const { manifest: upcasted, upcastedFrom, optionalMissingTables } = upcastBundleManifest(manifest);
  // The list of fields came with format 7.
  if (Number(manifest.schema_version) < 7) optionalMissingTables.add('fields');
  if (Number(manifest.schema_version) < 9) optionalMissingTables.add('baselines');
  if (Number(manifest.schema_version) < 10) for (const name of FORMAT_10) optionalMissingTables.add(name);
  const { files, rowsOf } = verifyBundleFiles(absIn, upcasted, { blobStore, key, optionalMissingTables });

  const load = (db) => {
    // Drop existing dataset tables before clearing registry.
    const existingDs = db.prepare('SELECT table_name FROM datasets').all();
    for (const ds of existingDs) {
      if (DATASET_TABLE_RE.test(ds.table_name)) db.exec(`DROP TABLE IF EXISTS ${ds.table_name}`);
    }
    // Clear core tables in reverse FK order.
    for (const { name } of [...CANONICAL_TABLES].reverse()) {
      if (name === 'vault_meta') clearImportedMeta(db);
      else db.prepare(`DELETE FROM ${name}`).run();
    }

    // Insert core tables in FK-safe topological order.
    for (const { name } of CANONICAL_TABLES) {
      let cols = null;
      let stmt = null;
      for (const row of rowsOf(name)) {
        if (name === 'vault_meta' && staysHere(row.key)) continue;
        if (!stmt) {
          cols = columnsToFill(db, name, row);
          stmt = db.prepare(`INSERT INTO ${name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
        }
        stmt.run(...cols.map((c) => row[c] ?? null));
      }
    }

    // Recreate the data tables and load their rows.
    for (const id of db.prepare('SELECT dataset_id FROM datasets ORDER BY dataset_id').pluck().all()) {
      loadData(db, id, files);
    }

    // Rebuild FTS5 index to stay perfectly synced with imported nodes.
    db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild')");
  };
  writingAs({ kind: 'copy' }, () => studioDb.writeImmediate(load));

  return {
    imported: true,
    bundle_sha256: expectedBundleSha,
    format_version: upcasted.format_version,
    upcasted_from: upcastedFrom,
    row_counts: upcasted.row_counts,
  };
}
