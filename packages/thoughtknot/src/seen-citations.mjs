// Whether the user has seen what is cited on a note, so that Review only lists what came later (#3770). While a note waits
// in Review, its citations are counted on it. Once the user accepted it, took it off or put it off until later, only a
// citation that an assistant added or changed since is new to them. The change log knows, and nothing about it is stored.
import { WRITTEN_BY_USER } from './who-writes.mjs';

/**
 * The user, also where they made something official: only they can confirm that. It is saved as `host`, which is no door
 * of theirs for anything else, so only the change to official itself counts.
 */
const BY_USER = `(${WRITTEN_BY_USER} OR (r.actor_kind = 'human' AND r.source = 'host' AND r.op = 'update'
  AND r.trust_status = 'official' AND instr(r.diff_json, '"path":"/trust_status"') > 0))`;
/** Link citation has doors of its own. An assistant that uses them is logged as one, and a watcher has another name. */
const CITED_BY_USER = `(${BY_USER} OR (r.actor_kind = 'human'
  AND r.source IN ('reference_cite', 'http_reference_cite')))`;

const parse = (raw) => {
  try {
    return JSON.parse(raw) ?? {};
  } catch {
    return {};
  }
};

const partsOf = (diff) => {
  const parts = parse(diff);
  return Array.isArray(parts) ? parts : [];
};
const isTrusted = (diff) =>
  partsOf(diff).some(({ path, after }) => path === '/trust_status' && after !== 'not checked');
const reviewIn = (words) => JSON.stringify(parse(words)?.properties?.review ?? null);

/** Whether a change says how far a note is trusted, or what Review keeps for it. */
export const isDecision = (diff) =>
  isTrusted(diff) ||
  partsOf(diff).some(({ path, before, after }) => path === '/content_json' && reviewIn(before) !== reviewIn(after));

/**
 * Tells of the row of a citation whether the user has seen it: `'made'` by them, `'decided'` when its note stopped waiting
 * since, or null. When the user never decided about the note, it counts from when anything else, such as a rule, trusted
 * it. So a note that was trusted long ago does not bring all of its sources to Review at once.
 */
export function seenCitations(db) {
  const history = db.prepare(
    `SELECT MAX(CASE WHEN NOT ${CITED_BY_USER} THEN r.rev_id END) AS theirs, COUNT(*) AS changes,
       MAX(r.op = 'insert') AS isWhole FROM revisions r WHERE r.table_name = 'edges' AND r.record_id = ?`,
  );
  const changes = db.prepare(
    `SELECT r.rev_id, r.op, r.diff_json, ${BY_USER} AS is_user FROM revisions r
     WHERE r.table_name = 'nodes' AND r.record_id = ? AND r.op IN ('insert', 'update') ORDER BY r.rev_id DESC`,
  );
  const decided = new Map();
  const readDecision = (noteId) => {
    let trusted = 0;
    for (const { rev_id: rev, op, diff_json: diff, is_user: isUser } of changes.iterate(noteId)) {
      if (op === 'insert') {
        const status = parse(diff).trust_status ?? 'not checked';
        return trusted || (status === 'not checked' ? 0 : rev);
      }
      if (isUser && isDecision(diff)) return rev;
      if (!trusted && isTrusted(diff)) trusted = rev;
    }
    return trusted;
  };
  return ({ id, kind, from_id: noteId }) => {
    if (kind !== 'cites') return null;
    const { theirs, changes: count, isWhole } = history.get(id);
    if (theirs === null && isWhole) return 'made';
    // One from an older vault came without a log. It was there before anything that the log tells of.
    if (count === 0) return 'decided';
    if (!decided.has(noteId)) decided.set(noteId, readDecision(noteId));
    return decided.get(noteId) > (theirs ?? 0) ? 'decided' : null;
  };
}
