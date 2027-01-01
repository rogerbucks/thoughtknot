// Whether the user has seen what is cited on a note, so that Review only lists what came later (#3770). While a note waits
// in Review, its citations are counted on it. Once the user accepted it, took it off or put it off until later, only a
// citation that an assistant added or changed since is new to them. The change log knows, and nothing about it is stored.
import { BY_USER as OF_USER, WRITTEN_BY_USER } from './who-writes.mjs';

/**
 * The user, also where they made something official: only they can confirm that. It is saved as `host`, which is no door
 * of theirs for anything else, so only the change to official itself counts.
 */
const BY_USER = `(${WRITTEN_BY_USER} OR (r.actor_kind = 'human' AND r.source = 'host' AND r.op = 'update'
  AND r.trust_status = 'official' AND instr(r.diff_json, '"path":"/trust_status"') > 0))`;
/** Link citation has doors of its own. An assistant that uses them is logged as one, and a watcher has another name. */
const CITED_BY_USER = `(${BY_USER} OR (r.actor_kind = 'human'
  AND r.source IN ('reference_cite', 'http_reference_cite')))`;
/** The form for a new source has doors of its own too. */
const SAVED_BY_USER = `(${CITED_BY_USER} OR (r.actor_kind = 'human'
  AND r.source IN ('mcp_reference_capture', 'http_reference_capture')))`;
/** One that is saved again as it was, or that goes to the Bin and comes back with its note, says nothing new. */
const NOTHING_NEW = `(r.diff_json = '[]' OR r.actor_kind = 'human' AND (r.op = 'delete' OR r.tx_id LIKE 'putback/%'))`;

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
 * Tells of the row of a citation whether the user has seen it: `'made'` by them, `'own'` when its source is theirs too,
 * `'linked'` when they decided about the note after that, `'decided'` when its note stopped waiting since, `'changed'`
 * when an assistant changed the source after that decision, so that only the source is new, or null. When the user never decided about the note, it counts from when anything else, such as a rule, trusted
 * it. So a note that was trusted long ago does not bring all of its sources to Review at once. When the user copies notes
 * to another workspace, one step brings a note and then its citations, so those came with it.
 */
export function seenCitations(db) {
  const history = db.prepare(
    `SELECT MAX(CASE WHEN NOT ${CITED_BY_USER} AND NOT ${NOTHING_NEW} THEN r.rev_id END) AS theirs, COUNT(*) AS changes,
       MAX(CASE WHEN r.op = 'insert' THEN r.rev_id END) AS madeAt,
       MAX(CASE WHEN r.op = 'insert' AND r.source = 'host' THEN r.tx_id END) AS cameIn
     FROM revisions r WHERE r.table_name = 'edges' AND r.record_id = ?`,
  );
  const changes = db.prepare(
    `SELECT r.rev_id, r.op, r.diff_json, r.tx_id, r.source, ${BY_USER} AS is_user FROM revisions r
     WHERE r.table_name = 'nodes' AND r.record_id = ? AND r.op IN ('insert', 'update') ORDER BY r.rev_id DESC`,
  );
  const others = db.prepare(
    `SELECT 1 FROM revisions r WHERE r.table_name = 'nodes' AND r.record_id = ? AND NOT ${SAVED_BY_USER} LIMIT 1`,
  );
  const rewritten = db.prepare(
    `SELECT MAX(r.rev_id) AS rev FROM revisions r
     WHERE r.table_name = 'nodes' AND r.record_id = ? AND r.op = 'update' AND r.diff_json <> '[]' AND NOT ${OF_USER}`,
  );
  const decided = new Map();
  const readDecision = (noteId) => {
    let trusted = { rev: 0 };
    for (const { rev_id: rev, op, diff_json: diff, tx_id: step, source, is_user: isUser } of changes.iterate(noteId)) {
      if (op === 'insert') {
        const { trust_status: status = 'not checked', content_json: words } = parse(diff);
        // A copy of a note that the user took off or put off says so from its start.
        const isDecided = status !== 'not checked' || (source === 'host' && reviewIn(words) !== 'null');
        return trusted.rev || !isDecided ? trusted : { rev, step };
      }
      if (isUser && isDecision(diff)) return { rev };
      if (!trusted.rev && isTrusted(diff)) trusted = { rev };
    }
    return trusted;
  };
  const decisionOf = (noteId) => {
    if (!decided.has(noteId)) decided.set(noteId, readDecision(noteId));
    return decided.get(noteId);
  };
  const isRewritten = (sourceId, noteId) => (rewritten.get(sourceId).rev ?? 0) > decisionOf(noteId).rev;
  return ({ id, kind, from_id: noteId, to_id: sourceId }) => {
    if (kind !== 'cites') return null;
    const { theirs, changes: count, madeAt, cameIn } = history.get(id);
    if (theirs === null && madeAt !== null) {
      if (!others.get(sourceId)) return 'own';
      return decisionOf(noteId).rev > madeAt && !isRewritten(sourceId, noteId) ? 'linked' : 'made';
    }
    // One from an older vault came without a log. It was there before anything that the log tells of.
    const seen = () => (isRewritten(sourceId, noteId) ? 'changed' : 'decided');
    if (count === 0) return seen();
    const { rev, step } = decisionOf(noteId);
    const cameWithNote = cameIn !== null && cameIn === step && theirs === madeAt;
    return cameWithNote || rev > (theirs ?? 0) ? seen() : null;
  };
}
