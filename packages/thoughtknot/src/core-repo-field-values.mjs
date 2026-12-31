// Setting the values of fields on notes, for one note or for many at once (#3346).
import {
  NOT_A,
  canHaveFields,
  formulaOf,
  isEmptyValue,
  linkDates,
  readValue,
  storedValue,
  takesFormula,
} from '../web/field-values.js';
import { isFormula } from '../web/formula-parse.js';
import { fieldsOfFormula, readFormula, refuseLoops } from './core-repo-formulas.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { fieldCtx, listFields, rowFor } from './core-repo-fields.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const MAX_NOTES = 1000;

const parse = (raw) => {
  const value = JSON.parse(raw || '{}');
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
    const formula = all.find(([, f]) => isFormula(values.get(f.id)));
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

function put(props, values, byId) {
  const next = { ...props };
  for (const [id, value] of values) {
    const { key } = byId.get(id);
    if (isEmptyValue(value)) delete next[key];
    else next[key] = value;
  }
  return next;
}

/** A record that has a second copy of its properties. An older screen saves that copy, so it has to say the same. */
function withCopy(raw, values, byId) {
  const content = parse(raw);
  if (!isPlainObject(content.properties)) return {};
  const rev = Number.isInteger(content.rev) ? { rev: content.rev + 1 } : {};
  return { content_json: { ...content, ...rev, properties: put(content.properties, values, byId) } };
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
    const formulas = [];
    const nodes = changes.map(({ node_id: id, expected_rev: rev, set }) => {
      const node = joined.getNode(id);
      if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
      if (!canHaveFields(node))
        throw new Refusal('schema', `"${node.title || id}" is not a note that can have fields.`);
      const values = readSet(set, byId);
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
        // The same value typed in another way, such as 5 over "5", is not a change.
        const [was, now] = [readValue(field, props[field.key]), readValue(field, value)];
        const isSame = isFormula(value) ? props[field.key] === value : was.fits && was.value === now.value;
        if (isSame) values.delete(fieldId);
        else written.add(fieldId);
      }
      if (values.size === 0) return node;
      const patch = { properties_json: put(props, values, byId), ...withCopy(node.content_json, values, byId) };
      const saved = joined.updateNode(id, rev, patch, ctx);
      for (const [fieldId, value] of values) {
        if (takesFormula(byId.get(fieldId)) && isFormula(value))
          formulas.push({ node: saved, field: byId.get(fieldId) });
      }
      return saved;
    });
    if (formulas.length > 0) refuseLoops(db, fields, formulas);
    for (const { node, field } of formulas) {
      for (const id of fieldsOfFormula(parse(node.properties_json)[field.key])) written.add(id);
    }
    // From here on the field keeps its kind, whatever is stored under its key later.
    for (const id of written) rowFor(db, ctx, id, fields);
    return { nodes };
  }).result;
}
