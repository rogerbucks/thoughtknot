// Who is making the change that is being saved now (#3457). An assistant's call is wrapped in `writingAs`, and the change
// log asks `whoWrites`, so that no route in between has to pass the name on, or can forget to.
import { AsyncLocalStorage } from 'node:async_hooks';
import { revInEtag } from './rev-etag.mjs';

/** The name in the change log of the user's window beside an assistant. */
export const APP_WINDOW = 'app-window';
/**
 * The same tools in the user's own browser, where they signed in. It has the same rights. A request can add the name of
 * its device after a slash, and that can't hold a colon, so no request can call itself this.
 */
const SIGNED_IN = `${APP_WINDOW}/:signed-in`;
export const isBySignedIn = (actorId) => `${actorId}/`.startsWith(`${SIGNED_IN}/`);
/** The same test in SQL, on the change log as `r`. */
export const BY_SIGNED_IN = `(r.actor_id = '${SIGNED_IN}' OR r.actor_id LIKE '${SIGNED_IN}/%')`;
/**
 * What does not wait in Review, on the change log as `r`: the user's own changes, also those made in the window beside an
 * assistant, as Review has it for notes.
 */
const IN_WINDOW = `(COALESCE(r.actor_id, '') = '${APP_WINDOW}' OR COALESCE(r.actor_id, '') LIKE '${APP_WINDOW}/%')`;
export const BY_USER = `(r.actor_kind = 'human' OR ${IN_WINDOW})`;
/**
 * A change that the user wrote, on the change log as `r`. A job that the app runs by itself is logged as the user's too, so
 * outside their window only the doors of the user's own screens count. To delete is to write nothing, and to go back to an
 * earlier version only brings back what other rows of the log tell of.
 */
export const WRITTEN_BY_USER = `(${IN_WINDOW} OR (r.actor_kind = 'human'
  AND (r.op = 'delete' OR r.source IN ('page', 'http_core', 'mcp_app', 'revision_revert'))))`;
/** What only the user can have written, on the change log as `r`: where they signed in, and not beside an assistant. */
export const BY_ME = `(${BY_SIGNED_IN} OR (r.actor_kind = 'human' AND NOT ${IN_WINDOW}))`;
export const windowName = () => (whoWrites().isSignedIn ? SIGNED_IN : APP_WINDOW);

const calls = new AsyncLocalStorage();
const NOT_NAMED = Object.freeze({ kind: null, name: null, why: null, job: null });

const LIMITS = { name: 60, why: 500, job: 120 };
/** One line of plain text. Signs that show nothing, or turn the text around, are left out. */
const line = (value, limit) => {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, '')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();
  return [...text].slice(0, limit).join('').trim() || null;
};

/**
 * Runs `fn`, and everything it waits for, as this writer. `kind` is
 * 'owner' for the signed-in user, 'window' for their window in Antigravity, 'assistant', 'tool' for a feed
 * or an inbox that the app reads by itself, or 'copy' for a vault that is
 * filled from a copy of itself. `isSignedIn` is for a window that the user signed in to, in their own browser.
 * `leaveOut` gives a value as this assistant may read it.
 */
export function writingAs({ kind, name, why, job, starts = null, isSignedIn = false, leaveOut = null }, fn) {
  const who = {
    kind,
    isSignedIn,
    starts,
    leaveOut,
    isChecked: whoWrites().isChecked === true,
    clashes: [],
    merged: new Set(),
    saved: new Map(),
    name: line(name, LIMITS.name),
    why: line(why, LIMITS.why),
    job: line(job, LIMITS.job),
  };
  return calls.run(Object.freeze(who), fn);
}

/** Keeps which version each record has after a change, to tell the assistant, who starts its next change from it. */
export function noteSaved(id, rev) {
  const { starts, saved } = whoWrites();
  // Only under the name that the assistant gave. Another could tell what else there is.
  if (starts?.has(id) && rev) saved.set(id, rev);
}

/** A route for the signed-in user. What it saves is theirs, unless a row says that something else made it. */
export const asOwner = (route) => (ctx) => writingAs({ kind: 'owner' }, () => route(ctx));

/** For what the app reads in by itself. Nobody typed it, also when the user started it. An assistant that did is named. */
export const readingIn = (fn) => (whoWrites().kind === 'assistant' ? fn() : writingAs({ kind: 'tool' }, fn));

/**
 * Runs `fn` so that what it saves waits for the user in every workflow (workflow.mjs). For an assistant that can read more
 * than one workspace, because it can carry words from one to the other.
 */
export const checkedFirst = (fn) => calls.run(Object.freeze({ ...whoWrites(), isChecked: true }), fn);

/** For a folder that the user loads or undoes. It is logged as brought in, and it is still the user who does it. */
export const loadingOwn = (fn) => calls.run(Object.freeze({ ...whoWrites(), isOwnLoad: true }), fn);

/** Runs `fn` as the same writer, who takes a change back ('undo') or puts it back again ('redo'). */
export const undoing = (undoes, fn) => calls.run(Object.freeze({ ...whoWrites(), undoes }), fn);

export const whoWrites = () => calls.getStore() ?? NOT_NAMED;

/** Whether this comes from the window beside an assistant, where it can't be told who of the two did it. */
export const isBesideAssistant = () => whoWrites().kind === 'window' && !whoWrites().isSignedIn;

/** Whether what was saved holds changes by others as well, so that it is not what the writer sent. */
export const isMerged = () => (whoWrites().merged?.size ?? 0) > 0;

/** Two changes are only shown as one when the same writer made them, for the same reason. */
export const WRITER = ['actor_kind', 'actor_id', 'agent_name', 'why', 'job'];

/** Some of the window's tools save with the rights of an assistant. The log still says that it was the window. */
function idInLog(actorKind, actorId) {
  const isWindows = whoWrites().kind === 'window' && ['human', 'ai'].includes(actorKind);
  if (!isWindows || (actorKind === 'human' && !isBesideAssistant())) return actorId;
  return String(actorId).startsWith(APP_WINDOW) ? actorId : windowName();
}

/**
 * What the change log says of the writer. Only an assistant has a name and a reason here. What the window beside an
 * assistant saves as the user's is told apart from what the user saves in ThoughtKnot itself.
 */
export function writerOf(actorKind, actorId) {
  const { name, why, job } = actorKind === 'ai' ? whoWrites() : NOT_NAMED;
  return { actor_kind: actorKind, actor_id: idInLog(actorKind, actorId), agent_name: name, why, job };
}

const ASKED = Object.freeze({
  change_reason: {
    type: 'string',
    description: 'Why you make this change, in one plain sentence for the user. It is kept in the history.',
  },
  change_job: {
    type: 'string',
    description: 'A short name for the job this change is part of. Use the same one for every change of that job.',
  },
});

const WRITES =
  /^thoughtknot_(?:propose_|make_table$|capture_|cite_|save_watcher$|run_watcher$|intake_run$|list_action$|workback_propose_|core_request$|app_save$|app_delete$|app_restore$|draft_mission$)/;

/** The tools, with the reason and the job as things to fill in on each one that can change something. */
export const askingWhy = (tools) =>
  tools.map((tool) => {
    if (!WRITES.test(tool.name)) return tool;
    const { inputSchema } = tool;
    const more = BY_ID.test(tool.name) ? { started_from: STARTED_FROM, ...ASKED } : ASKED;
    return { ...tool, inputSchema: { ...inputSchema, properties: { ...inputSchema.properties, ...more } } };
  });

/** What was filled in, and the arguments without it, which is what the tool itself gets. */
export function takeWhy(args) {
  const { change_reason: why, change_job: job, ...rest } = args;
  return { why, job, rest };
}

/** Tools that write a whole record under an id that they are given. It can be there already. */
const BY_ID = /^thoughtknot_(?:propose_(?:note|record|container|page|connector)|app_save|app_restore)$/;
export const isById = (tool) => BY_ID.test(tool);
/** What a tool that reads a record calls its version. A record that comes back with it says where it started. */
export const SEEN = 'current_version';
const STARTED_FROM = {
  type: 'integer',
  minimum: 1,
  description:
    'The current_version of the record when you read it. Needed to change one that exists, so that changes by others since are kept. In records, give each its own.',
};

const isObject = (one) => typeof one === 'object' && one !== null && !Array.isArray(one);
const isVersion = (rev) => Number.isInteger(rev) && rev > 0;

/** The version that the change of each record starts from, or null where none was given, and the arguments without. */
export function takeStarts(tool, args) {
  if (!isById(tool)) return { starts: null, rest: args };
  const starts = new Map();
  // For a tool with one record, the version can be beside it.
  const all = Array.isArray(args.records) ? null : args.started_from;
  const take = (one, id = one.id) => {
    const { started_from: said, [SEEN]: seen, ...rest } = one;
    // What was said on purpose counts before what came along with a copy of the record.
    const rev = [said, all, seen, revInEtag(one.etag)].find(isVersion) ?? null;
    for (const name of [id, one.id]) if (name !== undefined && name !== null) starts.set(String(name).trim(), rev);
    return rest;
  };
  const records = Array.isArray(args.records)
    ? { records: args.records.map((one) => (isObject(one) ? take(one) : one)) }
    : {};
  const id = args.id ?? args.versionId ?? (isObject(args.record) ? args.record.id : undefined);
  const own = take(args, id);
  const record = isObject(args.record) ? { record: take(args.record, id) } : {};
  return { starts, rest: { ...own, ...record, ...records } };
}
