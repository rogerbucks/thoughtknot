// Several assistants on one note (#3521). A change by an assistant says which version it started from. When others have
// changed the note since, the two are put together. Where they changed the same words, what is saved stays, and the
// other version is kept in the change log for the user to pick from.
import crypto from 'node:crypto';
import { applyFieldDiffs, canonicalJson } from './core-repo-helpers.mjs';
import { isByAppWindow, logRevision } from './core-revisions.mjs';
import { mergeChanges } from './merge-changes.mjs';
import { putBack } from './research-guard.mjs';
import { Refusal, TRUST_LABELS, isPlainObject } from './schema.mjs';
import { FORMULAS } from '../web/field-cells.js';
import { SEEN, noteSaved, whoWrites } from './who-writes.mjs';

/** What the entries are filed under that hold the other version of a change. */
export const CLASHES = 'clashes';
const JSON_COLS = new Set(['content_json', 'properties_json', 'representations']);
/** What the app itself keeps on a record. Two values of it are no clash of words. */
const BY_THE_APP =
  /^(?:rev|source|trust_status|verifiedAt|verified_at|updated_at|updatedAt|created_by_kind|scope_profile|external_client_id|_.*)$/;
/** These start like the app's own, and hold what someone chose: how a live list looks, and formulas. */
const CHOSEN = new Set(['_lens_meta', FORMULAS]);
const isStamp = (key, part) => key === 'control' && BY_THE_APP.test(part);
function isByTheApp({ path: [col, key, ...more], stands, other }) {
  if (key === undefined) return BY_THE_APP.test(col);
  if (!JSON_COLS.has(col)) return false;
  const inFormulas = [key, ...more].indexOf(FORMULAS);
  // An answer is worked out again when it is read.
  if (inFormulas >= 0) return [key, ...more].at(-1) === 'answer';
  if (more.length > 0) return isStamp(key, more[0]) || (key !== '_lens_meta' && key.startsWith('_'));
  if (key === 'status') return TRUST_LABELS.includes(stands) && TRUST_LABELS.includes(other);
  return BY_THE_APP.test(key) && !CHOSEN.has(key);
}

const VERSION = Symbol('version');
/** Notes which version of its row a record was read from. A copy of the record doesn't have it, and nothing stores it. */
export const atVersion = (record, rev) => Object.defineProperty(record, VERSION, { value: rev });
/** The record as a tool shows it, with the version that a change of it has to name. */
export const showVersion = (record, from = record) =>
  Number.isInteger(from?.[VERSION]) ? { ...record, [SEEN]: from[VERSION] } : record;
export const versionOf = (record) => record?.[VERSION] ?? null;

const parse = (value) => (typeof value === 'string' ? JSON.parse(value || '{}') : (value ?? {}));
/** What comes in has to be a whole value. Nothing at all would otherwise count as taking everything out. */
function parseGiven(col, value) {
  try {
    const given = typeof value === 'string' ? JSON.parse(value) : value;
    if (isPlainObject(given)) return given;
  } catch {
    // Said below.
  }
  throw new Refusal('schema', `${col} must be an object.`);
}

/** The note as it was at this version, or null when the change log no longer has all of it. */
function versionAt(db, node, rev) {
  const all = db
    .prepare(
      `SELECT op, record_rev, diff_json FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND record_rev >= ?
       ORDER BY rev_id DESC`,
    )
    .all(node.id, rev);
  // One entry can stand for several versions, and a change can have none. Then what it was like at this one is not known.
  if (new Set(all.map((one) => one.record_rev)).size <= node.rev - rev) return null;
  let then = node;
  for (const { op, diff_json: text } of all.filter((one) => one.record_rev > rev)) {
    const diff = JSON.parse(text);
    if (op === 'insert' || !Array.isArray(diff)) return null;
    then = applyFieldDiffs(then, diff, { reverse: true });
  }
  return then;
}

/** A title is stored in three places, and is one clash. The same words in two places of a text are two. */
function onePerWords(clashes) {
  const byWords = new Map();
  for (const { path, ...more } of clashes) {
    const key = canonicalJson([more.stands, more.other, more.base, more.at ?? null]);
    if (byWords.has(key)) byWords.get(key).paths.push(path);
    else byWords.set(key, { paths: [path], ...more });
  }
  return [...byWords.values()];
}

/** Leaving the step of a note out is no change of it, so it can't clash with one by the user. */
const givenFor = (base, col, value) => {
  const given = parseGiven(col, value);
  return col === 'content_json' ? putBack(base.content_json, given) : given;
};

const isAssistant = (ctx) => ctx.actorKind === 'ai' && !isByAppWindow(ctx.actorId);

/**
 * What an assistant's change from version `rev` comes to on top of the note as it is now, and where it clashes. Anyone
 * else's is refused, because their own screen asks them.
 */
export function onTopOf(db, node, rev, patch, ctx) {
  const refuse = (why) => new Refusal('conflict', `Revision mismatch on nodes/${node.id}. ${why}`);
  if (!isAssistant(ctx) || !ctx.isRevStated) throw refuse('It was changed since.');
  const again = 'Read it again, and make the change on what it says now.';
  const base = rev < node.rev ? versionAt(db, node, rev) : null;
  if (!base) throw refuse(again);
  const clashes = [];
  const out = {};
  for (const [col, value] of Object.entries(patch)) {
    const three = JSON_COLS.has(col)
      ? [parse(base[col]), parse(node[col]), givenFor(base, col, value)]
      : [base[col], node[col], value];
    const { merged, clashes: found } = mergeChanges(...three);
    if (isPlainObject(merged) && Number.isInteger(merged.rev)) merged.rev = node.rev + 1;
    out[col] = merged;
    clashes.push(...found.map((one) => ({ ...one, path: [col, ...one.path] })));
  }
  whoWrites().merged?.add(node.id);
  return { patch: out, clashes: onePerWords(clashes.filter((one) => !isByTheApp(one))) };
}

/** Keeps the other version of each clash, and tells the one who made the change. */
export function keepClashes(db, node, { from, clashes, ctx }) {
  for (const clash of clashes) {
    logRevision(db, {
      txId: `clash/${crypto.randomUUID()}`,
      recordRev: node.rev,
      tableName: CLASHES,
      recordId: node.id,
      op: 'batch',
      diff: clash,
      recordedAt: ctx.now,
      source: ctx.source,
      actorKind: ctx.actorKind,
      actorId: ctx.actorId,
      fromRev: from,
    });
    whoWrites().clashes?.push({ id: node.id, stands: clash.stands });
  }
}

/**
 * The version that an assistant said its change of this record starts from. Undefined where no assistant writes, or with a
 * tool that reads the record itself. Any other has to say it, also for a record that it did not name.
 */
export function startOf(...ids) {
  const { starts } = whoWrites();
  if (!starts) return undefined;
  const id = ids.find((one) => starts.has(one)) ?? ids[0];
  const rev = starts.get(id) ?? null;
  if (rev !== null) return rev;
  throw new Refusal(
    'precondition',
    `There is a "${id}" already. Read it first, then send its ${SEEN} as started_from, so that nobody's change is lost.`,
  );
}

/** Saves a whole record on top of what others did since version `start`, which is undefined when nobody said one. */
export function saveFrom(repo, row, start, patch, ctx) {
  if (start === undefined) return repo.updateNode(row.id, row.rev, patch, ctx);
  const { trust_status: trust, verified_at: at, ...words } = patch;
  // The words of a note that the user checked can change, and that takes the check off. The baseline stays (#3457).
  const all = row.trust_status === 'official' ? words : { ...words, trust_status: trust, verified_at: at };
  return repo.updateNode(row.id, start, all, { ...ctx, isRevStated: true });
}

/** For a link or a place, which is one thing that is not put together from two changes. */
export function needNewest(row, ...ids) {
  const rev = startOf(...ids);
  if (rev === undefined || rev === (versionOf(row) ?? row.rev)) return;
  throw new Refusal(
    'conflict',
    `"${ids[0]}" was changed since. Read it again, and make the change on what it says now.`,
  );
}

/** What was saved: the record that was given, or what it came to on top of the changes of others. */
export function savedAs(given, id, read) {
  const { merged, starts } = whoWrites();
  if (!merged?.size && !starts?.has(id)) return given;
  const now = read();
  noteSaved(id, versionOf(now));
  return now && merged.size > 0 ? now : given;
}

const A_DAY = 24 * 60 * 60 * 1000;

/**
 * Whether another assistant put this here, or another job of the same one in the last day, which can still be going on.
 * A tool that replaces a whole list leaves those alone.
 */
export function isOthersPlace(db, id) {
  const who = whoWrites();
  if (who.kind !== 'assistant') return false;
  const put = db
    .prepare(
      `SELECT agent_name, job, recorded_at FROM revisions WHERE table_name = 'placements' AND record_id = ? AND op = 'insert'
         AND actor_kind = 'ai' ORDER BY rev_id DESC LIMIT 1`,
    )
    .get(id);
  const differs = (a, b) => (a ?? null) !== null && a !== (b ?? null);
  if (!put) return false;
  const isRecent = Date.now() - Date.parse(put.recorded_at) < A_DAY;
  return differs(put.agent_name, who.name) || (isRecent && differs(put.job, who.job));
}
