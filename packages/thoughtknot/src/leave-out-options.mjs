// What is kept beside the records and can still name one that an AI may not know of (see `leave-out-views.mjs`): typing that
// is not saved, reminders, and the options of a note, such as where a line between two of its items goes.
import { FORMULAS } from '../web/field-cells.js';

/** Where the ids in a text start and end: a key can hold two of them, as `<id>|<id>`. */
const EDGES = /["|\\]/;
const namesOne = (text, refs) => text.split(EDGES).some((part) => refs.has(part));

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

/** A setting without what names such a record. */
function without(value, refs) {
  const inText = asPart(value);
  if (inText) return JSON.stringify(without(inText, refs));
  if (Array.isArray(value)) return value.filter((one) => !refs.has(one)).map((one) => without(one, refs));
  if (!isPart(value)) return value;
  const kept = Object.entries(value).filter(([key, one]) => !namesOne(key, refs) && !refs.has(one));
  return Object.fromEntries(kept.map(([key, one]) => [key, without(one, refs)]));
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
/** The options to save: `now`, and what the one who saves them may not know of. Both are JSON. */
export function optionsToSave(db, was, now) {
  const refs = hiddenOn.get(db);
  return refs && was && namesOne(was, refs) ? JSON.stringify(withHidden(JSON.parse(was), JSON.parse(now), refs)) : now;
}

/** Records that were removed for good are not named in any options, or in their history, any more. */
export function dropFromOptions(db, ids) {
  const refs = new Set(ids);
  const clean = (read, save) => {
    for (const [key, text] of db.prepare(read).raw().all())
      if (text && namesOne(text, refs)) db.prepare(save).run(without(text, refs), key);
  };
  clean('SELECT id, deltas_json FROM view_overrides', 'UPDATE view_overrides SET deltas_json = ?, rev = rev + 1 WHERE id = ?'); // prettier-ignore
  clean("SELECT rev_id, diff_json FROM revisions WHERE table_name = 'view_overrides'", 'UPDATE revisions SET diff_json = ? WHERE rev_id = ?'); // prettier-ignore
}

const told = new WeakMap();
/** The entries that name one of them. Only the new ones are read, as long as the same records are left out. */
function namedInHistory(db, refs, from) {
  const key = [...refs].sort().join();
  const known = told.get(from);
  const found = known?.key === key ? known : { key, last: 0, ids: [] };
  const read = db.prepare("SELECT rev_id, diff_json FROM main.revisions WHERE rev_id > ? AND table_name = 'view_overrides' ORDER BY rev_id"); // prettier-ignore
  for (const [rev, diff] of read.raw().iterate(found.last)) {
    if (diff && namesOne(diff, refs)) found.ids.push(String(rev));
    found.last = rev;
  }
  told.set(from, found);
  return found.ids;
}

/** Lists the options that name one of `refs`, as they are given, and the entries in their history, which are left out. */
export function listOptions(db, refs, from) {
  if (refs.size === 0) return;
  const add = db.prepare('INSERT INTO temp.left_out_options VALUES (?, ?)');
  const all = db.prepare("SELECT id, deltas_json FROM main.view_overrides WHERE owner_id <> 'app:drawing'").raw();
  for (const [id, deltas] of all.all()) if (deltas && namesOne(deltas, refs)) add.run(id, without(deltas, refs));
  const ids = JSON.stringify(namedInHistory(db, refs, from));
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
