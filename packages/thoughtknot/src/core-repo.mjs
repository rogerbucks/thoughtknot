// Typed Core Repository over StudioSqliteDb (#3115 Slice 2).
// Enforces soft-deletes, app-controlled soft-cascade, fail-closed actor_kind write gates,
// declarative query validation, hybrid datasets, and unified revision logging.

import crypto from 'node:crypto';
import { agreeWithRowOnWrite, applyOfficialDemotion, sameColumn } from './checked-records.mjs';
import { assertLensNoData, validateNodeFields } from './core-constraints.mjs';
import { isByUser } from './core-data-log.mjs';
import { dropPaste, holdPaste, listPastes } from './core-data-paste.mjs';
import { readLinks } from './core-data-links-read.mjs';
import { readData } from './core-data-read.mjs';
import { notesThatGo, rowOfNote } from './core-data-notes.mjs';
import { changeData, orBusy } from './core-data-requests.mjs';
import { deleteNode } from './core-repo-bin.mjs';
import {
  attachBlobToNodeRecord,
  createEdgeRecord,
  createInkStrokeBatch,
  createPlacementRecord,
  createSnapshotRecord,
  createSpanRecord,
  createViewOverrideRecord,
  registerBlobRecord,
  setNodeGoalsRecord,
} from './core-repo-entities.mjs';
import { createTimelineCue } from './core-repo-timeline-cues.mjs';
import { createTimelineTrack } from './core-repo-timelines.mjs';
import {
  assertHex64,
  assertUtcZ,
  canonicalJson,
  computeConfirmDigest,
  computeFieldDiffs,
  nowUtcZ,
  sha256Canonical,
  toJsonStr,
  validateDeclarativeQuery,
} from './core-repo-helpers.mjs';
import { keepComment, keepFromBin } from './core-repo-comments.mjs';
import { keepOrigin } from './core-repo-origin.mjs';
import { keepPlaces } from './core-repo-places.mjs';
import { partAfter } from './core-repo-parts.mjs';
import { NODE_EDITABLE_FIELDS, NODE_SUBSTANTIVE_FIELDS, validateContentMediaBlocks } from './core-security.mjs';
import { validateMediaBlocks } from './core-repo-multimedia-ink.mjs';
import { keepClashes, onTopOf } from './core-repo-several.mjs';
import { compactRevisions, listRevisions, logRevision, purgeRecord } from './core-revisions.mjs';
import { refuseMark } from './marked-private.mjs';
import { Refusal, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { followPlans } from './core-repo-plans.mjs';
import { differsInTicksOnly, refuseTicks } from './to-do-checks.mjs';

const NODE_EDITABLE = NODE_EDITABLE_FIELDS;

/** Ticking a to-do is not a change of what the user checked (#3452). */
const sameButTicks = (name, before, after) =>
  sameColumn(name, before, after) || (name === 'content_json' && differsInTicksOnly(before, after));

export class CoreRepository {
  constructor(studioDb) {
    this.studioDb = studioDb;
    this.privacyTier = studioDb.privacyTier;
  }

  _ctx(ctx = {}) {
    const actorKind = ctx.actorKind || 'human';
    assertActorAllowed(actorKind);
    return {
      actorKind,
      actorId: ctx.actorId || actorKind,
      source: ctx.source || 'host',
      now: ctx.now ? assertUtcZ(ctx.now, 'now') : nowUtcZ(),
      txId: ctx.txId || crypto.randomUUID(),
      confirmDigest: ctx.confirmDigest ?? null,
      coalesceWindowMs: ctx.coalesceWindowMs || 0,
      isRevStated: ctx.isRevStated === true,
      allowSystemPromotion: Boolean(ctx.allowSystemPromotion),
    };
  }

  _refuseMark(next, before) {
    if (this.privacyTier !== 'tier1_private') refuseMark(next, before);
  }

  createNode(input, rawCtx = {}) {
    const ctx = this._ctx(rawCtx);
    const id = input.id || `node-${crypto.randomUUID()}`;
    if (!isSafeId(id)) throw new Refusal('schema', `Invalid node id: ${String(id)}`);
    const trustStatus = input.trust_status || 'not checked';
    if (trustStatus !== 'not checked') assertActorAllowed(ctx.actorKind, { privileged: true });
    if (input.source_query !== undefined && input.source_query !== null) {
      assertActorAllowed(ctx.actorKind, { privileged: true });
      validateDeclarativeQuery(input.source_query, input.query_grammar, { privacyTier: this.privacyTier });
    }
    const contentJson = toJsonStr(input.content_json, '{}');
    assertLensNoData(input.role, contentJson);
    validateContentMediaBlocks(contentJson, this.privacyTier, validateMediaBlocks);
    this._refuseMark([{ privacy_tier: input.privacy_tier }, contentJson, input.properties_json]);

    const row = {
      id,
      role: input.role,
      kind: input.kind,
      title: input.title ?? '',
      topic: input.topic,
      context_id: input.context_id ?? null,
      privacy_tier: this.privacyTier,
      lifecycle_status: input.lifecycle_status || 'active',
      trust_status: trustStatus,
      verified_at: input.verified_at ?? (trustStatus === 'official' ? ctx.now : null),
      default_layout: input.default_layout ?? null,
      default_chrome: input.default_chrome ?? null,
      nesting_style: input.nesting_style ?? null,
      source_query: input.source_query ?? null,
      query_grammar: input.query_grammar ?? null,
      inspector_binding: input.inspector_binding ?? null,
      inspector_hint: input.inspector_hint !== undefined ? toJsonStr(input.inspector_hint, null) : null,
      representations: toJsonStr(input.representations, '{}'),
      content_json: contentJson,
      properties_json: toJsonStr(input.properties_json, '{}'),
      persistence: input.persistence || 'saved',
      bin_state: input.bin_state || 'open',
      closed_at: input.closed_at ?? null,
      expires_at: input.expires_at ?? null,
      created_by_kind: ctx.actorKind,
      updated_by_kind: ctx.actorKind,
      valid_from: input.valid_from ?? null,
      valid_to: input.valid_to ?? null,
      rev: 1,
      created_at: ctx.now,
      updated_at: ctx.now,
    };

    if (ctx.actorKind === 'ai') agreeWithRowOnWrite(row, row);
    validateNodeFields(row, { actorKind: ctx.actorKind, source: ctx.source });
    if (trustStatus === 'official') {
      const expected = computeConfirmDigest(row);
      if (!ctx.confirmDigest || assertHex64(ctx.confirmDigest, 'confirmDigest') !== expected) {
        throw new Refusal('aborted', 'Official promotion requires a matching canonical 64-hex confirm_digest.');
      }
    }

    return this.studioDb.writeImmediate((db) => {
      db.prepare(
        `INSERT INTO nodes (
          id, role, kind, title, topic, context_id, privacy_tier, lifecycle_status, trust_status, verified_at,
          default_layout, default_chrome, nesting_style, source_query, query_grammar, inspector_binding,
          inspector_hint, representations, content_json, properties_json, persistence, bin_state,
          closed_at, expires_at, created_by_kind, updated_by_kind, valid_from, valid_to, rev, created_at, updated_at
        ) VALUES (
          @id, @role, @kind, @title, @topic, @context_id, @privacy_tier, @lifecycle_status, @trust_status, @verified_at,
          @default_layout, @default_chrome, @nesting_style, @source_query, @query_grammar, @inspector_binding,
          @inspector_hint, @representations, @content_json, @properties_json, @persistence, @bin_state,
          @closed_at, @expires_at, @created_by_kind, @updated_by_kind, @valid_from, @valid_to, @rev, @created_at, @updated_at
        )`,
      ).run(row);
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'snapshot',
        recordRev: 1,
        tableName: 'nodes',
        recordId: id,
        op: 'insert',
        diff: row,
        pinnedReason: trustStatus === 'official' ? 'official' : null,
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
        trustStatus,
        confirmDigest: trustStatus === 'official' ? ctx.confirmDigest : null,
        verifiedAt: row.verified_at,
      });
      return db.prepare('SELECT * FROM nodes WHERE id = ?').get(id);
    }).result;
  }

  getNode(id, { includeDeleted = false } = {}) {
    const sql = includeDeleted
      ? 'SELECT * FROM nodes WHERE id = ?'
      : 'SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL';
    return this.studioDb.db.prepare(sql).get(id) || null;
  }

  queryNodes(query, grammar, opts = {}) {
    const compiled = validateDeclarativeQuery(query, grammar, { ...opts, privacyTier: this.privacyTier });
    const part = partAfter(opts.after, compiled.orderSql);
    return this.studioDb.db
      .prepare(`SELECT * FROM nodes WHERE ${compiled.whereSql}${part.where} ${part.order} LIMIT ?`)
      .all(...compiled.params, ...part.params, compiled.limit);
  }

  updateNode(id, expectedRev, patch, rawCtx = {}) {
    const ctx = this._ctx(rawCtx);
    const existing = this.getNode(id);
    if (!existing) throw new Refusal('not_found', `Node not found: ${id}`);
    const isBehind = existing.rev !== expectedRev;
    const late = isBehind ? onTopOf(this.studioDb.db, existing, expectedRev, patch || {}, ctx) : null;

    const updates = {};
    for (const [k, v] of Object.entries(late?.patch ?? (patch || {}))) {
      if (!NODE_EDITABLE.has(k)) throw new Refusal('schema', `Field "${k}" is not editable on nodes.`);
      updates[k] = ['content_json', 'properties_json', 'representations', 'inspector_hint'].includes(k)
        ? toJsonStr(v, k === 'inspector_hint' ? null : '{}')
        : v;
    }

    if ('trust_status' in updates && updates.trust_status !== existing.trust_status) {
      assertActorAllowed(ctx.actorKind, { privileged: true });
      if (updates.trust_status === 'official') {
        const expectedDigest = computeConfirmDigest(existing);
        if (!ctx.confirmDigest || assertHex64(ctx.confirmDigest, 'confirmDigest') !== expectedDigest) {
          throw new Refusal('aborted', 'Official promotion requires a matching canonical 64-hex confirm_digest.');
        }
        updates.verified_at = updates.verified_at || ctx.now;
      }
    }
    if ('persistence' in updates && existing.persistence === 'ephemeral' && updates.persistence === 'saved') {
      if (!ctx.allowSystemPromotion) assertActorAllowed(ctx.actorKind, { privileged: true });
    }
    if ('source_query' in updates || 'query_grammar' in updates) {
      assertActorAllowed(ctx.actorKind, { privileged: true });
      const nextQ = 'source_query' in updates ? updates.source_query : existing.source_query;
      const nextG = 'query_grammar' in updates ? updates.query_grammar : existing.query_grammar;
      if (nextQ !== null) validateDeclarativeQuery(nextQ, nextG, { privacyTier: this.privacyTier });
    }
    if ('representations' in updates) {
      // The user would see another file under the name of this item.
      const [was, now] = [existing, updates].map((row) => JSON.parse(row.representations || '{}')?.original);
      if (was !== now) assertActorAllowed(ctx.actorKind, { privileged: true });
    }
    if ('content_json' in updates) {
      assertLensNoData(existing.role, updates.content_json);
      validateContentMediaBlocks(updates.content_json, this.privacyTier, validateMediaBlocks);
    }
    this._refuseMark(
      [updates.content_json, updates.properties_json],
      [existing.content_json, existing.properties_json],
    );
    keepOrigin(existing, updates);
    keepComment(this.studioDb.db, existing, updates, ctx);
    if (ctx.actorKind !== 'human') refuseTicks(existing, updates);
    const isSame = ctx.actorKind === 'human' ? sameButTicks : sameColumn;
    applyOfficialDemotion(existing, updates, NODE_SUBSTANTIVE_FIELDS, ctx.source !== 'mcp_core', isSame);
    if (ctx.actorKind === 'ai') agreeWithRowOnWrite(updates, { ...existing, ...updates }, existing);

    const next = {
      ...existing,
      ...updates,
      updated_by_kind: ctx.actorKind,
      updated_at: ctx.now,
      rev: existing.rev + 1,
    };
    validateNodeFields(next, { actorKind: ctx.actorKind, before: existing, source: ctx.source });
    const diffs = computeFieldDiffs(existing, next, Object.keys(updates));
    const setCols = [...Object.keys(updates), 'updated_by_kind', 'updated_at'];
    const isOfficial = updates.trust_status === 'official' && existing.trust_status !== 'official';

    return this.studioDb.writeImmediate((db) => {
      const info = db
        .prepare(
          `UPDATE nodes SET ${setCols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1 WHERE id = ? AND rev = ? AND deleted_at IS NULL`,
        )
        .run(...setCols.map((c) => next[c]), id, existing.rev);
      if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch on nodes/${id}.`);
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'diff',
        recordRev: next.rev,
        tableName: 'nodes',
        recordId: id,
        op: 'update',
        diff: diffs,
        pinnedReason: isOfficial ? 'official' : null,
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
        trustStatus: next.trust_status,
        confirmDigest: isOfficial ? ctx.confirmDigest : null,
        verifiedAt: isOfficial ? next.verified_at : null,
        coalesceWindowMs: isOfficial ? 0 : ctx.coalesceWindowMs,
        fromRev: ctx.isRevStated ? expectedRev : null,
      });
      if (late) keepClashes(db, next, { from: expectedRev, clashes: late.clashes, ctx });
      followPlans(this, db, { before: existing, after: next }, ctx);
      if (differsInTicksOnly(existing.content_json, next.content_json))
        keepPlaces(db, { before: existing, after: next }, this.privacyTier, ctx);
      return db.prepare('SELECT * FROM nodes WHERE id = ?').get(id);
    }).result;
  }

  /** Hides a node with everything that goes with it, as one entry. Its contents move up (#3359). */
  softDeleteNode(id, rawCtx = {}) {
    const ctx = this._ctx(rawCtx);
    const expectedRev = rawCtx.expectedRev ?? null;
    if (expectedRev !== null && (!Number.isInteger(expectedRev) || expectedRev < 1)) {
      throw new Refusal('precondition', 'expectedRev must be a positive integer.');
    }
    keepFromBin(this.studioDb.db, this.getNode(id), ctx);
    return deleteNode(this.studioDb, id, ctx, expectedRev);
  }

  createEdge(input, rawCtx = {}) {
    return createEdgeRecord(this.studioDb, input, this._ctx(rawCtx));
  }

  createPlacement(input, rawCtx = {}) {
    return createPlacementRecord(this.studioDb, input, this._ctx(rawCtx));
  }

  createSnapshot(input, rawCtx = {}) {
    return createSnapshotRecord(this.studioDb, input, this._ctx(rawCtx));
  }

  createSpan(input, rawCtx = {}) {
    return createSpanRecord(this.studioDb, input, this._ctx(rawCtx));
  }
  createInkStrokes(strokes, rawCtx = {}) {
    return createInkStrokeBatch(this.studioDb, strokes, this._ctx(rawCtx));
  }
  createTimelineTrack(input, rawCtx = {}) {
    return createTimelineTrack(this.studioDb, input, this._ctx(rawCtx));
  }
  createTimelineCue(input, rawCtx = {}) {
    return createTimelineCue(this.studioDb, input, this._ctx(rawCtx));
  }
  createViewOverride(input, rawCtx = {}) {
    return createViewOverrideRecord(this.studioDb, input, this._ctx(rawCtx));
  }
  registerBlob(blob, rawCtx = {}) {
    return registerBlobRecord(this.studioDb, blob, this._ctx(rawCtx));
  }
  attachBlobToNode(nodeId, blobId, rawCtx = {}) {
    this._ctx(rawCtx);
    return attachBlobToNodeRecord(this.studioDb, nodeId, blobId);
  }
  setNodeGoals(nodeId, goalIds, rawCtx = {}) {
    this._ctx(rawCtx);
    return setNodeGoalsRecord(this.studioDb, nodeId, goalIds);
  }
  /** Data tables are for the user until assistants have a tool for them (#3542). Whoever calls says who is asking. */
  _dataCtx(rawCtx) {
    if (!rawCtx?.actorKind) throw new Refusal('forbidden', 'Say who is asking.');
    const ctx = this._ctx(rawCtx);
    if (!isByUser(ctx.actorKind, ctx.actorId)) assertActorAllowed(ctx.actorKind, { privileged: true });
    return ctx;
  }
  /** Changes data tables by named requests. */
  changeData(call, rawCtx) {
    return changeData(this, call, this._dataCtx(rawCtx));
  }
  readData(id, opts, rawCtx) {
    this._dataCtx(rawCtx);
    return readData(this.studioDb, id, opts);
  }
  /** The row that a note is of, the notes that would go with some rows of a table, or what was asked about `links`. */
  readRowNotes({ note, table, rows, links }, rawCtx) {
    this._dataCtx(rawCtx);
    if (links) return readLinks(this.studioDb, links);
    return note ? rowOfNote(this.studioDb, note) : notesThatGo(this.studioDb, table, rows);
  }
  holdPaste(input, rawCtx) {
    const ctx = this._dataCtx(rawCtx);
    return orBusy(() => holdPaste(this.studioDb, input, ctx));
  }
  listPastes(rawCtx) {
    return listPastes(this.studioDb, this._dataCtx(rawCtx));
  }
  dropPaste(input, rawCtx) {
    const ctx = this._dataCtx(rawCtx);
    return orBusy(() => dropPaste(this.studioDb, input, ctx));
  }
  listRevisions(opts) {
    return listRevisions(this.studioDb, opts);
  }
  compactRevisions(opts) {
    return compactRevisions(this.studioDb, opts);
  }
  purgeRecord(opts) {
    return purgeRecord(this.studioDb, opts);
  }
}

export { canonicalJson, computeConfirmDigest, sha256Canonical, validateDeclarativeQuery };
