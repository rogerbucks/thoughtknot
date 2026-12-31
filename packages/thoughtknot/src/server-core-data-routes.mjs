// HTTP routes for data tables (#3542). They are for the user only, on a device or in their window in Antigravity. An
// assistant is refused here too, so it never learns that there are tables.
import { isByUser } from './core-data-log.mjs';
import { LIMITS } from './core-data-store.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

/** The values of a call are counted by the rules. This is for the text around them, such as quotes and row numbers. */
const MOST = 4 * LIMITS.call_bytes;

const ACTIONS = {
  '/data/change': (repo, body, ctx) => repo.changeData(body, ctx),
  '/data/read': (repo, { table, ...asked }, ctx) => {
    if (typeof table !== 'string' || !table) throw new Refusal('schema', 'table is required.');
    return repo.readData(table, asked, ctx);
  },
  '/data/row': (repo, { note }, ctx) => {
    if (typeof note !== 'string' || !note) throw new Refusal('schema', 'note is required.');
    return repo.readRowNotes({ note }, ctx);
  },
  '/data/notes': (repo, { table, rows }, ctx) => {
    if (typeof table !== 'string' || !table) throw new Refusal('schema', 'table is required.');
    return repo.readRowNotes({ table, rows }, ctx);
  },
  '/data/links': (repo, links, ctx) => repo.readRowNotes({ links }, ctx),
  '/data/pastes/hold': (repo, body, ctx) => repo.holdPaste(body, ctx),
  '/data/pastes/drop': (repo, body, ctx) => repo.dropPaste(body, ctx),
};

export async function handleCoreDataRoutes({ req, res, method, rest, repo, actorCtxFrom }) {
  if (rest !== '/data' && !rest.startsWith('/data/')) return false;
  const { actorKind, actorId } = actorCtxFrom(req);
  if (!isByUser(actorKind, actorId)) assertActorAllowed(actorKind, { privileged: true });
  if (method === 'GET' && rest === '/data/pastes') {
    return (void sendJson(res, 200, repo.listPastes(actorCtxFrom(req))), true);
  }
  const act = method === 'POST' && Object.hasOwn(ACTIONS, rest) ? ACTIONS[rest] : null;
  if (!act) return false;
  const body = await readJsonBody(req, MOST);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return (void sendJson(res, 200, act(repo, body, actorCtxFrom(req, body))), true);
}
