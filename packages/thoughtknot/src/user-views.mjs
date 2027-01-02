// The saved views of a note, and what the user tries on one before it is saved (#3851). Each is a row of its own beside the
// note. They are only for the user: no assistant is told of one, or of how many there are, and none can change one.
import { isCalc } from '../web/calc-source.js';
import { readLive } from '../web/live-search.js';
import { Refusal } from './schema.mjs';

export const VIEW_OWNER = 'app:view';
/** What the user changed in a view and did not save. There is one at most for each view. */
export const DRAFT_OWNER = 'app:draft';
/** The name, the sign and the place of the first tab. What it shows is in the options of the note. */
export const FIRST_OWNER = 'app:first';
/** What the user pinned to the side bar: the note, or one view of it. `of` is null for the note itself. */
export const PIN_OWNER = 'app:pin';
/**
 * What the user saved at a level above its own (#3851): a pointer at that level, and never a copy. `to` is the note, picture or
 * table that it goes to, and `of` the view of it, or null for the thing itself. `kept` is a dated copy of it, where the
 * user wanted it as it was. With `n` it is not in a list: the place of that number in the words of the note shows that view.
 */
export const POINTER_OWNER = 'app:pointer';
/** What is in the list of the user and is no change of the note it is beside. */
export const NO_CHANGE_SQL = `'app:draft', 'app:pin', 'app:pointer'`;
/** Where the view that each note had open last is kept (last-views.mjs). */
export const LAST_VIEWS = 'last_views';
/** What a draft or a pin of the first tab is of. */
export const FIRST = 'first';

const OWNERS = [VIEW_OWNER, DRAFT_OWNER, FIRST_OWNER, PIN_OWNER, POINTER_OWNER];
export const isUserView = (ownerId) => OWNERS.includes(ownerId);
const quoted = (list) => list.map((one) => `'${one}'`).join(', ');
export const USER_VIEWS_SQL = quoted(OWNERS);

/**
 * Kinds of "left out" for leave-out.mjs: every assistant goes without all of them, and its window without the drafts. The
 * user looks at that window, so it shows the views and the pins.
 */
export const VIEWS = 'user_views';
export const DRAFTS = 'user_drafts';
const OWNERS_OF = { [VIEWS]: OWNERS, [DRAFTS]: [DRAFT_OWNER] };
export const isViewJob = (job) => Object.hasOwn(OWNERS_OF, job);

/** What to leave out, for an assistant or for its window. Nothing in a vault where the user has none of them. */
export function viewJobs({ db }, { isWindow }) {
  const job = isWindow ? DRAFTS : VIEWS;
  const has = db.prepare(`SELECT EXISTS (SELECT 1 FROM view_overrides WHERE owner_id IN (${quoted(OWNERS_OF[job])}))`);
  return has.pluck().get() ? [job] : [];
}

const readOf = (raw, key = 'of') => {
  try {
    return JSON.parse(raw)?.[key] ?? null;
  } catch {
    return null;
  }
};
/** Whether a pointer says what a place in the words of a note shows, and is in no list. */
export const isOfPlace = (raw) => readOf(raw, 'n') !== null;

/** What a row is of, as one text. Two rows of one note with the same are the same draft, pin or pointer. */
const readKey = (raw) => {
  const read = (key) => (raw && typeof raw === 'object' ? raw[key] : readOf(raw, key)) ?? null;
  return JSON.stringify(['to', 'of', 'kept', 'n'].map(read));
};
const isOfView = (owner) => [DRAFT_OWNER, PIN_OWNER, POINTER_OWNER].includes(owner);

/** The live draft, pin or pointer with that key. */
const ownOf = (db, noteId, owner, key) =>
  db
    .prepare('SELECT * FROM view_overrides WHERE target_container_id = ? AND owner_id = ? AND deleted_at IS NULL')
    .all(noteId, owner)
    .find((row) => readKey(row.deltas_json) === key);

/** Whether this is a dated copy of that note. */
const isCopyOf = (db, kept, to) =>
  typeof kept === 'string' &&
  Boolean(db.prepare('SELECT 1 FROM snapshots WHERE id = ? AND root_node_id = ?').get(kept, to));

export const isNoteLive = (db, id) =>
  Boolean(db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id));

/** The row that a new one goes in, because there can be one only. */
export function onlyOneOf(db, noteId, owner, deltas) {
  if (isOfView(owner)) return ownOf(db, noteId, owner, readKey(deltas));
  if (owner !== FIRST_OWNER) return null;
  const own = 'SELECT * FROM view_overrides WHERE target_container_id = ? AND owner_id = ? AND deleted_at IS NULL';
  return db.prepare(own).get(noteId, owner);
}

/**
 * A draft is of the first tab, or of a view that the same note has. So is a pin, unless it is of the note itself. A pointer is
 * at one level and goes to something else, and its view is one of that.
 */
export function assertHasView(db, noteId, owner, deltas) {
  if (!isOfView(owner)) return;
  const isPointer = owner === POINTER_OWNER;
  const { of = null, to = null, kept = null, n = null } = deltas ?? {};
  if (n !== null && !(isPointer && Number.isInteger(n) && n >= 0 && n < 1000 && of !== null && kept === null))
    throw new Refusal('schema', 'A place shows a saved view.');
  // A note can hold a dated copy of itself.
  const isNowhere = typeof to !== 'string' || (to === noteId && kept === null) || !isNoteLive(db, to);
  if (isPointer && (isNowhere || (kept !== null && !isCopyOf(db, kept, to))))
    throw new Refusal('not_found', 'What you want to save is not there any more.');
  if (owner !== DRAFT_OWNER && of === null) return;
  const has =
    'SELECT 1 FROM view_overrides WHERE id = ? AND target_container_id = ? AND owner_id = ? AND deleted_at IS NULL';
  if (of === FIRST || (typeof of === 'string' && db.prepare(has).get(of, isPointer ? to : noteId, VIEW_OWNER))) return;
  throw new Refusal('not_found', 'The view is not there any more.');
}

/** Whether what a pointer goes to is there. */
export function goesToLive(db, { deltas_json: raw }) {
  const [of, to, kept] = ['of', 'to', 'kept'].map((key) => readOf(raw, key));
  if (kept !== null && !isCopyOf(db, kept, to)) return false;
  const has = 'SELECT 1 FROM view_overrides WHERE id = ? AND deleted_at IS NULL';
  return isNoteLive(db, to) && (of === null || of === FIRST || Boolean(db.prepare(has).get(of)));
}

/** A draft, a pin and a pointer stay with what they are of. One of no view would never go, and a view could get two. */
export function assertSameView(row, deltas) {
  if (!isOfView(row.owner_id) || deltas === undefined) return;
  if (readKey(deltas) !== readKey(row.deltas_json))
    throw new Refusal('schema', 'A draft or a pin stays with its view.');
}

/** The live pointers to a view, whatever level they are at. */
const pointersTo = (db, { id }) =>
  db
    .prepare(`SELECT * FROM view_overrides WHERE owner_id = '${POINTER_OWNER}' AND deleted_at IS NULL`)
    .all()
    .filter((row) => readOf(row.deltas_json) === id);

/** The draft, the pin and the pointers that go along when a view is removed. */
export const goesWithView = (db, row) =>
  row.owner_id === VIEW_OWNER
    ? [
        ...[DRAFT_OWNER, PIN_OWNER].flatMap(
          (owner) => ownOf(db, row.target_container_id, owner, readKey({ of: row.id })) ?? [],
        ),
        ...pointersTo(db, row),
      ]
    : [];

/** Words that are in a name or in a setting, such as what the user filters by. */
function wordsIn(value, found = []) {
  if (typeof value === 'string') found.push(value.toLowerCase());
  else if (value && typeof value === 'object') for (const one of Object.values(value)) wordsIn(one, found);
  return found;
}

/**
 * Lists the views that this call goes without. Where another kind of work is left out as well, a view that names a part of
 * it goes whole: by an id, by a field, or by the title of such a note. The name of the view could repeat it.
 */
export function listUserViews(db, jobs, { refs = new Set(), fields = [], titles = [], namesOne }) {
  const add = db.prepare('INSERT OR IGNORE INTO temp.left_out_views VALUES (?)');
  const owners = new Set(jobs.filter(isViewJob).flatMap((job) => OWNERS_OF[job]));
  const ids = new Set([...refs, ...fields]);
  const told = titles.map((title) => title.trim().toLowerCase()).filter(Boolean);
  const hideCalc = jobs.includes('finance');
  const all = db.prepare(
    `SELECT id, owner_id, name, deltas_json FROM main.view_overrides WHERE owner_id IN (${USER_VIEWS_SQL})`,
  );
  for (const row of all.all()) {
    const from = readOf(row.deltas_json, 'from');
    const isNamed = () => ids.has(readLive(from)?.topic) || namesOne(row.deltas_json, ids) || wordsIn([row.name, JSON.parse(row.deltas_json)]).some((word) => told.some((title) => word.includes(title))); // prettier-ignore
    if (owners.has(row.owner_id) || (hideCalc && isCalc(from)) || (ids.size + told.length > 0 && isNamed())) {
      add.run(row.id);
    }
  }
  if (hideCalc) {
    for (const row of db.prepare('SELECT id, name, deltas_json FROM main.view_overrides').all()) {
      if ((row.deltas_json && /\*calc:/i.test(row.deltas_json)) || (row.name && /\*calc:/i.test(row.name))) {
        add.run(row.id);
      }
    }
  }
  // A pin or a pointer would still tell of the view that it is of.
  db.prepare(
    `INSERT OR IGNORE INTO temp.left_out_views SELECT id FROM main.view_overrides WHERE owner_id IN ('${PIN_OWNER}', '${POINTER_OWNER}')
      AND json_extract(deltas_json, '$.of') IN (SELECT id FROM temp.left_out_views)`,
  ).run();
}

/** The rows beside notes that one call asks for. */
export function listViewOverrides(
  studioDb,
  { targetContainerId = null, ownerId = null, named = null, limit = 200, offset = 0 } = {},
) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  // Rows owned by `app:...` hold a newer app's layout settings. They are not saved views, so only a call naming one sees it.
  // It can name a few, with a comma between them.
  const owners = ownerId ? ownerId.split(',').slice(0, 10) : [];
  const asked = `owner_id IN (${owners.map(() => '?').join(', ')})`;
  const clauses = ['deleted_at IS NULL', ownerId ? asked : "owner_id NOT LIKE 'app:%'"];
  const params = [...owners];
  if (targetContainerId) {
    clauses.push('target_container_id = ?');
    params.push(targetContainerId);
  }
  if (named && clauses.push('instr(name, ?) = 1')) params.push(named);
  return studioDb.db
    .prepare(
      `SELECT * FROM view_overrides WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?`,
    )
    .all(...params, cap, Math.max(0, Math.trunc(Number(offset)) || 0));
}
