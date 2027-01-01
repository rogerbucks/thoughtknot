// Pre-write node/placement schema validation, FK guards, cycle detection, promotion & SQLite error mapping (#3157, #3262).

export { checkLinkKind } from './link-kinds.mjs';
import crypto from 'node:crypto';
import { assertUtcZ, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { LIFECYCLE_STATUSES, Refusal, TRUST_LABELS, assertNodeAutomationAllowed } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { DRAFT_OWNER, assertHasView, isUserView } from './user-views.mjs';

const NODE_ROLES = new Set(['element', 'container', 'lens']);
const PROMOTABLE_TO_CONTAINER_KINDS = new Set(['note', 'items', 'row_note']);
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

/** Validates node enum, required-string, cross-field, and AI automation constraints before writing to SQLite. */
export function validateNodeFields(row, { actorKind = null, before = null, source = null } = {}) {
  assertNodeAutomationAllowed(actorKind, before, row, source);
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

/**
 * Validates server-side placement invariants before writing to SQLite:
 * rejects self-placement, confirms both nodes exist and are live, and enforces role === 'container' on parent_id.
 */
export function assertValidPlacement(db, parentId, childId, { actorKind = null, place = {} } = {}) {
  assertNonEmptyString(parentId, 'parent_id');
  assertNonEmptyString(childId, 'child_id');
  if (parentId === childId) {
    throw new Refusal('schema', `Self-placement is not allowed (parent_id and child_id are both "${parentId}").`);
  }
  const parent = db.prepare('SELECT id, role, kind FROM nodes WHERE id = ? AND deleted_at IS NULL').get(parentId);
  if (!parent) throw new Refusal('not_found', `Referenced node not found (parent_id): ${parentId}`);
  if (parent.role !== 'container') {
    throw new Refusal(
      'schema',
      `Placement parent_id must be a container (role="container"), got role="${parent.role}" for ${parentId}. Use promoteNodeToContainer() for note/items elements.`,
    );
  }
  assertNodeExists(db, childId, 'child_id');
  assertWithinReach(actorKind, place);
}

/** Where an item can be on a map, and how big it can be. Null is an automatic one. */
export const MAP_FIELDS = Object.freeze({ x: [-1e6, 1e6], y: [-1e6, 1e6], w: [1, 1e4], h: [1, 1e4] });

/**
 * Keeps what an assistant puts on a map within reach of the user. What was already there may stay.
 */
export function assertWithinReach(actorKind, next, before = null) {
  if (actorKind !== 'ai') return;
  for (const [field, [least, most]] of Object.entries(MAP_FIELDS)) {
    const n = next[field] ?? null;
    if (n === null || n === (before?.[field] ?? null)) continue;
    if (!Number.isFinite(n) || n > most || n < least) {
      throw new Refusal('schema', `${field} must be between ${least} and ${most}.`);
    }
  }
}

/**
 * Deterministically checks whether adding placement (parentId -> childId) introduces a cycle
 * (self-placement or ancestor loop). DAG diamonds (shared children across branches) return false.
 */
export function detectPlacementCycle(db, parentId, childId) {
  if (!parentId || !childId) return false;
  if (parentId === childId) return true;
  const stmt = db.prepare(
    'SELECT child_id FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY child_id ASC',
  );
  const visited = new Set([childId]);
  const queue = [childId];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const row of stmt.all(cur)) {
      if (row.child_id === parentId) return true;
      if (!visited.has(row.child_id)) {
        visited.add(row.child_id);
        queue.push(row.child_id);
      }
    }
  }
  return false;
}

/**
 * Opt-in, non-destructive helper promoting a note/items element node to role="container".
 * Preserves content_json, rev, trust_status, verified_at, and prior revision history without mutating children.
 */
export function promoteNodeToContainer(studioDb, repo, nodeId, { default_layout = 'flow' } = {}, rawCtx = {}) {
  const activeDb = studioDb || repo?.studioDb;
  assertNonEmptyString(nodeId, 'nodeId');
  const actorKind = rawCtx.actorKind || 'human';
  assertActorAllowed(actorKind);
  const now = rawCtx.now ? assertUtcZ(rawCtx.now, 'now') : nowUtcZ();
  const txId = rawCtx.txId || crypto.randomUUID();
  const source = rawCtx.source || 'host';
  const actorId = rawCtx.actorId || actorKind;
  const layout = typeof default_layout === 'string' && default_layout.trim() ? default_layout.trim() : 'flow';

  return activeDb.writeImmediate((db) => {
    const existing = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(nodeId);
    if (!existing) throw new Refusal('not_found', `Node not found: ${nodeId}`);
    if (existing.role === 'container') return existing;
    if (existing.role !== 'element' || !PROMOTABLE_TO_CONTAINER_KINDS.has(String(existing.kind || '').toLowerCase())) {
      throw new Refusal(
        'schema',
        `Only note/items elements may be promoted to container (got role="${existing.role}", kind="${existing.kind}").`,
      );
    }
    const nextLayout = existing.default_layout ?? layout;
    validateNodeFields({ ...existing, role: 'container', default_layout: nextLayout });
    const info = db
      .prepare(
        `UPDATE nodes SET role = 'container', default_layout = ?, updated_by_kind = ?, updated_at = ?
         WHERE id = ? AND rev = ? AND deleted_at IS NULL`,
      )
      .run(nextLayout, actorKind, now, existing.id, existing.rev);
    if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch while promoting nodes/${existing.id}.`);
    const diff = [{ op: 'replace', path: '/role', before: existing.role, after: 'container' }];
    if (existing.default_layout !== nextLayout) {
      diff.push({ op: 'replace', path: '/default_layout', before: existing.default_layout, after: nextLayout });
    }
    logRevision(db, {
      txId,
      entryKind: 'diff',
      recordRev: existing.rev,
      tableName: 'nodes',
      recordId: existing.id,
      op: 'update',
      diff,
      recordedAt: now,
      source,
      actorKind,
      actorId,
    });
    return db.prepare('SELECT * FROM nodes WHERE id = ?').get(existing.id);
  }).result;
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

/** A note has one row of options. A second one would hide the first, and what the user chose would seem to be gone. */
export function assertCanHoldView(db, noteId, ownerId, deltas = null) {
  assertNodeExists(db, noteId, 'target_container_id');
  if (ownerId === DRAFT_OWNER) assertHasView(db, noteId, deltas);
  if (ownerId !== 'app:options') return;
  const own = 'SELECT id FROM view_overrides WHERE target_container_id = ? AND owner_id = ? AND deleted_at IS NULL';
  const row = db.prepare(own).get(noteId, ownerId);
  if (row) throw new Refusal('conflict', `This note has options already (${row.id}). Change those.`);
}

/** Whose rows in `view_overrides` keep the first versions of lines. Lists leave them out unless they are asked for. */
export const DRAWING_OWNER = 'app:drawing';

/**
 * The user's own views, and how their lines were first drawn, are only for the user to write. `isWithInk` is for what the
 * app keeps beside a line while that line is saved, which whoever may draw the line may write.
 */
export function assertMayWriteView(actorKind, ownerId, { isWithInk = false, isSaved = false } = {}) {
  const isUsers = ownerId === 'default' || ownerId === DRAWING_OWNER || isUserView(ownerId) || isSaved;
  assertActorAllowed(actorKind, { privileged: isUsers && !isWithInk });
}
