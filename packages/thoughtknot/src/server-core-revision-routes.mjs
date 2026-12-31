// HTTP routes for the change log. An assistant reads it without ticks (#3352) and without the bin (#3359).
import { WITHOUT_BIN } from './core-repo-bin-log.mjs';
import { withoutTicks } from './core-repo-checks.mjs';
import { revertNodeToRevision } from './core-repo-snapshots.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

/**
 * An assistant sees whether the user or a tool made a change, and not on which device or in which window. The reason and
 * the job are for the user: they are free text, and can say what a field held before the user deleted it.
 */
const forAssistant = ({ why: _why, job: _job, ...row }) => ({ ...row, actor_id: String(row.actor_id).split('/')[0] });

export async function handleCoreRevisionRoutes({ req, res, method, rest, url, repo, actorCtxFrom }) {
  if (method === 'GET' && rest === '/revisions') {
    const all = repo.listRevisions({
      tableName: url.searchParams.get('table_name'),
      recordId: url.searchParams.get('record_id'),
      txId: url.searchParams.get('tx_id'),
      limit: url.searchParams.get('limit') || 200,
      only: req._trustedActorKind === 'ai' ? WITHOUT_BIN : null,
    });
    const revisions = req._trustedActorKind === 'ai' ? withoutTicks(all).map(forAssistant) : all;
    return (void sendJson(res, 200, { count: revisions.length, revisions }), true);
  }
  if (method === 'POST' && rest === '/revisions/revert') {
    const body = await readJsonBody(req);
    const out = revertNodeToRevision(
      repo,
      { recordId: body.record_id, targetRevId: body.target_rev_id },
      actorCtxFrom(req, body),
    );
    return (void sendJson(res, 200, out), true);
  }
  if (method === 'POST' && rest === '/revisions/compact') {
    const body = await readJsonBody(req);
    assertActorAllowed(actorCtxFrom(req, body).actorKind, { privileged: true });
    return (void sendJson(res, 200, repo.compactRevisions({ olderThanIso: body.older_than_iso })), true);
  }
  return false;
}
