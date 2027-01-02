// Runs one tool call of an AI that may not have a kind of work, such as Finance (#3584). Reading goes through a view of
// the database without it. A change goes to the database itself, where the records that are left out can't be touched, and
// its answer is looked through before the AI gets it.
import { FORMULAS } from '../web/field-cells.js';
import { FINANCE_SUMS, ONLY_FOR_THE_WINDOW, TYPES_BY_JOB, kindOfWork } from './ai-tool-jobs.mjs';
import { endWith } from './answer-lines.mjs';
import { NOT_THERE, guardChanges, hideBehindViews, readRefs } from './leave-out-views.mjs';
import { IS_DATA, isOnlyForUser } from './only-for-user.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

/** The titles of what is left out. `isTable` is for one that only data tables have. */
const readTitles = (db) =>
  db
    .prepare(
      `SELECT title, MIN(${IS_DATA}) AS isTable FROM main.nodes
       WHERE id IN (SELECT id FROM temp.left_out) AND title <> '' GROUP BY title`,
    )
    .all();

/** Whether a text is in a record that this connection can see. */
const isTextOf = (db, text) =>
  Boolean(
    db
      .prepare(
        `SELECT 1 FROM nodes WHERE instr(title, @text) OR instr(content_json, @inJson) OR instr(properties_json, @inJson) LIMIT 1`,
      )
      .get({ text, inJson: JSON.stringify(text).slice(1, -1) }),
  );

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
/** What the user or the AI writes. An id in there is a word, or a link that a note has, and the note has to keep it. */
const WORDS = new Set(
  (
    'title name note text summary description words quote label query reason why tags bodyText set rows ' +
    'content_json properties_json content properties'
  ).split(' '),
);
/** A record is words as well, apart from these. */
const IN_RECORD = new Set(['id', 'parent_id']);

const parsed = (text) => {
  if (!/^[[{]/.test(text)) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
/** Each id that a change is about, also inside an address. */
function idsIn(value, found = new Set()) {
  if (typeof value === 'string') {
    found.add(value);
    if (!/\s/.test(value)) for (const part of value.split(PARTS)) found.add(part);
    // Settings can come as a text of JSON, with spaces in it or around it. What it names counts all the same.
    const inside = /^\s*[[{]/.test(value) ? parsed(value.trim()) : null;
    if (inside && typeof inside === 'object') {
      for (const part of JSON.stringify(inside).split(PARTS)) found.add(part);
      idsIn(inside, found);
    }
  } else if (value && typeof value === 'object') {
    for (const [key, one] of Object.entries(value)) {
      if (key === 'record' && isPlainObject(one)) for (const own of IN_RECORD) idsIn(one[own], found);
      else if (!WORDS.has(key) && !(key === 'body' && typeof one === 'string')) idsIn(one, found);
    }
  }
  return found;
}

/**
 * The number of a row, how rare a word is, and how much a backup holds count what is left out too. A note can have a value
 * with such a name.
 */
const isCount = (row, key) =>
  (key === 'counts' && (Object.hasOwn(row, 'dbSha256') || Object.hasOwn(row, 'manifest_sha256'))) ||
  (key === 'rowid' && Object.keys(row)[0] === key) ||
  (key === 'rank' && Object.hasOwn(row, 'snippet'));

export function withoutCounts(value) {
  if (Array.isArray(value)) return value.map(withoutCounts);
  if (!isPlainObject(value)) return value;
  const kept = Object.entries(value).filter(([key]) => !isCount(value, key));
  return Object.fromEntries(kept.map(([key, one]) => [key, withoutCounts(one)]));
}

/** The columns with what a note says itself. */
const OWN_WORDS = ['content_json', 'properties_json', 'content', 'properties'];
/** Where a row says what it is, or what it belongs to. */
const isAddress = (key) => /(?:^|_)ids?$|Id$/.test(key);
/** Whether `isIt(part, key)` is true for any part of an answer, also inside a text that is JSON. `skip` is for what isn't looked at. */
function hasPart(value, isIt, skip, at = '') {
  const one = typeof value === 'string' ? parsed(value) : value;
  if (isIt(one, at)) return true;
  if (!one || typeof one !== 'object') return false;
  const keyOf = (key) => (Array.isArray(one) ? at : key);
  return Object.entries(one).some(([key, each]) => !skip(key, each) && hasPart(each, isIt, skip, keyOf(key)));
}

/** The notes in the answer to a change, as this AI would read them. Their totals were worked out with everything in them. */
function asSeen(value, find) {
  if (Array.isArray(value)) return value.map((one) => asSeen(one, find));
  if (!isPlainObject(value)) return value;
  const table = ['properties_json', 'deltas_json'].find((column) => Object.hasOwn(value, column));
  const own = typeof value.id === 'string' && table ? find[table](value.id) : null;
  return own
    ? { ...value, ...own }
    : Object.fromEntries(Object.entries(value).map(([k, one]) => [k, asSeen(one, find)]));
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
  'thoughtknot_test_connection',
];
export const isAboutTheApp = (tool) => ABOUT_THE_APP.includes(tool);

/** What a call does, or null for one that is refused. */
function actionOf(tool, args, { leaveOut, isWindow }) {
  const kind = kindOfWork(tool, args);
  // The window draws what is there by type, and gets it without what is left out.
  const isByType = isWindow && tool === CORE;
  if (kind) return !isByType && kind.jobs.some((job) => leaveOut.includes(job)) ? null : kind.action;
  if (!isWindow) return isOnlyForUser(leaveOut) ? 'change' : null;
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

const IS_NAME = /^(?:title|name|label)$|(?:_title|_name|Title|Name)$/;
const QUOTES = ['""', '“”', '‘’', "''"];
/** The answer to a change, or null when it tells something of what is left out. */
function checked(given, { refs, titles, db, said, fromView }) {
  const options = db.prepare('SELECT deltas_json FROM view_overrides WHERE id = ?');
  const answer = asSeen(given, { deltas_json: (id) => options.get(id), properties_json: () => null });
  const isSeen = (_key, one) => fromView.has(one);
  const isRef = (one, key) => isAddress(key) && refs.has(one);
  if (hasPart(answer, isRef, (key, one) => OWN_WORDS.includes(key) || isSeen(key, one))) return null;
  // A title such as "Car" is also in the words of other notes, and then it tells nothing.
  const own = (text) => text.replace(/ → HTTP \d{3}$/, '');
  const isIn = (text, key, { title, isTable }) => {
    // A table is often called by one everyday word, such as "saved", which the app says too. Then only a name counts.
    if (!isTable || /\s/.test(title.trim())) return own(text).includes(title);
    return (text === title && IS_NAME.test(key)) || QUOTES.some(([a, b]) => text.includes(`${a}${title}${b}`));
  };
  const inText = (text, key) => (one) => isIn(text, key, one) && !said.includes(one.title) && !isTextOf(db, one.title);
  if (hasPart(answer, (one, key) => typeof one === 'string' && titles.some(inText(one, key)), isSeen)) return null;
  const find = db.prepare('SELECT properties_json, content_json FROM nodes WHERE id = ?');
  const seen = [];
  const next = asSeen(answer, {
    properties_json: (id) => (seen.push(find.get(id)), seen.at(-1)),
    deltas_json: () => null,
  });
  // A total anywhere else, such as in a frozen copy.
  const isShown = (key, one) => isSeen(key, one) || seen.some((row) => row && Object.values(row).includes(one));
  return hasPart(next, (one) => isPlainObject(one) && Object.hasOwn(one, FORMULAS), isShown) ? null : next;
}

/**
 * `call(tools)` runs the message with the store and coordinator that it is given, or runs `again` in its place. For a
 * change it also gets `withView`, to read what else the answer says. The answer to a change never says more than that it is
 * done when it tells something of what is left out. `finish` gets each answer last. `isWindow` is for the app's own window,
 * which has more tools.
 */
export async function answerWithout({
  msg,
  leaveOut,
  studioDb,
  vaultRoot,
  isReadOnly = false,
  isWindow,
  call,
  finish = (_db, answer) => answer,
}) {
  const args = msg.params?.arguments ?? {};
  const action = actionOf(msg.params?.name, args, { leaveOut, isWindow });
  if (!action || !leaveOut.every((job) => isOnlyForUser([job]) || CAN_LEAVE_OUT.includes(job)))
    return answerOf(msg, NOT_NOW, true);
  const at = { studioDb, vaultRoot };
  const view = (own) => {
    hideBehindViews(own.db, leaveOut, { from: studioDb, isWindow });
    own.writeImmediate = writeNothing(own.db);
  };
  const withView = (run) => onItsOwn({ ...at, readonly: true, prepare: view }, run);
  const read = () => withView(async (tools) => withoutCounts(finish(tools.db, await call(tools, { isReading: true }))));
  if (action === 'read') return read();
  return onItsOwn(
    { ...at, readonly: isReadOnly, prepare: ({ db }) => guardChanges(db, leaveOut, studioDb) },
    async (tools) => {
      const refs = readRefs(tools.db, { isByRow: msg.params.name === CORE });
      // The tool itself then says that it isn't there, in its own words.
      if ([...idsIn(args)].some((name) => refs.has(name))) return read();
      const fromView = new Set();
      const readMore = async (run) => {
        const found = await withView(run);
        if (found && typeof found === 'object') fromView.add(found);
        return found;
      };
      const answer = await call(tools, { isReading: false, withView: readMore });
      const about = { refs, titles: readTitles(tools.db), said: JSON.stringify(args), fromView };
      const isError = Boolean(
        answer?.error || answer?.result?.isError || answer?.result?.structuredContent?.ok === false,
      );
      // A change of one reminder is answered with all of them, so they are read again as they are here.
      if (msg.params.name === CORE && args.path === '/reminders' && answer?.result?.structuredContent?.ok) {
        const again = { ...msg, params: { ...msg.params, arguments: { ...args, method: 'GET', body: undefined } } };
        return withView(async (own) => withoutCounts(finish(own.db, await call(own, { isReading: true, again }))));
      }
      return withView(({ db }) => {
        const next = checked(answer, { ...about, db });
        return next
          ? withoutCounts(finish(db, next))
          : answerOf(msg, isError ? 'That was not done.' : 'Done.', isError);
      });
    },
  );
}

export const sayLeftOut = (answer, leaveOut) =>
  leaveOut.length === 0 ? answer : endWith(answer, leaveOut.map((job) => SAID[job]).join(' '));

function sanitizeLenses(lenses) {
  if (!isPlainObject(lenses)) return lenses;
  return {
    ...lenses,
    ...(Array.isArray(lenses.cashflow_gates)
      ? { cashflow_gates: lenses.cashflow_gates.filter((g) => !String(g?.id || '').startsWith('crunch-')) }
      : {}),
    ...(Object.hasOwn(lenses, 'scenario_assumptions') ? { scenario_assumptions: [] } : {}),
  };
}

function sanitizeAtlas(atlas) {
  if (!isPlainObject(atlas) || !isPlainObject(atlas.lenses) || !isPlainObject(atlas.lenses.money)) return atlas;
  return {
    ...atlas,
    lenses: { ...atlas.lenses, money: { ...atlas.lenses.money, nodes: [], edges: [], gaps: [] } },
  };
}

/** Removes finance summaries, crunch gates, scenario assumptions, and the atlas money lens without mutating input. */
export function stripFinanceFromDerived(derived, { dropSums = false } = {}) {
  if (!isPlainObject(derived)) return derived;
  const entries = Object.entries(derived).filter(([k]) => !dropSums || !FINANCE_SUMS.includes(k));
  const next = Object.fromEntries(entries);
  if (Object.hasOwn(next, 'lenses')) next.lenses = sanitizeLenses(next.lenses);
  if (Object.hasOwn(next, 'connection_atlas')) next.connection_atlas = sanitizeAtlas(next.connection_atlas);
  return next;
}

/** Everything that is there now, without the lists and sums that would say nothing, or zero. */
export function withoutParts(snapshot, leaveOut) {
  if (!leaveOut.includes('finance')) return snapshot;
  const without = (parts, names) =>
    parts && Object.fromEntries(Object.entries(parts).filter(([k]) => !names.includes(k)));
  return {
    ...snapshot,
    // So that the finance screen says so, and doesn't look empty.
    isFinanceLeftOut: true,
    derived: stripFinanceFromDerived(snapshot.derived, { dropSums: true }),
    missionStores: without(snapshot.missionStores, TYPES_BY_JOB.finance),
  };
}
