// Setting the values of fields on notes, for one note or for many at once (#3346).
import {
  NOT_A,
  canHaveFields,
  formulaOf,
  linkDates,
  readValue,
  storedValue,
  takesFormula,
} from '../web/field-values.js';
import { cellOf, withCell } from '../web/field-cells.js';
import { isFormula } from '../web/formula-parse.js';
import { factToKeep, factsOfRecord, isFact } from '../web/record-facts.js';
import { answersOn, fieldsOfFormula, readFormula, withAnswers } from './core-repo-formulas.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { fieldCtx, listFields, rowFor } from './core-repo-fields.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const MAX_NOTES = 1000;

const parse = (raw) => {
  const value = typeof raw === 'string' || !raw ? JSON.parse(raw || '{}') : raw;
  return isPlainObject(value) ? value : {};
};

/** What to store for each field that was set. A value that doesn't fit is refused, and nothing is saved. */
function readSet(set, byId) {
  if (!isPlainObject(set) || Object.keys(set).length === 0) throw new Refusal('schema', 'Each change needs values.');
  return new Map(
    Object.entries(set).map(([id, raw]) => {
      const field = byId.get(id);
      if (!field) throw new Refusal('not_found', 'That field is no longer there.');
      if (raw !== null && !['string', 'number', 'boolean'].includes(typeof raw)) {
        throw new Refusal('schema', `"${field.name}" can hold text, a number, or yes or no.`);
      }
      if (formulaOf(field)) {
        throw new Refusal('schema', `"${field.name}" is worked out by a formula, so it can not be filled in.`);
      }
      const text = typeof raw === 'string' ? raw.trim() : '';
      if (takesFormula(field) && isFormula(text)) return [id, readFormula(text, [...byId.values()])];
      const read = readValue(field, raw);
      if (!read.fits) throw new Refusal('schema', `"${read.value}" ${NOT_A[field.kind] ?? NOT_A.text}.`);
      return [id, read.empty ? null : storedValue(field, read)];
    }),
  );
}

/** Moves the other dates that go with one that was set. A date that can't be read is left alone, with its partners. */
function moveLinked(props, values, byId) {
  for (const field of byId.values()) {
    if (field.kind !== 'duration') continue;
    const parts = { start: byId.get(field.settings.start), end: byId.get(field.settings.end), duration: field };
    const all = Object.entries(parts);
    if (!all.every(([k, f]) => f?.kind === (k === 'duration' ? 'duration' : 'date'))) continue;
    if (!all.some(([, f]) => values.has(f.id))) continue;
    // These work each other out already.
    const formula = all.find(([, f]) => isCellFormula(f, values.get(f.id)));
    if (formula) {
      const names = all.map(([, f]) => f.name).join(', ');
      throw new Refusal('schema', `${names} work each other out, so ${formula[1].name} can not hold a formula.`);
    }
    const was = Object.fromEntries(all.map(([k, f]) => [k, props[f.key] ?? null]));
    if (all.some(([k, f]) => !values.has(f.id) && !readValue(f, was[k]).fits)) continue;
    for (const [k, f] of all) was[k] = readValue(f, was[k]).fits ? readValue(f, was[k]).value : null;
    const set = Object.fromEntries(all.filter(([, f]) => values.has(f.id)).map(([k, f]) => [k, values.get(f.id)]));
    const next = linkDates(was, set);
    if (next.error) throw new Refusal('schema', next.error);
    for (const [k, f] of all) values.set(f.id, next[k]);
  }
}

const isCellFormula = (field, value) => takesFormula(field) && isFormula(value);

/** The properties with what was set. A formula has no answer yet. */
const put = (props, values, byId) =>
  [...values].reduce((next, [id, value]) => {
    const field = byId.get(id);
    return isCellFormula(field, value) ? withCell(next, field, null, value) : withCell(next, field, value);
  }, props);

/** A record that has a second copy of its properties. An older screen saves that copy, so it has to say the same. */
function withCopy(raw, change) {
  const content = parse(raw);
  if (!isPlainObject(content.properties)) return {};
  const rev = Number.isInteger(content.rev) ? { rev: content.rev + 1 } : {};
  return { content_json: { ...content, ...rev, properties: change(content.properties) } };
}

/** What was set of the facts of a record (#3930), and the rest. A fact is kept in the record, under its own name there. */
function partFacts(node, set) {
  if (!isPlainObject(set)) return { rest: set, facts: [] };
  const [facts, rest] = [[], []];
  for (const one of Object.entries(set)) (isFact(one[0]) ? facts : rest).push(one);
  const content = parse(node.content_json);
  const kept = facts.map(([id, raw]) => {
    const fact =
      raw === null || ['string', 'number', 'boolean'].includes(typeof raw) ? factToKeep(node, id, raw) : null;
    if (!fact) throw new Refusal('schema', `"${node.title || node.id}" has nothing like that to fill in.`);
    if (fact.isWrong) throw new Refusal('schema', `"${fact.value}" ${NOT_A[fact.field.kind] ?? NOT_A.text}.`);
    return [fact.key, fact.value];
  });
  const was = factsOfRecord(content);
  const isNew = ([key, value]) => JSON.stringify(was[key] ?? null) !== JSON.stringify(value);
  return {
    rest: Object.fromEntries(rest),
    isOnlyFacts: rest.length === 0 && kept.length > 0,
    facts: kept.filter(isNew),
  };
}

/** The properties of a captured source say what was found in it. Those that are set now say the same there. */
function withFound(props, facts) {
  const { reference } = props;
  if (!isPlainObject(reference) || !facts.some(([key]) => key in reference)) return props;
  const next = { ...reference };
  for (const [key, value] of facts) {
    if (value === null) delete next[key];
    else if (key in next) next[key] = value;
  }
  return { ...props, reference: next };
}

/** A record with these facts. One that was cleared is no longer in it, and what it was before is in no second place. */
function withFacts(raw, facts) {
  const content = { ...parse(raw) };
  for (const [key, value] of facts) {
    if (value !== null) content[key] = value;
    else delete content[key];
  }
  return isPlainObject(content.properties) ? { ...content, properties: withFound(content.properties, facts) } : content;
}

/** Sets values on up to 1,000 notes. All of it is saved, or none, as one step of Undo. */
export function setFieldValues(repo, { changes }, rawCtx) {
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > MAX_NOTES) {
    throw new Refusal('schema', `changes must be a list of 1 to ${MAX_NOTES} notes.`);
  }
  const ctx = fieldCtx(rawCtx);
  if (!changes.every((c) => isPlainObject(c) && typeof c.node_id === 'string' && Number.isInteger(c.expected_rev))) {
    throw new Refusal('schema', 'Each change needs a node_id, an expected_rev and values to set.');
  }
  if (new Set(changes.map((c) => c.node_id)).size !== changes.length) {
    throw new Refusal('schema', 'Each note can be in the list once.');
  }
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const fields = listFields(db);
    const byId = new Map(fields.map((f) => [f.id, f]));
    const written = new Set();
    const planned = changes.map(({ node_id: id, expected_rev: rev, set }) => {
      const node = joined.getNode(id);
      if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
      if (!canHaveFields(node))
        throw new Refusal('schema', `"${node.title || id}" is not a note that can have fields.`);
      const { rest, facts, isOnlyFacts } = partFacts(node, set);
      const values = isOnlyFacts ? new Map() : readSet(rest, byId);
      const props = parse(node.properties_json);
      try {
        moveLinked(props, values, byId);
      } catch (err) {
        // With several notes at once, it has to say which one.
        if (changes.length > 1 && err instanceof Refusal) err.message = `"${node.title || id}": ${err.message}`;
        throw err;
      }
      for (const [fieldId, value] of values) {
        const field = byId.get(fieldId);
        const { value: had, formula, waiting } = cellOf(props, field);
        // The same value typed in another way, such as 5 over "5", is not a change. Over a formula it is.
        const [was, now] = [readValue(field, had), readValue(field, value)];
        const isSame = isCellFormula(field, value)
          ? formula === value
          : !formula && !waiting && was.fits && was.value === now.value;
        if (isSame) values.delete(fieldId);
        else written.add(fieldId);
      }
      return { node, rev, values, facts, props: put(withFound(props, facts), values, byId) };
    });
    const changed = new Map(planned.filter((one) => one.values.size > 0).map((one) => [one.node.id, one]));
    const isNew = (id, field) => changed.get(id).values.has(field.id);
    const answers = answersOn(db, fields, changed, isNew);
    const nodes = planned.map(({ node, rev, values, facts, props }) => {
      // The row has a copy of its properties outside its content.
      const record =
        facts.length > 0 ? { content_json: withFacts(node.content_json, facts), properties_json: props } : null;
      if (values.size === 0) {
        return record ? joined.updateNode(node.id, rev, record, { ...ctx, isRevStated: true }) : node;
      }
      const worked = answers.get(node.id);
      const change = (own) => withAnswers(put(own, values, byId), worked);
      const patch = {
        ...record,
        properties_json: withAnswers(props, worked),
        ...withCopy(record?.content_json ?? node.content_json, change),
      };
      for (const [field, { formula }] of worked) {
        if (values.has(field.id)) for (const id of fieldsOfFormula(formula)) written.add(id);
      }
      return joined.updateNode(node.id, rev, patch, { ...ctx, isRevStated: true });
    });
    // From here on the field keeps its kind, whatever is stored under its key later.
    for (const id of written) rowFor(db, ctx, id, fields);
    return { nodes };
  }).result;
}
