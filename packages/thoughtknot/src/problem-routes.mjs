// The problem log for the signed-in user of the local page (#3533), and the answer to a fault nobody expected.
import { routeShape } from './problem-log.mjs';
import { faultText } from './problem-tool.mjs';
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export function answerFault({ req, res, method, err, isSignedIn, problems }) {
  const pathname = String(req.url || '').split('?')[0];
  const number = problems?.record(routeShape(method, pathname), err) ?? null;
  // Part of the answer has gone already, so all that is left is to end it.
  if (res.headersSent) return void res.destroy();
  // Without a sign-in, or for an outside connection, a number would tell how often something fails here.
  const shown = isSignedIn ? number : null;
  sendJson(res, 500, { code: 'internal', error: faultText(shown), ...(shown ? { problem: shown } : {}) });
}

/** Only when the newest backup was made. The names of the folders and the counts stay here. */
async function handleBackup({ res, method, sqlcipherAdapter }) {
  if (method !== 'GET' && method !== 'POST') return false;
  if (!sqlcipherAdapter) throw new Refusal('unavailable', 'This copy of the app has no encrypted database to back up.');
  if (method === 'POST') await sqlcipherAdapter.backupNow();
  const { snapshots } = await sqlcipherAdapter.backupStatus();
  sendJson(res, 200, { at: snapshots?.[0]?.createdAt ?? null });
  return true;
}

export async function handleProblemRoutes(ctx) {
  const { req, res, method, pathname, url, problems, checkApp } = ctx;
  if (pathname === '/api/host/backup') return handleBackup(ctx);
  if (pathname === '/api/host/check' && method === 'POST') {
    sendJson(res, 200, await checkApp());
    return true;
  }
  if (pathname !== '/api/host/problems') return false;
  if (method === 'GET') {
    const number = Number(url.searchParams.get('number')) || null;
    sendJson(res, 200, { ...problems.summary(), report: problems.report(number) });
    return true;
  }
  if (method === 'POST') {
    sendJson(res, 200, { problem: problems.recordScreen(await readJsonBody(req), req.headers['user-agent']) });
    return true;
  }
  return false;
}
