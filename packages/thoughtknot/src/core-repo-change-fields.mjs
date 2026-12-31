// What a change did to the fields of a note, and to the fields themselves (#3457): each value under the name that the user
// knows, a rule as it was typed, and what the rule comes to on each note, before and after.
import { answerFor, isOnNote, openBook } from '../web/field-answers.js';
import { FORMULAS } from '../web/field-cells.js';
import { Mistake, formulaOf } from '../web/field-values.js';
import { shownFormula } from '../web/formula-parse.js';
import { asWords, leaves, parse, twoVersions } from './core-repo-change-values.mjs';
import { rowAt } from './core-repo-change-looks.mjs';
import { HAS_FIELDS } from './core-repo-fields-kept.mjs';
import { listFields } from './core-repo-fields.mjs';
import { bookOf } from './core-repo-formulas.mjs';

const MOST_RESULTS = 12;
const MOST_NOTES = 500;
const KINDS = {
  text: 'Text',
  number: 'Number',
  money: 'Money',
  percent: 'Percent',
  date: 'Date',
  duration: 'Duration',
  choice: 'Choice',
  yesno: 'Yes or no',
};

/** What a screen needs to write a value of a field the way the user does. */
const howOf = ({ kind, choices_json: choices, settings_json: settings }) => ({
  kind,
  choices: parse(choices) ?? [],
  settings: { currency: parse(settings)?.currency },
});
const fieldAt = (db, key) =>
  db.prepare('SELECT * FROM fields WHERE storage_key = ? ORDER BY deleted_at IS NOT NULL').get(key) ?? null;

/** A stored formula with the names of its fields. Most have a row. One that has none yet is only in the full list. */
function ruleIn(db, stored) {
  if (typeof stored !== 'string') return '';
  const rows = db.prepare('SELECT id, name FROM fields').all();
  const isKnown = [...stored.matchAll(/\[([^\]]+)\]/g)].every(([, id]) => rows.some((row) => row.id === id));
  return shownFormula(stored, isKnown ? rows : [...rows, ...listFields(db)]);
}

const isEmpty = (raw) => raw === undefined || raw === null || raw === '';

/** A field as it was after a change, so an amount in dollars does not turn into euros when the field does. */
const howAt = (db, row, revId) => howOf((revId && rowAt(db, 'fields', row.id, revId)) || row);

function valuePart(db, key, was, now, revId) {
  const row = fieldAt(db, key);
  const name = row?.name ?? key.replaceAll('_', ' ');
  const part = { name, was: asWords(was), now: asWords(now), isLook: false };
  return row ? { ...part, field: howAt(db, row, revId), raw: { was: was ?? null, now: now ?? null } } : part;
}

/**
 * The fields that two versions of the properties of a note say differently. A rule comes before its result. Each part has
 * the key of its field, and `isRule`, so two fields that changed in the same way stay two parts.
 */
export function fieldParts(db, was, now, revId = null) {
  const [values, inRules] = [[], []];
  leaves(was, now, [], values);
  leaves(was?.[FORMULAS], now?.[FORMULAS], [], inRules);
  const rules = inRules.filter(({ path }) => path.length === 2 && path[1] === 'text');
  const parts = rules.map(({ path: [key], was: a, now: b }) => {
    const { name, ...result } = valuePart(db, key, was?.[key], now?.[key], revId);
    const isSame = !values.some(({ path }) => path[0] === key) && !isEmpty(now?.[key]);
    const rule = { name: `Rule for ${name}`, was: ruleIn(db, a), now: ruleIn(db, b), isLook: false };
    return { key, isRule: true, ...rule, ...(isSame ? { same: result } : {}) };
  });
  const whole = [...new Set(values.map(({ path }) => path[0]))];
  const out = whole.map((key) => ({ key, ...valuePart(db, key, was?.[key], now?.[key], revId) }));
  return [...parts, ...out].toSorted((a, b) => whole.indexOf(a.key) - whole.indexOf(b.key));
}

/** The answer of a field that is worked out everywhere, in two versions of a note. */
export function answerPart({ name, kind, choices, settings }, was, now) {
  const field = { kind, choices, settings: { currency: settings.currency } };
  return { name, was: asWords(was), now: asWords(now), isLook: false, field, raw: { was, now } };
}

/** What the field comes to on each note with this rule, or without one what the note holds. */
function answersWith(db, fields, id, formula, nodes) {
  const own = fields.map((one) => {
    const settings = { ...one.settings };
    if (one.id === id) delete settings.formula;
    return { ...one, settings: one.id === id && formula ? { ...settings, formula } : settings };
  });
  const field = own.find((one) => one.id === id);
  openBook(bookOf(db, own));
  return new Map(
    nodes
      .filter((node) => !formula || isOnNote(node, field))
      .map((node) => [node.id, answerFor(node, field, JSON.parse(node.properties_json))])
      .filter(([, value]) => !isEmpty(value))
      .map(([key, value]) => [key, value instanceof Mistake ? null : value]),
  );
}

/** What a changed rule does on the notes. Once it was changed again, only the rule itself can still be told. */
function resultsOf(db, id, was, now) {
  const fields = listFields(db);
  const field = fields.find((one) => one.id === id);
  if (!field || (formulaOf(field) ?? null) !== (now ?? null)) return null;
  const nodes = db
    .prepare(`SELECT n.* FROM nodes n WHERE n.deleted_at IS NULL AND ${HAS_FIELDS} ORDER BY n.title, n.id LIMIT ?`)
    .all(MOST_NOTES);
  const [before, after] = [was, now].map((rule) => answersWith(db, fields, id, rule, nodes));
  const on = nodes.filter((node) => before.has(node.id) || after.has(node.id));
  const value = (from, node) => from.get(node.id) ?? null;
  const changed = on.filter((node) => String(value(before, node)) !== String(value(after, node)));
  return {
    items: changed.slice(0, MOST_RESULTS).map((node) => ({
      title: node.title || 'Untitled',
      raw: { was: value(before, node), now: value(after, node) },
    })),
    more: Math.max(0, changed.length - MOST_RESULTS),
    same: on.length - changed.length,
  };
}

/** What one row of the log did to a field itself: its name, its kind, its choices or its rule. */
export function fieldRowParts(db, row) {
  const [was, now] = twoVersions(row) ?? [{}, {}];
  const about = db.prepare('SELECT * FROM fields WHERE id = ?').get(row.record_id);
  const parts = [];
  const add = (name, a, b, more = {}) => {
    if (a !== b) parts.push({ name, was: a, now: b, isLook: false, ...more });
  };
  add('Field', asWords(was?.name), asWords(now?.name));
  if (row.op === 'insert') return parts;
  add('Kind of value', KINDS[was.kind] ?? '', KINDS[now.kind] ?? '');
  add('Choices', ...[was, now].map((one) => asWords(parse(one.choices_json) ?? [])));
  const [a, b] = [was, now].map((one) => parse(one.settings_json) ?? {});
  if (a.formula !== b.formula) {
    const results = resultsOf(db, row.record_id, a.formula, b.formula);
    const more = results && about ? { field: howOf(about), results } : {};
    add(`Rule for ${about?.name ?? 'a field'}`, ruleIn(db, a.formula), ruleIn(db, b.formula), {
      ...more,
    });
  }
  add('Currency', a.currency ?? '', b.currency ?? '');
  return parts;
}
