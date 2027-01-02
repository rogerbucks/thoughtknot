// The fields of notes that are copied to another workspace (#3553, step 8). Each workspace has its own list of fields, so one
// with the same name and kind is used there, and else it is made.
import { FORMULAS } from '../web/field-cells.js';
import { formulaOf } from '../web/field-values.js';
import { fieldsOfFormula } from './core-repo-formulas.mjs';
import { changeField, createField, listFields } from './core-repo-fields.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { eachText, readInner } from './space-copy-read.mjs';

/** Leaves room for a number behind the name. */
const NAME_WITH_NUMBER = 72;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const needsOf = (field) => {
  const { start, end } = field.settings;
  const formula = formulaOf(field);
  return [start, end, ...(formula ? fieldsOfFormula(formula) : [])].filter(Boolean);
};

/** Every text in these notes that stands by itself. Lower case. How a note is shown doesn't count: it can name any choice. */
function textsIn({ nodes, snapshots }) {
  const texts = new Set();
  const add = (text) => texts.add(text.toLowerCase());
  for (const node of nodes) eachText([node.properties_json, node.content_json], add);
  for (const copy of snapshots) eachText(copy.payload_json, add);
  return texts;
}

/** The formulas that these notes and dated copies have in a value. */
function formulasIn({ nodes, snapshots }) {
  const found = [];
  const look = (value) => {
    if (typeof value === 'string') look(readInner(value) ?? null);
    else if (Array.isArray(value)) value.forEach(look);
    else if (isPlainObject(value)) {
      for (const [key, one] of Object.entries(value)) {
        if (key !== FORMULAS || !isPlainObject(one)) look(one);
        else for (const { text } of Object.values(one).filter(Boolean)) if (typeof text === 'string') found.push(text);
      }
    }
  };
  for (const node of nodes) [node.properties_json, node.content_json].forEach(look);
  for (const copy of snapshots) look(copy.payload_json);
  return found;
}

/** What stands in quotes in a formula. */
const quotedIn = (formula) =>
  [...formula.matchAll(/"((?:[^"]|"")*)"/g)].map(([, words]) => words.replaceAll('""', '"'));

/** The other choices of a field can be names of other clients, so only those that are in what is copied go along. */
function withUsedChoices(fields, rows) {
  const texts = textsIn(rows);
  for (const formula of [...fields.map(formulaOf).filter(Boolean), ...formulasIn(rows)])
    for (const words of quotedIn(formula)) texts.add(words.toLowerCase());
  const isUsed = ({ id, name }) => [id, name].some((one) => texts.has(String(one).toLowerCase()));
  return fields.map((field) => (field.kind === 'choice' ? { ...field, choices: field.choices.filter(isUsed) } : field));
}

/**
 * The words that go along only because a formula has them: choices of the user that are in none of these notes, such as the
 * name of another client. The screen shows them before anything is copied.
 */
export function wordsInFormulas(db, rows) {
  const names = new Map(
    listFields(db).flatMap(({ choices = [] }) => choices.map(({ name }) => [name.toLowerCase(), name])),
  );
  const texts = textsIn(rows);
  const formulas = [...fieldsUsed(db, rows).map(formulaOf).filter(Boolean), ...formulasIn(rows)];
  const found = new Set(formulas.flatMap(quotedIn).map((words) => words.toLowerCase()));
  return [...found].filter((words) => names.has(words) && !texts.has(words)).map((words) => names.get(words));
}

/** The names and ids of the choices that stay behind: `of` a field, by its id, and of `any` field. */
function choicesThatStay(db, fields) {
  const namesOf = ({ choices = [] }) => choices.flatMap(({ id, name }) => [id, name]);
  const used = new Map(fields.map((field) => [field.id, new Set(namesOf(field))]));
  const isUsed = new Set(fields.flatMap(namesOf));
  const all = listFields(db);
  const of = new Map(
    all.map((field) => [field.id, new Set(namesOf(field).filter((one) => !used.get(field.id)?.has(one)))]),
  );
  return { of, any: new Set(all.flatMap(namesOf).filter((one) => !isUsed.has(one))) };
}

/** What the app itself writes in a view, such as `table` or `is`. A choice can have the same name. */
const APP_WORD = /^[a-z][a-z0-9_-]*$/;

/**
 * A saved view without the rules that name a choice that stays behind. A rule names its field, or stands under it, so there
 * it is that field's choice. The app writes them nowhere else, so there
 * a word of the app itself is left alone.
 */
export function withoutChoices(value, { of, any }, field = null) {
  const own = of.get(field);
  const stays = (word) => (own ? own.has(word) : any.has(word) && !APP_WORD.test(word));
  const isLeft = (one) => one !== undefined;
  if (typeof value === 'string') return stays(value) ? undefined : value;
  if (Array.isArray(value)) return value.map((one) => withoutChoices(one, { of, any }, field)).filter(isLeft);
  if (!isPlainObject(value)) return value;
  const about = typeof value.field === 'string' ? value.field : field;
  if (value.field && Object.values(value).some((one) => of.get(value.field)?.has(one))) return undefined;
  const parts = Object.entries(value)
    .filter(([key]) => of.has(key) || !stays(key))
    .map(([key, one]) => [key, withoutChoices(one, { of, any }, of.has(key) ? key : about)]);
  return Object.fromEntries(parts.filter(([, one]) => isLeft(one)));
}

/** What bringFields needs to know of these rows, read at the same moment as they are. */
export function readFields(db, rows) {
  const used = fieldsUsed(db, rows);
  return { used, unusedChoices: choicesThatStay(db, used), typedKeys: new Set(listFields(db).map(({ key }) => key)) };
}

/** The fields that these rows use: by a value, by a formula, or by the way a note is shown. */
export function fieldsUsed(db, rows) {
  const { nodes, view_overrides: views } = rows;
  const fields = listFields(db);
  const byId = new Map(fields.map((field) => [field.id, field]));
  const keys = new Set();
  const asked = [];
  for (const node of nodes) {
    const props = JSON.parse(node.properties_json || '{}');
    for (const key of [...Object.keys(props), ...Object.keys(props[FORMULAS] ?? {})]) keys.add(key);
    for (const one of Object.values(props[FORMULAS] ?? {})) if (one?.text) asked.push(...fieldsIn(one.text));
  }
  const shown = [...views.map((view) => view.deltas_json), ...nodes.map((node) => node.properties_json)].join('\n');
  for (const [id] of shown.matchAll(/field-[0-9a-f-]{24,36}/g)) asked.push(id);
  const used = new Map();
  const take = (field) => {
    if (!field || used.has(field.id)) return;
    used.set(field.id, field);
    for (const id of needsOf(field)) take(byId.get(id));
  };
  for (const field of fields) if (keys.has(field.key)) take(field);
  for (const id of asked) take(byId.get(id));
  // What another one needs comes before it.
  const inOrder = [...used.values()].sort(
    (a, b) => Number(needsOf(a).length > 0) - Number(needsOf(b).length > 0) || depth(a, byId) - depth(b, byId),
  );
  return withUsedChoices(inOrder, rows);
}

function fieldsIn(formula) {
  try {
    return fieldsOfFormula(formula);
  } catch {
    // One that can't be read has no answer in the original either.
    return [];
  }
}

function depth(field, byId, seen = new Set()) {
  if (!field || seen.has(field.id)) return 0;
  const more = needsOf(field).map((id) => depth(byId.get(id), byId, new Set([...seen, field.id])));
  return more.length > 0 ? 1 + Math.max(...more) : 0;
}

const swapIds = (text, ids) =>
  text.replace(/\[([^[\]]*)\]/g, (whole, id) => (ids.has(id) ? `[${ids.get(id)}]` : whole));

/** A field there that means the same: its name, its kind, its currency, the dates it is between, and a formula or none. */
const isTwin = (field, twin, ids) => {
  if (twin.kind !== field.kind) return false;
  if (Boolean(twin.settings.currencyFromItem) !== Boolean(field.settings.currencyFromItem)) return false;
  if ((twin.settings.currency ?? null) !== (field.settings.currency ?? null)) return false;
  const isBetween = (end) => (ids.get(field.settings[end]) ?? null) === (twin.settings[end] ?? null);
  if (!isBetween('start') || !isBetween('end')) return false;
  const [mine, theirs] = [formulaOf(field), formulaOf(twin)];
  return (mine ? swapIds(mine, ids) : null) === (theirs ?? null);
};

const numbered = (name, n) => `${name.slice(0, NAME_WITH_NUMBER)} (${n})`;

/**
 * Also one that an earlier copy had to give a number, such as "Cost (2)". Else each copy would make one more. Only numbers
 * that `freeName` would have given count, so a field such as "Revenue (2024)" is not taken for "Revenue". And two fields
 * that are copied never end up as one: a field there is taken once, and one that has the name of another of them is its.
 */
function twinOf(field, there, ids, others) {
  const named = (name) => there.filter((one) => same(one.name, name));
  const found = named(field.name);
  if (found.length === 0) return null;
  for (let n = 2, more = named(numbered(field.name, n)); more.length > 0; n += 1, more = named(numbered(field.name, n)))
    found.push(...more.filter((one) => !others.some((other) => same(other.name, one.name))));
  const taken = new Set(ids.values());
  return found.find((one) => !taken.has(one.id) && isTwin(field, one, ids)) ?? null;
}

function freeName(name, there) {
  const isTaken = (one) => there.some((field) => same(field.name, one));
  if (!isTaken(name)) return name;
  for (let n = 2; ; n += 1) {
    const next = numbered(name, n);
    if (!isTaken(next)) return next;
  }
}

/** The choices of a field there, with those that it did not have, and the id there of each choice. */
function joinChoices(field, twin) {
  const choices = [...twin.choices];
  const ids = new Map();
  for (const choice of field.choices) {
    let found = choices.find((one) => same(one.name, choice.name));
    if (!found) {
      const isTaken = choices.some((one) => same(one.id, choice.id));
      found = { id: isTaken ? choice.name : choice.id, name: choice.name };
      choices.push(found);
    }
    if (found.id !== choice.id) ids.set(choice.id, found.id);
  }
  return { choices, ids, isMore: choices.length > twin.choices.length };
}

/** Settings of a new field. Dates that are linked to a length there already stay as they are, and this one is not linked. */
function make(joined, field, name, { ids, ctx }) {
  const { formula, start, end, ...rest } = field.settings;
  const settings = { ...rest };
  if (formula) settings.formula = swapIds(formula, ids);
  const base = { name, kind: field.kind, choices: field.choices };
  if (!start || !ids.has(start) || !ids.has(end)) return createField(joined, { ...base, settings }, ctx);
  try {
    return createField(joined, { ...base, settings: { ...settings, start: ids.get(start), end: ids.get(end) } }, ctx);
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    return createField(joined, { ...base, settings }, ctx);
  }
}

/** Finds or makes each field there, inside the open transaction. Returns how to write what a note holds. */
export function bringFields(joined, fields, ctx) {
  const ids = new Map();
  const keys = new Map();
  const choices = new Map();
  let made = 0;
  for (const field of fields) {
    const there = listFields(joined.db);
    const twin = twinOf(
      field,
      there,
      ids,
      fields.filter((other) => other !== field),
    );
    let found = twin;
    if (twin && field.kind === 'choice') {
      const more = joinChoices(field, twin);
      if (more.isMore) found = changeField(joined, twin.id, twin.rev, { choices: more.choices }, ctx);
      choices.set(field.key, more.ids);
    }
    if (!found) {
      // A new one never takes the name of another field that is copied, or the next copy would put this one's values there.
      const names = [...there, ...fields.filter((other) => other !== field)];
      found = make(joined, field, freeName(field.name, names), { ids, ctx });
      made += 1;
    }
    ids.set(field.id, found.id);
    keys.set(field.key, found.key);
  }
  return { ids, keys, choices, made };
}

/** The values of a note under the keys that its fields have there. */
export function withKeysThere(props, { ids, keys, choices }) {
  if (!isPlainObject(props)) return props;
  const out = {};
  for (const [key, value] of Object.entries(props)) {
    if (key === FORMULAS && isPlainObject(value)) {
      out[key] = Object.fromEntries(
        Object.entries(value).map(([name, one]) => [
          keys.get(name) ?? name,
          typeof one?.text === 'string' ? { ...one, text: swapIds(one.text, ids) } : one,
        ]),
      );
    } else out[keys.get(key) ?? key] = choices.get(key)?.get(value) ?? value;
  }
  return out;
}
