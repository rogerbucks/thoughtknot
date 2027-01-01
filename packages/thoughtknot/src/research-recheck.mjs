// What the user should look at again (#3573): a note that rests on something that was refuted, withdrawn, challenged,
// changed or deleted. It goes all the way up, and stops where the user said that they keep the note as it is. Nothing of
// it is stored but that answer, so it can't be out of date.
import { hasMarks, logChallenge } from './research-challenge-guard.mjs';
import { challengesOf, entriesOf } from './research-challenges.mjs';
import { needMe } from './research-guard.mjs';
import { isMyLink } from './research-mine.mjs';
import { stepOf } from './research-steps.mjs';
import { Refusal } from './schema.mjs';

const MOST_LETTERS = 4000;
const FAILED = new Set(['refuted', 'inconclusive', 'withdrawn']);

/** What is wrong with a note itself, with a version, so that an answer covers only what it was about. */
function troubleOf(db, node, open) {
  const step = stepOf({ db }, node);
  const of = (why, version) => ({ id: node.id, title: node.title, why, version: `${why} ${version}` });
  if (step?.result && !step.result.isOfNow) return of('changed', node.title);
  if (step?.result && FAILED.has(step.state)) return of(step.state, step.result.at);
  const against = open.filter((one) => one.note === node.id);
  return against.length > 0 ? of('challenged', against.map((one) => one.rev).join(' ')) : null;
}

/**
 * Works out the causes for any note, and remembers what it looked up. `also` adds what private notes say, for the user's own
 * screen: `troubles`, by the id of the note, and what was `kept`.
 */
export function recheckIn(db, also = { troubles: new Map(), kept: () => [] }) {
  if (!hasMarks(db)) return () => [];
  const open = challengesOf(db).filter((one) => one.state === 'open');
  const entries = Map.groupBy(entriesOf(db), (one) => one.note);
  const read = db.prepare('SELECT * FROM nodes WHERE id = ?');
  const links = db.prepare("SELECT * FROM edges WHERE from_id = ? AND kind = 'rests_on'");
  const gone = ({ id, title }, at) => ({ id, title, why: 'deleted', version: `deleted ${at}` });
  const known = new Map();

  /** What a note rests on, each with what is wrong with that itself, and what the user said to keep. */
  function look(id) {
    const about = entries.get(id) ?? [];
    const under = links.all(id).flatMap((edge) => {
      if (!isMyLink(db, edge)) return [];
      const node = read.get(edge.to_id);
      // Deleted with its note, and not taken away before.
      const wentWithIt = node?.deleted_at && (!edge.deleted_at || edge.deleted_at >= node.deleted_at);
      if (wentWithIt) return [{ trouble: gone(node, node.deleted_at) }];
      if (edge.deleted_at || !node) return [];
      return [{ trouble: troubleOf(db, node, open), next: node.id }, { trouble: also.troubles.get(node.id) }];
    });
    for (const one of about.filter(({ kind }) => kind === 'lost'))
      under.push({ trouble: gone({ id: one.cause, title: one.title }, one.gone) });
    const keeps = about.filter((one) => one.kind === 'recheck' && one.isMe);
    const kept = new Set([...keeps.flatMap((one) => one.causes), ...also.kept(id)]);
    return { under, kept };
  }

  return (id) => {
    if (known.has(id)) return [...known.get(id).values()];
    const found = new Map();
    // What a note rests on comes before it, so one round is enough, but for a loop, such as one from a restore.
    const order = [];
    const visit = (at) => {
      if (known.has(at) || found.has(at)) return;
      found.set(at, look(at));
      for (const { next } of found.get(at).under) if (next) visit(next);
      order.push(at);
    };
    visit(id);
    for (const at of order) known.set(at, new Map());
    for (let isNew = true; isNew;) {
      isNew = false;
      for (const at of order) {
        const causes = known.get(at);
        const { under, kept } = found.get(at);
        for (const one of under.flatMap(({ trouble, next }) => [trouble, ...(known.get(next)?.values() ?? [])])) {
          // What a private note says is answered apart from the rest.
          const name = `${one?.id} ${Boolean(one?.isPrivate)}`;
          if (!one || causes.has(name) || kept.has(`${one.id} ${one.version}`)) continue;
          causes.set(name, one);
          isNew = true;
        }
      }
    }
    return [...known.get(id).values()];
  };
}

/** Every note to look at again. */
export function listRecheck(db, also) {
  if (!hasMarks(db)) return [];
  const causesOf = recheckIn(db, also);
  const rows = db.prepare(
    `SELECT DISTINCT n.id, n.title FROM nodes n JOIN (SELECT from_id AS id FROM edges WHERE kind = 'rests_on'
       UNION SELECT record_id FROM revisions WHERE table_name = 'challenges' AND json_extract(diff_json, '$.kind') = 'lost') o
       ON o.id = n.id WHERE n.deleted_at IS NULL`,
  );
  return rows.all().flatMap((note) => {
    const causes = causesOf(note.id);
    return causes.length > 0 ? [{ note, causes }] : [];
  });
}

export function readWhy(why) {
  if (typeof why !== 'string' || !why.trim()) throw new Refusal('schema', 'Say why you keep it.');
  if (why.length > MOST_LETTERS) throw new Refusal('schema', 'The reason is too long.');
  return why.trim();
}

/** The causes as they are now, by name. The user must have had each of them on the screen. */
export function needSeen(causes, given) {
  const now = causes.map((one) => `${one.id} ${one.version}`);
  if (now.length === 0) throw new Refusal('not_found', 'There is nothing to look at again.');
  const seen = new Set(Array.isArray(given) ? given : []);
  if (!now.every((one) => seen.has(one))) {
    throw new Refusal('conflict', 'This changed while you were reading it. Look again.');
  }
  return now;
}

/** The user keeps a note as it is, with the reason. It covers these causes as they are now, and no later one. */
export function keepAsItIs(repo, { note, why, causes }) {
  needMe();
  return repo.studioDb.writeImmediate((db) => {
    const now = needSeen(recheckIn(db)(String(note)), causes);
    logChallenge(db, { kind: 'recheck', note, why: readWhy(why), causes: now });
    return { kept: now.length };
  }).result;
}
