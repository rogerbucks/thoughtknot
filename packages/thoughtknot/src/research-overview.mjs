// Every step of the research in one place (#3573): theses, findings and hypotheses with how each stands, and what is to be
// looked at again. Only read, and only for the user's own screen. What private notes say is not counted here.
import { challengesOf } from './research-challenges.mjs';
import { isMyLink } from './research-mine.mjs';
import { listRecheck } from './research-recheck.mjs';
import { hasSteps, stepOf } from './research-steps.mjs';

/** The order in which they are shown: from the position back to what it was argued from. */
const ORDER = ['thesis', 'finding', 'hypothesis'];

export function readOverview(studioDb) {
  if (!hasSteps(studioDb)) return { isOn: false };
  const { db } = studioDb;
  const challenged = new Set(
    challengesOf(db)
      .filter((one) => one.state === 'open')
      .map((one) => one.note),
  );
  const recheck = listRecheck(db).map(({ note }) => note);
  const again = new Set(recheck.map(({ id }) => id));
  const links = db.prepare(
    "SELECT * FROM edges WHERE to_id = ? AND kind IN ('supports', 'contradicts') AND deleted_at IS NULL",
  );
  // A link that an assistant made counts for nothing until the user has looked at it, as on the note.
  const hasEvidence = (id) => links.all(id).some((edge) => isMyLink(db, edge));
  const rows = db.prepare(
    `SELECT * FROM nodes WHERE deleted_at IS NULL
      AND CASE WHEN json_valid(content_json) THEN json_type(content_json, '$.research') END = 'object'
      ORDER BY title COLLATE NOCASE, id`,
  );
  const notes = rows.all().flatMap((node) => {
    const step = stepOf(studioDb, node, { hasEvidence: hasEvidence(node.id) });
    if (!step) return [];
    const marks = { isChallenged: challenged.has(node.id), isToCheck: again.has(node.id) };
    return [{ id: node.id, title: node.title, step: step.step, state: step.state, ...marks }];
  });
  notes.sort((a, b) => ORDER.indexOf(a.step) - ORDER.indexOf(b.step));
  // A decision or another note that rests on something that failed has no step of its own.
  const listed = new Set(notes.map(({ id }) => id));
  const others = recheck.filter((note) => !listed.has(note.id));
  return { isOn: true, notes, others };
}
