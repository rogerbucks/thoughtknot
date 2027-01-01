// What speaks against a note, as a record of its own (#3573, docs/design/research-steps.md). The link opens it, in the same
// step, by a trigger of the open connection. It is an entry in the change log, under the note that it is about, so nothing
// changes it afterwards, and it outlives the link and the note that the evidence came from. Only entries by the user say
// how it stands. No assistant reads these.
import { startsAs } from './baseline-places.mjs';
import { sha256Canonical } from './core-repo-helpers.mjs';
import { wordsOf } from './evidence.mjs';
import { CHALLENGES, hasMarks, logChallenge } from './research-challenge-guard.mjs';
import { heldIn, needMe } from './research-guard.mjs';
import { isMyLink } from './research-mine.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { BY_ME } from './who-writes.mjs';

/** Any one of these means that it could change a decision, so then it can't wait. */
export const TESTS = Object.freeze(['flips', 'size', 'undo', 'depends']);
const MOST_LETTERS = 4000;

/** The day where the app runs, which is the user's. The user picks a day to look again by their own calendar. */
const today = () => {
  const at = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
};

const read = (db, id) => db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);

/** Every entry about a note, or about any, the oldest first. */
export function entriesOf(db, note = null) {
  const rows = db.prepare(
    `SELECT r.rev_id, r.record_id, r.diff_json, r.recorded_at, r.agent_name, ${BY_ME} AS isMe FROM revisions r
     WHERE r.table_name = '${CHALLENGES}' AND (@note IS NULL OR r.record_id = @note) ORDER BY r.rev_id`,
  );
  return rows.all({ note }).map((row) => ({
    ...JSON.parse(row.diff_json),
    ...{ rev: row.rev_id, note: row.record_id, at: row.recorded_at, who: row.agent_name, isMe: row.isMe === 1 },
  }));
}

/** The decisions that rest on a note. A suggestion doesn't count until the user agrees. */
export const decisionsOn = (db, id) =>
  db
    .prepare(
      `SELECT n.*, json_object('id', e.id, 'properties_json', e.properties_json) AS link FROM edges e JOIN nodes n ON n.id = e.from_id AND n.deleted_at IS NULL
       WHERE e.to_id = ? AND e.kind = 'rests_on' AND e.deleted_at IS NULL ORDER BY n.id`,
    )
    .all(id)
    .filter((one) => startsAs(one) === 'frozen' && isMyLink(db, JSON.parse(one.link)))
    .map((one) => one.id);

/**
 * What the user had in front of them. When any of it changes, the answer is asked for again. `about` has the statement and
 * the decisions of a note that is in the other vault.
 */
function seenNow(db, { note, from, why }, about = null) {
  const source = read(db, from);
  const words = source ? sha256Canonical([wordsOf(source)]) : null;
  const { statement, decisions } = about ?? { statement: read(db, note)?.title, decisions: decisionsOn(db, note) };
  // `format` says how the words were read, so that only an answer from before it is compared the old way.
  return { statement: statement ?? null, words, why, decisions, format: 2 };
}

/** Answers saved by an earlier version took in every key of the source. Such an answer still stands. */
function isWordsThen(db, { from }, { words, format }) {
  const source = format ? null : read(db, from);
  return Boolean(source) && words === sha256Canonical([wordsOf(source, { skip: [] })]);
}

/** When the user gave the result that the note has now. */
const resultAt = (db, note) => heldIn(read(db, note)?.content_json)?.result?.[0]?.at ?? null;

function cameBack(db, challenge, { saw, until, ...answer }, about) {
  // Settling the note was the answer, so it goes with the result, as by Undo.
  if (answer.kind === 'settled' && answer.result !== resultAt(db, challenge.note)) return 'settled';
  const now = seenNow(db, challenge, about);
  if (now.statement !== saw.statement) return 'statement';
  // Evidence that is gone says nothing new.
  const isReworded = now.words !== null && now.words !== saw.words && !isWordsThen(db, challenge, saw);
  if (isReworded || now.why !== saw.why) return 'evidence';
  if (now.decisions.some((id) => !saw.decisions.includes(id))) return 'decision';
  return answer.kind === 'later' && until && until <= today() ? 'day' : null;
}

/** One challenge as it stands: 'check' until the user looked at it, 'open', 'answered', or 'gone' once they took it away. */
function standing(db, entries, about) {
  const mine = entries.filter((one) => one.isMe);
  // What the user stands behind is not reworded by someone else.
  const told = (mine.length > 0 ? mine : entries).findLast((one) => one.kind === 'open') ?? entries[0];
  const { id, note, link, from, source, statement, why } = told;
  const last = mine.at(-1);
  const one = {
    id,
    note,
    link,
    from,
    source,
    statement,
    why,
    at: told.at,
    who: entries[0].who,
    rev: entries.at(-1).rev,
  };
  if (!last) return { ...one, state: 'check' };
  if (last.kind === 'taken') return { ...one, state: 'gone' };
  if (last.kind === 'open') return { ...one, state: 'open' };
  const back = cameBack(db, one, last, about);
  const { kind, why: reason = '', tests = [], until = null, at } = last;
  return { ...one, state: back ? 'open' : 'answered', back, answer: { kind, why: reason, tests, until, at } };
}

/** The challenges of a note, or of every note. */
export function challengesOf(db, note = null, about = null) {
  if (!hasMarks(db)) return [];
  const byId = new Map();
  for (const one of entriesOf(db, note)) {
    if (!one.id || (note === null && !read(db, one.note))) continue;
    byId.set(`${one.note} ${one.id}`, [...(byId.get(`${one.note} ${one.id}`) ?? []), one]);
  }
  return [...byId.values()].map((entries) => standing(db, entries, about)).filter((one) => one.state !== 'gone');
}

export const openOn = (db, note, about = null) => challengesOf(db, note, about).filter((one) => one.state === 'open');

function readAnswer({ kind, why = '', tests = [], until = null }) {
  if (!['keep', 'later', 'again'].includes(kind)) throw new Refusal('schema', 'Keep it, look later, or open it again.');
  if (typeof why !== 'string' || why.length > MOST_LETTERS) throw new Refusal('schema', 'The reason is too long.');
  if (!Array.isArray(tests) || !tests.every((one) => TESTS.includes(one))) throw new Refusal('schema', 'No such test.');
  if (until !== null && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Refusal('schema', 'The day is not a date.');
  if (kind === 'keep' && !why.trim()) throw new Refusal('schema', 'Say why you keep it.');
  if (kind === 'later' && tests.length > 0) {
    throw new Refusal('schema', 'This could change a decision, so it can’t wait. Keep the note, or change it.');
  }
  return { kind, why: why.trim(), tests, until: kind === 'later' ? until : null };
}

/** The user's answer to one challenge. `seen` is the newest entry that they saw. */
export function answerChallenge(repo, given, { about = null } = {}) {
  needMe();
  if (!isPlainObject(given)) throw new Refusal('schema', 'An answer is needed.');
  const { note, id, seen } = given;
  const answer = readAnswer(given);
  return repo.studioDb.writeImmediate((db) => {
    const one = challengesOf(db, String(note), about).find((it) => it.id === id);
    if (!one) throw new Refusal('not_found', 'That is no longer there.');
    const now = about?.rev ?? read(db, String(note))?.rev;
    if (one.rev !== seen || (given.rev !== undefined && given.rev !== now))
      throw new Refusal('conflict', 'This changed while you were reading it. Look again.');
    const { link, from, source, statement, why } = one;
    if (answer.kind === 'again') logChallenge(db, { kind: 'open', note, id, link, from, source, statement, why });
    else logChallenge(db, { ...answer, note, id, saw: seenNow(db, one, about) });
    return challengesOf(db, note, about).find((it) => it.id === id);
  }).result;
}

/** Settling or withdrawing a note with a reason answers all that was open on it: the user had both sides in front of them. */
export function answerAll(db, note, { is, why }, about = null) {
  const result = resultAt(db, note);
  for (const one of openOn(db, note, about))
    logChallenge(db, { kind: 'settled', is, why, result, note, id: one.id, saw: seenNow(db, one, about) });
}
