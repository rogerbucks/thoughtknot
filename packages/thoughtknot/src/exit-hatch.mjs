// Zero-Lock-In Canonical Interchange Bundle (#3115 Slice 2).
// Exports and imports a deterministic bundle (manifest.json + RFC 8785 sorted .jsonl tables +
// datasets/*.csv + blobs/) verified through dbA -> bundle -> dbB exact hash parity.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATASET_TABLE_RE, readDatasetColumns } from './core-repo-dataset-columns.mjs';
import { buildDatasetSchema, canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { Refusal } from './schema.mjs';
import { assertWholeSchemaKnown, getLatestSchemaVersion } from './sqlite-migrations.mjs';
import { isDraftKey } from './kept-drafts.mjs';
import { TYPING_KEY } from './typing-key.mjs';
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
  { name: 'spans', orderBy: 'span_id ASC' },
  { name: 'ink_strokes', orderBy: 'stroke_id ASC' },
  { name: 'baselines', orderBy: 'id ASC' },
  { name: 'timeline_tracks', orderBy: 'id ASC' },
  { name: 'timeline_cues', orderBy: 'id ASC' },
  { name: 'view_overrides', orderBy: 'id ASC' },
  { name: 'fields', orderBy: 'id ASC' },
  { name: 'revisions', orderBy: 'rev_id ASC' },
]);

function sha256Buf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = Buffer.isBuffer(val) ? `base64:${val.toString('base64')}` : String(val);
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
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

/** Exports an encrypted SQLite3MC database to a deterministic Canonical Interchange Bundle directory. */
export function exportCanonicalBundle(studioDb, outDir, { blobStore = null } = {}) {
  assertWholeSchemaKnown(studioDb.db);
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

  for (const { name, orderBy } of CANONICAL_TABLES) {
    let rows = studioDb.db.prepare(`SELECT * FROM ${name} ORDER BY ${orderBy}`).all();
    if (name === 'vault_meta') {
      // Exclude volatile change_seq watermark so dbA -> bundle -> dbB achieves exact hash parity.
      rows = rows.filter((r) => r.key !== 'change_seq' && r.key !== TYPING_KEY && !isDraftKey(r.key));
    }
    const content = rows.map((r) => `${canonicalJson(r)}\n`).join('');
    const buf = Buffer.from(content, 'utf8');
    fs.writeFileSync(path.join(tablesDir, `${name}.jsonl`), buf, { mode: fileMode });
    tableHashes[name] = sha256Buf(buf);
    rowCounts[name] = rows.length;
  }

  const datasetHashes = {};
  const dsRows = studioDb.db.prepare('SELECT * FROM datasets ORDER BY table_name ASC').all();
  for (const ds of dsRows) {
    const colNames = ['row_id', ...readDatasetColumns(ds).map((c) => c.col)];
    const records = studioDb.db
      .prepare(`SELECT ${colNames.join(', ')} FROM ${ds.table_name} ORDER BY row_id ASC`)
      .all();
    const lines = [colNames.join(',')];
    for (const rec of records) {
      lines.push(colNames.map((c) => escapeCsvCell(rec[c])).join(','));
    }
    const buf = Buffer.from(`${lines.join('\n')}\n`, 'utf8');
    fs.writeFileSync(path.join(datasetsDir, `${ds.table_name}.csv`), buf, { mode: fileMode });
    datasetHashes[ds.table_name] = sha256Buf(buf);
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

function coerceDatasetValue(raw, type) {
  if (raw === '') return null;
  if (type === 'INTEGER') return Number.parseInt(raw, 10);
  if (type === 'REAL' || type === 'NUMERIC') return Number(raw);
  if (type === 'BLOB' && raw.startsWith('base64:')) return Buffer.from(raw.slice(7), 'base64');
  return raw;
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

function verifyAndReadBundleFiles(absIn, manifest, blobStore, optionalMissingTables = new Set()) {
  const parsedTables = new Map();
  for (const { name } of CANONICAL_TABLES) {
    const filePath = path.join(absIn, 'tables', `${name}.jsonl`);
    if (!fs.existsSync(filePath)) {
      if (optionalMissingTables.has(name)) {
        parsedTables.set(name, []);
        continue;
      }
      throw new Refusal('corrupt', `Missing table file: tables/${name}.jsonl`);
    }
    const buf = fs.readFileSync(filePath);
    if (sha256Buf(buf) !== manifest.table_hashes?.[name]) {
      throw new Refusal('corrupt', `Hash mismatch on tables/${name}.jsonl.`);
    }
    parsedTables.set(
      name,
      buf
        .toString('utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    );
  }

  const parsedDatasets = new Map();
  for (const [tableName, expectedSha] of Object.entries(manifest.dataset_hashes || {})) {
    if (!DATASET_TABLE_RE.test(tableName)) throw new Refusal('schema', `Unsafe dataset table in bundle: ${tableName}`);
    const csvPath = path.join(absIn, 'datasets', `${tableName}.csv`);
    if (!fs.existsSync(csvPath)) throw new Refusal('corrupt', `Missing dataset CSV: datasets/${tableName}.csv`);
    const buf = fs.readFileSync(csvPath);
    if (sha256Buf(buf) !== expectedSha) throw new Refusal('corrupt', `Hash mismatch on datasets/${tableName}.csv.`);
    parsedDatasets.set(tableName, parseCsvRows(buf.toString('utf8')));
  }

  if (blobStore) {
    const bySha = new Map((parsedTables.get('blobs') || []).map((b) => [b.sha256, b]));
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
  return { parsedTables, parsedDatasets };
}

/** A vault keeps its own format details, because its tables stay as they are whatever format the bundle came from. */
const describesFormat = (key) =>
  key === 'schema_version' || key === 'oldest_reader_version' || key.startsWith('migration_checksum_');
const staysHere = (key) => describesFormat(key) || key === TYPING_KEY || isDraftKey(key);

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

/** The columns of a data table in a bundle. Their names must be the ones ThoughtKnot gives: c_1, c_2 and so on. */
function datasetColumns(ds) {
  const stored = JSON.parse(ds.columns_json);
  const cols = buildDatasetSchema(ds.table_name, stored);
  if (cols.every((col, i) => stored[i].col === col.col)) return cols;
  throw new Refusal('corrupt', `Unexpected column name for the data table ${ds.table_name}.`);
}

/** Verifies manifest hashes and imports a Canonical Interchange Bundle into a target StudioSqliteDb. */
export function importCanonicalBundle(bundleDir, studioDb, { blobStore = null } = {}) {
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
  const { parsedTables, parsedDatasets } = verifyAndReadBundleFiles(absIn, upcasted, blobStore, optionalMissingTables);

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
      const rows = (parsedTables.get(name) || []).filter((r) => name !== 'vault_meta' || !staysHere(r.key));
      if (rows.length === 0) continue;
      const cols = columnsToFill(db, name, rows[0]);
      const placeholders = cols.map(() => '?').join(', ');
      const stmt = db.prepare(`INSERT INTO ${name} (${cols.join(', ')}) VALUES (${placeholders})`);
      for (const row of rows) stmt.run(...cols.map((c) => row[c] ?? null));
    }

    // Recreate dataset tables and load CSV rows.
    for (const ds of parsedTables.get('datasets') || []) {
      const cols = datasetColumns(ds);
      const colDdl = cols.map((c) => `"${c.col}" ${c.type}`).join(', ');
      db.exec(`CREATE TABLE "${ds.table_name}" (row_id INTEGER PRIMARY KEY, ${colDdl})`);
      const csvRows = parsedDatasets.get(ds.table_name) || [];
      if (csvRows.length <= 1) continue;
      const header = csvRows[0];
      const typeByCol = new Map([['row_id', 'INTEGER'], ...cols.map((c) => [c.col, c.type])]);
      const seenCols = new Set();
      for (const colName of header) {
        if (typeof colName !== 'string' || !typeByCol.has(colName) || seenCols.has(colName)) {
          throw new Refusal(
            'corrupt',
            `Unsafe or unexpected CSV header column "${String(colName)}" in dataset ${ds.table_name}.`,
          );
        }
        seenCols.add(colName);
      }
      const quotedHeader = header.map((colName) => `"${colName}"`).join(', ');
      const stmt = db.prepare(
        `INSERT INTO "${ds.table_name}" (${quotedHeader}) VALUES (${header.map(() => '?').join(', ')})`,
      );
      for (let i = 1; i < csvRows.length; i += 1) {
        const vals = header.map((colName, idx) => coerceDatasetValue(csvRows[i][idx] ?? '', typeByCol.get(colName)));
        stmt.run(...vals);
      }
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
