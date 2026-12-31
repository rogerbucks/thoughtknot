// Shared helpers for CoreRepository: RFC 8785 canonical JSON, confirm digests,
// reversible field diffs, safe declarative query validation, and hybrid datasets DDL.

import crypto from 'node:crypto';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { getQueryableFieldKeys } from './type-registry.mjs';

const UTC_Z_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const HEX64_RE = /^[a-f0-9]{64}$/;
export const DATASET_TABLE_RE = /^ds_[a-z0-9_]{1,48}$/;
const VALID_COL_TYPES = new Set(['TEXT', 'INTEGER', 'REAL', 'BLOB', 'NUMERIC']);
const MAX_QUERY_LIMIT = 1000;
const SAFE_QUERY_KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;

const RAW_SQL_RE =
  /(?:;|--|\/\*|\*\/|\0|\b(?:select|union|insert|update|delete|drop|alter|create|attach|detach|pragma|exec|execute|where|from|join|having|group\s+by|order\s+by|sqlite_master)\b)/i;

export const QUERY_ALLOWLIST = new Set([
  'id',
  'role',
  'kind',
  'title',
  'topic',
  'context_id',
  'lifecycle_status',
  'trust_status',
  'persistence',
  'bin_state',
  'created_by_kind',
  'updated_by_kind',
  'created_at',
  'updated_at',
]);

const VALID_TRUST = new Set(['not checked', 'my link', 'working', 'official']);

/** Returns the current UTC timestamp in strict ISO-8601 Z format. */
export function nowUtcZ() {
  return new Date().toISOString();
}

/** Validates a strict UTC-Z ISO-8601 timestamp string. */
export function assertUtcZ(value, label = 'timestamp') {
  if (typeof value !== 'string' || !UTC_Z_RE.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Refusal('schema', `${label} must be a strict UTC-Z ISO timestamp.`);
  }
  return value;
}

/** Serialises any JSON value as RFC 8785 Canonical JSON (keys sorted lexicographically). */
export function canonicalJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Refusal('schema', 'RFC 8785 canonical JSON forbids NaN and Infinity.');
    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  throw new Refusal('schema', `Unsupported value type for canonical JSON: ${typeof value}`);
}

/** Computes lowercase 64-hex SHA-256 of a value's RFC 8785 canonical JSON. */
export function sha256Canonical(value) {
  return crypto.createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

/** Computes the canonical 64-hex human confirm_digest for a node or edge record. */
export function computeConfirmDigest(record) {
  if (!isPlainObject(record) || !record.id) {
    throw new Refusal('schema', 'Record with id is required to compute confirm_digest.');
  }
  if ('from_id' in record && 'to_id' in record) {
    return sha256Canonical({
      id: record.id,
      from_id: record.from_id,
      to_id: record.to_id,
      kind: record.kind,
      anchor_space: record.anchor_space ?? null,
      properties_json: record.properties_json ?? '{}',
      rev: record.rev ?? 1,
    });
  }
  return sha256Canonical({
    id: record.id,
    role: record.role,
    kind: record.kind,
    title: record.title ?? '',
    topic: record.topic,
    content_json: record.content_json ?? '{}',
    properties_json: record.properties_json ?? '{}',
    rev: record.rev ?? 1,
  });
}

/** Validates a 64-hex lowercase SHA-256 digest string. */
export function assertHex64(value, label = 'digest') {
  if (typeof value !== 'string' || !HEX64_RE.test(value)) {
    throw new Refusal('schema', `${label} must be 64 lowercase hexadecimal characters.`);
  }
  return value;
}

/** Computes reversible per-field diffs [{ op, path, before, after }] between two row objects. */
export function computeFieldDiffs(before, after, fields = null) {
  const keys = fields ? [...fields] : [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].sort();
  const diffs = [];
  for (const key of keys) {
    const prev = before ? before[key] : undefined;
    const next = after ? after[key] : undefined;
    if (canonicalJson(prev ?? null) === canonicalJson(next ?? null) && (prev === undefined) === (next === undefined)) {
      continue;
    }
    if (prev === undefined) diffs.push({ op: 'add', path: `/${key}`, before: null, after: next });
    else if (next === undefined) diffs.push({ op: 'remove', path: `/${key}`, before: prev, after: null });
    else diffs.push({ op: 'replace', path: `/${key}`, before: prev, after: next });
  }
  return diffs;
}

/** Applies (or reverses) field diffs deterministically onto a copy of a record object. */
export function applyFieldDiffs(record, diffs, { reverse = false } = {}) {
  const out = { ...(record || {}) };
  const list = reverse ? [...diffs].reverse() : diffs;
  for (const diff of list) {
    const field = String(diff.path || '').replace(/^\//, '');
    if (!field) continue;
    if (reverse) {
      if (diff.op === 'add') delete out[field];
      else out[field] = diff.before;
    } else if (diff.op === 'remove') {
      delete out[field];
    } else {
      out[field] = diff.after;
    }
  }
  return out;
}

function assertNoRawSql(text, label = 'query') {
  if (typeof text === 'string' && RAW_SQL_RE.test(text)) {
    throw new Refusal('forbidden', `Raw SQL is banned in declarative ${label}.`);
  }
}

/** Resolves an allowlisted column or queryable JSON field to a safe SQL expression. */
export function resolveQueryFieldExpr(field) {
  if (typeof field === 'string' && field) {
    if (QUERY_ALLOWLIST.has(field)) return field;
    const queryable = getQueryableFieldKeys();
    const dot = field.indexOf('.');
    if (dot > 0) {
      const [scope, key] = [field.slice(0, dot), field.slice(dot + 1)];
      if ((scope === 'content' || scope === 'properties') && SAFE_QUERY_KEY_RE.test(key) && queryable.has(key))
        return `json_extract(${scope}_json, '$.${key}')`;
    } else if (SAFE_QUERY_KEY_RE.test(field) && queryable.has(field)) {
      return `COALESCE(json_extract(content_json, '$.${field}'), json_extract(properties_json, '$.${field}'))`;
    }
  }
  throw new Refusal(
    'forbidden',
    `Field "${String(field)}" is not in the declarative query allowlist. Allowed core fields: ${[...QUERY_ALLOWLIST].join(', ')}, plus queryable content.*/properties.* keys.`,
  );
}

function parseKvQuery(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Refusal('schema', 'kv_v1 query must be a non-empty string.');
  }
  assertNoRawSql(raw, 'kv_v1 query');
  const tokens = raw.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  const where = [];
  let limit = null;
  for (const tok of tokens) {
    const m = /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?)(>=|<=|!=|=|~|:)(.+)$/.exec(tok);
    if (!m) throw new Refusal('schema', `Invalid kv_v1 token: ${tok}`);
    const [, field, rawOp, rawVal] = m;
    const quoted = rawVal.startsWith('"') && rawVal.endsWith('"');
    const strVal = quoted ? rawVal.slice(1, -1) : rawVal;
    if (field === 'limit') {
      limit = Number(strVal);
      continue;
    }
    const op = rawOp === ':' ? '=' : rawOp === '~' ? 'contains' : rawOp;
    const value =
      !quoted && op !== 'contains' && !QUERY_ALLOWLIST.has(field) && /^-?\d+(?:\.\d+)?$/.test(strVal)
        ? Number(strVal)
        : strVal;
    where.push({ field, op, value });
  }
  return { where, limit };
}

function parseGuardQuery(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    assertNoRawSql(raw, 'guard_v1 query');
    try {
      obj = JSON.parse(raw);
    } catch {
      throw new Refusal('schema', 'guard_v1 query must be valid JSON.');
    }
  }
  if (!isPlainObject(obj)) throw new Refusal('schema', 'guard_v1 query must be an object.');
  const where = Array.isArray(obj.where) ? obj.where : [];
  for (const clause of where) {
    if (!isPlainObject(clause)) throw new Refusal('schema', 'Each guard_v1 where clause must be an object.');
    if (typeof clause.value === 'string') assertNoRawSql(clause.value, 'guard_v1 value');
  }
  return { where, limit: obj.limit, sort: obj.sort || null };
}

/**
 * The part of a list that comes after a record, in the order of the ids. An empty `after` is the first part, and none is
 * the list in its own order.
 */
export const partAfter = (after, order) =>
  typeof after === 'string'
    ? { where: ' AND id > ?', params: [after], order: 'ORDER BY id ASC' }
    : { where: '', params: [], order };

/**
 * Validates and compiles a safe declarative query (guard_v1 or kv_v1 only).
 * Bans raw SQL, enforces allowlisted fields, mandatory LIMIT <= maxLimit, and implicit privacy/trust filters.
 */
export function validateDeclarativeQuery(
  query,
  grammar,
  { privacyTier, allowedTrust = ['official', 'working', 'my link', 'not checked'], maxLimit = 200 } = {},
) {
  if (grammar !== 'guard_v1' && grammar !== 'kv_v1') {
    throw new Refusal('schema', `Unsupported query_grammar: ${String(grammar)}. Use guard_v1 or kv_v1.`);
  }
  if (privacyTier !== 'tier1_private' && privacyTier !== 'tier2_research') {
    throw new Refusal('schema', `Invalid privacyTier for query: ${String(privacyTier)}`);
  }
  const cap = Math.min(Math.max(1, Number(maxLimit) || 200), MAX_QUERY_LIMIT);
  const parsed = grammar === 'kv_v1' ? parseKvQuery(query) : parseGuardQuery(query);
  if (!Number.isInteger(parsed.limit) || parsed.limit < 1 || parsed.limit > cap) {
    throw new Refusal('schema', `Declarative query requires an integer limit between 1 and ${cap}.`);
  }

  const trustList = allowedTrust.filter((t) => VALID_TRUST.has(t));
  if (trustList.length === 0) throw new Refusal('schema', 'allowedTrust must include at least one valid trust_status.');

  const clauses = [
    'privacy_tier = ?',
    'deleted_at IS NULL',
    `trust_status IN (${trustList.map(() => '?').join(', ')})`,
  ];
  const params = [privacyTier, ...trustList];
  let explicitBandKind = false;

  for (const c of parsed.where) {
    const expr = resolveQueryFieldExpr(c.field);
    if (c.field === 'kind' && c.value === 'altitude_band') explicitBandKind = true;
    if (c.op === '=' || c.op === '!=' || c.op === '>=' || c.op === '<=') {
      clauses.push(`${expr} ${c.op} ?`);
      params.push(c.value);
    } else if (c.op === 'contains') {
      const escaped = String(c.value).replace(/[\\%_]/g, '\\$&');
      clauses.push(`${expr} LIKE ? ESCAPE '\\'`);
      params.push(`%${escaped}%`);
    } else if (c.op === 'in' && Array.isArray(c.value) && c.value.length > 0 && c.value.length <= 50) {
      clauses.push(`${expr} IN (${c.value.map(() => '?').join(', ')})`);
      params.push(...c.value);
    } else {
      throw new Refusal('schema', `Unsupported declarative operator "${String(c.op)}" on "${c.field}".`);
    }
  }
  if (!explicitBandKind) clauses.push("kind != 'altitude_band'");

  let orderSql = 'ORDER BY updated_at DESC, id ASC';
  if (parsed.sort) {
    const sortExpr = resolveQueryFieldExpr(parsed.sort.field);
    const dir = String(parsed.sort.dir || 'asc').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    orderSql = `ORDER BY ${sortExpr} ${dir}, id ASC`;
  }
  return { whereSql: clauses.join(' AND '), orderSql, limit: parsed.limit, params };
}

/** Validates dataset table name and column definitions, mapping raw headers to synthetic c_1..c_n columns. */
export function buildDatasetSchema(tableName, rawColumns) {
  if (typeof tableName !== 'string' || !DATASET_TABLE_RE.test(tableName)) {
    throw new Refusal(
      'schema',
      `Invalid dataset table_name "${String(tableName)}". Must match /^ds_[a-z0-9_]{1,48}$/.`,
    );
  }
  if (!Array.isArray(rawColumns) || rawColumns.length === 0 || rawColumns.length > 128) {
    throw new Refusal('schema', 'Dataset must define between 1 and 128 columns.');
  }
  return rawColumns.map((col, idx) => {
    const header = typeof col === 'string' ? col : col?.header;
    const rawType = typeof col === 'string' ? 'TEXT' : String(col?.type || 'TEXT').toUpperCase();
    if (typeof header !== 'string' || !header.trim()) {
      throw new Refusal('schema', `Dataset column ${idx + 1} must have a non-empty header.`);
    }
    if (!VALID_COL_TYPES.has(rawType)) {
      throw new Refusal('schema', `Unsupported SQLite column type: ${rawType}`);
    }
    return { col: `c_${idx + 1}`, header: header.trim(), type: rawType };
  });
}

/** Creates a hybrid dataset table ds_<id> with synthetic c_1..c_n columns (human actor required; AI DDL banned). */
export function createDatasetTable(
  studioDb,
  { datasetId, tableName, columns, actorKind = 'human', actorId = 'human', source = 'host', now = nowUtcZ(), logRev },
) {
  assertActorAllowed(actorKind, { privileged: true });
  if (!isSafeId(datasetId)) throw new Refusal('schema', `Invalid datasetId: ${String(datasetId)}`);
  assertUtcZ(now, 'now');
  const mapped = buildDatasetSchema(tableName, columns);
  const colDdl = mapped.map((c) => `${c.col} ${c.type}`).join(', ');
  const columnsJson = canonicalJson(mapped);
  const txId = crypto.randomUUID();

  return studioDb.writeImmediate((db) => {
    db.exec(`CREATE TABLE ${tableName} (row_id INTEGER PRIMARY KEY, ${colDdl})`);
    db.prepare(
      'INSERT INTO datasets (dataset_id, table_name, columns_json, schema_rev, created_at) VALUES (?, ?, ?, 1, ?)',
    ).run(datasetId, tableName, columnsJson, now);
    if (logRev) {
      logRev(db, {
        txId,
        entryKind: 'snapshot',
        recordRev: 1,
        tableName: 'datasets',
        recordId: datasetId,
        op: 'insert',
        diff: { table_name: tableName, columns: mapped },
        recordedAt: now,
        source,
        actorKind,
        actorId,
      });
    }
    return { dataset_id: datasetId, table_name: tableName, columns: mapped, schema_rev: 1, created_at: now };
  }).result;
}

/** Inserts bulk rows into a registered ds_<id> table and logs 1 batch revision row. */
export function insertDatasetRows(
  studioDb,
  { datasetId, rows, actorKind = 'importer', actorId = 'importer', source = 'import', now = nowUtcZ(), logRev },
) {
  assertActorAllowed(actorKind);
  if (!Array.isArray(rows) || rows.length === 0) throw new Refusal('schema', 'rows must be a non-empty array.');
  assertUtcZ(now, 'now');
  const reg = studioDb.db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(datasetId);
  if (!reg) throw new Refusal('not_found', `Dataset not found: ${datasetId}`);
  if (!DATASET_TABLE_RE.test(reg.table_name)) throw new Refusal('schema', `Unsafe dataset table: ${reg.table_name}`);
  const cols = JSON.parse(reg.columns_json);
  const colNames = cols.map((c) => c.col);
  const placeholders = colNames.map(() => '?').join(', ');
  const txId = crypto.randomUUID();

  return studioDb.writeImmediate((db) => {
    const stmt = db.prepare(`INSERT INTO ${reg.table_name} (${colNames.join(', ')}) VALUES (${placeholders})`);
    const rowIds = [];
    for (const row of rows) {
      const vals = cols.map((c) => {
        if (Array.isArray(row)) return row[Number(c.col.slice(2)) - 1] ?? null;
        return row[c.col] !== undefined ? row[c.col] : (row[c.header] ?? null);
      });
      const info = stmt.run(...vals);
      rowIds.push(Number(info.lastInsertRowid));
    }
    if (logRev) {
      logRev(db, {
        txId,
        entryKind: 'diff',
        recordRev: reg.schema_rev,
        tableName: reg.table_name,
        recordId: datasetId,
        op: 'batch',
        diff: { inserted_count: rowIds.length, first_row_id: rowIds[0], last_row_id: rowIds.at(-1) },
        recordedAt: now,
        source,
        actorKind,
        actorId,
      });
    }
    return { tableName: reg.table_name, inserted: rowIds.length, rowIds };
  }).result;
}
