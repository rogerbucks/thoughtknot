// What emptying the Bin takes out of the settings and the views of notes, and out of their history.
import { isPlainObject } from './schema.mjs';
import { USER_VIEWS_SQL } from './user-views.mjs';
import { rulesAbout } from './core-view-source.mjs';

/** Without the rules, such as those of a filter, that are about one of these columns. Kept JSON can be text in JSON. */
function withoutRules(value, cols) {
  if (typeof value === 'string' && /^[[{]/.test(value)) {
    try {
      return JSON.stringify(withoutRules(JSON.parse(value), cols));
    } catch {
      return value;
    }
  }
  if (Array.isArray(value))
    return value.filter((one) => !(isPlainObject(one) && cols.has(one.field))).map((one) => withoutRules(one, cols));
  // What another rule looks for is the user's own words, also when they look like JSON.
  if (!isPlainObject(value) || Object.hasOwn(value, 'field')) return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, withoutRules(one, cols)]));
}

/** What the user filtered a column by can be a value of it, so it goes with the column, from the change log too. */
export function dropRules(db, id, cols) {
  const gone = new Set(cols);
  // A field can be in the views of any note, and a column only in those of its own table, or in one that shows that table.
  const about = id === null ? { now: [], ever: [] } : rulesAbout(db, id);
  const where = '(@id IS NULL OR target_container_id = @id OR id IN (SELECT value FROM json_each(@about)))';
  const of = `(SELECT id FROM view_overrides WHERE ${where})`;
  const clean = (read, save, ids) => {
    for (const { key, text } of db.prepare(read).all({ id, about: JSON.stringify(ids) })) {
      if (!cols.some((one) => text.includes(one))) continue;
      const next = withoutRules(text, gone);
      if (next !== JSON.stringify(JSON.parse(text))) db.prepare(save).run(next, key);
    }
  };
  clean(
    `SELECT id AS key, deltas_json AS text FROM view_overrides WHERE ${where}`,
    'UPDATE view_overrides SET deltas_json = ?, rev = rev + 1 WHERE id = ?',
    about.now,
  );
  clean(
    `SELECT rev_id AS key, diff_json AS text FROM revisions WHERE table_name = 'view_overrides' AND record_id IN ${of}`,
    'UPDATE revisions SET diff_json = ? WHERE rev_id = ?',
    about.ever,
  );
}

/**
 * What was removed before `asAt` goes for good with the rest of the Bin, and so does what was tried. The views of a note that
 * is still in the Bin wait for that note: it can be put back, and when it goes they go with it.
 */
export function purgeUserViews(db, asAt) {
  const gone = db
    .prepare(
      `SELECT v.id FROM view_overrides v WHERE v.owner_id IN (${USER_VIEWS_SQL}) AND v.deleted_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM nodes n WHERE n.id = v.target_container_id AND n.deleted_at IS NOT NULL)
         AND (SELECT MAX(rev_id) FROM revisions r WHERE r.table_name = 'view_overrides' AND r.record_id = v.id) <= ?`,
    )
    .pluck()
    .all(asAt);
  for (const id of gone) {
    db.prepare("DELETE FROM revisions WHERE table_name = 'view_overrides' AND record_id = ?").run(id);
    db.prepare('DELETE FROM view_overrides WHERE id = ?').run(id);
  }
  return gone.length;
}
