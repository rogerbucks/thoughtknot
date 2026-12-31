// What is removed for good leaves the options of a note too, and their history.
import { namesOne, without } from './leave-out-options.mjs';

/** Records that were removed for good are not named in any options, or in their history, any more. */
export function dropFromOptions(db, ids) {
  // An item can have an everyday word as its id, from an import, and then a setting can have the same word.
  const refs = new Set(ids.filter((id) => /[^a-z]/i.test(id)));
  const clean = (read, save) => {
    for (const [key, text] of db.prepare(read).raw().all())
      if (text && namesOne(text, refs)) db.prepare(save).run(without(text, refs, false), key);
  };
  clean('SELECT id, deltas_json FROM view_overrides', 'UPDATE view_overrides SET deltas_json = ?, rev = rev + 1 WHERE id = ?'); // prettier-ignore
  clean("SELECT rev_id, diff_json FROM revisions WHERE table_name = 'view_overrides'", 'UPDATE revisions SET diff_json = ? WHERE rev_id = ?'); // prettier-ignore
}
