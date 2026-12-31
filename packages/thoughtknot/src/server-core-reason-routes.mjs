// HTTP route for who wrote the reasons of the notes on the screen (#3457). An assistant can't ask for it.
import { readWriters } from './core-repo-reasons.mjs';
import { sendJson } from './server-static.mjs';

export async function handleCoreReasonRoutes({ res, method, rest, url, studioDb }) {
  if (method !== 'GET' || rest !== '/reasons') return false;
  const ids = (url.searchParams.get('notes') ?? '').split(',').filter(Boolean);
  return (void sendJson(res, 200, readWriters(studioDb, ids)), true);
}
