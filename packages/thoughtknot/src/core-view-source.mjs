// "Data from" (#3841): a saved view can show what is in another note. It says so in its own row, as `from`, which only the
// user reads. The note itself always shows what is in it, so nothing of this is in its options, which assistants read.
import { Refusal, isPlainObject } from './schema.mjs';
import { DRAFT_OWNER, VIEW_OWNER } from './user-views.mjs';

const readAs = (raw) => {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};
const sourceIn = (raw) => readAs(raw)?.from ?? null;

/** It holds items, and they are its own: a topic only lists, and a data table has its own screen. */
const canBeSource = (db, id) =>
  Boolean(
    db
      .prepare(
        `SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL AND role = 'container'
           AND kind NOT IN ('dataset', 'topics', 'grouping')`,
      )
      .get(id),
  );

/** What a row says that it shows. One that is there already stays when its source is gone, and waits for it to come back. */
export function assertSource(db, { noteId, ownerId, deltas, was = null }) {
  const isOfView = ownerId === VIEW_OWNER || ownerId === DRAFT_OWNER;
  if (!isOfView) {
    const given = ownerId === 'app:options' ? readAs(deltas) : null;
    // The same answer whatever it names.
    if (isPlainObject(given) && Object.hasOwn(given, 'from'))
      throw new Refusal('schema', 'The options of a note have no source.');
    return;
  }
  const from = sourceIn(deltas);
  if (from === null || from === sourceIn(was)) return;
  if (typeof from === 'string' && from !== noteId && canBeSource(db, from)) return;
  throw new Refusal('not_found', 'What the view should show is not there any more.');
}

/** Whether what was kept of a row, such as an entry in its history, says that it showed one of these. */
function showedOne(value, ids) {
  const text = typeof value === 'string' && value.startsWith('{') ? readAs(value) : null;
  if (text) return ids.has(text.from);
  return Boolean(value) && typeof value === 'object' && Object.values(value).some((one) => showedOne(one, ids));
}

/**
 * A view of something that is gone for good goes for good with it: its filter and its name can repeat what was in there. One
 * that shows something else by now stays, without the history in which it did.
 */
export function dropSourced(db, ids) {
  const gone = new Set(ids);
  const which = `owner_id IN ('${VIEW_OWNER}', '${DRAFT_OWNER}')`;
  const rows = db
    .prepare(
      `SELECT v.id, v.deltas_json, v.deleted_at, n.deleted_at AS note_gone FROM view_overrides v
       LEFT JOIN nodes n ON n.id = v.target_container_id WHERE v.${which}`,
    )
    .all();
  const history = db
    .prepare("SELECT record_id AS id, diff_json FROM revisions WHERE table_name = 'view_overrides'")
    .all();
  const showed = new Set(history.filter((one) => one.diff_json?.includes('from') && showedOne(readAs(one.diff_json), gone)).map(({ id }) => id)); // prettier-ignore
  // One that is in the Bin with its note comes back with that, so it stays too.
  const waits = (row) => row.deleted_at && row.note_gone;
  // A draft that was saved or put back says nothing of the source, and its view can have another one since.
  const didShow = (row) => showed.has(row.id) || showed.has(readAs(row.deltas_json)?.of);
  const goes = rows.filter(
    (row) => gone.has(sourceIn(row.deltas_json)) || (row.deleted_at && !waits(row) && didShow(row)),
  );
  // A draft, a pin and a pointer are of the view.
  const withThem = db.prepare(
    `SELECT id FROM view_overrides WHERE owner_id LIKE 'app:%' AND json_extract(deltas_json, '$.of') = ?`,
  );
  const all = new Set(goes.flatMap(({ id }) => [id, ...withThem.pluck().all(id)]));
  const forget = db.prepare("DELETE FROM revisions WHERE table_name = 'view_overrides' AND record_id = ?");
  const drop = db.prepare('DELETE FROM view_overrides WHERE id = ?');
  // How it went in the Bin is what Put back reads, and that says nothing of what it showed.
  const forgetAllButLast = db.prepare(
    `DELETE FROM revisions WHERE table_name = 'view_overrides' AND record_id = @id AND rev_id <
       (SELECT MAX(rev_id) FROM revisions WHERE table_name = 'view_overrides' AND record_id = @id AND op = 'delete')`,
  );
  const waiting = new Set(rows.flatMap((row) => (waits(row) && !all.has(row.id) ? [row.id] : [])));
  for (const id of new Set([...showed, ...all])) waiting.has(id) ? forgetAllButLast.run({ id }) : forget.run(id);
  for (const id of all) drop.run(id);
}
