// The one door for assistants when there are several workspaces (#3553, docs/design/workspaces.md, "Assistants"). For each
// message it asks again who is calling, which workspaces that connection has, and whether it may do this kind of work.
// Only then does it hand the message to the tools of one workspace. A refusal is given before anything is opened.
import { jobsToAsk, mayDo } from './ai-levels.mjs';
import { ONLY_FOR_THE_WINDOW, jobOfType, kindOfWork } from './ai-tool-jobs.mjs';
import { SERVER_INFO } from './mcp-html.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { findConnection, hasOkay, requireSpaceFor, spacesFor } from './space-access.mjs';
import { askingBeforeSaves } from './space-recheck.mjs';
import { checkedFirst } from './who-writes.mjs';

const LIST_TOOL = 'thoughtknot_workspaces';
/** With several workspaces the tools have other names, so an older app refuses them and saves nothing in the wrong one. */
const SUFFIX = '_in';
const REFUSED = "This connection can't do that.";
const NO_PAGES = 'Resources are not available in external-research profile.';
const NEEDS_OK = "This needs the user's OK. They can give it in ThoughtKnot in the browser.";
const SAY_WHICH = `Say which workspace with "in". ${LIST_TOOL} lists them.`;
/** Something that each tool could be asked, to see whether the connection could use it at all. */
const SAMPLE = Object.freeze({ collection: 'items', targetCollection: 'items', path: '/nodes', query: '' });
const NAMES_A_TOOL = /\bthoughtknot_[a-z_]+\b/g;
/** Opens the app's window. It has one name everywhere, because a program can look for it. */
const OPENS_WINDOW = 'open_thoughtknot';
const words = (text) => text.split(' ').map((word) => `thoughtknot_${word}`);
/** Tools of assistants that the window uses as well. */
const ALSO_IN_THE_WINDOW = words(
  'capture_reference cite_reference core_request draft_mission run_watcher save_watcher search_lists',
);

const textOf = (text) => ({ content: [{ type: 'text', text }] });
const answerTo = (msg, result) => ({ jsonrpc: '2.0', id: msg.id, result });
const refuse = (msg, text) => answerTo(msg, { isError: true, ...textOf(text) });

const aiOf = (connection) => ({ origin: 'connection', level: connection.level, jobs: connection.jobs });

/** The answer for this work, with what the user said on a card. `jobs` are those that still need an OK. */
function answerFor(connection, entry, kind) {
  const ai = aiOf(connection);
  const answer = mayDo(ai, kind, entry);
  if (answer !== 'ask') return { answer, jobs: [] };
  const jobs = jobsToAsk(ai, kind, entry).filter((job) => !hasOkay(connection, entry.code, job));
  return { answer: jobs.length ? 'ask' : 'yes', jobs };
}
const needsOkay = (jobs) => Object.assign(new Refusal('forbidden', NEEDS_OK), { jobs });

/**
 * A token that could propose notes at the update still can, in the first workspace, until the user chooses for it. Not when the user set anything for writing since, and never for another kind of work.
 */
const stillProposes = (connection, entry, asked) =>
  connection.mayPropose === true &&
  entry.first &&
  asked.every((job) => job === 'write') &&
  connection.jobs.write === undefined &&
  entry.jobs.write === undefined;

/**
 * Whether this connection may do this in this workspace. Returns what has to be left out of the answer, or throws. Finance
 * in the way of a search is not asked about: it is left out unless the user said yes to it.
 */
export function checkWork(connection, entry, tool, args) {
  const kind = kindOfWork(tool, args);
  if (!kind) throw new Refusal('forbidden', REFUSED);
  const { action, jobs, mayMeet } = kind;
  const { answer, jobs: toAsk } = answerFor(connection, entry, { action, jobs });
  if (answer === 'no') throw new Refusal('forbidden', REFUSED);
  if (answer === 'ask' && !stillProposes(connection, entry, toAsk)) throw needsOkay(toAsk);
  const mayMeetIt = (job) => answerFor(connection, entry, { action, jobs: [...jobs, job] }).answer === 'yes';
  return { action, leaveOut: mayMeet.filter((job) => !mayMeetIt(job)) };
}

/** Whether a tool is in the list of this connection: one that is always refused is not shown. */
function isOfUse(connection, entry, tool) {
  const kind = kindOfWork(tool, SAMPLE);
  return kind !== null && mayDo(aiOf(connection), kind, entry) !== 'no';
}

/**
 * The app's window beside an assistant comes with the plugin. Its page holds the pass, so a connection that gets the page
 * can act as the window. Only one that the user trusts gets it, and never a token.
 */
const hasWindow = ({ connection, spaces }) =>
  spaces.length > 0 && ['plugin', 'open'].includes(connection.kind) && connection.level === 'trusted';

/** The window shows one workspace, and says which: the first one when the connection has it. */
const spaceOfWindow = ({ spaces }) => spaces.find((entry) => entry.first) ?? spaces[0];

/** A tool for the window under its own name. The assistant isn't shown it, and is refused without the window's pass. */
const onlyForWindow = (tool) => ({ ...tool, _meta: { ...tool._meta, ui: { visibility: ['app'] } } });

/** What the window's own tools do. The others change notes. */
const SNAPSHOT = 'thoughtknot_app_snapshot';
/** A backup changes nothing in the notes, so it is no more than looking. */
const WINDOW_READS = [SNAPSHOT, ...words('app_language problem backup_status backup_now')];
const WINDOW_UPKEEP = words('test_connection change_fastmail_key');

/** For what `kindOfWork` doesn't know: a tool of the window, or a route that only the window uses, such as the Bin. */
function kindOfClick(tool, { collection, action }) {
  if (tool === 'thoughtknot_core_request') {
    // It can be any kind, so a "no" to one of them counts. Only the likely ones are asked about.
    return { action: 'change', jobs: ['research', 'write', 'tables'], alsoNo: ['upkeep'] };
  }
  if (!ONLY_FOR_THE_WINDOW.includes(tool)) return null;
  if (WINDOW_READS.includes(tool)) return { action: 'read', jobs: ['research'] };
  // Of the public lists, getting them again is upkeep, and saving a line of one makes a note.
  const isUpkeep = WINDOW_UPKEEP.includes(tool) || (tool === 'thoughtknot_list_action' && action === 'refresh');
  // A version that is put back doesn't say its type here. The tool refuses one of finance, because of `leaveOut`.
  const finance = jobOfType(collection) === 'finance' ? ['finance'] : [];
  return { action: 'change', jobs: ['research', isUpkeep ? 'upkeep' : 'write', ...finance] };
}

/**
 * The same for a call with the window's pass. The assistant beside it can have read the pass, so it proves nothing: what
 * needs the user's OK needs it here too.
 */
function checkWindow(connection, entry, tool, args) {
  const known = kindOfWork(tool, args) ?? kindOfClick(tool, args);
  // The window draws what is there by type, so it can name one of finance without the user asking for that. It gets the
  // answer without finance then, and the tools refuse a change to a record of it, because of `leaveOut`.
  const isByType = tool === 'thoughtknot_core_request';
  const kind = isByType && known ? { ...known, jobs: known.jobs.filter((job) => job !== 'finance') } : known;
  if (!kind) throw new Refusal('forbidden', REFUSED);
  const { answer, jobs } = answerFor(connection, entry, kind);
  const all = { action: kind.action, jobs: [...kind.jobs, ...(kind.alsoNo ?? [])] };
  if (answer === 'no' || answerFor(connection, entry, all).answer === 'no') throw new Refusal('forbidden', REFUSED);
  if (answer === 'ask') throw needsOkay(jobs);
  const hasFinance = answerFor(connection, entry, { action: 'read', jobs: ['finance'] }).answer === 'yes';
  return { action: kind.action, leaveOut: hasFinance ? [] : ['finance'] };
}

/** The change is made, so the answer says that, and nothing of what is in the notes. */
function stillSee(stillMay) {
  try {
    stillMay();
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    throw new Refusal(
      'forbidden',
      'It may be saved, but this connection has no access any more, so there is no answer.',
    );
  }
}

const withSuffix = (text) => text.replace(NAMES_A_TOOL, (name) => name + SUFFIX);
/** Every hint in a schema that names a tool, at any depth. */
const hintsIn = (part) => {
  if (Array.isArray(part)) return part.map(hintsIn);
  if (!isPlainObject(part)) return part;
  return Object.fromEntries(
    Object.entries(part).map(([key, value]) => [
      key,
      key === 'description' && typeof value === 'string' ? withSuffix(value) : hintsIn(value),
    ]),
  );
};

/** The same tool, with its other name and a place to say which workspace. */
function toolIn(tool) {
  const schema = isPlainObject(tool.inputSchema) ? hintsIn(tool.inputSchema) : { type: 'object' };
  const { _meta, ...rest } = tool;
  return {
    ...rest,
    name: tool.name + SUFFIX,
    description: withSuffix(tool.description ?? ''),
    inputSchema: {
      ...schema,
      properties: {
        in: { type: 'string', description: `The code of the workspace, from ${LIST_TOOL}.` },
        ...schema.properties,
      },
      required: ['in', ...(schema.required ?? [])],
    },
  };
}

const THE_LIST_TOOL = Object.freeze({
  name: LIST_TOOL,
  title: 'List the workspaces',
  description: 'The workspaces that this connection can use. Every other tool needs the code of one, as "in".',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
});

/**
 * `readList` gives the sealed list as it is now, or throws. `nameOf` gives the name of a workspace. `find` says who has
 * a secret. `run(entry, fn, connection)` calls `fn` with the tools of one workspace: `{ handleRequest, canLeaveOut }`, and
 * holds the workspace until it is done. `onAsk` hears what the user has to say yes to: `{ id, code, jobs, mark }`.
 */
export function createSpaceRouter({ readList, nameOf, run, find = findConnection, onAsk = () => {} }) {
  /** Read for every message, because the user can change it at any time. */
  const look = (secret) => {
    const list = readList();
    const connection = find(list, secret);
    const spaces = connection ? spacesFor(list, connection) : [];
    // With only the first workspace, or a token that is for one, everything is as it was before there were more.
    const isPlain = spaces.length === 1 && (spaces[0].first || connection.kind === 'token');
    return { list, connection, spaces, isPlain };
  };

  /** All workspaces have the same tools, so one that can't be opened now doesn't hide the others. */
  async function askFirstThatOpens({ connection, spaces }, msg) {
    for (const [at, entry] of spaces.entries()) {
      try {
        return await run(entry, (tools) => tools.handleRequest(msg), connection);
      } catch (err) {
        if (!(err instanceof Refusal) || at === spaces.length - 1) throw err;
      }
    }
    return null;
  }

  async function listTools(msg, seen) {
    const { connection, spaces, isPlain } = seen;
    if (spaces.length === 0) return answerTo(msg, { tools: [] });
    const answer = await askFirstThatOpens(seen, msg);
    const all = answer?.result?.tools;
    if (!Array.isArray(all)) return answer;
    const isShown = ({ name }) => spaces.some((entry) => isOfUse(connection, entry, name));
    if (isPlain) {
      // The app's own window finds its tools in the same list.
      const tools = all.filter((tool) => isShown(tool) || (hasWindow(seen) && ONLY_FOR_THE_WINDOW.includes(tool.name)));
      return { ...answer, result: { ...answer.result, tools } };
    }
    const tools = all.filter((tool) => tool.name !== OPENS_WINDOW && isShown(tool)).map(toolIn);
    const ofWindow = !hasWindow(seen)
      ? []
      : [
          ...all.filter(({ name }) => name === OPENS_WINDOW || ONLY_FOR_THE_WINDOW.includes(name)),
          ...all.filter(({ name }) => ALSO_IN_THE_WINDOW.includes(name)).map(onlyForWindow),
        ];
    return { ...answer, result: { ...answer.result, tools: [THE_LIST_TOOL, ...tools, ...ofWindow] } };
  }

  /** Which workspace and which tool a call is for. */
  function readCall({ params }, seen, isWindow) {
    const { list, connection, spaces, isPlain } = seen;
    const { name, arguments: given } = isPlainObject(params) ? params : {};
    if (typeof name !== 'string') throw new Refusal('schema', REFUSED);
    const args = isPlainObject(given) ? { ...given } : {};
    if (isPlain) return { entry: spaces[0], name, args };
    const isOfWindow = hasWindow(seen) && !name.endsWith(SUFFIX) && (name === OPENS_WINDOW || isWindow(args));
    if (isOfWindow) return { entry: spaceOfWindow(seen), name, args };
    if (!name.endsWith(SUFFIX)) throw new Refusal('not_found', REFUSED);
    const { in: code, ...rest } = args;
    if (code === undefined) throw new Refusal('schema', SAY_WHICH);
    return { entry: requireSpaceFor(list, connection, code), name: name.slice(0, -SUFFIX.length), args: rest };
  }

  /** Each one is opened first, because its notes know when the list is an older copy. One that refuses is left out. */
  async function namesOf({ spaces, connection }) {
    const good = [];
    for (const entry of spaces) {
      try {
        await run(entry, () => {}, connection);
        good.push({ in: entry.code, name: nameOf(entry) });
      } catch (err) {
        if (!(err instanceof Refusal)) throw err;
      }
    }
    if (good.length === 0) throw new Refusal('unavailable', REFUSED);
    return good;
  }

  async function call(msg, seen, { secret, isWindow }) {
    const { connection, spaces, isPlain } = seen;
    if (spaces.length === 0) return refuse(msg, REFUSED);
    if (!isPlain && msg.params?.name === LIST_TOOL) {
      const found = await namesOf(seen);
      // One can have been taken back while the others were opened.
      const now = look(secret);
      const left = now.connection?.id === connection.id ? now.spaces.map(({ code }) => code) : [];
      const workspaces = found.filter((one) => left.includes(one.in));
      if (workspaces.length === 0) throw new Refusal('forbidden', REFUSED);
      const text = workspaces.map((one) => `${one.name}: ${one.in}`).join('\n');
      return answerTo(msg, { ...textOf(text), structuredContent: { workspaces } });
    }
    const { entry, name, args } = readCall(msg, seen, isWindow);
    // The app's window has its own tools. It says who it is, and the tools check that again.
    const isOwn = hasWindow(seen) && !msg.params.name.endsWith(SUFFIX) && isWindow(args);
    const check = isOwn ? checkWindow : checkWork;
    let checked;
    try {
      checked = check(connection, entry, name, args);
    } catch (err) {
      const { lineId, id, tokenMark: mark } = connection;
      if (err.jobs) onAsk({ id: lineId ?? id, code: entry.code, jobs: err.jobs, ...(mark ? { mark } : {}) });
      throw err;
    }
    const { action, leaveOut } = checked;
    const stillMay = () => {
      const again = look(secret);
      const { list, connection: now } = again;
      // The right to act as the window can be gone too, and more may have to be left out than at the start.
      if (now?.id !== connection.id || (isOwn && !hasWindow(again))) throw new Refusal('forbidden', REFUSED);
      const { leaveOut: more } = check(now, requireSpaceFor(list, now, entry.code), name, args);
      if (!more.every((job) => leaveOut.includes(job))) throw new Refusal('forbidden', REFUSED);
    };
    // Without this right, the window's pass must not reach the tools.
    if (!isOwn) delete args.window_pass;
    const inner = { ...msg, params: { ...msg.params, name, arguments: args } };
    const answer = await run(
      entry,
      (tools) => {
        if (!leaveOut.every((job) => tools.canLeaveOut?.includes(job))) throw new Refusal('forbidden', REFUSED);
        const options = { givenName: connection.name || null, leaveOut };
        const ask = () => askingBeforeSaves(stillMay, () => tools.handleRequest(inner, options));
        // Also when it was started for only one of them now: it can have read another one before.
        return spaces.length > 1 || connection.hasOthers ? checkedFirst(ask) : ask();
      },
      connection,
    );
    // It can have been taken back while the tool was reading.
    if (action === 'change') stillSee(stillMay);
    else stillMay();
    const { result } = answer ?? {};
    if (!isPlain && [OPENS_WINDOW, SNAPSHOT].includes(name) && isPlainObject(result?.structuredContent)) {
      const workspace = { name: nameOf(entry), colour: entry.colour, symbol: entry.symbol };
      return { ...answer, result: { ...result, structuredContent: { ...result.structuredContent, workspace } } };
    }
    if (isPlain || isOwn || action !== 'change' || !Array.isArray(result?.content) || result.isError) return answer;
    const where = { type: 'text', text: `Saved in ${nameOf(entry)}.` };
    return { ...answer, result: { ...result, content: [where, ...result.content] } };
  }

  /** `isWindow` says whether the arguments carry the pass of the app's own window. */
  return async function handleRequest(msg, { secret = null, isWindow = () => false } = {}) {
    if (!isPlainObject(msg)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
    if (msg.id === undefined || msg.id === null) return null;
    try {
      const seen = look(secret);
      if (msg.method === 'tools/call') return await call(msg, seen, { secret, isWindow });
      if (msg.method === 'tools/list') return await listTools(msg, seen);
      const isPage = String(msg.method).startsWith('resources/');
      if (isPage ? hasWindow(seen) : seen.isPlain)
        return await run(spaceOfWindow(seen), (tools) => tools.handleRequest(msg), seen.connection);
      if (msg.method === 'ping') return answerTo(msg, {});
      if (msg.method === 'initialize') {
        const protocolVersion = msg.params?.protocolVersion || '2024-11-05';
        const capabilities = { tools: { listChanged: true }, ...(hasWindow(seen) ? { resources: {} } : {}) };
        return answerTo(msg, { protocolVersion, capabilities, serverInfo: SERVER_INFO });
      }
      // A token gets the same words as before there were workspaces.
      const isToken = ['token', 'outside'].includes(seen.connection?.kind);
      const message = isPage && isToken ? NO_PAGES : `Method not found: ${msg.method}`;
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message } };
    } catch (err) {
      if (!(err instanceof Refusal)) throw err;
      // What is wrong with the list, a key or a folder is for the user, not for an assistant.
      const isForIt = ['forbidden', 'not_found', 'schema'].includes(err.code);
      const text = isForIt ? err.message : 'This is not available now.';
      if (msg.method === 'tools/call') return refuse(msg, text);
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: text } };
    }
  };
}
