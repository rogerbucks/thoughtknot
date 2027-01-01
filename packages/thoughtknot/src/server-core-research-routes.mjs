// HTTP routes for the steps in research (#3573). An assistant can't ask for them. Only the signed-in browser can change
// anything here, and each function sees to that itself.
import { answerChallenge } from './research-challenges.mjs';
import { joinSteps, readResearch, standBehind } from './research-links.mjs';
import {
  aboutResearch,
  answerPrivately,
  followSteps,
  joinPrivately,
  keepPrivately,
  readPrivate,
  readWithPrivate,
  settlePrivately,
  standBehindPrivately,
} from './research-private.mjs';
import { readOverview } from './research-overview.mjs';
import { keepAsItIs } from './research-recheck.mjs';
import { revise, settle } from './research-settle.mjs';
import { hasSteps, setSteps } from './research-steps.mjs';
import { useSuggestion } from './research-suggest.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

const CHANGES = {
  '/research/links': joinSteps,
  '/research/links/keep': standBehind,
  '/research/step': settle,
  '/research/revise': revise,
  '/research/answer': answerChallenge,
  '/research/recheck': keepAsItIs,
  '/research/suggested': useSuggestion,
};

/** What private notes say of a research note. These are asked for in Private, and saved there. */
const ABOUT = {
  '/research/links/keep': standBehindPrivately,
  '/research/about/links': joinPrivately,
  '/research/about/answer': answerPrivately,
  '/research/about/step': settlePrivately,
  '/research/about/recheck': keepPrivately,
};

/** Both vaults, when this is the private one. */
function bothOf({ zone, coordinator }) {
  if (zone !== 'private' || !coordinator?.researchDb || !coordinator.privateRepo) return null;
  return { research: coordinator.researchDb, privateRepo: coordinator.privateRepo };
}

/** What the review of Private needs to know of Research, or null for Research itself. */
export function researchOf(vault) {
  const both = bothOf(vault);
  return both && aboutResearch(both);
}

/** Whether this workspace offers the steps. Only the signed-in user changes it. */
async function handleSwitch({ req, res, method, studioDb }) {
  if (method === 'POST') {
    const body = await readJsonBody(req);
    setSteps(studioDb, isPlainObject(body) ? body.isOn : null);
  } else if (method !== 'GET') return false;
  sendJson(res, 200, { isOn: hasSteps(studioDb) });
  return true;
}

export async function handleCoreResearchRoutes({
  req,
  res,
  method,
  rest,
  url,
  studioDb,
  repo,
  actorCtxFrom,
  ...vault
}) {
  if (!rest.startsWith('/research')) return false;
  if (rest === '/research/switch' && vault.zone === 'research') return handleSwitch({ req, res, method, studioDb });
  if (method === 'GET' && rest === '/research/overview' && vault.zone === 'research') {
    return (void sendJson(res, 200, readOverview(studioDb)), true);
  }
  const both = bothOf(vault);
  const note = url.searchParams.get('note') ?? '';
  if (method === 'GET' && rest === '/research/about' && both) {
    return (void sendJson(res, 200, readWithPrivate(both, note)), true);
  }
  if (method === 'GET' && rest === '/research') {
    return (void sendJson(res, 200, both ? readPrivate(both, note) : readResearch(studioDb, note)), true);
  }
  const isAbout = both !== null && Object.hasOwn(ABOUT, rest);
  if (method !== 'POST' || !(isAbout || Object.hasOwn(CHANGES, rest))) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  const ctx = actorCtxFrom(req, body);
  if (both) followSteps(both);
  const saved = isAbout ? ABOUT[rest](both, body, ctx) : CHANGES[rest](repo, body, ctx);
  return (void sendJson(res, 200, { saved }), true);
}
