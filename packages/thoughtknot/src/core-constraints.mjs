// Pre-write node schema validation, FK existence guards, and SQLite constraint error translation (#3157).

import { LIFECYCLE_STATUSES, Refusal, TRUST_LABELS } from './schema.mjs';

const NODE_ROLES = new Set(['element', 'container', 'lens']);
const NODE_LIFECYCLE = new Set(LIFECYCLE_STATUSES);
const NODE_TRUST = new Set(TRUST_LABELS);
const NODE_PERSISTENCE = new Set(['saved', 'ephemeral']);
const NODE_BIN_STATES = new Set(['open', 'binned', 'paused_linked']);
const NODE_CHROME = new Set(['unbounded', 'whisper', 'boxed']);
const NODE_NESTING = new Set(['flush', 'indented']);
const NODE_QUERY_GRAMMARS = new Set(['guard_v1', 'kv_v1']);

/** Ensures a value is a non-empty string (after trimming whitespace). */
export function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Refusal('schema', `${label} must be a non-empty string.`);
  }
  return value;
}

/** Ensures a value belongs to an allowed enum set (optionally allowing null/undefined). */
function assertEnum(value, allowed, label, { nullable = false } = {}) {
  if (nullable && (value === null || value === undefined)) return;
  if (typeof value !== 'string' || !allowed.has(value)) {
    throw new Refusal('schema', `Invalid ${label}: ${String(value)}.`);
  }
}

/** Ensures lens nodes never hold inline content_json data and rejects malformed JSON strings. */
export function assertLensNoData(role, contentJson) {
  if (role !== 'lens') return;
  let parsed = contentJson;
  if (typeof contentJson === 'string') {
    try {
      parsed = JSON.parse(contentJson);
    } catch {
      throw new Refusal('schema', 'content_json must be valid JSON.');
    }
  }
  if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
    throw new Refusal('schema', 'Lens nodes (role="lens") must not hold inline content_json data.');
  }
}

/** Validates node enum, required-string, and cross-field constraints before writing to SQLite. */
export function validateNodeFields(row) {
  assertEnum(row.role, NODE_ROLES, 'role');
  assertNonEmptyString(row.kind, 'kind');
  assertNonEmptyString(row.topic, 'topic');
  assertEnum(row.lifecycle_status, NODE_LIFECYCLE, 'lifecycle_status');
  assertEnum(row.trust_status, NODE_TRUST, 'trust_status');
  assertEnum(row.persistence, NODE_PERSISTENCE, 'persistence');
  if (row.role === 'element' && row.persistence !== 'saved') {
    throw new Refusal('schema', 'Element nodes (role="element") must use persistence="saved".');
  }
  assertEnum(row.bin_state, NODE_BIN_STATES, 'bin_state');
  assertEnum(row.default_chrome, NODE_CHROME, 'default_chrome', { nullable: true });
  assertEnum(row.nesting_style, NODE_NESTING, 'nesting_style', { nullable: true });
  assertEnum(row.query_grammar, NODE_QUERY_GRAMMARS, 'query_grammar', { nullable: true });
  if (row.inspector_binding !== null && row.inspector_binding !== undefined && row.inspector_binding !== 'selection') {
    throw new Refusal('schema', `Invalid inspector_binding: ${String(row.inspector_binding)}.`);
  }
}

/** Confirms a referenced live node exists before inserting a foreign-key dependent record. */
export function assertNodeExists(db, id, label) {
  assertNonEmptyString(id, label);
  const exists = db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!exists) throw new Refusal('not_found', `Referenced node not found (${label}): ${id}`);
}

/** Maps SQLite constraint errors to safe client-facing Refusal errors (returns null for other errors). */
export function translateSqliteConstraintError(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const msg = typeof err?.message === 'string' ? err.message : '';
  if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY' || /FOREIGN KEY constraint failed/i.test(msg)) {
    return new Refusal('not_found', 'Referenced record does not exist.');
  }
  if (
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    /UNIQUE constraint failed/i.test(msg)
  ) {
    return new Refusal('already_exists', 'A record with that identifier or unique value already exists.');
  }
  if (
    code === 'SQLITE_CONSTRAINT_CHECK' ||
    code === 'SQLITE_CONSTRAINT_NOTNULL' ||
    code === 'SQLITE_CONSTRAINT_DATATYPE' ||
    code === 'SQLITE_CONSTRAINT_TRIGGER' ||
    code === 'SQLITE_CONSTRAINT' ||
    /CHECK constraint failed|NOT NULL constraint failed|datatype mismatch/i.test(msg)
  ) {
    return new Refusal('schema', 'Request violates a data validation constraint.');
  }
  return null;
}
