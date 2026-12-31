// App-only MCP write tool handlers (save, restore, delete) for Tier 2 research (#3213).
import { Refusal, TRUST_LABELS, isPlainObject, isSafeId } from './schema.mjs';
import { assertValidTargetParent, upsertAutoItemPlacement } from './placement-auto.mjs';
import { assertLiveMissionWrite, readLiveOrLocalGet } from './sqlcipher-adapter.mjs';
import { placeItem } from './core-repo-move.mjs';
import { needNewest, startOf, versionOf } from './core-repo-several.mjs';
import { isMerged, whoWrites } from './who-writes.mjs';
import { resolveVaultNodeId } from './sqlite-vault-links.mjs';
import { APP_WRITABLE_COLLECTIONS, LIVE_MISSION_STORES, ZONE } from './mcp-tools-schema.mjs';

const okRes = (id, text, structuredContent) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent },
});

function resolveWriteActor(ctx) {
  return ctx.actorKind === 'human' ? 'human' : 'ai';
}

/** Without the window's pass, these tools were called by an assistant, so what they save is an assistant's. */
const sourceOf = (ctx) => (ctx.isAppWindow ? 'mcp_app' : 'ai');

const labelOf = (record) =>
  [record?.trust_status, record?.status].find((label) => TRUST_LABELS.includes(label)) ?? 'not checked';

/** Only the user says how far something can be trusted. An assistant may send back the label that is there. */
function assertLabelsFrom(before, record) {
  const had = labelOf(before);
  for (const label of [record.trust_status, record.status]) {
    if (TRUST_LABELS.includes(label) && label !== 'not checked' && label !== had) {
      throw new Refusal('trust', `Only the user can mark something "${label}".`);
    }
  }
}

/** The plain note that the user puts an item in, if it is one. It opens up to hold the item, as on the note page. */
function plainNoteFor(ctx, parentId) {
  const repo = ctx.isAppWindow && ctx.store.isSqliteBacked ? ctx.store.coordinator?.researchRepo : null;
  const db = repo?.studioDb.db;
  const noteId = db ? resolveVaultNodeId(db, parentId) : null;
  const row = noteId && db.prepare('SELECT role FROM nodes WHERE id = ?').get(noteId);
  return row?.role === 'element' ? { repo, noteId } : null;
}

function putInPlainNote({ repo, noteId }, itemId, ctx) {
  const childId = resolveVaultNodeId(repo.studioDb.db, `items/${itemId}`);
  placeItem(repo, { parent_id: noteId, child_id: childId }, { actorKind: 'human', source: sourceOf(ctx) });
}

async function handleAppSaveTool(id, args, ctx) {
  const { store, sqlcipherAdapter, ensureStarterTopic, recordJournal, collectSnapshot } = ctx;
  const col = String(args.collection || '');
  if (!APP_WRITABLE_COLLECTIONS.has(col)) throw new Refusal('schema', `App save not supported for collection: ${col}`);
  const rec = args.record;
  if (!isPlainObject(rec) || !rec.id) throw new Refusal('schema', 'record with id is required.');
  const before =
    LIVE_MISSION_STORES.includes(col) && sqlcipherAdapter
      ? await readLiveOrLocalGet(ctx, ZONE, col, String(rec.id))
      : store.get(ZONE, col, String(rec.id));
  const alreadyOfficial = (before?.trust_status ?? before?.status) === 'official';
  const incomingOfficial = rec.status === 'official' || rec.trust_status === 'official';
  if (incomingOfficial && !alreadyOfficial) {
    throw new Refusal('trust', 'Confirm official records in the local ThoughtKnot host bar (127.0.0.1:8787).');
  }
  if (!ctx.isAppWindow) assertLabelsFrom(before, rec);
  const start = before && versionOf(before) ? startOf(String(rec.id)) : undefined;
  if (LIVE_MISSION_STORES.includes(col)) assertLiveMissionWrite(col, sqlcipherAdapter, ctx.sqlcipherConfigured);
  if (sqlcipherAdapter && LIVE_MISSION_STORES.includes(col)) {
    const { id: recId, etag: ownEtag, store: _st, rev: _rev, ...patchBody } = rec;
    const recEtag = start === undefined ? ownEtag : `rev:${start}`;
    const actorKind = resolveWriteActor(ctx, args);
    const safeId = isSafeId(String(recId)) ? String(recId) : null;
    const reason = String(args.reason || `${recEtag ? 'Updated' : 'Created'} ${col}/${recId} from ThoughtKnot`);
    const saved = recEtag
      ? await sqlcipherAdapter.patch({
          zone: ZONE,
          store: col,
          id: String(recId),
          patch: patchBody,
          expectedEtag: String(recEtag),
          isRevStated: start !== undefined,
          reason,
          actorKind,
        })
      : await sqlcipherAdapter.create({
          zone: ZONE,
          store: col,
          payload: safeId ? { ...patchBody, id: safeId } : patchBody,
          reason,
          actorKind,
        });
    const savedId = String(saved?.itemId || saved?.item?.id || recId);
    const after = saved?.item?.payload ? { ...saved.item.payload, id: savedId } : rec;
    recordJournal({
      collection: col,
      recordId: savedId,
      action: recEtag ? 'update' : 'create',
      before,
      after,
      summary: reason,
    });
    return okRes(id, `Saved ${col}/${savedId} to encrypted SQLCipher.`, await collectSnapshot(rec.topic || null));
  }
  const explicitParentId =
    col === 'items' && (args.parent_id || rec.parent_id) ? String(args.parent_id || rec.parent_id) : null;
  const plainNote = explicitParentId ? plainNoteFor(ctx, explicitParentId) : null;
  if (explicitParentId && !plainNote)
    assertValidTargetParent(store, { zone: ZONE, parentId: explicitParentId, childId: String(rec.id) });
  else if (!explicitParentId && col !== 'topics' && rec.topic) ensureStarterTopic(String(rec.topic));
  const saved = store.save({ zone: ZONE, collection: col, id: String(rec.id), record: rec, source: sourceOf(ctx) });
  if (plainNote) putInPlainNote(plainNote, String(rec.id), ctx);
  else if (col === 'items' && (rec.topic || explicitParentId)) {
    upsertAutoItemPlacement(store, {
      zone: ZONE,
      itemId: String(rec.id),
      topic: rec.topic ? String(rec.topic) : null,
      parentId: explicitParentId,
      x: rec.x,
      y: rec.y,
      orderIdx: args.order_idx ?? rec.order_idx,
      source: sourceOf(ctx),
      ensureStarterTopic,
    });
  }
  const summary = String(args.reason || (before ? `Updated ${col}/${rec.id}` : `Created ${col}/${rec.id}`));
  recordJournal({
    collection: col,
    recordId: String(rec.id),
    action: before ? 'update' : 'create',
    before,
    after: isMerged() ? saved.record : rec,
    summary,
  });
  return okRes(id, `Saved ${col}/${rec.id}.`, await collectSnapshot(rec.topic || null));
}

export async function handleAppWriteTools(id, toolName, args, ctx) {
  const { store, sqlcipherAdapter, recordJournal, collectSnapshot } = ctx;
  if (toolName === 'thoughtknot_app_save') return handleAppSaveTool(id, args, ctx);
  if (toolName === 'thoughtknot_app_restore') {
    const ver = store.get(ZONE, 'journal', String(args.versionId || ''));
    if (!ver || !ver.before || !APP_WRITABLE_COLLECTIONS.has(ver.collection))
      throw new Refusal('not_found', `Restorable version snapshot not found: ${String(args.versionId)}`);
    const isLiveMission = LIVE_MISSION_STORES.includes(ver.collection);
    if (isLiveMission) assertLiveMissionWrite(ver.collection, sqlcipherAdapter, ctx.sqlcipherConfigured);
    const current =
      sqlcipherAdapter && isLiveMission
        ? await readLiveOrLocalGet(ctx, ZONE, ver.collection, ver.recordId)
        : store.get(ZONE, ver.collection, ver.recordId);
    if (current && versionOf(current)) {
      // An older version replaces all of the note, so nothing that came after it may be missed.
      const { starts } = whoWrites();
      // The version is of the record, so that is what a refusal has to name.
      const name = `${ver.collection}/${ver.recordId}`;
      starts?.set(name, starts.get(ver.id) ?? null);
      needNewest(current, name);
      starts?.set(ver.recordId, versionOf(current));
    }
    const restored = { ...ver.before, rev: Math.max(Number(current?.rev || 0), Number(ver.before.rev || 0)) + 1 };
    const label = labelOf(restored);
    if (label === 'official' || (!ctx.isAppWindow && label !== labelOf(current))) {
      restored.trust_status = 'not checked';
      if (TRUST_LABELS.includes(restored.status)) restored.status = 'not checked';
      delete restored.verifiedAt;
      delete restored.verified_at;
    }
    const summary = `Restored ${ver.collection}/${ver.recordId} from ${ver.id}`;
    if (sqlcipherAdapter && isLiveMission) {
      const { id: _id, etag: _etag, store: _st, rev: _rev, ...patchBody } = restored;
      const actorKind = resolveWriteActor(ctx, args);
      if (current && !current.etag) {
        throw new Refusal(
          'precondition',
          `expectedEtag is required to restore live SQLCipher record ${ver.collection}/${ver.recordId}.`,
        );
      }
      const saved = current
        ? await sqlcipherAdapter.patch({
            zone: ZONE,
            store: ver.collection,
            id: ver.recordId,
            patch: patchBody,
            expectedEtag: String(current.etag),
            reason: summary,
            actorKind,
          })
        : await sqlcipherAdapter.create({
            zone: ZONE,
            store: ver.collection,
            payload: { ...patchBody, id: ver.recordId },
            reason: summary,
            actorKind,
          });
      const savedId = String(saved?.itemId || saved?.item?.id || ver.recordId);
      const after = saved?.item?.payload ? { ...saved.item.payload, id: savedId } : { ...restored, id: savedId };
      recordJournal({
        collection: ver.collection,
        recordId: savedId,
        action: 'restore',
        before: current,
        after,
        summary,
      });
      return okRes(
        id,
        `Restored ${ver.collection}/${savedId} from ${ver.id} in encrypted SQLCipher.`,
        await collectSnapshot(after.topic || null),
      );
    }
    store.save({
      zone: ZONE,
      collection: ver.collection,
      id: ver.recordId,
      record: restored,
      source: sourceOf(ctx),
    });
    recordJournal({
      collection: ver.collection,
      recordId: ver.recordId,
      action: 'restore',
      before: current,
      after: restored,
      summary,
    });
    return okRes(id, `${summary}.`, await collectSnapshot(restored.topic || null));
  }
  if (toolName === 'thoughtknot_app_delete') {
    const col = String(args.collection || '');
    if (!APP_WRITABLE_COLLECTIONS.has(col) || col === 'topics')
      throw new Refusal('schema', `App delete not supported for collection: ${col}`);
    if (LIVE_MISSION_STORES.includes(col)) assertLiveMissionWrite(col, sqlcipherAdapter, ctx.sqlcipherConfigured);
    if (sqlcipherAdapter && LIVE_MISSION_STORES.includes(col)) {
      if (!args.expectedEtag)
        throw new Refusal(
          'precondition',
          `expectedEtag is required to delete live SQLCipher record ${col}/${String(args.id || '')}.`,
        );
      const delId = String(args.id || '');
      // A deleted item is in the bin with its words, and nowhere else (#3359). Only a store with no bin needs a copy here.
      const before = sqlcipherAdapter.repo ? null : await readLiveOrLocalGet(ctx, ZONE, col, delId);
      await sqlcipherAdapter.remove({
        zone: ZONE,
        store: col,
        id: delId,
        expectedEtag: String(args.expectedEtag),
        reason: 'Deleted from ThoughtKnot',
        actorKind: resolveWriteActor(ctx, args),
      });
      if (before)
        recordJournal({
          collection: col,
          recordId: delId,
          action: 'delete',
          before,
          after: null,
          summary: `Deleted ${col}/${delId}`,
        });
      return okRes(id, `Deleted ${col}/${delId} from encrypted SQLCipher.`, await collectSnapshot());
    }
    const before = store.get(ZONE, col, String(args.id || ''));
    store.delete(ZONE, col, String(args.id || ''), { actorKind: ctx.isAppWindow ? 'human' : 'ai' });
    // A link or a place is not in the bin, and the older file-based store has none, so the last version is kept here.
    if (before && (!store.isSqliteBacked || ['relations', 'placements'].includes(col)))
      recordJournal({
        collection: col,
        recordId: String(args.id || ''),
        action: 'delete',
        before,
        after: null,
        summary: `Deleted ${col}/${String(args.id || '')}`,
      });
    return okRes(id, `Deleted ${col}/${args.id}.`, await collectSnapshot());
  }
  return null;
}
