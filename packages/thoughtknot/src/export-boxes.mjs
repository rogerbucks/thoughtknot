// Which box each item is in, for a copy of everything (#3590): the boxes of Named boxes, the causes of Cause and effect,
// and the flashcards that the user knows. A note keeps these beside it, in its options, and nothing else says them.
import { boxesIn, nameOfSet, readBoxes } from '../web/note-box-sets.js';
import { list } from './export-lists.mjs';
import { openPart } from './export-private.mjs';

/** Every box that has something in it, and every one that the user named, also when it is empty. */
export function boxes({ db, privacyTier }, pathOf, { byId, placements }) {
  const open = privacyTier === 'tier1_private' ? (one) => one : openPart;
  const inside = Map.groupBy(placements, (one) => one.parent_id);
  const all = db
    .prepare(
      `SELECT target_container_id AS id, deltas_json FROM view_overrides
       WHERE owner_id = 'app:options' AND deleted_at IS NULL ORDER BY rowid`,
    )
    .all();
  const rows = [];
  for (const { id, deltas_json: raw } of all) {
    if (!byId.has(id) || byId.get(id).isClosed) continue;
    const options = open(JSON.parse(raw)) ?? {};
    const kept = readBoxes(options.boxes);
    // An item that was taken out of the note since is in none of its boxes.
    const items = [...new Set((inside.get(id) ?? []).map((one) => one.child_id))].filter(
      (one) => byId.has(one) && !byId.get(one).isClosed,
    );
    const add = (set, box, its, isNamed = false) => {
      for (const one of its) rows.push([pathOf(id), set, box, pathOf(one)]);
      if (isNamed && its.length === 0) rows.push([pathOf(id), set, box, '']);
    };
    for (const set of new Set([...Object.keys(kept.in), 'own', 'causes'])) {
      const isNamed = set === 'own' || (set === 'causes' && kept.causes !== null);
      for (const box of boxesIn(kept, set)) {
        const its = items.filter((one) => kept.in[set]?.[one] === box.id);
        add(nameOfSet(set === 'causes' ? 'fishbone' : set), box.name, its, isNamed);
      }
    }
    const known = new Set(Array.isArray(options.known) ? options.known : []);
    add(
      'Flashcards',
      'Known',
      items.filter((one) => known.has(one)),
    );
  }
  return list(['In', 'Boxes', 'Box', 'Item'], rows);
}
