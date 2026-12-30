// The tick box on a note: many checks saved as one entry in the change log (#3352). Only the user can check.
// Each entry is named after the note that was ticked, so taking the tick off finds just the checks it added.
import crypto from 'node:crypto';
import { canonicalJson, computeConfirmDigest, computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal, TRUST_LABELS, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const MAX_ITEMS = 1000;
const OPEN_LABELS = ['not checked', 'my link', 'working'];
const entryPrefix = (kind, noteId) => `${kind}/${encodeURIComponent(noteId)}/`;
const newEntry = (kind, noteId) => `${entryPrefix(kind, noteId)}${crypto.randomUUID()}`;

/** The words on screen are fingerprinted, so a check can cover only what was seen. Every change gives a new one. */
export const withFingerprint = (node) => ({ ...node, fingerprint: computeConfirmDigest(node) });

/** The change log without the names of tick entries, for an assistant, which may not know what the user ticked. */
export const withoutTicks = (revisions) =>
  revisions.map((r) => (/^(?:un)?check\//.test(r.tx_id) ? { ...r, tx_id: null } : r));

function humanCtx(raw = {}) {
  assertActorAllowed(raw.actorKind || 'human', { privileged: true });
  return { actorKind: 'human', actorId: raw.actorId || 'human', source: raw.source || 'host', now: nowUtcZ() };
}

function readItems(items) {
  if (!Array.isArray(items) || items.length === 0) throw new Refusal('schema', 'items must be a list of notes.');
  if (items.length > MAX_ITEMS) throw new Refusal('oversized', `At most ${MAX_ITEMS} items can be checked at once.`);
  const byId = new Map();
  for (const it of items) {
    if (!isPlainObject(it) || typeof it.id !== 'string' || typeof it.fingerprint !== 'string') {
      throw new Refusal('schema', 'Each item needs an id and a fingerprint.');
    }
    byId.set(it.id, it.fingerprint);
  }
  return byId;
}

const liveNode = (db, id) => db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id) || null;

function requireNote(db, noteId) {
  const note = typeof noteId === 'string' ? liveNode(db, noteId) : null;
  if (!note) throw new Refusal('not_found', `Note not found: ${String(noteId)}`);
  return note;
}

/** The latest entry that checked a record, whoever or whatever made it. */
const latestCheck = (db, id) =>
  db
    .prepare(
      `SELECT * FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND pinned_reason = 'official'
       ORDER BY rev_id DESC LIMIT 1`,
    )
    .get(id) || null;

const parse = (raw) => {
  try {
    const v = JSON.parse(raw || '{}');
    return isPlainObject(v) ? v : null;
  } catch {
    return null;
  }
};

/** A record that keeps its own copy of the check gets the same one, and a new version, so an older save is refused. */
function copyCheck(record, label, verifiedAt) {
  if (!record || (record.rev === undefined && record.trust_status === undefined)) return record;
  const { verifiedAt: _a, verified_at: _b, ...rest } = record;
  return {
    ...rest,
    trust_status: label,
    ...(TRUST_LABELS.includes(rest.status) ? { status: label } : {}),
    ...(verifiedAt ? { verifiedAt } : {}),
    ...(Number.isInteger(rest.rev) ? { rev: rest.rev + 1 } : {}),
  };
}

function copiesOf(node, label, verifiedAt) {
  const content = parse(node.content_json);
  const props = parse(node.properties_json);
  return {
    content_json: content ? canonicalJson(copyCheck(content, label, verifiedAt)) : node.content_json,
    properties_json: isPlainObject(props?._lens_meta)
      ? canonicalJson({ ...props, _lens_meta: copyCheck(props._lens_meta, label, verifiedAt) })
      : node.properties_json,
  };
}

function saveCheck(db, ctx, node, { label, verifiedAt, entry }) {
  const next = {
    ...node,
    ...copiesOf(node, label, verifiedAt),
    trust_status: label,
    verified_at: verifiedAt,
    updated_by_kind: ctx.actorKind,
    updated_at: ctx.now,
    rev: node.rev + 1,
  };
  const on = label === 'official';
  db.prepare(
    `UPDATE nodes SET trust_status = ?, verified_at = ?, content_json = ?, properties_json = ?,
     updated_by_kind = ?, updated_at = ?, rev = rev + 1 WHERE id = ?`,
  ).run(label, verifiedAt, next.content_json, next.properties_json, ctx.actorKind, ctx.now, node.id);
  logRevision(db, {
    txId: entry,
    recordRev: next.rev,
    tableName: 'nodes',
    recordId: node.id,
    op: 'update',
    diff: computeFieldDiffs(node, next, ['trust_status', 'verified_at', 'content_json', 'properties_json']),
    pinnedReason: on ? 'official' : null,
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
    trustStatus: label,
    confirmDigest: on ? computeConfirmDigest(node) : null,
    verifiedAt: on ? verifiedAt : null,
  });
}

/** What a diff says a field was before, or undefined when the field is not in it. */
function valueBefore(revision, field) {
  const diff = JSON.parse(revision?.diff_json || '[]');
  return Array.isArray(diff) ? diff.find((d) => d.path === `/${field}`)?.before : undefined;
}

function labelBefore(revision) {
  const label = valueBefore(revision, 'trust_status');
  return OPEN_LABELS.includes(label) ? label : 'not checked';
}

/** Checks each item that still says what was on screen, all or nothing, and lists the ones that have changed. */
export function checkItems(studioDb, { noteId, items }, rawCtx) {
  const ctx = humanCtx(rawCtx);
  const wanted = readItems(items);
  return studioDb.writeImmediate((db) => {
    requireNote(db, noteId);
    const entry = newEntry('check', noteId);
    const out = { entry, checked: [], already: [], changed: [] };
    for (const [id, fingerprint] of wanted) {
      const node = liveNode(db, id);
      if (!node || computeConfirmDigest(node) !== fingerprint) out.changed.push(id);
      else if (node.trust_status === 'official') out.already.push(id);
      else {
        saveCheck(db, ctx, node, { label: 'official', verifiedAt: ctx.now, entry });
        out.checked.push(id);
      }
    }
    return out;
  }).result;
}

/** The items whose check came from this note's tick, and still stands. */
export function listChecksOf(studioDb, noteId, db = studioDb.db) {
  const prefix = entryPrefix('check', noteId);
  return db
    .prepare(`SELECT DISTINCT record_id AS id FROM revisions WHERE table_name = 'nodes' AND tx_id >= ? AND tx_id < ?`)
    .all(prefix, `${prefix}~`)
    .map((r) => r.id)
    .filter((id) => liveNode(db, id)?.trust_status === 'official' && latestCheck(db, id)?.tx_id.startsWith(prefix));
}

/**
 * Takes checks off. With `items`, just those, if they still say what was on screen. Without, the checks that this
 * note's own tick added, or the ones of them named in `ids`.
 */
export function uncheckItems(studioDb, { noteId, items = null, ids = null }, rawCtx) {
  const ctx = humanCtx(rawCtx);
  const wanted = items ? readItems(items) : null;
  if (ids !== null && !Array.isArray(ids)) throw new Refusal('schema', 'ids must be a list.');
  return studioDb.writeImmediate((db) => {
    requireNote(db, noteId);
    const entry = newEntry('uncheck', noteId);
    const out = { entry, unchecked: [], changed: [] };
    const targets = wanted ? [...wanted.keys()] : listChecksOf(studioDb, noteId, db);
    for (const id of targets) {
      if (ids && !ids.includes(id)) continue;
      const node = liveNode(db, id);
      if (!node || (wanted && computeConfirmDigest(node) !== wanted.get(id))) out.changed.push(id);
      else if (node.trust_status === 'official') {
        saveCheck(db, ctx, node, { label: labelBefore(latestCheck(db, id)), verifiedAt: null, entry });
        out.unchecked.push(id);
      }
    }
    return out;
  }).result;
}

/** Undoes a take-off: each check returns with its own date and entry, unless the item has changed since. */
export function restoreChecks(studioDb, { entry }, rawCtx) {
  const ctx = humanCtx(rawCtx);
  if (typeof entry !== 'string' || !entry.startsWith('uncheck/')) {
    throw new Refusal('schema', 'entry must name checks that were taken off.');
  }
  return studioDb.writeImmediate((db) => {
    const rows = db.prepare(`SELECT * FROM revisions WHERE table_name = 'nodes' AND tx_id = ?`).all(entry);
    if (rows.length === 0) throw new Refusal('not_found', 'Those checks are not in the change log.');
    const out = { checked: [], changed: [] };
    for (const row of rows) {
      const node = liveNode(db, row.record_id);
      if (!node || node.rev !== row.record_rev) out.changed.push(row.record_id);
      else {
        const verifiedAt = valueBefore(row, 'verified_at') || ctx.now;
        const first = latestCheck(db, node.id)?.tx_id || newEntry('check', node.id);
        saveCheck(db, ctx, node, { label: 'official', verifiedAt, entry: first });
        out.checked.push(node.id);
      }
    }
    return out;
  }).result;
}
