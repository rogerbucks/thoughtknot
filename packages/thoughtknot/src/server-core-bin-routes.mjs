// HTTP routes for the bin (#3359). An assistant is refused on all of them, so it never learns what the bin holds.
import path from 'node:path';
import { foldersWithBackups } from './backup-folders.mjs';
import { copiesLost, copiesUnused } from './core-data-copies-kept.mjs';
import { copiesOfBin } from './core-data-copies.mjs';
import { emptyBin, frozenCopiesOfBin, goOnEmptying, removeWaitingFiles } from './core-repo-bin-empty.mjs';
import { listBin, listNotInAnyNote } from './core-repo-bin-lists.mjs';
import { listFields } from './core-repo-fields.mjs';
import { viewsOfBin } from './core-view-source.mjs';
import { putBackNode } from './core-repo-bin.mjs';
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { foldersOf } from './stored-files.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

/** The list, with what the user needs to know before emptying it. Files left from last time are tried again. */
function readBin(studioDb, limit) {
  removeWaitingFiles(studioDb, foldersOf(studioDb));
  goOnEmptying(studioDb);
  const backups = foldersWithBackups(path.dirname(path.resolve(studioDb.db.name)));
  const fields = listFields(studioDb.db, { deleted: true });
  const frozen = frozenCopiesOfBin(studioDb.db) + copiesOfBin(studioDb);
  const list = listBin(studioDb, { limit });
  const copies = { frozen_copies: frozen, lost_copies: copiesLost(studioDb.db), old_copies: copiesUnused(studioDb.db) };
  return { ...list, fields, backups, ...copies, views: viewsOfBin(studioDb.db) };
}

export async function handleCoreBinRoutes({ req, res, method, rest, url, studioDb, actorCtxFrom }) {
  if (rest !== '/bin' && !rest.startsWith('/bin/')) return false;
  assertActorAllowed(req._trustedActorKind || 'human', { privileged: true });
  const limit = url.searchParams.get('limit');
  if (method === 'GET' && rest === '/bin') return (void sendJson(res, 200, readBin(studioDb, limit)), true);
  if (method === 'GET' && rest === '/bin/not-in-any-note') {
    return (void sendJson(res, 200, listNotInAnyNote(studioDb, { limit })), true);
  }
  if (method === 'POST' && rest === '/bin/put-back') {
    const body = await readJsonBody(req);
    if (typeof body?.id !== 'string' || !body.id) throw new Refusal('schema', 'id is required.');
    return (void sendJson(res, 200, putBackNode(studioDb, body.id, actorCtxFrom(req, body))), true);
  }
  if (method === 'POST' && rest === '/bin/empty') {
    const body = await readJsonBody(req);
    const out = emptyBin(studioDb, { asAt: body?.as_at, ...foldersOf(studioDb) }, actorCtxFrom(req, body));
    return (void sendJson(res, 200, out), true);
  }
  return false;
}
