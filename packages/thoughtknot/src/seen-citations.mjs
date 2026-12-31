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

const parse = (raw) => {
  try {
    return JSON.parse(raw) ?? {};
  } catch {
    return {};
  }
};

/** Whether a change is the user's decision about a note: how far they trust it, or what Review keeps for it. */
export function isDecision(diff) {
  const parts = parse(diff);
  if (!Array.isArray(parts)) return false;
  const reviewIn = (words) => JSON.stringify(parse(words)?.properties?.review ?? null);
  return parts.some(({ path, before, after }) => {
    if (path === '/trust_status') return after !== 'not checked';
    return path === '/content_json' && reviewIn(before) !== reviewIn(after);
  });
}

/** Tells of the row of a citation whether the user has seen it: `'made'` by them, `'decided'` on its note since, or null. */
export function seenCitations(db) {
  const lastByOthers = db
    .prepare(`SELECT MAX(rev_id) FROM revisions r WHERE r.table_name = 'edges' AND r.record_id = ? AND NOT ${BY_USER}`)
    .pluck();
  const isMade = db
    .prepare("SELECT 1 FROM revisions WHERE table_name = 'edges' AND record_id = ? AND op = 'insert'")
    .pluck();
  const byUser = db.prepare(
    `SELECT r.rev_id, r.diff_json FROM revisions r WHERE r.table_name = 'nodes' AND r.record_id = ?
       AND r.op = 'update' AND ${BY_USER} ORDER BY r.rev_id DESC`,
  );
  const decided = new Map();
  const lastDecision = (noteId) => {
    if (!decided.has(noteId)) {
      let last = 0;
      for (const row of byUser.iterate(noteId)) {
        if (!isDecision(row.diff_json)) continue;
        last = row.rev_id;
        break;
      }
      decided.set(noteId, last);
    }
    return decided.get(noteId);
  };
  return ({ id, kind, from_id: noteId }) => {
    if (kind !== 'cites') return null;
    const theirs = lastByOthers.get(id);
    if (theirs === null && isMade.get(id)) return 'made';
    return lastDecision(noteId) > (theirs ?? 0) ? 'decided' : null;
  };
}
