// What the screens ask to copy or move notes to another workspace (#3553, step 8). Only for the signed-in user of the
// browser, as the rest of space-screens.mjs. No tool of an assistant and no pane comes here.
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { broadcasterTo } from './space-bundle.mjs';
import { binOriginal, copyNotes, lookAtCopy, topicsThere, undoCopy } from './space-copy.mjs';

const ROUTE = /^\/api\/host\/spaces\/([^/]+)\/copies(?:\/(look|topics|bin|undo))?$/;

/** Other windows on these notes hear that they changed. If one can't, the change itself is still done. */
async function tell(spaces, code) {
  const say = ({ sseClients }) => broadcasterTo(sseClients)({ type: 'external_change', zone: 'research' });
  try {
    await spaces.run(code, say);
  } catch {
    // It shows the change when it is loaded again.
  }
}

const ACTIONS = Object.freeze({
  look: { run: (spaces, code, body) => lookAtCopy(spaces, code, body) },
  topics: {
    run: async (spaces, code, { zone = 'research' }) => ({ topics: await topicsThere(spaces, code, zone) }),
  },
  copy: { run: copyNotes, changes: true },
  bin: { run: binOriginal, changes: true },
  undo: { run: undoCopy, changes: true },
});

export async function handleSpaceCopies({ req, res, method, pathname, spaces }) {
  const [, code, name = 'copy'] = ROUTE.exec(pathname) ?? [];
  if (!code) return false;
  if (method !== 'POST') throw new Refusal('not_found', 'Unknown API route.');
  const action = ACTIONS[name];
  const body = await readJsonBody(req);
  const answer = await action.run(spaces, code, body);
  if (action.changes && !answer.asks) {
    await tell(spaces, code);
    if (answer.to) await tell(spaces, answer.to.code);
  }
  sendJson(res, name === 'copy' ? 201 : 200, answer);
  return true;
}
