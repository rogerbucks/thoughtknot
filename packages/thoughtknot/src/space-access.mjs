// Which assistant may use which workspace (#3553, docs/design/workspaces.md, "Assistants"). It is kept in the sealed list,
// and only the signed-in user changes it. An assistant is known by a secret that the app gave it, not by the name it
// gives itself. Only a hash of the secret is kept.
import crypto from 'node:crypto';
import { ANSWERS, CEILINGS, JOBS, LEVELS } from './ai-levels.mjs';
import { normalizeTtlDays } from './external-mcp-tokens.mjs';
import { resolveMcpScope } from './mcp-scope.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { isSpaceCode } from './space-files.mjs';

/** A connection comes from outside the app, so it is never 'secure'. That is only for a model that the app starts. */
const CONNECTION_LEVELS = Object.freeze(['trusted', 'untrusted']);
/**
 * 'plugin' is the Antigravity plugin and 'token' an outside assistant. Two are one line for many: 'open' is every one that
 * shows no secret, and 'outside' every token of the file from before there were workspaces.
 */
const KINDS = Object.freeze(['plugin', 'token', 'open', 'outside']);
const FOR_MANY = Object.freeze(['open', 'outside']);
const SECRET = /^tk_con_[0-9a-f]{48}$/;
const HASH = /^[0-9a-f]{64}$/;
const ID = /^con-[0-9a-f]{12}$/;
const MAX_NAME = 80;

/** The longest that one OK from a card lasts. */
export const OKAY_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const hashOf = (secret) => crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
const newId = () => `con-${crypto.randomBytes(6).toString('hex')}`;
const isListOf = (all, isGood) => Array.isArray(all) && all.every(isGood) && new Set(all).size === all.length;
const isLevel = (level) => CONNECTION_LEVELS.includes(level);

export const areLevels = (levels) => isListOf(levels, (level) => LEVELS.includes(level));

/** What the user set for each kind of work. What isn't set gets the start of its level (ai-levels.mjs). */
export const areJobs = (jobs) =>
  isPlainObject(jobs) && Object.entries(jobs).every(([job, answer]) => JOBS.includes(job) && ANSWERS.includes(answer));

/** Those that show no secret keep the first workspace, as before there were more. They never get another one. */
export function openConnection(firstCode, { isOn }) {
  return {
    id: newId(),
    kind: 'open',
    name: '',
    secretHash: null,
    level: 'trusted',
    jobs: {},
    spaces: [firstCode],
    isOn,
  };
}

/** The tokens from before keep the first workspace too. `before` marks those that were there at the update. */
export function outsideConnection(firstCode, { isOn, before }) {
  const line = { ...openConnection(firstCode, { isOn }), kind: 'outside', level: 'untrusted' };
  return { ...line, before: [...new Set(before)] };
}

/** Says that a token of the old file is the same one, with the same limits. */
export const markOfToken = ({ record, tokenHash, scopeConfig }) => hashOf(`${record.id} ${tokenHash} ${scopeConfig}`);

/** The topics and types of record that the user picked for a token. */
export function scopeOf({ id, scope }) {
  const { topics, collections, allowPropose, allowCreateTopics, topicPrefix } = scope ?? {};
  return resolveMcpScope({
    profile: 'external-research',
    topics,
    collections,
    allowPropose,
    allowCreateTopics,
    topicPrefix,
    clientId: id,
  });
}

/** An OK for some kinds of work in one workspace, until a time. `mark` says which token of the line "outside" it is for. */
const isOkay = (one) =>
  isPlainObject(one) &&
  (one.mark === undefined || HASH.test(one.mark)) &&
  isSpaceCode(one.code) &&
  isListOf(one.jobs, (job) => JOBS.includes(job)) &&
  typeof one.until === 'string' &&
  Number.isFinite(Date.parse(one.until));

/** Whether the user said yes on a card to this kind of work, and it still counts. */
export const hasOkay = ({ okays = [], tokenMark }, code, job, now = Date.now()) =>
  okays.some(({ code: where, jobs, until, mark }) => {
    const left = Date.parse(until) - now;
    // One that lasts longer than it can is from a clock that was wrong.
    return where === code && mark === tokenMark && jobs.includes(job) && left > 0 && left <= OKAY_MS;
  });

function hasGoodLimits(one) {
  if (one.kind === 'outside') {
    const areMarks = (list) => isListOf(list, (mark) => HASH.test(mark));
    return one.level === 'untrusted' && areMarks(one.before) && (one.kept === undefined || areMarks(one.kept));
  }
  if (one.kind !== 'token') return true;
  if (!isPlainObject(one.scope) || !(one.expiresAt === null || Number.isFinite(Date.parse(one.expiresAt))))
    return false;
  try {
    return Boolean(scopeOf(one));
  } catch {
    return false;
  }
}

function isGoodConnection(one) {
  return (
    isPlainObject(one) &&
    ID.test(one.id) &&
    KINDS.includes(one.kind) &&
    typeof one.name === 'string' &&
    (FOR_MANY.includes(one.kind) ? one.secretHash === null : HASH.test(one.secretHash)) &&
    isLevel(one.level) &&
    areJobs(one.jobs) &&
    typeof one.isOn === 'boolean' &&
    isListOf(one.spaces, isSpaceCode) &&
    (one.okays === undefined || (Array.isArray(one.okays) && one.okays.every(isOkay))) &&
    hasGoodLimits(one)
  );
}

export function areConnections(all) {
  return (
    Array.isArray(all) &&
    all.every(isGoodConnection) &&
    new Set(all.map((one) => one.id)).size === all.length &&
    FOR_MANY.every((kind) => all.filter((one) => one.kind === kind).length <= 1)
  );
}

/** The untrusted read only the topics that the user picked, and only a token has those. */
const isTrustedOrLimited = ({ kind, level }) => level === 'trusted' || kind === 'token' || kind === 'outside';

/** Whether a workspace takes this connection now. Its level is asked each time, because either side can change. */
const takes = (entry, connection) =>
  isTrustedOrLimited(connection) &&
  entry.state === 'ready' &&
  entry.holds.includes('research') &&
  entry.levels.includes(connection.level) &&
  connection.spaces.includes(entry.code);

/** Finds who is asking. `secret` is null for one that shows none. Every "no" is the same null. */
export function findConnection(list, secret, now = Date.now()) {
  if (secret === null) return list.connections.find((one) => one.kind === 'open' && one.isOn) ?? null;
  if (typeof secret !== 'string' || !SECRET.test(secret)) return null;
  const given = Buffer.from(hashOf(secret), 'hex');
  let found = null;
  for (const one of list.connections) {
    if (one.secretHash && crypto.timingSafeEqual(Buffer.from(one.secretHash, 'hex'), given)) found = one;
  }
  const isOver = found?.expiresAt && Date.parse(found.expiresAt) <= now;
  return found?.isOn && !isOver ? found : null;
}

/** The workspaces that a connection may use now. */
export const spacesFor = (list, connection) => list.spaces.filter((entry) => takes(entry, connection));

/** One that wasn't given and one that isn't there get the same answer. */
export function requireSpaceFor(list, connection, code) {
  const entry = spacesFor(list, connection).find((one) => one.code === code);
  if (!entry) throw new Refusal('not_found', 'There is no such workspace.');
  return entry;
}

function changeOne(list, id, change) {
  const before = list.connections.find((one) => one.id === id);
  if (!before) throw new Refusal('not_found', 'This connection is not there any more.');
  const after = change(before);
  return { ...list, connections: list.connections.map((one) => (one === before ? after : one)) };
}

/** Takes away what no longer fits, so that it doesn't come back by itself when a workspace is opened to this level again. */
const settled = (list) => {
  const isAccepted = (level) => (code) => list.spaces.find((entry) => entry.code === code)?.levels.includes(level);
  return list.connections.reduce((next, { id, level, spaces }) => {
    const gone = spaces.filter((code) => !isAccepted(level)(code));
    return gone.reduce((left, code) => withSpaceTaken(left, id, code), next);
  }, list);
};

/**
 * Adds a connection without any workspace. The secret is given back once and is kept nowhere. A token also needs `scope`,
 * the topics that it may read, and works for `ttlDays`.
 */
export function withNewConnection(
  list,
  { kind, name: rawName, level = 'untrusted', scope, ttlDays, now = Date.now() },
) {
  if (kind !== 'plugin' && kind !== 'token') throw new Refusal('schema', 'Pick what kind of connection it is.');
  if (!isLevel(level)) throw new Refusal('schema', 'Pick how far you trust it.');
  const name = typeof rawName === 'string' ? rawName.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > MAX_NAME || /\p{C}/u.test(name)) throw new Refusal('schema', 'A connection needs a name.');
  const secret = `tk_con_${crypto.randomBytes(24).toString('hex')}`;
  const connection = { id: newId(), kind, name, secretHash: hashOf(secret), level, jobs: {}, spaces: [], isOn: true };
  if (kind === 'token') {
    const { topicList, collectionList, allowPropose, allowCreateTopics, topicPrefix } = scopeOf({
      ...connection,
      scope,
    });
    connection.scope = {
      topics: [...topicList],
      collections: [...collectionList],
      allowPropose,
      allowCreateTopics,
      topicPrefix,
    };
    const days = normalizeTtlDays(ttlDays);
    connection.expiresAt = days === null ? null : new Date(now + days * DAY_MS).toISOString();
  }
  return { list: { ...list, connections: [...list.connections, connection] }, connection, secret };
}

/**
 * The Antigravity plugin at the update: it has what it had before, now with a secret of its own. Without a code, for a list
 * that is made again, it has nothing.
 */
export function newPluginConnection(firstCode = null) {
  const about = { kind: 'plugin', name: 'Antigravity', level: 'trusted' };
  const { connection, secret } = withNewConnection({ connections: [] }, about);
  return { connection: { ...connection, spaces: firstCode ? [firstCode] : [] }, secret };
}

export function withSpaceGiven(list, id, code) {
  const entry = list.spaces.find((one) => one.code === code);
  if (!entry) throw new Refusal('not_found', 'There is no such workspace.');
  if (!entry.holds.includes('research')) {
    throw new Refusal('precondition', 'A workspace with only private notes is never given to an assistant.');
  }
  return changeOne(list, id, (one) => {
    if (one.spaces.includes(code)) return one;
    if (FOR_MANY.includes(one.kind) && !entry.first) {
      throw new Refusal('precondition', 'This connection can only have the first workspace.');
    }
    if (one.kind === 'token' && one.spaces.length > 0) {
      throw new Refusal('precondition', 'A token is for one workspace. Make another token for this one.');
    }
    if (!entry.levels.includes(one.level)) {
      throw new Refusal('precondition', 'This workspace does not accept a connection that you trust this far.');
    }
    return { ...one, spaces: [...one.spaces, code] };
  });
}

export const withSpaceTaken = (list, id, code) =>
  changeOne(list, id, (one) => {
    const { okays = [], ...rest } = one;
    const left = okays.filter((okay) => okay.code !== code);
    return { ...rest, spaces: one.spaces.filter((other) => other !== code), ...(left.length ? { okays: left } : {}) };
  });

export const withSpaceTakenFromAll = (list, code) =>
  list.connections.reduce((next, { id }) => withSpaceTaken(next, id, code), list);

export function withLevel(list, id, level) {
  if (!isLevel(level)) throw new Refusal('schema', 'Pick how far you trust it.');
  // What the user said yes to on a card was said to an assistant that they trusted as before.
  const next = changeOne(list, id, ({ okays: _okays, ...one }) => {
    if (one.kind === 'outside' && level !== 'untrusted') {
      throw new Refusal('precondition', 'Tokens from before stay untrusted. Make a new one instead.');
    }
    // What this level can't have must not come back when it is trusted again.
    const jobs = Object.fromEntries(Object.entries(one.jobs).filter(([job, answer]) => !isAbove(level, job, answer)));
    return { ...one, level, jobs };
  });
  return settled(next);
}

const isAbove = (level, job, answer) => ANSWERS.indexOf(answer) > ANSWERS.indexOf(CEILINGS[level][job]);

/**
 * What the user said about a token from before that can still suggest notes without a card: 'keep', or 'ask' for a card each
 * time. After 'ask' there is no way back, because that would give it more. `kept` marks those that they were asked about.
 */
export const withOldToken = (list, id, mark, answer) =>
  changeOne(list, id, (one) => {
    const isThere = one.kind === 'outside' && one.before.includes(mark);
    if (!isThere) throw new Refusal('precondition', 'This one asks you each time already.');
    const kept = (one.kept ?? []).filter((other) => other !== mark);
    if (answer === 'keep') return { ...one, kept: [...kept, mark] };
    if (answer !== 'ask') throw new Refusal('schema', 'Pick what this connection may do.');
    return { ...one, kept, before: one.before.filter((other) => other !== mark) };
  });

/** Without any, the line has no list of them. */
function withOkays({ okays: _before, ...one }, okays) {
  return okays.length > 0 ? { ...one, okays } : one;
}

export function withJobs(list, id, jobs) {
  if (!areJobs(jobs)) throw new Refusal('schema', 'Pick what this connection may do.');
  return changeOne(list, id, (one) => {
    if (Object.entries(jobs).some(([job, answer]) => isAbove(one.level, job, answer))) {
      throw new Refusal('precondition', 'A connection that you trust this far can not do that.');
    }
    // An OK for an hour was for the answer from before, so it ends with that.
    const isSame = (job) => (one.jobs[job] ?? null) === (jobs[job] ?? null);
    const okays = (one.okays ?? [])
      .map((okay) => ({ ...okay, jobs: okay.jobs.filter(isSame) }))
      .filter((okay) => okay.jobs.length > 0);
    return withOkays({ ...one, jobs: { ...jobs } }, okays);
  });
}

/** Says yes for an hour to what a connection asked for in one workspace. Those that are over are cleared. */
export function withOkay(list, id, { code, jobs, mark, now = Date.now() }) {
  if (!isListOf(jobs, (job) => JOBS.includes(job)) || jobs.length === 0) {
    throw new Refusal('schema', 'Pick what this connection may do.');
  }
  return changeOne(list, id, (one) => {
    if ((one.kind === 'outside') !== (mark !== undefined)) throw new Refusal('schema', 'Pick which one this is for.');
    if (!one.spaces.includes(code)) throw new Refusal('not_found', 'This connection has no access any more.');
    const okays = (one.okays ?? []).filter(({ until }) => Date.parse(until) > now);
    return {
      ...one,
      okays: [...okays, { code, jobs, ...(mark ? { mark } : {}), until: new Date(now + OKAY_MS).toISOString() }],
    };
  });
}

/** What was allowed for an hour doesn't come back with it. */
export const withConnectionOn = (list, id, isOn) =>
  changeOne(list, id, (one) => (isOn === true ? { ...one, isOn: true } : withOkays({ ...one, isOn: false }, [])));

export function withoutConnection(list, id) {
  return { ...changeOne(list, id, (one) => one), connections: list.connections.filter((one) => one.id !== id) };
}

/**
 * Which levels a workspace takes, and the kinds of work where it is stricter. A connection that no longer fits loses it.
 * Without `jobs` those stay as they are.
 */
export function withLevelsOf(list, code, levels, jobs = null) {
  if (!areLevels(levels) || !areJobs(jobs ?? {}))
    throw new Refusal('schema', 'Pick which connections this workspace accepts.');
  if (!list.spaces.some((one) => one.code === code)) throw new Refusal('not_found', 'There is no such workspace.');
  return settled({
    ...list,
    spaces: list.spaces.map((one) =>
      one.code === code ? { ...one, levels: [...levels], jobs: { ...(jobs ?? one.jobs) } } : one,
    ),
  });
}
