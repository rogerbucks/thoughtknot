// Who wrote each reason of a note (#3457). It is read from the change log, which a writer can't change. What a reason says
// of itself is never used, because an assistant can write anything there.
import { isDeepStrictEqual } from 'node:util';
import { writerOf } from './core-repo-history.mjs';
import { reasonsIn } from './reasons.mjs';
import { Refusal, isSafeId } from './schema.mjs';

const MOST = 200;
const NOT_KNOWN = Object.freeze({ by: 'unknown', who: null });

/** What a note held before and after an entry, or null when the entry did not touch its content. */
function sidesOf({ diff_json: raw }) {
  const diff = JSON.parse(raw || 'null');
  if (!Array.isArray(diff)) return diff?.content_json === undefined ? null : [null, diff.content_json];
  const one = diff.find((part) => part.path === '/content_json');
  return one ? [one.before, one.after] : null;
}

/**
 * The user can put words of an assistant in a note, from the other version that the review shows (#3521). The entry is
 * the user's then, and the words are still the assistant's.
 */
function rowOfWords(db, row, id) {
  if (!row.tx_id.startsWith('step/')) return row;
  const from = db
    .prepare(
      `SELECT c.diff_json, c.actor_kind, c.actor_id, c.agent_name FROM revisions r JOIN revisions c ON c.tx_id = r.record_id
       WHERE r.table_name = 'reviews' AND c.table_name = 'clashes' AND json_extract(r.diff_json, '$.entries[0]') = ?`,
    )
    .get(row.tx_id);
  if (!from) return row;
  const isOfThis = ([col, key, one]) => col === 'content_json' && key === 'reasons' && (one ?? id) === id;
  return JSON.parse(from.diff_json).paths.some(isOfThis) ? from : row;
}

/**
 * The writer of each reason that a note holds now, by its id: who was the first to write exactly this. So one that was
 * taken out and put back is still by who wrote it. One that is older than the change log has no known writer.
 */
export function writersOfReasons(db, node) {
  const now = Object.entries(reasonsIn(node?.content_json));
  const found = new Map();
  if (now.length === 0) return {};
  const rows = db.prepare(
    `SELECT tx_id, diff_json, actor_kind, actor_id, agent_name FROM revisions
     WHERE table_name = 'nodes' AND record_id = ? AND diff_json LIKE '%reasons%' ORDER BY rev_id`,
  );
  for (const row of rows.iterate(node.id)) {
    const sides = sidesOf(row);
    if (!sides) continue;
    const [before, after] = sides.map(reasonsIn);
    for (const [id, one] of now) {
      if (found.has(id)) continue;
      if (isDeepStrictEqual(before[id], one)) found.set(id, NOT_KNOWN);
      else if (isDeepStrictEqual(after[id], one)) {
        const by = rowOfWords(db, row, id);
        found.set(id, { by: writerOf(by), who: by.agent_name });
      }
    }
    if (found.size === now.length) break;
  }
  return Object.fromEntries(now.map(([id]) => [id, found.get(id) ?? NOT_KNOWN]));
}

/** The same for the notes on a screen. */
export function readWriters({ db }, ids) {
  if (ids.length === 0 || ids.length > MOST || !ids.every(isSafeId)) {
    throw new Refusal('schema', `Name 1 to ${MOST} notes.`);
  }
  const read = db.prepare('SELECT id, content_json FROM nodes WHERE id = ? AND deleted_at IS NULL');
  const all = db.transaction(() => ids.map((id) => [id, writersOfReasons(db, read.get(id))]));
  return { writers: Object.fromEntries(all.deferred()) };
}
