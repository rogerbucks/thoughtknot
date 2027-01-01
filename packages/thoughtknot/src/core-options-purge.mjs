// What is removed for good leaves the options of a note too, and their history.
import { namesOne, without } from './leave-out-options.mjs';
import { POINTER_OWNER } from './user-views.mjs';
import { dropSourced } from './core-view-source.mjs';

/** The name of a pointer can repeat the title of what it goes to, so it goes for good with that, and so does its history. */
function dropPointers(db, ids) {
  const which = `SELECT id FROM view_overrides WHERE owner_id = '${POINTER_OWNER}'
    AND json_extract(deltas_json, '$.to') IN (SELECT value FROM json_each(@ids))`;
  const run = (sql) => db.prepare(sql).run({ ids: JSON.stringify(ids) });
  run(`DELETE FROM revisions WHERE table_name = 'view_overrides' AND record_id IN (${which})`);
  run(`DELETE FROM view_overrides WHERE id IN (${which})`);
}

/** Records that were removed for good are not named in any options, or in their history, any more. */
export function dropFromOptions(db, ids) {
  // First, because after this nothing says where a pointer went, or what a view showed.
  dropPointers(db, ids);
  dropSourced(db, ids);
  // An item can have an everyday word as its id, from an import, and then a setting can have the same word.
  const refs = new Set(ids.filter((id) => /[^a-z]/i.test(id)));
  const clean = (read, save) => {
    for (const [key, text] of db.prepare(read).raw().all())
      if (text && namesOne(text, refs)) db.prepare(save).run(without(text, refs, false), key);
  };
  clean('SELECT id, deltas_json FROM view_overrides', 'UPDATE view_overrides SET deltas_json = ?, rev = rev + 1 WHERE id = ?'); // prettier-ignore
  clean("SELECT rev_id, diff_json FROM revisions WHERE table_name = 'view_overrides'", 'UPDATE revisions SET diff_json = ? WHERE rev_id = ?'); // prettier-ignore
}
