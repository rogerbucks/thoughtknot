// The list of fields, such as Cost or Due (#3346). A value stays on its note, in properties_json, under a key that never
// changes. The list says what each key is called and how its values are read, so renaming a field, or changing its kind,
// touches no note. A key that has no row is still a field: it gets its row the first time something is changed about it.
import crypto from 'node:crypto';
import { FIELD_KINDS, formulaOf, guessKind, isCurrency, isEmptyValue, readValue } from '../web/field-values.js';
import { hasDifferentCurrency } from '../web/money-groups.js';
import { canonicalJson, computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { HAS_FIELDS, comeBack, putValuesBack, takeValuesAway } from './core-repo-fields-kept.mjs';
import { readCalculated } from './core-repo-calculated.mjs';
import { FORMULAS } from '../web/field-cells.js';
import { fieldsOfFormula, refreshAnswers } from './core-repo-formulas.mjs';
import { logRevision } from './core-revisions.mjs';
import { linkFields } from './link-kinds.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const MAX_NAME = 80;
const MAX_CHOICES = 200;
const MAX_CHOICE = 200;
/** Keys that the app writes for itself. Any that start with `_`, or hold a list or an object, are left out as well. */
const APP_KEYS = new Set(
  `at bbox captured_at captured_via conflict context_lens context_target_id derived_kind grouping_mode ink_tool
   latest_artefact_id mime copied_from ocr_model one_way scoped_grouping_id target_tier created_by_kind display display_keys el end_ms external_client_id extractor focus_tags
   goal id intake kind level page pinned promoted promoted_from_relation quote reference renamed_by_human review
   routing_mode scope_profile source source_ref_id span_id status tags timestamp_ms title topic trust trust_status url
   verified_at verifiedAt watcher_id why working_autorule_id working_expires_at constructor toString valueOf`.split(
    /\s+/,
  ),
);
const isFieldKey = (key) =>
  key.length <= MAX_NAME && key.trim() === key && !/^_|\p{Cc}/u.test(key) && !APP_KEYS.has(key);
/** The same key always gets the same id, so a field that has no row yet can still be named. */
const idOfKey = (key) => `field-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 24)}`;

const DATE = '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';
const USED_KEYS = `
  SELECT j.key AS key, COUNT(*) AS total,
         SUM(j.type IN ('integer', 'real')) AS numbers,
         SUM(j.type IN ('true', 'false')) AS yesnos,
         SUM(j.type = 'text' AND j.value GLOB '${DATE}') AS dates,
         SUM(j.type IN ('array', 'object')) AS others
  FROM nodes n, json_each(n.properties_json) j
  WHERE n.deleted_at IS NULL AND ${HAS_FIELDS} AND j.type <> 'null' AND j.value <> ''
  GROUP BY j.key ORDER BY j.key`;

const shown = (row, used = 0) => ({
  id: row.id,
  key: row.storage_key,
  name: row.name,
  kind: row.kind,
  choices: JSON.parse(row.choices_json),
  settings: JSON.parse(row.settings_json),
  rev: row.rev,
  used,
});

/** A name that no other field has, for a key that was found on a note. */
function freeName(key, taken) {
  let name = key;
  for (let n = 2; taken.has(name); n += 1) name = `${key} (${n})`;
  return name;
}

/** Every field, by name, and how many notes use it. `deleted` lists the deleted ones instead. */
export function listFields(db, { deleted = false } = {}) {
  const keys = new Map(
    db
      .prepare(USED_KEYS)
      .all()
      .map((k) => [k.key, k]),
  );
  const rows = db.prepare('SELECT * FROM fields').all();
  const usedBy = (row) => keys.get(row.storage_key)?.total ?? 0;
  const byName = (a, b) => a.name.localeCompare(b.name, 'en') || (a.name < b.name ? -1 : 1);
  if (deleted) {
    const gone = rows.filter((row) => row.deleted_at);
    const about = (row) => ({ ...shown(row, JSON.parse(row.kept_json).length), deleted_at: row.deleted_at });
    return gone.map(about).sort(byName);
  }
  const listed = rows.filter((row) => !row.deleted_at).map((row) => shown(row, usedBy(row)));
  const known = new Set(listed.map((f) => f.key));
  const ids = new Set(rows.map((row) => row.id));
  const taken = new Set(listed.map((f) => f.name));
  for (const [key, use] of keys) {
    if (known.has(key) || use.others > 0 || !isFieldKey(key)) continue;
    const name = freeName(key, taken);
    taken.add(name);
    // A field that was found under this key and deleted has its id. A value that was given since is another field.
    let id = idOfKey(key);
    for (let n = 2; ids.has(id); n += 1) id = idOfKey(`${key}#${n}`);
    const about = { id, key, name, kind: guessKind(use), choices: [], settings: {} };
    listed.push({ ...about, rev: 0, used: use.total });
  }
  return listed.sort(byName);
}

const rowOf = (db, id) => db.prepare('SELECT * FROM fields WHERE id = ?').get(id);

function log(db, ctx, row, more) {
  logRevision(db, {
    txId: ctx.txId,
    recordRev: row.rev,
    tableName: 'fields',
    recordId: row.id,
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
    ...more,
  });
}

function insert(db, ctx, { id, key, name, kind, choices, settings }) {
  const row = {
    id,
    storage_key: key,
    name,
    kind,
    choices_json: canonicalJson(choices),
    settings_json: canonicalJson(settings),
    created_by_kind: ctx.actorKind,
    rev: 1,
    created_at: ctx.now,
    updated_at: ctx.now,
    deleted_at: null,
  };
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO fields (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(row);
  log(db, ctx, row, { op: 'insert', entryKind: 'snapshot', diff: row });
  return row;
}

/**
 * The row of a field. A key that had none gets it here. That is the app's own note of what the field was already, so it
 * is not a step of Undo: undoing the change that needed it must not take the field away.
 */
export function rowFor(db, ctx, id, fields = null) {
  const row = rowOf(db, id);
  if (row && !row.deleted_at) return row;
  const found = !row && (fields ?? listFields(db)).find((f) => f.id === id);
  if (!found) throw new Refusal('not_found', 'That field is no longer there.');
  const own = { ...ctx, actorKind: 'system', actorId: 'system', txId: `field/${crypto.randomUUID()}` };
  return insert(db, own, found);
}

export function fieldCtx(raw = {}) {
  assertActorAllowed(raw.actorKind || 'human');
  return {
    actorKind: raw.actorKind || 'human',
    actorId: raw.actorId || raw.actorKind || 'human',
    source: raw.source || 'host',
    now: raw.now || nowUtcZ(),
    txId: raw.txId || crypto.randomUUID(),
  };
}

function readName(db, raw, ctx, id = null) {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name || name.length > MAX_NAME || /\p{Cc}/u.test(name))
    throw new Refusal('schema', `A field needs a name of 1 to ${MAX_NAME} characters.`);
  // Square brackets hold the names of fields in a formula.
  if (/[[\]]/.test(name)) throw new Refusal('schema', 'The name of a field can not have square brackets in it.');
  const all = [...listFields(db), ...linkFields(db, ctx)];
  const same = all.find((f) => f.id !== id && f.name.toLowerCase() === name.toLowerCase());
  if (same) throw new Refusal('conflict', `There is a field called "${same.name}" already.`);
  return name;
}

function readKind(raw) {
  if (!Object.hasOwn(FIELD_KINDS, String(raw)))
    throw new Refusal('schema', `kind must be one of ${Object.keys(FIELD_KINDS).join(', ')}.`);
  return raw;
}

export function readChoices(raw) {
  if (!Array.isArray(raw) || raw.length > MAX_CHOICES)
    throw new Refusal('schema', `choices must be a list of ${MAX_CHOICES} at most.`);
  const choices = raw.map((one) => {
    const name = String((isPlainObject(one) ? one.name : one) ?? '').trim();
    if (!name || name.length > MAX_CHOICE) throw new Refusal('schema', 'Each choice needs a name.');
    // The id is what a note holds, so a choice can be renamed without changing a note.
    const cid = isPlainObject(one) && typeof one.id === 'string' && one.id ? one.id.slice(0, MAX_CHOICE) : name;
    return { id: cid, name };
  });
  for (const part of ['id', 'name'])
    if (new Set(choices.map((c) => c[part].toLowerCase())).size !== choices.length)
      throw new Refusal('schema', 'Each choice can be in the list once.');
  return choices;
}

function readSettings(db, raw, kind, id = null) {
  if (!isPlainObject(raw)) throw new Refusal('schema', 'settings must be a JSON object.');
  if (canonicalJson(raw).length > 10_000) throw new Refusal('schema', 'The settings of this field are too long.');
  if (raw.currencyFromItem !== undefined && typeof raw.currencyFromItem !== 'boolean')
    throw new Refusal('schema', 'currencyFromItem must be a boolean.');
  if (kind === 'money' && (!raw.currencyFromItem || (raw.currency ?? '') !== '') && !isCurrency(raw.currency))
    throw new Refusal('schema', 'Money needs a currency, such as AUD.');
  if (kind === 'duration' && (raw.start !== undefined || raw.end !== undefined)) {
    const dates = listFields(db).filter((f) => f.kind === 'date' && !formulaOf(f));
    const isDate = (id) => dates.some((f) => f.id === id);
    if (raw.start === raw.end || !isDate(raw.start) || !isDate(raw.end)) {
      throw new Refusal('schema', 'A duration is linked to two different date fields, a start and an end.');
    }
    // Moving one of them works the others out, and that would write over a formula.
    const held = [raw.start, raw.end, id].map((one) => listFields(db).find((f) => f.id === one)).filter(Boolean);
    const holder = held.find((f) => notesWithFormula(db, f.key).length > 0);
    if (holder) {
      throw new Refusal(
        'conflict',
        `"${holder.name}" has a formula on a note. Dates that are linked can not hold one.`,
      );
    }
    // With a date in two of them, moving one would leave the other wrong.
    const hasOne = (f) => [f.settings.start, f.settings.end].some((d) => [raw.start, raw.end].includes(d));
    const other = listFields(db).find((f) => f.kind === 'duration' && f.id !== id && hasOne(f));
    if (other) throw new Refusal('conflict', `"${other.name}" is linked to one of these dates already.`);
  }
  return raw;
}

/** The two dates of a duration, and the fields in a formula, keep their kind from here on. */
function holdOthers(db, ctx, { kind, settings: { start, end, formula } }) {
  if (kind === 'duration' && start) for (const id of [start, end]) rowFor(db, ctx, id);
  if (!formula) return;
  // One that was deleted since has its row, or has left the Bin and then there is nothing to hold.
  const found = new Set(listFields(db).map((f) => f.id));
  for (const id of fieldsOfFormula(formula)) if (found.has(id)) rowFor(db, ctx, id);
}

/** Makes a field. Its key is its name when that is free, so that an older app shows it under a name that can be read. */
export function createField(studioDb, input, rawCtx) {
  const ctx = fieldCtx(rawCtx);
  return studioDb.writeImmediate((db) => {
    const name = readName(db, input.name, ctx);
    const kind = readKind(input.kind ?? 'text');
    const isTaken =
      !isFieldKey(name) ||
      db.prepare('SELECT 1 FROM fields WHERE storage_key = ?').get(name) ||
      // Also on a note in the bin, which can come back, or where it holds a list.
      db.prepare('SELECT 1 FROM nodes n, json_each(n.properties_json) j WHERE j.key = ? LIMIT 1').get(name);
    const id = `field-${crypto.randomUUID()}`;
    const choices = readChoices(input.choices ?? []);
    const given = readSettings(db, input.settings ?? {}, kind);
    // It shows on notes that were checked, so it is the user's, as every other change to a field is.
    if (given.formula) assertActorAllowed(ctx.actorKind, { privileged: true });
    const settings = readCalculated(db, { id, name, kind, choices, settings: given }, listFields(db), 0);
    holdOthers(db, ctx, { kind, settings });
    return shown(insert(db, ctx, { id, key: isTaken ? id : name, name, kind, choices, settings }));
  }).result;
}

function update(db, ctx, row, patch, op = 'update') {
  const next = { ...row, ...patch, updated_at: ctx.now, rev: row.rev + 1 };
  const cols = [...Object.keys(patch), 'updated_at', 'rev'];
  db.prepare(`UPDATE fields SET ${cols.map((c) => `${c} = @${c}`).join(', ')} WHERE id = @id`).run(
    Object.fromEntries([...cols, 'id'].map((c) => [c, next[c]])),
  );
  log(db, ctx, next, { op, diff: computeFieldDiffs(row, next, Object.keys(patch)) });
  return next;
}

/** The live values under a key, with the note that holds each. */
const valuesOf = (db, key) =>
  db
    .prepare(
      `SELECT n.id, n.title, n.properties_json, n.content_json FROM nodes n
       WHERE n.deleted_at IS NULL AND ${HAS_FIELDS} AND EXISTS (SELECT 1 FROM json_each(n.properties_json) j WHERE j.key = ?)
       ORDER BY n.title, n.id`,
    )
    .all(key)
    .map((node) => ({ ...node, value: JSON.parse(node.properties_json)[key] }))
    .filter(({ value }) => !isEmptyValue(value));

/** The live notes that have a formula of their own under a key. */
const notesWithFormula = (db, key) =>
  db
    .prepare(
      `SELECT n.id FROM nodes n, json_each(n.properties_json, '$.${FORMULAS}') j
       WHERE n.deleted_at IS NULL AND ${HAS_FIELDS} AND j.key = ?`,
    )
    .pluck()
    .all(key);

/** How many notes have a value under a key, or a formula that has no answer yet. */
function countUsed(db, key) {
  const waiting = notesWithFormula(db, key);
  return new Set([...waiting, ...valuesOf(db, key).map((n) => n.id)]).size;
}

const choicesIn = (values) => {
  const texts = values
    .filter(({ value }) => typeof value !== 'object')
    .map(({ value }) => String(value).trim())
    .filter((text) => text.length <= MAX_CHOICE);
  const byWord = new Map(texts.map((text) => [text.toLowerCase(), text]));
  return [...byWord.values()].sort((a, b) => a.localeCompare(b, 'en')).slice(0, MAX_CHOICES);
};

/** What a field would be like as another kind: how many values would not fit, and a few of them. Changes nothing. */
export function tryKind(db, id, { kind, currency = null }) {
  const field = listFields(db).find((f) => f.id === id);
  if (!field) throw new Refusal('not_found', 'That field is no longer there.');
  readKind(kind);
  const values = valuesOf(db, field.key);
  const choices = kind === 'choice' && field.choices.length === 0 ? readChoices(choicesIn(values)) : field.choices;
  const as = { kind, choices, settings: { ...field.settings, ...(currency ? { currency } : {}) } };
  const misfits = values.filter(({ value }) => !readValue(as, value).fits);
  const examples = misfits.slice(0, 5).map((m) => ({ node_id: m.id, title: m.title, value: String(m.value) }));
  return { used: values.length, misfits: misfits.length, examples, choices };
}

/** Changes the name, kind, choices or settings of a field for every note at once. No note is written. */
export function changeField(studioDb, id, expectedRev, input, rawCtx) {
  const ctx = fieldCtx(rawCtx);
  // What a field is called and means shows on notes that were checked, so only the user changes it.
  assertActorAllowed(ctx.actorKind, { privileged: true });
  if (!isPlainObject(input)) throw new Refusal('schema', 'patch must be a JSON object.');
  const unknown = Object.keys(input).find((k) => !['name', 'kind', 'choices', 'settings'].includes(k));
  if (unknown) throw new Refusal('schema', `A field has no "${unknown}" to change.`);
  return studioDb.writeImmediate((db) => {
    const row = rowFor(db, ctx, id);
    // A field that had no row was shown as version 0.
    if (row.rev !== Math.max(1, expectedRev)) throw new Refusal('conflict', 'This field was changed since.');
    const patch = {};
    const kind = input.kind === undefined ? row.kind : readKind(input.kind);
    if (input.name !== undefined) patch.name = readName(db, input.name, ctx, id);
    if (kind !== row.kind) patch.kind = kind;
    if (input.choices !== undefined) patch.choices_json = canonicalJson(readChoices(input.choices));
    else if (kind === 'choice' && row.choices_json === '[]') {
      patch.choices_json = canonicalJson(readChoices(choicesIn(valuesOf(db, row.storage_key))));
    }
    if (input.settings !== undefined || kind !== row.kind) {
      const prev = JSON.parse(row.settings_json);
      const given = readSettings(db, input.settings ?? prev, kind, id);
      if (
        row.kind === 'money' &&
        kind === 'money' &&
        prev.currencyFromItem === true &&
        !given.currencyFromItem &&
        hasDifferentCurrency(valuesOf(db, row.storage_key), given.currency)
      )
        throw new Refusal(
          'conflict',
          'Items use different currencies. Keep "Currency from the item" on or match their currencies first.',
        );
      const used = countUsed(db, row.storage_key);
      const cur = shown(row);
      const settings = readCalculated(db, { ...cur, kind, settings: given }, listFields(db), used, formulaOf(cur));
      patch.settings_json = canonicalJson(settings);
      holdOthers(db, ctx, { kind, settings });
    }
    const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => row[k] !== v));
    return shown(Object.keys(changed).length > 0 ? update(db, ctx, row, changed) : row);
  }).result;
}

/** Takes a field away everywhere. Its values are kept until the bin is emptied, and Undo puts them back. */
export function deleteField(studioDb, id, rawCtx) {
  const ctx = fieldCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  return studioDb.writeImmediate((db) => {
    const row = rowFor(db, ctx, id);
    const used = valuesOf(db, row.storage_key).length;
    takeValuesAway(db, row);
    update(db, ctx, row, { deleted_at: ctx.now }, 'delete');
    refreshAnswers(db, id);
    return { id, name: row.name, used };
  }).result;
}

/** Puts a deleted field back with its values. If its name was given to another field since, it gets a number. */
export function putBackField(studioDb, id, rawCtx) {
  const ctx = fieldCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  return studioDb.writeImmediate((db) => {
    const row = rowOf(db, id);
    if (!row?.deleted_at) throw new Refusal('not_found', 'That field is not in the Bin.');
    const next = update(db, ctx, row, comeBack(db, row));
    putValuesBack(db, { ...next, deleted_at: row.deleted_at });
    refreshAnswers(db, id);
    return shown(next);
  }).result;
}
