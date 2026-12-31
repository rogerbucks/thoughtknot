// The notes that changed last (#3754).
import { latestNotes } from './core-repo-latest.mjs';
import { sendJson } from './server-static.mjs';

const MOST = 20;

export function handleCoreLatestRoutes({ method, rest, res, url, studioDb }) {
  if (method !== 'GET' || rest !== '/latest-notes') return false;
  const limit = Math.min(Math.max(1, Math.trunc(Number(url.searchParams.get('limit'))) || 5), MOST);
  return (void sendJson(res, 200, { notes: latestNotes(studioDb.db, limit) }), true);
}
