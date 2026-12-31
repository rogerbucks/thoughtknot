// Runs one tool call of an AI that may not have a kind of work, such as Finance (#3584). Reading goes through a view of
// the database without it. A change goes to the database itself, where the records that are left out can't be touched, and
// its answer is looked through before the AI gets it.
import { FINANCE_SUMS, ONLY_FOR_THE_WINDOW, TYPES_BY_JOB, kindOfWork } from './ai-tool-jobs.mjs';
import { endWith } from './answer-lines.mjs';
import { NOT_THERE, guardChanges, hideBehindViews, isTextOf, readRefs, readTitles } from './leave-out-views.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

/** What can be left out so far. */
export const CAN_LEAVE_OUT = Object.freeze(['finance']);
const NOT_NOW = "This connection can't do that.";
/** Said on every answer, whether or not something was left out, so that it never tells that anything was. */
const SAID = Object.freeze({ finance: "Finance isn't included." });

const answerOf = (msg, text, isError) => ({
  jsonrpc: '2.0',
  id: msg.id,
  result: { ...(isError ? { isError } : {}), content: [{ type: 'text', text }] },
});

const PARTS = /[^A-Za-z0-9._-]+/;
/** Each id or name that a request has in it, also inside an address or a text that is JSON. */
function namesIn(value, found = new Set()) {
  if (typeof value === 'string') {
    found.add(value);
    // A name in the middle of a sentence is a word, and not a request for a record.
    if (value.length < 2000) for (const part of value.split(PARTS)) found.add(part);
  } else if (value && typeof value === 'object') {
    for (const [key, one] of Object.entries(value)) {
      found.add(key);
      namesIn(one, found);
    }
  }
  return found;
}

/** The number of a row, and how rare a word is, count what is left out too. */
const COUNTS_ALL = ['rowid', 'rank'];

/** An answer without the ids of what is left out: another record can still name one. */
function withoutRefs(value, refs) {
  const names = (text) => typeof text === 'string' && !/\s/.test(text) && text.split(PARTS).some((p) => refs.has(p));
  const isOut = (one) => typeof one === 'string' && (refs.has(one) || names(one));
  if (isOut(value)) return null;
  if (Array.isArray(value)) return value.filter((one) => !isOut(one)).map((one) => withoutRefs(one, refs));
  if (!isPlainObject(value)) return value;
  const kept = Object.entries(value).filter(([key]) => !isOut(key) && !COUNTS_ALL.includes(key));
  return Object.fromEntries(kept.map(([key, one]) => [key, withoutRefs(one, refs)]));
}

/** For a change that names something left out. The tool says in its own words that it isn't there, before it writes. */
const writeNothing = (db) => (fn) => {
  try {
    fn(db);
  } catch (err) {
    if (err instanceof Refusal) throw err;
  }
  throw new Refusal('not_found', NOT_THERE);
};

const CORE = 'thoughtknot_core_request';
/** The window's tools that are about the app itself, and have no record in them. */
const ABOUT_THE_APP = [
  ...['thoughtknot_app_language', 'thoughtknot_problem', 'thoughtknot_backup_status', 'thoughtknot_backup_now'],
  ...['thoughtknot_test_connection', 'thoughtknot_change_fastmail_key'],
];
export const isAboutTheApp = (tool) => ABOUT_THE_APP.includes(tool);

/** What a call does, or null for one that is refused. */
function actionOf(tool, args, { leaveOut, isWindow }) {
  const kind = kindOfWork(tool, args);
  // In the window, a word such as "contracts" can be in any note that the user is writing. The database knows the type.
  const isByWord = isWindow && tool === CORE;
  if (kind) return !isByWord && kind.jobs.some((job) => leaveOut.includes(job)) ? null : kind.action;
  if (!isWindow) return null;
  // Routes that only the window uses, such as files.
  if (tool === CORE) return String(args.method || 'GET').toUpperCase() === 'GET' ? 'read' : 'change';
  if (!ONLY_FOR_THE_WINDOW.includes(tool)) return null;
  return tool === 'thoughtknot_app_snapshot' ? 'read' : 'change';
}

/** Another connection to the same database, with tools that use it. `run` gets the tools. */
async function onItsOwn({ studioDb, vaultRoot, readonly, prepare }, run) {
  const own = studioDb.openAnother({ readonly });
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'mcp', keyProvider: { openDb: () => own } });
  try {
    prepare(own);
    const store = new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 0, disablePrivate: true });
    return await run({ store, coordinator, db: own.db });
  } finally {
    coordinator.close();
  }
}

/**
 * `call(tools)` runs the message with the store and coordinator that it is given. For a change it also gets `withView`, to
 * read what else the answer says. The answer to a change never says more than that it is done when it has a name of
 * something that is left out in it. `isWindow` is for the app's own window, which has more tools.
 */
export async function answerWithout({ msg, leaveOut, studioDb, vaultRoot, isReadOnly = false, isWindow, call }) {
  const args = msg.params?.arguments ?? {};
  const action = actionOf(msg.params?.name, args, { leaveOut, isWindow });
  if (!action || !leaveOut.every((job) => CAN_LEAVE_OUT.includes(job))) return answerOf(msg, NOT_NOW, true);
  const asked = namesIn(args);
  const at = { studioDb, vaultRoot };
  const view = (own) => {
    hideBehindViews(own.db, leaveOut);
    own.writeImmediate = writeNothing(own.db);
  };
  const withView = (run) => onItsOwn({ ...at, readonly: true, prepare: view }, run);
  const read = () =>
    withView(async (tools) => {
      const refs = readRefs(tools.db);
      // What was asked for is said back in the same way as for something that isn't there.
      for (const name of asked) refs.delete(name);
      return withoutRefs(await call(tools, { isReading: true }), refs);
    });
  if (action === 'read') return read();
  return onItsOwn({ ...at, readonly: isReadOnly, prepare: ({ db }) => guardChanges(db, leaveOut) }, async (tools) => {
    const refs = readRefs(tools.db);
    // The tool itself then says that it isn't there, in its own words.
    if ([...asked].some((name) => refs.has(name))) return read();
    const said = JSON.stringify(args);
    const titles = readTitles(tools.db).filter((title) => !said.includes(JSON.stringify(title).slice(1, -1)));
    const answer = await call(tools, { isReading: false, withView });
    const text = JSON.stringify(answer);
    const told = titles.filter((title) => text.includes(JSON.stringify(title).slice(1, -1)));
    // A title such as "Car" is also in the words of other notes, and then it tells nothing.
    const tells = told.length > 0 && (await withView(({ db }) => told.some((title) => !isTextOf(db, title))));
    if (!tells) return withoutRefs(answer, refs);
    const isError = Boolean(answer?.error || answer?.result?.isError);
    return answerOf(msg, isError ? 'That was not done.' : 'Done.', isError);
  });
}

export const sayLeftOut = (answer, leaveOut) => endWith(answer, leaveOut.map((job) => SAID[job]).join(' '));

/** Everything that is there now, without the lists and sums that would say nothing, or zero. */
export function withoutParts(snapshot, leaveOut) {
  if (!leaveOut.includes('finance')) return snapshot;
  const without = (parts, names) =>
    parts && Object.fromEntries(Object.entries(parts).filter(([k]) => !names.includes(k)));
  return {
    ...snapshot,
    derived: without(snapshot.derived, FINANCE_SUMS),
    missionStores: without(snapshot.missionStores, TYPES_BY_JOB.finance),
  };
}
