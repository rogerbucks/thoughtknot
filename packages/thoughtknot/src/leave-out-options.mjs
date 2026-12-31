// What is kept beside the records and can still name one that an AI may not know of (see `leave-out-views.mjs`): typing that
// is not saved, reminders, and the options of a note, such as where a line between two of its items goes.
import { FORMULAS } from '../web/field-cells.js';

/** Where the ids in a text start and end: a key can hold two of them, as `<id>|<id>`. */
const EDGES = /["|\\]/;
const namesOne = (text, refs) => text.split(EDGES).some((part) => refs.has(part));

/** A setting without what names such a record. */
function without(value, refs) {
  if (Array.isArray(value)) return value.filter((one) => !refs.has(one)).map((one) => without(one, refs));
  if (value === null || typeof value !== 'object') return value;
  const kept = Object.entries(value).filter(([key, one]) => !namesOne(key, refs) && !refs.has(one));
  return Object.fromEntries(kept.map(([key, one]) => [key, without(one, refs)]));
}

/** Lists the options that name one of `refs`, as they are given, and the entries in their history, which are left out. */
export function listOptions(db, refs) {
  if (refs.size === 0) return;
  const add = db.prepare('INSERT INTO temp.left_out_options VALUES (?, ?)');
  const all = db.prepare("SELECT id, deltas_json FROM main.view_overrides WHERE owner_id <> 'app:drawing'").raw();
  for (const [id, deltas] of all.all())
    if (deltas && namesOne(deltas, refs)) add.run(id, JSON.stringify(without(JSON.parse(deltas), refs)));
  const told = db.prepare('INSERT INTO temp.left_out_told VALUES (?)');
  const before = db.prepare("SELECT rev_id, diff_json FROM main.revisions WHERE table_name = 'view_overrides'").raw();
  for (const [rev, diff] of before.all()) if (diff && namesOne(diff, refs)) told.run(String(rev));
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
