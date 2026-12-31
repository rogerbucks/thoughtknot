// HTTP routes for loading a folder (#3589). Only the user can load one, see the loads or undo one. The browser sends what
// it read, so no route here takes a place on the disk.
import { addFile, addLinks, addNotes, finishLoad, startLoad } from './folder-load.mjs';
import { checkFolder, listLoads } from './folder-load-items.mjs';
import { undoLoad } from './folder-load-undo.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { decoded, readFileBody } from './server-core-file-routes.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { loadingOwn } from './who-writes.mjs';

/** The list of a large folder: 20,000 files with long paths. */
const MOST_BYTES = 16 * 1024 * 1024;
const STEPS = Object.freeze({
  '/loads/check': checkFolder,
  '/loads/start': startLoad,
  '/loads/notes': (repo, body) => ({ notes: addNotes(repo, body) }),
  '/loads/links': addLinks,
  '/loads/finish': finishLoad,
  '/loads/undo': undoLoad,
});

/** What is known of a file that is sent as it is. It is in a header, because addresses are what gets written to logs. */
function aboutFile(req) {
  try {
    const about = JSON.parse(decoded(req.headers['x-thoughtknot-name']));
    if (isPlainObject(about)) return about;
  } catch {
    // Said below.
  }
  throw new Refusal('schema', 'The name of the file could not be read.');
}

export async function handleCoreLoadRoutes({ req, res, method, rest, store, zone, repo }) {
  if (rest !== '/loads' && !rest.startsWith('/loads/')) return false;
  assertActorAllowed(req._trustedActorKind || 'human', { privileged: true });
  if (method === 'GET' && rest === '/loads') {
    return (void sendJson(res, 200, { loads: listLoads(repo) }), true);
  }
  if (method !== 'POST') return false;
  if (rest === '/loads/files') {
    const about = { ...aboutFile(req), said: req.headers['content-type'] };
    const buf = await readFileBody(req);
    return (
      void sendJson(
        res,
        201,
        loadingOwn(() => addFile({ store, zone, repo }, about, buf)),
      ),
      true
    );
  }
  const step = Object.hasOwn(STEPS, rest) ? STEPS[rest] : null;
  if (!step) return false;
  const body = await readJsonBody(req, MOST_BYTES);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return (
    void sendJson(
      res,
      200,
      loadingOwn(() => step(repo, body)),
    ),
    true
  );
}
