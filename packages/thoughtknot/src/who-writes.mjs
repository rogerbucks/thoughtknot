// Who is making the change that is being saved now (#3457). An assistant's call is wrapped in `writingAs`, and the change
// log asks `whoWrites`, so that no route in between has to pass the name on, or can forget to.
import { AsyncLocalStorage } from 'node:async_hooks';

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
 * filled from a copy of itself.
 */
export function writingAs({ kind, name, why, job }, fn) {
  const who = { kind, name: line(name, LIMITS.name), why: line(why, LIMITS.why), job: line(job, LIMITS.job) };
  return calls.run(Object.freeze(who), fn);
}

/** A route for the signed-in user. What it saves is theirs, unless a row says that something else made it. */
export const asOwner = (route) => (ctx) => writingAs({ kind: 'owner' }, () => route(ctx));

/** For what the app reads in by itself. Nobody typed it, also when the user started it. An assistant that did is named. */
export const readingIn = (fn) => (whoWrites().kind === 'assistant' ? fn() : writingAs({ kind: 'tool' }, fn));

/** Runs `fn` as the same writer, who takes a change back ('undo') or puts it back again ('redo'). */
export const undoing = (undoes, fn) => calls.run(Object.freeze({ ...whoWrites(), undoes }), fn);

export const whoWrites = () => calls.getStore() ?? NOT_NAMED;

/** Two changes are only shown as one when the same writer made them, for the same reason. */
export const WRITER = ['actor_kind', 'actor_id', 'agent_name', 'why', 'job'];

/** What the change log says of the writer. Only an assistant has a name and a reason here. */
export function writerOf(actorKind, actorId) {
  const { name, why, job } = actorKind === 'ai' ? whoWrites() : NOT_NAMED;
  return { actor_kind: actorKind, actor_id: actorId, agent_name: name, why, job };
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
    return { ...tool, inputSchema: { ...inputSchema, properties: { ...inputSchema.properties, ...ASKED } } };
  });

/** What was filled in, and the arguments without it, which is what the tool itself gets. */
export function takeWhy(args) {
  const { change_reason: why, change_job: job, ...rest } = args;
  return { why, job, rest };
}
