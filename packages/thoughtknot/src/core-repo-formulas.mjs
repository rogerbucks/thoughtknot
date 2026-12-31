// Formulas on notes, as the server sees them (#3346). One is checked before it is stored: it has to be readable, name
// fields that are there, and not need its own answer. Its answer is worked out here too, and never taken from a screen.
import { answerFor, openBook } from '../web/field-answers.js';
import { FORMULAS, cellOf, withCell } from '../web/field-cells.js';
import { Mistake, formulaOf, readValue, storedValue } from '../web/field-values.js';
import { FormulaError, fieldsIn, parseFormula, storedFormula } from '../web/formula-parse.js';
import { HAS_FIELDS, save } from './core-repo-fields-kept.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { listFields } from './core-repo-fields.mjs';
import { inside } from './field-privacy.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

/** The text to store for a formula that was typed, with an id for each name. An assistant sends names, and a screen ids. */
export function readFormula(text, fields) {
  try {
    return storedFormula(text, fields);
  } catch (err) {
    if (err instanceof FormulaError) throw new Refusal('schema', err.message);
    throw err;
  }
}

/** The ids of the fields in a stored formula. */
export function fieldsOfFormula(stored) {
  const { own, inside } = fieldsIn(parseFormula(stored));
  return [...own, ...inside];
}

/** What a book needs to work out answers from the notes as they are in the vault. */
export function bookOf(db, fields) {
  const read = db.prepare(`SELECT n.* FROM nodes n JOIN placements p ON p.child_id = n.id
    WHERE p.parent_id = ? AND p.deleted_at IS NULL AND n.deleted_at IS NULL AND ${HAS_FIELDS} GROUP BY n.id`);
  // What was in a note is not in it while the note is in the Bin, so a sum of it can't be read then.
  const insideOf = (node) => (node.deleted_at ? null : read.all(node.id));
  return { fields, readProps: (node) => JSON.parse(node.properties_json), insideOf };
}

/**
 * Works out the formulas on these notes, given what they are about to hold, by the id of the note. Returns the answer to
 * keep beside each one, which is null for one that can't be worked out. `isNew` tells which were just given, and one of
 * those that goes round in a circle is refused.
 */
export function answersOn(db, fields, notes, isNew, book = bookOf(db, fields)) {
  const readProps = (node) => notes.get(node.id)?.props ?? book.readProps(node);
  openBook({ ...book, readProps });
  const out = new Map();
  for (const [id, { node, props }] of notes) {
    const answers = new Map();
    for (const field of fields) {
      const { formula } = cellOf(props, field);
      if (!formula) continue;
      const answer = answerFor(node, field, props);
      if (answer instanceof Mistake && answer.isLoop && isNew(id, field)) {
        throw new Refusal(
          'schema',
          `This formula would go round in a circle: ${field.name} would need its own answer.`,
        );
      }
      const isWorked = answer !== null && !(answer instanceof Mistake);
      answers.set(field, { formula, value: isWorked ? storedValue(field, readValue(field, answer)) : null });
    }
    out.set(id, answers);
  }
  return out;
}

/** The properties with these answers in them. */
export const withAnswers = (props, answers) =>
  [...answers].reduce((next, [field, { formula, value }]) => withCell(next, field, value, formula), props);

/** A field of a note after an undo, with the answers of its formulas worked out from what it says now. */
export function workedOut(db, node, field, raw) {
  if (!['properties_json', 'content_json'].includes(field) || !raw?.includes(FORMULAS)) return raw;
  const read = (text) => {
    const record = JSON.parse(text || '{}');
    return [record, field === 'content_json' ? record.properties : record];
  };
  const [record, props] = read(raw);
  if (!isPlainObject(props?.[FORMULAS])) return raw;
  const now = read(node[field])[1];
  let next = props;
  for (const [key, one] of Object.entries(props[FORMULAS])) {
    // A formula that can't be worked out here, as when a newer app wrote it, keeps the answer it had.
    const had = now?.[FORMULAS]?.[key];
    if (Object.hasOwn(one ?? {}, 'answer') || had?.text !== one?.text || !Object.hasOwn(had ?? {}, 'answer')) continue;
    next = { ...withCell(next, { key }, had.answer), [FORMULAS]: { ...next[FORMULAS], [key]: had } };
  }
  const answers = answersOn(db, listFields(db), new Map([[node.id, { node, props: next }]]), () => false);
  next = withAnswers(next, answers.get(node.id));
  return canonicalJson(field === 'content_json' ? { ...record, properties: next } : next);
}

/** The fields whose answers can come from this one, on the way through other formulas. */
function fieldsAfter(id, fields, notes) {
  const found = new Set([id]);
  const uses = (text) => [...found].some((one) => String(text).includes(`[${one}]`));
  for (let size = 0; size < found.size;) {
    size = found.size;
    for (const field of fields) {
      if (found.has(field.id)) continue;
      const own = () => notes.some(({ props }) => uses(props[FORMULAS][field.key]?.text ?? ''));
      if (uses(formulaOf(field) ?? '') || own()) found.add(field.id);
    }
  }
  return found;
}

/** What the notes with a formula that needs this field would hold with their answers worked out again. Without a field: all of them. */
export function newAnswers(db, id, { fields = listFields(db), isNew = () => false, withBin = false } = {}) {
  const notes = db
    .prepare(`SELECT n.* FROM nodes n WHERE ${HAS_FIELDS} AND json_type(n.properties_json, '$.${FORMULAS}') = 'object'`)
    .all()
    .map((node) => ({ node, props: JSON.parse(node.properties_json) }));
  const after = fieldsAfter(id, fields, notes);
  const isAfter = (text) => [...after].some((f) => String(text).includes(`[${f}]`));
  const needs = ({ props }) => id === null || Object.values(props[FORMULAS]).some((one) => isAfter(one?.text));
  const some = new Map(
    notes.filter((one) => needs(one) || (withBin && one.node.deleted_at)).map((one) => [one.node.id, one]),
  );
  const all = answersOn(db, fields, some, isNew);
  for (const [id, answers] of all) {
    if (!some.get(id).node.deleted_at) continue;
    // What is inside can't be read while a note is in the Bin. An answer that has nothing to do with the field stays.
    for (const [field, { formula, value }] of answers) {
      if (id !== null && value === null && !isAfter(formula)) answers.delete(field);
    }
  }
  return [...some.values()].flatMap(({ node, props }) => {
    const next = withAnswers(props, all.get(node.id));
    if (canonicalJson(next) === canonicalJson(props)) return [];
    const content = JSON.parse(node.content_json);
    if (!isPlainObject(content.properties)) return [{ node, props: next, content: null }];
    return [
      { node, props: next, content: { ...content, properties: withAnswers(content.properties, all.get(node.id)) } },
    ];
  });
}

/** A formula that waited in the Bin can name a field that was merged into another one since. */
function followMerges(db, field) {
  const merged = db
    .prepare(
      "SELECT id, settings_json FROM fields WHERE deleted_at IS NOT NULL AND instr(settings_json, 'merged_into') > 0",
    )
    .all()
    .map((row) => [row.id, JSON.parse(row.settings_json).merged_into]);
  // One can have been merged into one that was merged as well.
  const rename = (text) => {
    let out = text;
    for (let n = 0; n <= merged.length; n += 1) {
      for (const [from, into] of merged) out = out.replaceAll(`[${from}]`, `[${into}]`);
    }
    return out;
  };
  if (merged.length === 0) return;
  const formula = formulaOf(field);
  if (formula && rename(formula) !== formula) {
    const settings = canonicalJson({ ...field.settings, formula: rename(formula) });
    db.prepare('UPDATE fields SET settings_json = ? WHERE id = ?').run(settings, field.id);
  }
  const notes = db
    .prepare(
      `SELECT n.* FROM nodes n WHERE ${HAS_FIELDS} AND EXISTS
         (SELECT 1 FROM json_each(n.properties_json, '$.${FORMULAS}') j WHERE j.key = ?)`,
    )
    .all(field.key);
  for (const node of notes) {
    const follow = (props) => {
      const one = props[FORMULAS]?.[field.key];
      if (typeof one?.text !== 'string') return props;
      return { ...props, [FORMULAS]: { ...props[FORMULAS], [field.key]: { ...one, text: rename(one.text) } } };
    };
    const props = JSON.parse(node.properties_json);
    const next = follow(props);
    if (canonicalJson(next) === canonicalJson(props)) continue;
    const content = JSON.parse(node.content_json);
    const hasCopy = isPlainObject(content.properties);
    save(db, node, { props: next, content: hasCopy ? { ...content, properties: follow(content.properties) } : null });
  }
}

/**
 * Works out again what is kept beside the formulas that need this field, after it was deleted or put back. Without it,
 * the value of a deleted field could still be read in an answer. It is no change that anyone made, so it is not logged.
 */
export function refreshAnswers(db, id) {
  const field = listFields(db).find((f) => f.id === id);
  if (field) followMerges(db, field);
  // Undoing a merge gives notes in the Bin their own values back, and others can need those.
  const withBin = Boolean(field);
  for (const { node, props, content } of newAnswers(db, id, { withBin })) save(db, node, { props, content });
}

/**
 * An answer to an AI tool, with the formulas on each note worked out again. The answer that is kept beside a formula is
 * from when the note was last saved, and what it is worked out from can have changed since.
 */
export function freshAnswers(db, answer) {
  if (!db || !answer?.result || !JSON.stringify(answer.result).includes(FORMULAS)) return answer;
  const fields = listFields(db);
  const find = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL');
  const seen = new Map();
  const answersFor = (id) => {
    if (seen.has(id)) return seen.get(id);
    const node = find.get(id);
    const props = node && JSON.parse(node.properties_json);
    const found = node ? answersOn(db, fields, new Map([[id, { node, props }]]), () => false).get(id) : new Map();
    seen.set(id, found);
    return found;
  };
  const walk = (one) => {
    if (Array.isArray(one)) return one.map((each) => inside(each, walk));
    // The change log and frozen copies say what was there then.
    if (!isPlainObject(one) || Number.isInteger(one.rev_id) || Number.isInteger(one.as_at_rev_id)) return one;
    const out = Object.fromEntries(Object.entries(one).map(([key, each]) => [key, inside(each, walk)]));
    for (const key of ['properties_json', 'properties']) {
      if (typeof one.id !== 'string' || !(key in one)) continue;
      out[key] = inside(one[key], (props) => {
        if (!isPlainObject(props) || !isPlainObject(props[FORMULAS])) return props;
        const now = [...answersFor(one.id)].filter(([field, { formula }]) => cellOf(props, field).formula === formula);
        return withAnswers(props, now);
      });
    }
    return out;
  };
  return { ...answer, result: walk(answer.result) };
}
