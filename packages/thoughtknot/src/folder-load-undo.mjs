// Undoes a whole load (#3589). Everything goes to the bin, so nothing is lost by it. What was changed, linked or commented
// on since then stays, unless the user says that it goes too. So does what they moved, coloured or put on a timeline, what
// another note shows or links to, and what they are still typing in.
import { hideNode } from './core-repo-bin.mjs';
import { ctxOf, setLoads } from './folder-load.mjs';
import { MOST_FILES, cleanLoad, idFor, isFile, isRoot, listOf, loadedItems } from './folder-load-items.mjs';
import { listDrafts } from './kept-drafts.mjs';
import { loadedIn, typedOn } from '../web/typed-on.js';

const MOST_AT_ONCE = 200;
const BY_USERS = "IN ('human', 'ai')";

/** Items with a place or a timeline of the user's making. A load makes each place once, so a later version is a change. */
const ARRANGED = `SELECT child_id AS id FROM placements WHERE rev > 1
  UNION SELECT c.target_node_id FROM timeline_cues c JOIN timeline_tracks t ON t.id = c.track_id WHERE t.deleted_at IS NULL
  UNION SELECT audio_node_id FROM timeline_tracks WHERE deleted_at IS NULL AND audio_node_id IS NOT NULL
  UNION SELECT container_id FROM timeline_tracks WHERE deleted_at IS NULL
  UNION SELECT target_container_id FROM view_overrides
    WHERE deleted_at IS NULL AND persistence = 'saved' AND created_by_kind ${BY_USERS}
  UNION SELECT json_extract(content_json, '$.itemId') FROM nodes WHERE kind = 'comments' AND deleted_at IS NULL`;

/** Whether someone has worked on an item since it came in. The app's own upkeep doesn't count. */
function workFinder(db) {
  // One look-up for each end, because an index can't be used for "this end or that one".
  const ends = [
    ...['from_id', 'to_id'].map(
      (end) => `edges WHERE ${end} = @id AND deleted_at IS NULL AND created_by_kind ${BY_USERS}`,
    ),
    ...['child_id', 'parent_id'].map(
      (end) => `placements WHERE ${end} = @id AND deleted_at IS NULL AND created_by_kind ${BY_USERS}`,
    ),
    `revisions WHERE table_name = 'nodes' AND record_id = @id AND actor_kind ${BY_USERS}`,
    'ink_strokes WHERE ink_node_id = @id AND deleted_at IS NULL',
    'spans WHERE node_id = @id AND deleted_at IS NULL',
  ];
  const found = db.prepare(`${ends.map((end) => `SELECT 1 FROM ${end}`).join(' UNION ALL ')} LIMIT 1`);
  const arranged = new Set(db.prepare(ARRANGED).pluck().all());
  for (const id of typedOn(listDrafts(db))) arranged.add(id);
  return (id) => arranged.has(id) || Boolean(found.get({ id }));
}

/**
 * Adds the items of the load that the words of a note that stays link to or show. The links that came with the load itself
 * are not someone's work: each of those has an entry in the list of links.
 */
function addLinked(db, load, mine, stays) {
  const own = new Set(mine.map((one) => one.id));
  const cameWithIt = db.prepare('SELECT 1 FROM edges WHERE id = ?');
  const all = db
    .prepare("SELECT id, content_json FROM nodes WHERE deleted_at IS NULL AND instr(content_json, 'loaded-') > 0")
    .all();
  const links = new Map(
    all.map((one) => [one.id, [...new Set(loadedIn(one.content_json))].filter((to) => own.has(to))]),
  );
  const queue = [...links.keys()].filter((id) => !own.has(id) || stays.has(id));
  // The list grows on the way: one that stays for this reason can link to more.
  for (const from of queue) {
    for (const to of links.get(from) ?? []) {
      if (stays.has(to) || (own.has(from) && cameWithIt.get(idFor('edge', load, from, to)))) continue;
      stays.add(to);
      queue.push(to);
    }
  }
}

/** What someone worked on since, and what that shows or links to. */
function whatStays(db, load, mine, typed) {
  const isWorkedOn = workFinder(db);
  const stays = new Set(mine.filter((one) => typed.has(one.id) || isWorkedOn(one.id)).map((one) => one.id));
  addLinked(db, load, mine, stays);
  return stays;
}

/** Removes the next part, and says how many are left to do. Items first, then the folders that nothing is in, deepest first. */
export function undoLoad(repo, body) {
  const load = cleanLoad(body.load);
  const isAll = body.all === true;
  // What waits in the browser is only known there.
  const typed = new Set(listOf(body.typed ?? [], MOST_FILES).map(String));
  const ctx = ctxOf(load);
  return repo.studioDb.writeImmediate((db) => {
    const items = loadedItems(db).filter((one) => one.deleted_at === null);
    for (const root of items.filter(
      (one) => isRoot(one) && one.props.loads.some((l) => l.id === load && l.state !== 'undone'),
    )) {
      setLoads(db, ctx, root.id, (loads) => loads.map((l) => (l.id === load ? { ...l, state: 'undone' } : l)));
    }
    const mine = items.filter((one) => one.props.loaded.load === load);
    const files = mine.filter(isFile);
    const stays = isAll ? new Set() : whatStays(db, load, mine, typed);
    const kept = mine.filter((one) => stays.has(one.id));
    const going = files.filter((one) => !stays.has(one.id));
    const node = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL');
    const now = going.slice(0, MOST_AT_ONCE);
    for (const one of now) hideNode(db, node.get(one.id), ctx);
    const left = going.length - now.length;
    if (left === 0)
      hideFolders(
        db,
        mine.filter((one) => !isFile(one) && !stays.has(one.id)),
        { node, ctx },
      );
    return { removed: now.length, left, kept: kept.map(({ id, title }) => ({ id, title })) };
  }).result;
}

function hideFolders(db, folders, { node, ctx }) {
  const isUsed = db.prepare('SELECT 1 FROM placements WHERE parent_id = ? AND deleted_at IS NULL');
  const depth = ({ props }) => (props.loaded.folder ? props.loaded.folder.split('/').length : 0);
  for (const one of [...folders].sort((a, b) => depth(b) - depth(a))) {
    const row = node.get(one.id);
    if (row && !isUsed.get(one.id)) hideNode(db, row, ctx);
  }
}
