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

/** Works out the causes for any note, and remembers what it looked up. */
export function recheckIn(db) {
  if (!hasMarks(db)) return () => [];
  const open = challengesOf(db).filter((one) => one.state === 'open');
  const entries = entriesOf(db);
  const read = db.prepare('SELECT * FROM nodes WHERE id = ?');
  const links = db.prepare("SELECT * FROM edges WHERE from_id = ? AND kind = 'rests_on'");
  const known = new Map();

  function under(edge, path) {
    const node = read.get(edge.to_id);
    // Deleted with its note, and not taken away before.
    const wentWithIt = node?.deleted_at && (!edge.deleted_at || edge.deleted_at >= node.deleted_at);
    if (wentWithIt) return [{ id: node.id, title: node.title, why: 'deleted', version: 'deleted' }];
    if (edge.deleted_at || !node) return [];
    return [troubleOf(db, node, open), ...causesOf(node.id, path)].filter(Boolean);
  }

  function causesOf(id, path = new Set()) {
    if (known.has(id)) return known.get(id);
    // A loop, such as one from a restore, stops here.
    if (path.has(id)) return [];
    const here = new Set(path).add(id);
    const mine = links.all(id).filter((edge) => isMyLink(db, edge));
    const about = entries.filter((one) => one.note === id);
    const lost = about.filter((one) => one.kind === 'lost');
    const all = [
      ...mine.flatMap((edge) => under(edge, here)),
      ...lost.map(({ cause, title }) => ({ id: cause, title, why: 'deleted', version: 'deleted' })),
    ];
    const kept = new Set(about.flatMap((one) => (one.kind === 'recheck' && one.isMe ? one.causes : [])));
    const causes = new Map();
    for (const one of all) if (!kept.has(`${one.id} ${one.version}`)) causes.set(one.id, one);
    const out = [...causes.values()];
    if (path.size === 0) known.set(id, out);
    return out;
  }
  return (id) => causesOf(id);
}

/** Every note to look at again. */
export function listRecheck(db) {
  if (!hasMarks(db)) return [];
  const causesOf = recheckIn(db);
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

/** The user keeps a note as it is, with the reason. It covers these causes as they are now, and no later one. */
export function keepAsItIs(repo, { note, why, causes }) {
  needMe();
  if (typeof why !== 'string' || !why.trim()) throw new Refusal('schema', 'Say why you keep it.');
  if (why.length > MOST_LETTERS) throw new Refusal('schema', 'The reason is too long.');
  const given = new Set(Array.isArray(causes) ? causes : []);
  return repo.studioDb.writeImmediate((db) => {
    const now = recheckIn(db)(String(note)).map((one) => `${one.id} ${one.version}`);
    if (now.length === 0) throw new Refusal('not_found', 'There is nothing to look at again.');
    if (!now.every((one) => given.has(one))) {
      throw new Refusal('conflict', 'This changed while you were reading it. Look again.');
    }
    logChallenge(db, { kind: 'recheck', note, why: why.trim(), causes: now });
    return { kept: now.length };
  }).result;
}
