// Stage 4 Core HTTP routes for Multi-media unified blocks (#3120) & Object-attached Ink Anywhere (#3121).

import { createObjectAttachedInk, listInkForTarget, updateNodeMultimediaBlocks } from './core-repo-multimedia-ink.mjs';
import { changeDrawing } from './core-repo-drawings.mjs';
import { changeFrames } from './core-repo-frames.mjs';
import { decodeRouteParam } from './core-security.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export async function handleCoreStage4Routes({ req, res, method, rest, url, studioDb, repo, actorCtxFrom }) {
  const bm = /^\/nodes\/([^/]+)\/blocks$/.exec(rest);
  if (bm && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Blocks payload must be a JSON object.');
    const node = updateNodeMultimediaBlocks(
      studioDb,
      repo,
      decodeRouteParam(bm[1]),
      {
        expectedRev: body.expected_rev,
        blocks: body.blocks ?? null,
        appendBlocks: body.append_blocks ?? null,
        fields: body.fields ?? null,
      },
      actorCtxFrom(req, body),
    );
    return (void sendJson(res, 200, { node }), true);
  }

  if (rest === '/ink/annotate' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Ink annotate payload must be a JSON object.');
    const out = createObjectAttachedInk(studioDb, repo, body, actorCtxFrom(req, body));
    return (void sendJson(res, 201, out), true);
  }

  if (rest === '/ink/change' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
    return (void sendJson(res, 200, changeDrawing(repo, body, actorCtxFrom(req, body))), true);
  }

  if (rest === '/ink/frames' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
    return (void sendJson(res, 200, changeFrames(repo, body, actorCtxFrom(req, body))), true);
  }

  const itm = /^\/ink\/for-target\/([^/]+)$/.exec(rest);
  if (itm && method === 'GET') {
    const out = listInkForTarget(studioDb, decodeRouteParam(itm[1]), {
      anchorSpace: url.searchParams.get('anchor_space'),
    });
    return (void sendJson(res, 200, out), true);
  }

  return false;
}
