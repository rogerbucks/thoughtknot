// Full-text search over the vault's collections, for the app's search box and the AI tools.
import { gather, keepWanted, oneByOne, picksPieces } from '../web/whats-listed.js';
import { maybePiece, readHolders } from './core-repo-listed.mjs';
import { plainSnippet, showsPlaces } from './embed-privacy.mjs';
import { withoutReasons } from './reasons.mjs';
import { onlyReadable } from './search-readable.mjs';
import { rowCollection } from './sqlite-vault-helpers.mjs';
import { wordsToFind } from './search-lines.mjs';

/** The words around a match. A reason can name what this assistant may not read, so none is quoted here. */
function snippetOf({ content_json: raw, _snippet: found }, query) {
  const said = withoutReasons(raw);
  // The index has a new line as part of the word after it, which is no way to show it.
  const isCut = /\\[[nt]/.test(found ?? '');
  return said !== raw || showsPlaces(raw) || isCut ? plainSnippet(said, query) : found || '';
}

const COLLECTION =
  "COALESCE(json_extract(n.properties_json,'$._legacy_collection'),json_extract(n.properties_json,'$._mission_store'),n.kind)";
const MAX_MATCHES = 2000;
const MAX_INSIDE = 10;

const all = (clauses) => ({
  sql: clauses.map(([sql]) => sql).join(' AND ') || '1',
  params: clauses.flatMap(([, ...params]) => params),
});
const oneOf = (expr, values) => [`${expr} IN (SELECT value FROM json_each(?))`, JSON.stringify(values)];

function legacyId(row) {
  try {
    return String(JSON.parse(row.properties_json || '{}')._legacy_id || row.id);
  } catch {
    return String(row.id);
  }
}
const nameOf = (row) => ({ collection: rowCollection(row), record_id: legacyId(row), title: row.title });

/**
 * Finds what is listed for the words. A piece of one note is found through that note, which says so in `found_inside`.
 * `pieces` lists those pieces too, after their note. `everyMatch` gives each record that has the words and nothing else, as
 * asking for a collection of pieces does.
 */
export function searchVault(
  db,
  rawQuery,
  {
    collection = null,
    goalId = null,
    limit = 25,
    allowedCollections = null,
    allowedTopics = null,
    pieces = false,
    everyMatch = false,
  } = {},
) {
  const words = wordsToFind(db, rawQuery);
  if (!words) return [];
  const visible = all([
    ...(Array.isArray(allowedCollections) ? [oneOf(COLLECTION, allowedCollections)] : []),
    ...(Array.isArray(allowedTopics) ? [oneOf('n.topic', allowedTopics)] : []),
  ]);
  const wanted = all([
    ...(collection ? [[`${COLLECTION} = ?`, collection]] : []),
    ...(goalId
      ? [
          [
            '(EXISTS (SELECT 1 FROM node_goals ng WHERE ng.node_id=n.id AND ng.goal_id=?) OR n.content_json LIKE ?)',
            String(goalId),
            `%"${String(goalId).replace(/[%_]/g, '')}"%`,
          ],
        ]
      : []),
  ]);
  const flat = everyMatch || (Boolean(collection) && picksPieces([collection]));
  const matching = db
    .prepare(
      `SELECT n.*, snippet(nodes_fts,1,'[',']','...',14) AS _snippet, bm25(nodes_fts) AS _rank
       FROM nodes_fts JOIN nodes n ON n.rowid=nodes_fts.rowid
       WHERE ${words.sql} AND n.deleted_at IS NULL AND ${visible.sql}
         AND ((${wanted.sql})${flat ? '' : ` OR ${maybePiece('n')}`})
       ORDER BY ${maybePiece('n')}, _rank LIMIT ${MAX_MATCHES}`,
    )
    .all(...words.params, ...visible.params, ...wanted.params);
  const rows = onlyReadable(matching, words.onlyPlain);
  // Notes are read first, so that a drawing with many pieces never crowds them out.
  rows.sort((a, b) => a._rank - b._rank);
  const matches = rows.map((node) => ({ node }));
  const holdersOf = readHolders(db, rows, visible);
  let entries = flat ? oneByOne(matches, holdersOf) : gather(matches, holdersOf);
  if (!flat && wanted.params.length > 0) {
    const ids = JSON.stringify([
      ...new Set(entries.flatMap((e) => [e.node, ...e.inside.map((m) => m.node)]).map((n) => n.id)),
    ]);
    const passed = db.prepare(
      `SELECT n.id FROM nodes n WHERE n.id IN (SELECT value FROM json_each(?)) AND ${wanted.sql}`,
    );
    const wantedIds = new Set(passed.all(ids, ...wanted.params).map((n) => n.id));
    entries = keepWanted(entries, (n) => wantedIds.has(n.id));
  }
  const hit = (node, match) => ({
    ...nameOf(node),
    topic: node.topic,
    status: node.trust_status || 'not checked',
    snippet: snippetOf(match, rawQuery),
    rank: match._rank,
  });
  const notesOf = new Map();
  for (const { node, inside } of entries) {
    for (const m of inside) notesOf.set(m.node.id, [...(notesOf.get(m.node.id) || []), nameOf(node)]);
  }
  const told = new Set();
  const out = entries.flatMap(({ node, own, inside, places }) => [
    {
      ...hit(node, own?.node || inside[0].node),
      ...(inside.length > 0
        ? {
            found_inside: inside.slice(0, MAX_INSIDE).map((m) => nameOf(m.node)),
            found_count: inside.length,
            only_inside: !own,
          }
        : {}),
      ...(places.length > 0 ? { in_notes: places.map(nameOf) } : {}),
    },
    ...(pieces
      ? inside
          .filter((m) => !told.has(m.node.id) && told.add(m.node.id))
          .map((m) => ({ ...hit(m.node, m.node), in_notes: notesOf.get(m.node.id) }))
      : []),
  ]);
  return out.slice(0, Math.max(1, Math.min(Number(limit) || 25, 100)));
}
