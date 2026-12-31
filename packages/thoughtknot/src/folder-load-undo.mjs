// Undoes a whole load (#3589). Everything goes to the bin, so nothing is lost by it. What was changed, linked or commented
// on since then stays, unless the user says that it goes too.
import { hideNode } from './core-repo-bin.mjs';
import { ctxOf, setLoads } from './folder-load.mjs';
import { cleanLoad, isFile, isRoot, loadedItems } from './folder-load-items.mjs';

const MOST_AT_ONCE = 200;
const BY_USERS = "IN ('human', 'ai')";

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
  const comments = new Set(
    db
      .prepare(
        "SELECT json_extract(content_json, '$.itemId') AS id FROM nodes WHERE kind = 'comments' AND deleted_at IS NULL",
      )
      .all()
      .map((row) => row.id),
  );
  return (id) => comments.has(id) || Boolean(found.get({ id }));
}

/** Removes the next part, and says how many are left to do. Items first, then the folders that nothing is in, deepest first. */
export function undoLoad(repo, body) {
  const load = cleanLoad(body.load);
  const isAll = body.all === true;
  const ctx = ctxOf(load);
  return repo.studioDb.writeImmediate((db) => {
    const items = loadedItems(db).filter((one) => one.deleted_at === null);
    for (const root of items.filter(
      (one) => isRoot(one) && one.props.loads.some((l) => l.id === load && l.state !== 'undone'),
    )) {
      setLoads(db, ctx, root.id, (loads) => loads.map((l) => (l.id === load ? { ...l, state: 'undone' } : l)));
    }
    const mine = items.filter((one) => one.props.loaded.load === load);
    const isWorkedOn = workFinder(db);
    const files = mine.filter(isFile);
    const kept = isAll ? [] : files.filter((one) => isWorkedOn(one.id));
    const stays = new Set(kept.map((one) => one.id));
    const going = files.filter((one) => !stays.has(one.id));
    const node = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL');
    const now = going.slice(0, MOST_AT_ONCE);
    for (const one of now) hideNode(db, node.get(one.id), ctx);
    const left = going.length - now.length;
    if (left === 0)
      hideFolders(
        db,
        mine.filter((one) => !isFile(one)),
        { node, ctx },
      );
    return { removed: now.length, left, kept: kept.map(({ id, title }) => ({ id, title })) };
  }).result;
}

function hideFolders(db, folders, { node, ctx }) {
  const isUsed = db.prepare('SELECT 1 FROM placements WHERE parent_id = ? AND deleted_at IS NULL');
  const depth = ({ props }) => (props.loaded.folder ? props.loaded.folder.split('/').length : 0);
  for (const one of [...folders].sort((a, b) => depth(b) - depth(a))) {
    // Something that the user wrote in the note for a folder stays too.
    const row = node.get(one.id);
    if (row && row.content_json === '{}' && !isUsed.get(one.id)) hideNode(db, row, ctx);
  }
}
