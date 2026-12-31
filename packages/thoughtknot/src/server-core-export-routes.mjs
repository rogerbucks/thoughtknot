// HTTP routes for a copy of everything (#3590). Only a signed-in user can ask for one, in the browser. A copy is asked for
// first, which gives a ticket, and then the browser fetches it as any other download. See docs/design/export-everything.md.
import crypto from 'node:crypto';
import { finished } from 'node:stream/promises';
import { exportName, planExport, runExport } from './export-all.mjs';
import { logRevision } from './core-revisions.mjs';
import { checkPassphrase } from './key-ring.mjs';
import { Refusal } from './schema.mjs';
import { askedForKey } from './server-private-routes.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

/** How long a ticket waits for its download, and how long how it went can be asked. */
const WAIT_MS = 60_000;
const KEEP_MS = 60 * 60_000;
/** How often a lock or a sign-out is looked for while the browser is slow to take what is sent. */
const LOOK_MS = 500;
const STOPPED = 'It stopped, because the notes were locked or you signed out.';
const ENDED = 'The download was stopped.';
const FAULT = 'Something went wrong. Choose Copy problem report in Settings to see what.';
const jobs = new Map();

const isOver = ({ state }) => state === 'done' || state === 'failed';
function tidy(now) {
  for (const [id, job] of jobs) {
    if (job.state === 'waiting' && now - job.at > WAIT_MS) jobs.delete(id);
    else if (isOver(job) && now - job.at > KEEP_MS) jobs.delete(id);
  }
}

/** The job of a ticket, for the session that asked for it. Anyone else hears that there is none. */
function jobOf(id, { sess, zone, repo }) {
  tidy(Date.now());
  const job = jobs.get(id);
  if (!job || job.sess !== sess || job.zone !== zone || job.repo !== repo) {
    throw new Refusal('not_found', 'This copy is no longer waiting. Start it again.');
  }
  return job;
}

/** Each copy holds whole files in memory, so there is one at a time, also from two browsers. */
function assertNoneRuns() {
  if ([...jobs.values()].some((job) => job.state === 'running')) {
    throw new Refusal('conflict', 'A copy is being made already. Wait until it is done.');
  }
}

/** That the notes are open only shows that someone opened them earlier, so a private copy asks for the passphrase again. */
async function start(ctx) {
  const { req, sess, zone, repo, store } = ctx;
  const { passphrase } = zone === 'private' ? await readJsonBody(req) : {};
  if (zone === 'private') await askedForKey(() => checkPassphrase(store.keyRing, passphrase));
  if (!isOpenTo({ sess, zone, repo }, ctx)) throw new Refusal('locked', STOPPED);
  tidy(Date.now());
  for (const [id, job] of jobs) if (job.sess === sess && job.state === 'waiting') jobs.delete(id);
  assertNoneRuns();
  const id = crypto.randomBytes(24).toString('hex');
  jobs.set(id, { sess, zone, repo, state: 'waiting', at: Date.now(), done: 0, of: 0 });
  return id;
}

/** Whether the notes are still open to this session. A vault that was locked and opened again has another `repo`. */
const isOpenTo = ({ sess, zone, repo }, { sessions, coordinator }) =>
  [...sessions.values()].includes(sess) &&
  repo === (zone === 'private' ? coordinator.privateRepo : coordinator.researchRepo);

/** The private notes keep in their own history that a copy was made, and when. Nothing else, and not in Research. */
const noteCopy = ({ studioDb }) =>
  studioDb.writeImmediate((db) =>
    logRevision(db, {
      tableName: 'exports',
      recordId: 'everything',
      recordRev: 1,
      op: 'insert',
      diff: {},
      source: 'export',
      actorKind: 'system',
      actorId: 'export',
    }),
  );

/** How a private copy went has names of files in it, so it goes when the notes are locked. */
function forgetAtLock(job, open) {
  const look = setInterval(() => {
    if (isOpenTo(job, open) && Date.now() - job.at <= KEEP_MS) return;
    clearInterval(look);
    for (const [id, one] of jobs) if (one === job) jobs.delete(id);
  }, LOOK_MS * 4);
  look.unref();
}

async function send(job, { res, store, zone, repo, sessions, coordinator }) {
  Object.assign(job, { state: 'running', at: Date.now() });
  const assertOpen = () => {
    if (!isOpenTo(job, { sessions, coordinator })) {
      throw new Refusal('locked', STOPPED);
    }
    if (job.isStopped || res.destroyed) throw new Refusal('conflict', ENDED);
  };
  const look = setInterval(() => {
    if (job.isStopped || !isOpenTo(job, { sessions, coordinator })) res.destroy();
  }, LOOK_MS);
  look.unref();
  const write = (buf) =>
    new Promise((resolve, reject) => {
      res.write(buf, (err) => (err ? reject(new Refusal('conflict', ENDED)) : resolve()));
    });
  try {
    if (zone === 'private') noteCopy(repo);
    const name = encodeURIComponent(`${exportName(zone)}.zip`);
    res.writeHead(200, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename*=UTF-8''${name}`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
    });
    const onProgress = ({ at, of }) => Object.assign(job, { done: at, of });
    const { counts, missing } = await runExport({ store, zone, repo }, { write, assertOpen, onProgress });
    res.end();
    // Also when the browser went away just now.
    await finished(res).catch(() => {
      throw new Refusal('conflict', ENDED);
    });
    Object.assign(job, { state: 'done', at: Date.now(), counts, missing });
  } catch (err) {
    const isOpen = isOpenTo(job, { sessions, coordinator });
    // Cut off and not ended, or the browser would keep half a copy as if it was whole.
    res.destroy();
    const why = err instanceof Refusal && isOpen ? err.message : isOpen ? FAULT : null;
    Object.assign(job, {
      state: 'failed',
      at: Date.now(),
      why: why ?? STOPPED,
    });
    // A fault that nobody expected goes on to the problem log.
    if (why === FAULT) throw err;
  } finally {
    clearInterval(look);
    if (zone === 'private') forgetAtLock(job, { sessions, coordinator });
  }
}

export async function handleCoreExportRoutes(ctx) {
  const { req, res, method, rest, sess, sessions } = ctx;
  if (rest !== '/exports' && !rest.startsWith('/exports/')) return false;
  assertActorAllowed(req._trustedActorKind || 'human', { privileged: true });
  // A window inside an assistant has no session of its own, and what it gets, the assistant's app gets.
  if (!sess || !sessions) throw new Refusal('forbidden', 'Only you can save a copy, in the browser app.');
  if (method === 'POST' && rest === '/exports/check') {
    return (void sendJson(res, 200, planExport(ctx).counts), true);
  }
  if (method === 'POST' && rest === '/exports/start') {
    return (void sendJson(res, 201, { id: await start(ctx) }), true);
  }
  const [, id, more] = /^\/exports\/([0-9a-f]{48})(\/state|\/stop)?$/.exec(rest) ?? [];
  if (!id || method !== (more === '/stop' ? 'POST' : 'GET')) return false;
  // Only a plain download gets it: not one that a browser makes ahead of the user, or that asks for a part.
  const isPlain =
    !req.headers.range && !/prefetch|prerender/i.test(`${req.headers['sec-purpose']}${req.headers.purpose}`);
  if (!more && !isPlain) throw new Refusal('forbidden', 'A copy comes whole, when you ask for it.');
  const job = jobOf(id, ctx);
  if (more === '/stop') {
    if (!isOver(job))
      Object.assign(job, { isStopped: true, ...(job.state === 'waiting' ? { state: 'failed', why: ENDED } : {}) });
    return (void sendJson(res, 200, { state: job.state }), true);
  }
  if (more) {
    const { state, done, of, counts, missing, why } = job;
    return (void sendJson(res, 200, { state, at: done, of, counts, missing, why }), true);
  }
  if (job.state !== 'waiting') throw new Refusal('conflict', 'This copy was fetched already. Start it again.');
  try {
    assertNoneRuns();
  } catch (err) {
    // The browser fetches it by itself, so the window hears why only when it asks how the copy goes.
    Object.assign(job, { state: 'failed', at: Date.now(), why: err.message });
    throw err;
  }
  await send(job, ctx);
  return true;
}
