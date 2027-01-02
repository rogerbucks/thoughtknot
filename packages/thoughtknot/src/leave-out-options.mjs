// What is kept beside the records and can still name one that an AI may not know of (see `leave-out-views.mjs`): typing that
// is not saved, reminders, and the options of a note, such as where a line between two of its items goes.
import { Refusal } from './schema.mjs';
import { FORMULAS } from '../web/field-cells.js';

/** Where the ids in a text start and end: a key can hold two of them, as `<id>|<id>`. */
const EDGES = /["|\\]/;
export const namesOne = (text, refs) => text.split(EDGES).some((part) => refs.has(part));

const isPart = (value) => value !== null && typeof value === 'object';
/** A text that is JSON itself, as in the change log. */
const asPart = (text) => {
  if (typeof text !== 'string' || !/^[[{]/.test(text)) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const isEmpty = (value) => isPart(value) && Object.keys(value).length === 0;
const hasCalcText = (value) => typeof value === 'string' && /\*calc:/i.test(value);

function withoutWhere(value, matcher, isTold = true) {
  // Other words of the user can look like JSON as well, and stay as they are.
  const inText = typeof value === 'string' && matcher.hasText(value) ? asPart(value) : null;
  if (inText) return JSON.stringify(withoutWhere(inText, matcher, isTold));
  if (Array.isArray(value)) {
    return value.filter((one) => !matcher.matchVal(one)).map((one) => withoutWhere(one, matcher, isTold));
  }
  if (!isPart(value)) return value;
  const kept = Object.entries(value).filter(([key, one]) => !matcher.matchKey(key) && !matcher.matchVal(one));
  const next = kept.map(([key, one]) => [key, withoutWhere(one, matcher, isTold), one]);
  return Object.fromEntries(next.filter(([, one, was]) => !(isTold && isEmpty(one) && !isEmpty(was))));
}

/** A setting without what names such a record. With `isTold` a group that has nothing left goes too, or it would tell. */
export function without(value, refs, isTold = true) {
  return withoutWhere(
    value,
    {
      hasText: (text) => namesOne(text, refs),
      matchKey: (key) => namesOne(key, refs),
      matchVal: (one) => refs.has(one),
    },
    isTold,
  );
}

/** What an AI saves, with what it could not see put back where it was. */
function withHidden(was, now, refs) {
  if (Array.isArray(was)) {
    const list = Array.isArray(now) ? now : [];
    return [...list, ...was.filter((one) => refs.has(one) && !list.includes(one))];
  }
  const out = isPart(now) && !Array.isArray(now) ? { ...now } : {};
  for (const [key, one] of Object.entries(was)) {
    if (namesOne(key, refs)) out[key] = one;
    else if (refs.has(one)) out[key] ??= one;
    else if (isPart(one) && namesOne(JSON.stringify(one), refs)) out[key] = withHidden(one, out[key], refs);
  }
  return out;
}

/** What may not be told, for each connection on which an AI makes changes. */
const hiddenOn = new WeakMap();
export const guardOptions = (db, refs) => hiddenOn.set(db, refs);
/** A value for the one who uses this connection, without what they may not know of. */
export function toTell(db, value) {
  const refs = hiddenOn.get(db);
  return refs ? (refs.has(value) ? '' : without(value, refs)) : value;
}
/** Where a value is, as `links.past.<id>|<id>`, up to the part that names such a record. */
export function placeToTell(db, path) {
  const parts = String(path ?? '').split('.');
  const refs = hiddenOn.get(db);
  // An id can have a dot in it.
  const names = (from) => parts.slice(from).some((_, n) => namesOne(parts.slice(from, from + n + 1).join('.'), refs));
  const at = refs ? parts.findLastIndex((_, from) => names(from)) : -1;
  return at < 0 ? path : placeToTell(db, parts.slice(0, at).join('.'));
}
/** The options to save: `now`, and what the one who saves them may not know of. Both are JSON. */
export function optionsToSave(db, was, now) {
  const refs = hiddenOn.get(db);
  // The same for all options, so that it tells nothing.
  if (refs && (!asPart(now) || Array.isArray(asPart(now))))
    throw new Refusal('schema', 'deltas_json must be an object.');
  return refs && was && namesOne(was, refs) ? JSON.stringify(withHidden(JSON.parse(was), JSON.parse(now), refs)) : now;
}

const told = new WeakMap();
const MOST_SETS = 4;
/** The entries that name one of them. Only the new ones are read, for each of the last few sets that were left out. */
function namedInHistory(db, refs, from, hideCalc = false) {
  if (!told.has(from)) told.set(from, new Map());
  const sets = told.get(from);
  const key = `${hideCalc ? 'calc|' : ''}${[...refs].sort().join()}`;
  const count = db.prepare("SELECT COUNT(*) FROM main.revisions WHERE table_name = 'view_overrides' AND rev_id > ?").pluck(); // prettier-ignore
  const known = sets.get(key);
  // When entries were joined or removed, all of them are read again.
  const isWhole = known && known.all + count.get(known.last) === count.get(0);
  const found = isWhole ? known : { last: 0, all: 0, ids: [] };
  const read = db.prepare("SELECT rev_id, diff_json FROM main.revisions WHERE rev_id > ? AND table_name = 'view_overrides' ORDER BY rev_id"); // prettier-ignore
  for (const [rev, diff] of read.raw().iterate(found.last)) {
    if (diff && ((refs.size > 0 && namesOne(diff, refs)) || (hideCalc && hasCalcText(diff)))) {
      found.ids.push(String(rev));
    }
    found.last = rev;
    found.all += 1;
  }
  sets.delete(key);
  sets.set(key, found);
  if (sets.size > MOST_SETS) sets.delete(sets.keys().next().value);
  return found.ids;
}

/** Lists the options that name one of `refs`, as they are given, and the entries in their history, which are left out. */
export function listOptions(db, refs, from, jobs = []) {
  const hideCalc = jobs.includes('finance');
  if (refs.size === 0 && !hideCalc) return;
  const add = db.prepare('INSERT INTO temp.left_out_options VALUES (?, ?)');
  const all = db.prepare("SELECT id, deltas_json FROM main.view_overrides WHERE owner_id <> 'app:drawing'").raw();
  const matcher = {
    hasText: (text) => (refs.size > 0 && namesOne(text, refs)) || (hideCalc && hasCalcText(text)),
    matchKey: (key) => (refs.size > 0 && namesOne(key, refs)) || (hideCalc && hasCalcText(key)),
    matchVal: (one) => (refs.size > 0 && refs.has(one)) || (hideCalc && hasCalcText(one)),
  };
  for (const [id, deltas] of all.all()) {
    if (deltas && matcher.hasText(deltas)) add.run(id, withoutWhere(deltas, matcher));
  }
  const ids = JSON.stringify(namedInHistory(db, refs, from, hideCalc));
  db.prepare('INSERT INTO temp.left_out_told SELECT value FROM json_each(?)').run(ids);
}

/** The columns of the options, for a view of them. */
export const optionColumns = (db) =>
  db
    .prepare("SELECT name FROM pragma_table_info('view_overrides', 'main')")
    .pluck()
    .all()
    .map((name) =>
      name === 'deltas_json'
        ? 'COALESCE((SELECT o.deltas_json FROM temp.left_out_options o WHERE o.id = view_overrides.id), deltas_json) AS deltas_json'
        : name,
    )
    .join(', ');

/** What a draft or a reminder says that it is about: the parts of its name, and the ids in it. Not the words typed. */
function whatItIsOn(key, value) {
  const parts = key.replace(/~[a-z0-9]+$/, '').split('/');
  const names = parts.flatMap((_, from) =>
    parts.slice(from).map((_one, i) => parts.slice(from, from + i + 1).join('/')),
  );
  return [...names, value?.data?.id, value?.data?.node?.id, value?.node_id];
}

/**
 * Typing that is not saved yet, and reminders, wait beside the settings of the vault. One about a record that is left out
 * goes with it. `is_its_own` is 0 for one that only has a total in it, which may be changed.
 */
export function listKept(db, types, refs) {
  const rows = db
    .prepare("SELECT key, value FROM main.vault_meta WHERE key LIKE 'draft/%' OR key LIKE 'reminder/%'")
    .all();
  if (rows.length === 0) return;
  const add = db.prepare('INSERT INTO temp.left_out_kept VALUES (?, ?)');
  for (const { key, value } of rows) {
    const isTheirs =
      types.some((type) => key.includes(`/record/${type}/`)) ||
      whatItIsOn(key, JSON.parse(value)).some((one) => refs.has(one));
    if (isTheirs || value.includes(FORMULAS)) add.run(key, Number(isTheirs));
  }
}
