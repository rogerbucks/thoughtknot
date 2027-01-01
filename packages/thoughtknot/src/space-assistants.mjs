// What the screens ask about assistants (#3553, step 6): which one may use which workspace, how far it is trusted, and the
// cards for what it asked. Only for the signed-in user of the browser. What gives an assistant more asks for the user's
// passkey or access code again. What takes something away does not.
import { SETTINGS, jobsOf, logAccess, logEnded } from './access-log.mjs';
import { askAgain, requireAgain } from './ask-again.mjs';
import { clearExternalMcpHandlerCache } from './external-callers.mjs';
import { MAIN_TOPIC, readFinanceTopics, setFinanceTopics } from './finance-topics.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import {
  hasOkay,
  withConnectionOn,
  withJobs,
  withLevel,
  withLevelsOf,
  withNewConnection,
  withOkay,
  withSpaceGiven,
  withSpaceTaken,
  withoutConnection,
} from './space-access.mjs';
import { dropAsk, readAsks } from './space-asks.mjs';
import { findSpace } from './space-list.mjs';
import { nameOfOldToken, oldTokens, sayOldToken } from './space-old-tokens.mjs';
import { changeAccess } from './spaces.mjs';

const ROUTE = '/api/host/assistants';
const ORDER = ['no', 'ask', 'yes'];

const viewOf = (one) => ({
  id: one.id,
  kind: one.kind,
  name: one.name,
  level: one.level,
  isOn: one.isOn,
  spaces: one.spaces,
  jobs: jobsOf(one),
  // Whether the user still has to be asked once if this one may use finance.
  ...(one.isOn && one.level === 'trusted' && one.jobs.finance === undefined ? { isFinanceOpen: true } : {}),
  ...(one.kind === 'token' ? { topics: one.scope.topics, expiresAt: one.expiresAt } : {}),
});

/** The questions that are open. Those that the user said yes to are not. */
export const openAsks = (app, list, externalTokens) =>
  readAsks(app.configDir, list)
    .map((ask) => {
      const one = list.connections.find(({ id }) => id === ask.id);
      const jobs = ask.jobs.filter((job) => !hasOkay({ ...one, tokenMark: ask.mark }, ask.code, job));
      // On the line for tokens from before, the card says which one asks.
      return { ...ask, jobs, ...(ask.mark ? { name: nameOfOldToken(externalTokens, ask.mark) } : {}) };
    })
    .filter((ask) => ask.jobs.length > 0 && ask.name !== null);

const viewAll = ({ app }, list, externalTokens) => ({
  assistants: list.connections.map(viewOf),
  accepts: Object.fromEntries(list.spaces.map(({ code, levels }) => [code, levels])),
  asks: openAsks(app, list, externalTokens),
  fromBefore: oldTokens(externalTokens, list),
});

const findOne = (list, id) => {
  const one = list.connections.find((each) => each.id === id);
  if (!one) throw new Refusal('not_found', 'This connection is not there any more.');
  return one;
};

/** Gives a workspace. One that doesn't take this level yet is opened to it only when the user said so. */
function give(list, id, { code, isAccepted }) {
  const { level } = findOne(list, id);
  const { levels } = findSpace(list, code);
  const open = isAccepted === true && !levels.includes(level) ? withLevelsOf(list, code, [...levels, level]) : list;
  return withSpaceGiven(open, id, code);
}

/** What the user can do with one connection. `isMore` says whether it gives the assistant something. */
const ACTIONS = Object.freeze({
  give: {
    isMore: () => true,
    run(list, id, body) {
      // Its topics were picked in the workspace that it was made for, and mean something else in another one.
      if (findOne(list, id).kind === 'token')
        throw new Refusal('precondition', 'An outside assistant is for one workspace. Make a new one for this one.');
      return give(list, id, body);
    },
  },
  take: { isMore: () => false, run: (list, id, { code }) => withSpaceTaken(list, id, findSpace(list, code).code) },
  // Without topics of its own, one on this Mac would read all of a workspace, so it is trusted or it is off.
  level: {
    isMore: ({ level }, body) => body.level === 'trusted' && level !== 'trusted',
    run(list, id, { level }) {
      if (findOne(list, id).kind !== 'token')
        throw new Refusal('precondition', 'This one is always trusted. If you do not trust it, turn it off.');
      return withLevel(list, id, level);
    },
  },
  // One or more kinds of work at once, so the user is asked who they are only once.
  jobs: {
    isMore: (one, { answers }) => {
      const has = jobsOf(one);
      return Object.entries(answers ?? {}).some(
        ([job, answer]) => ORDER.indexOf(answer) > ORDER.indexOf(has[job]?.now ?? 'no'),
      );
    },
    run(list, id, { answers }) {
      if (!isPlainObject(answers) || !Object.keys(answers).every((job) => SETTINGS.includes(job)))
        throw new Refusal('schema', 'Pick what this connection may do.');
      return withJobs(list, id, { ...findOne(list, id).jobs, ...answers });
    },
  },
  on: { isMore: () => true, run: (list, id) => withConnectionOn(list, id, true) },
  off: { isMore: () => false, run: (list, id) => withConnectionOn(list, id, false) },
  remove: {
    isMore: () => false,
    run(list, id) {
      // The plugin would not come back: the app makes its line only once.
      if (findOne(list, id).kind !== 'token') throw new Refusal('precondition', 'Turn this one off instead.');
      return withoutConnection(list, id);
    },
  },
  // Only what it asked for, and only the kinds that are on the card that the user saw.
  allow: {
    isMore: () => true,
    run: (list, id, { code, jobs, mark }) => withOkay(list, id, { code, jobs, mark }),
  },
  refuse: { isMore: () => false, run: null },
});

/** What the passkey is asked for: this request, to the letter. So an answer can't be used for something else. */
const purposeOf = (id, action, body) => JSON.stringify([id, action, body]);

function assertAsked({ app }, list, id, { code, jobs, mark }) {
  const isIt = (one) => one.id === id && one.code === code && one.mark === mark;
  const ask = readAsks(app.configDir, list).find(isIt);
  const isSame = Array.isArray(jobs) && jobs.length > 0 && jobs.every((job) => ask?.jobs.includes(job));
  if (!isSame) throw new Refusal('conflict', 'It does not ask for this any more.');
}

const ownTopics = ({ store }) =>
  store.list('research', 'topics').map(({ id, title, name }) => ({ id, title: title || name || id }));

/** The topics to pick from. The one that every note starts in has no record of its own until it is changed. */
const topicsOf = (spaces, code) =>
  spaces.run(
    code,
    (parts) => {
      const marked = readFinanceTopics(parts.coordinator.researchDb);
      const found = ownTopics(parts).map((one) => ({ ...one, isFinance: marked.includes(one.id) }));
      const hasMain = found.some(({ id }) => id === MAIN_TOPIC);
      return hasMain ? found : [{ id: MAIN_TOPIC, title: null, isFinance: false }, ...found];
    },
    { mayUpdate: true },
  );

const markFinance = (spaces, code, ids) =>
  spaces.run(code, (parts) => setFinanceTopics(parts.coordinator.researchDb, ids, ownTopics(parts)), {
    mayUpdate: true,
  });

const logOf = (spaces) => ({
  run: (code, fn) => spaces.run(code, ({ coordinator }) => fn(coordinator.researchDb), { mayUpdate: true }),
  onFault: spaces.app.onFault,
});

/** Changes the sealed list, and writes in the history of each workspace what that changed there. */
async function changeAndLog(spaces, change) {
  let was = null;
  const after = changeAccess(spaces.app, (before) => {
    was = before;
    return change(before);
  });
  await logAccess(logOf(spaces), was, after);
  return after;
}

/** Makes a token for an outside assistant, with one workspace. Its secret is in this answer and nowhere else. */
async function makeOne(spaces, body) {
  const { name, level = 'untrusted', topics, days = 30, code } = body;
  let made = null;
  const list = await changeAndLog(spaces, (before) => {
    // What it may do is asked for each kind of work, so it is not also limited here.
    const scope = { topics, allowPropose: true };
    made = withNewConnection(before, { kind: 'token', name, level, scope, ttlDays: days });
    return give(made.list, made.connection.id, body);
  });
  return { list, code, id: made.connection.id, secret: made.secret };
}

export async function handleAssistantScreens(ctx) {
  const { req, res, method, pathname, spaces, externalTokens, externalMcpHandlers } = ctx;
  if (pathname !== ROUTE && !pathname.startsWith(`${ROUTE}/`)) return false;
  if (!spaces) throw new Refusal('not_found', 'There is one workspace here.');
  if (spaces.fault) throw spaces.fault;
  const { app } = spaces;
  const list = spaces.list();
  const [id, action, ...rest] = pathname.slice(ROUTE.length + 1).split('/');
  if (method === 'GET' && !id) {
    sendJson(res, 200, viewAll(spaces, list, externalTokens));
    return true;
  }
  if (method === 'GET' && id === 'topics' && rest.length === 0) {
    const { code } = findSpace(list, action);
    sendJson(res, 200, { topics: await topicsOf(spaces, code) });
    return true;
  }
  if (method !== 'POST' || rest.length > 0) throw new Refusal('not_found', 'Unknown API route.');
  const { proof, isQuestion, ...body } = await readJsonBody(req);
  if (!id) {
    const what = purposeOf('new', 'new', body);
    if (isQuestion) {
      sendJson(res, 200, { again: await askAgain(ctx, what), isNeeded: true });
      return true;
    }
    await requireAgain(ctx, what, proof);
    const { list: after, ...made } = await makeOne(spaces, body);
    sendJson(res, 201, { ...viewAll(spaces, after, externalTokens), ...made });
    return true;
  }
  if (id === 'before' && action === 'say') {
    let change = null;
    const keep = { externalTokens, change: (fn) => (change = changeAccess(app, fn)) };
    const { code, tokens } = oldTokens(externalTokens, list);
    const ended = body.answer === 'off' && tokens.find((one) => one.id === body.token);
    const after = isQuestion ? list : sayOldToken(keep, list, body);
    if (change) await logAccess(logOf(spaces), list, change);
    else if (ended && !isQuestion) await logEnded(logOf(spaces), code, ended);
    if (!isQuestion) clearExternalMcpHandlerCache(externalMcpHandlers, body.token);
    sendJson(res, 200, isQuestion ? { again: null, isNeeded: false } : viewAll(spaces, after, externalTokens));
    return true;
  }
  if (id === 'strangers' && action === 'stop') {
    const { code, levels } = findSpace(list, body.code);
    const left = levels.filter((level) => level !== 'untrusted');
    const after = isQuestion ? list : await changeAndLog(spaces, (before) => withLevelsOf(before, code, left));
    if (!isQuestion) for (const one of list.connections) clearExternalMcpHandlerCache(externalMcpHandlers, one.id);
    sendJson(res, 200, isQuestion ? { again: null, isNeeded: false } : viewAll(spaces, after, externalTokens));
    return true;
  }
  if (id === 'finance-topics') {
    const { code } = findSpace(list, action);
    const ids = Array.isArray(body.topics) ? body.topics : [];
    // A topic that loses its mark is open to every assistant that may read here.
    const isLess = (await topicsOf(spaces, code)).some((one) => one.isFinance && !ids.includes(one.id));
    const what = purposeOf(id, code, body);
    if (isQuestion) {
      sendJson(res, 200, { again: isLess ? await askAgain(ctx, what) : null, isNeeded: isLess });
      return true;
    }
    if (isLess) await requireAgain(ctx, what, proof);
    await markFinance(spaces, code, body.topics);
    // What was read for one of them stays ready for nobody.
    for (const one of list.connections) clearExternalMcpHandlerCache(externalMcpHandlers, one.id);
    sendJson(res, 200, viewAll(spaces, list, externalTokens));
    return true;
  }
  if (!Object.hasOwn(ACTIONS, action ?? '')) throw new Refusal('not_found', 'Unknown API route.');
  const { isMore, run } = ACTIONS[action];
  const what = purposeOf(id, action, body);
  const needsProof = isMore(findOne(list, id), body);
  if (isQuestion) {
    sendJson(res, 200, { again: needsProof ? await askAgain(ctx, what) : null, isNeeded: needsProof });
    return true;
  }
  if (action === 'allow') assertAsked(spaces, list, id, body);
  if (needsProof) await requireAgain(ctx, what, proof);
  // The list can have changed while the user was asked, so what counts as more is looked at again.
  const change = (now) => {
    if (!needsProof && isMore(findOne(now, id), body)) throw new Refusal('conflict', 'It was just changed. Try again.');
    return run(now, id, body);
  };
  const after = run ? await changeAndLog(spaces, change) : list;
  if (action === 'allow' || action === 'refuse') dropAsk(app.configDir, id, findSpace(list, body.code).code, body.mark);
  // The tools of one that lost something stay ready for nobody.
  clearExternalMcpHandlerCache(externalMcpHandlers, id);
  sendJson(res, 200, viewAll(spaces, after, externalTokens));
  return true;
}
