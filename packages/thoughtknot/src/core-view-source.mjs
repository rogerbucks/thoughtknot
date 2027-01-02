// "Data from" (#3841): a saved view can show what is in another note. It says so in its own row, as `from`, which only the
// user reads. The note itself always shows what is in it, so nothing of this is in its options, which assistants read.
import { Refusal, isPlainObject } from './schema.mjs';
import { DRAFT_OWNER, VIEW_OWNER } from './user-views.mjs';
import { isCalc, readCalc } from '../web/calc-source.js';
import { isLive, readLive } from '../web/live-search.js';

const readAs = (raw) => {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};
const sourceIn = (raw) => readAs(raw)?.from ?? null;
/** What a source is about: the note or the table itself, or the topic that a live search looks in (#3930). */
export const aboutOf = (from) => (isCalc(from) ? null : isLive(from) ? (readLive(from)?.topic ?? null) : from);

/** It holds items, and they are its own, or it is a data table with its rows. A topic only lists. */
const canBeSource = (db, id) =>
  Boolean(
    db
      .prepare(
        `SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL
           AND (kind = 'dataset' OR (role = 'container' AND kind NOT IN ('topics', 'grouping')))`,
      )
      .get(id),
  );

const isTopic = (db, id) =>
  Boolean(
    db
      .prepare(
        `SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL
           AND (kind = 'topics' OR json_extract(properties_json, '$._legacy_collection') = 'topics')`,
      )
      .get(id),
  );

/** Only the kinds of records that a live search knows, of all topics or of one that is there. */
function canBeLive(db, from) {
  const live = readLive(from);
  return Boolean(live) && (live.topic === null || isTopic(db, live.topic));
}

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
  const isGood = isCalc(from)
    ? Boolean(readCalc(from))
    : isLive(from)
      ? canBeLive(db, from)
      : typeof from === 'string' && from !== noteId && canBeSource(db, from);
  if (isGood) return;
  throw new Refusal('not_found', 'What the view should show is not there any more.');
}

/** Whether what was kept of a row, such as an entry in its history, says that it showed one of these. */
function showedOne(value, ids) {
  const text = typeof value === 'string' && value.startsWith('{') ? readAs(value) : null;
  if (text) {
    const about = aboutOf(text.from);
    return about !== null && ids.has(about);
  }
  return Boolean(value) && typeof value === 'object' && Object.values(value).some((one) => showedOne(one, ids));
}

const IS_VIEW = `owner_id IN ('${VIEW_OWNER}', '${DRAFT_OWNER}')`;

/** The views and drafts that showed one of these at some time, by their history. */
function everShowed(db, ids) {
  const history = db
    .prepare("SELECT record_id AS id, diff_json FROM revisions WHERE table_name = 'view_overrides'")
    .all();
  return new Set(
    history
      .filter((one) => one.diff_json?.includes('from') && showedOne(readAs(one.diff_json), ids))
      .map(({ id }) => id),
  );
}

/**
 * The rows that have rules about the columns of this data table: `now`, and `ever`, where only their history can. A draft says
 * which source it has only when that is another one than its view has.
 */
export function rulesAbout(db, table) {
  const rows = db.prepare(`SELECT id, deltas_json, deleted_at FROM view_overrides WHERE ${IS_VIEW}`).all();
  const isOver = new Set(rows.flatMap((row) => (row.deleted_at ? [row.id] : [])));
  const read = new Map(rows.map(({ id, deltas_json: raw }) => [id, readAs(raw) ?? {}]));
  const sourceOf = (one) => ('from' in one ? one.from : (read.get(one.of)?.from ?? null));
  const showed = everShowed(db, new Set([table]));
  const didShow = (one, id) => showed.has(id) || showed.has(one.of);
  // A draft that was saved has no source of its own, and its view can have another one since.
  const isNow = (one, id) => sourceOf(one) === table || (isOver.has(id) && didShow(one, id));
  const ids = (test) => [...read].flatMap(([id, one]) => (test(one, id) ? [id] : []));
  return {
    now: ids(isNow),
    ever: ids((one, id) => isNow(one, id) || didShow(one, id)),
  };
}

/** How many saved views of notes that stay show something that is in the Bin. They go for good with it. */
export function viewsOfBin(db) {
  const inBin = new Set(db.prepare('SELECT id FROM nodes WHERE deleted_at IS NOT NULL').pluck().all());
  const rows = db
    .prepare(
      `SELECT id, target_container_id AS note, deltas_json FROM view_overrides WHERE ${IS_VIEW} AND deleted_at IS NULL`,
    )
    .all();
  const going = rows.filter((row) => !inBin.has(row.note) && inBin.has(sourceIn(row.deltas_json)));
  // A change that isn't saved yet can be what shows it, and counts as its view.
  return new Set(going.map((row) => readAs(row.deltas_json).of ?? row.id)).size;
}

/**
 * A view of something that is gone for good goes for good with it: its filter and its name can repeat what was in there. One
 * that shows something else by now stays, without the history in which it did.
 */
export function dropSourced(db, ids) {
  const gone = new Set(ids);
  const rows = db
    .prepare(
      `SELECT v.id, v.deltas_json, v.deleted_at, n.deleted_at AS note_gone FROM view_overrides v
       LEFT JOIN nodes n ON n.id = v.target_container_id WHERE v.${IS_VIEW}`,
    )
    .all();
  const showed = everShowed(db, gone);
  // One that is in the Bin with its note comes back with that, so it stays too.
  const waits = (row) => row.deleted_at && row.note_gone;
  // A draft that was saved or put back says nothing of the source, and its view can have another one since.
  const didShow = (row) => showed.has(row.id) || showed.has(readAs(row.deltas_json)?.of);
  const goes = rows.filter((row) => {
    const about = aboutOf(sourceIn(row.deltas_json));
    return (about !== null && gone.has(about)) || (row.deleted_at && !waits(row) && didShow(row));
  });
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
