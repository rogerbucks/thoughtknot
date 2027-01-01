// What speaks against a note, as a record of its own (#3573, docs/design/research-steps.md). The link opens it, in the same
// step, by a trigger of the open connection. It is an entry in the change log, under the note that it is about, so nothing
// changes it afterwards, and it outlives the link and the note that the evidence came from. Only entries by the user say
// how it stands. No assistant reads these.
import { startsAs } from './baseline-places.mjs';
import { nowUtcZ, sha256Canonical } from './core-repo-helpers.mjs';
import { wordsOf } from './evidence.mjs';
import { CHALLENGES, againstBy, hasMarks, logChallenge } from './research-challenge-guard.mjs';
import { needMe } from './research-guard.mjs';
import { isMyLink } from './research-mine.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { BY_ME } from './who-writes.mjs';

/** Any one of these means that it could change a decision, so then it can't wait. */
export const TESTS = Object.freeze(['flips', 'size', 'undo', 'depends']);
const MOST_LETTERS = 4000;

const read = (db, id) => db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);

/** Opens what has none yet: links from before the steps were used, or by an older app. */
export function openMissing(db) {
  if (!hasMarks(db)) return;
  const rows = db.prepare(
    `SELECT e.* FROM edges e JOIN nodes f ON f.id = e.from_id AND f.deleted_at IS NULL
       JOIN nodes t ON t.id = e.to_id AND t.deleted_at IS NULL
     WHERE e.kind IN ('contradicts', 'supports') AND e.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM revisions r
       WHERE r.table_name = '${CHALLENGES}' AND r.record_id = e.to_id AND json_extract(r.diff_json, '$.id') = e.id)`,
  );
  for (const edge of rows.all()) {
    const found = againstBy(db, edge);
    if (found) logChallenge(db, found, { isMe: isMyLink(db, edge) });
  }
}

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

const decisionsOn = (db, id) =>
  db
    .prepare(
      `SELECT n.* FROM edges e JOIN nodes n ON n.id = e.from_id AND n.deleted_at IS NULL
       WHERE e.to_id = ? AND e.kind = 'rests_on' AND e.deleted_at IS NULL ORDER BY n.id`,
    )
    .all(id)
    .filter((one) => startsAs(one) === 'frozen')
    .map((one) => one.id);

/** What the user had in front of them. When any of it changes, the answer is asked for again. */
function seenNow(db, { note, from, why }) {
  const source = read(db, from);
  const words = source ? sha256Canonical([wordsOf(source)]) : null;
  return { statement: read(db, note)?.title ?? null, words, why, decisions: decisionsOn(db, note) };
}

function cameBack(db, challenge, { saw, until, ...answer }) {
  const now = seenNow(db, challenge);
  if (now.statement !== saw.statement) return 'statement';
  // Evidence that is gone says nothing new.
  if ((now.words !== null && now.words !== saw.words) || now.why !== saw.why) return 'evidence';
  if (now.decisions.some((id) => !saw.decisions.includes(id))) return 'decision';
  return answer.kind === 'later' && until && until <= nowUtcZ().slice(0, 10) ? 'day' : null;
}

/** One challenge as it stands: 'check' until the user looked at it, 'open', 'answered', or 'gone' once they took it away. */
function standing(db, entries) {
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
  const back = cameBack(db, one, last);
  const { kind, why: reason = '', tests = [], until = null, at } = last;
  return { ...one, state: back ? 'open' : 'answered', back, answer: { kind, why: reason, tests, until, at } };
}

/** The challenges of a note, or of every note. */
export function challengesOf(db, note = null) {
  if (!hasMarks(db)) return [];
  const byId = new Map();
  for (const one of entriesOf(db, note)) {
    if (!one.id || (note === null && !read(db, one.note))) continue;
    byId.set(`${one.note} ${one.id}`, [...(byId.get(`${one.note} ${one.id}`) ?? []), one]);
  }
  return [...byId.values()].map((entries) => standing(db, entries)).filter((one) => one.state !== 'gone');
}

export const openOn = (db, note) => challengesOf(db, note).filter((one) => one.state === 'open');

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
export function answerChallenge(repo, given) {
  needMe();
  if (!isPlainObject(given)) throw new Refusal('schema', 'An answer is needed.');
  const { note, id, seen } = given;
  const answer = readAnswer(given);
  return repo.studioDb.writeImmediate((db) => {
    const one = challengesOf(db, String(note)).find((it) => it.id === id);
    if (!one) throw new Refusal('not_found', 'That is no longer there.');
    if (one.rev !== seen) throw new Refusal('conflict', 'This changed while you were reading it. Look again.');
    const { link, from, source, statement, why } = one;
    if (answer.kind === 'again') logChallenge(db, { kind: 'open', note, id, link, from, source, statement, why });
    else logChallenge(db, { ...answer, note, id, saw: seenNow(db, one) });
    return challengesOf(db, note).find((it) => it.id === id);
  }).result;
}

/** Settling or withdrawing a note with a reason answers all that was open on it: the user had both sides in front of them. */
export function answerAll(db, note, { is, why }) {
  for (const one of openOn(db, note))
    logChallenge(db, { kind: 'settled', is, why, note, id: one.id, saw: seenNow(db, one) });
}
