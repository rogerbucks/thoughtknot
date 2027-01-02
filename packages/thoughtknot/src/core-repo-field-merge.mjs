// Puts two fields together, such as `Cost` and `cost` (#3346). No value is dropped: where a note has both and they differ,
// the user says which one stays before anything is merged. The field that goes is in the Bin with all it held, and one
// step of Undo takes everything apart again.
import crypto from 'node:crypto';
import { FORMULAS, cellOf, lastAnswer, withCell } from '../web/field-cells.js';
import { FIELD_KINDS, formulaOf, isCurrencyFromItem, isEmptyValue, readValue } from '../web/field-values.js';
import { shownFormula } from '../web/formula-parse.js';
import { currencyOnNode, rawCurrencyOnNode } from '../web/money-groups.js';
import { applyOfficialDemotion } from './checked-records.mjs';
import { refuseCircles } from './core-repo-calculated.mjs';
import { HAS_FIELDS, cellUnder, keepMerge, save } from './core-repo-fields-kept.mjs';
import { fieldCtx, listFields, readChoices, rowFor } from './core-repo-fields.mjs';
import { newAnswers } from './core-repo-formulas.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { MERGED } from './core-repo-steps.mjs';
import { readRow, write } from './core-repo-undo-rows.mjs';
import { NODE_SUBSTANTIVE_FIELDS } from './core-security.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { USER_VIEWS_SQL } from './user-views.mjs';

/** The two fields, when they can be put together. */
function readPair(fields, fromId, intoId) {
  const [from, into] = [fromId, intoId].map((id) => fields.find((f) => f.id === id));
  if (!from || !into) throw new Refusal('not_found', 'That field is no longer there.');
  if (from === into) throw new Refusal('schema', 'Pick another field to merge with.');
  const worked = [from, into].find(formulaOf);
  if (worked) throw new Refusal('schema', `"${worked.name}" is worked out by a formula, so it can not be merged.`);
  if (from.kind !== into.kind) {
    const [a, b] = [from, into].map((f) => `"${f.name}" is ${FIELD_KINDS[f.kind].toLowerCase()}`);
    throw new Refusal('conflict', `${a} and ${b}. Give them the same kind first.`);
  }
  if (Boolean(from.settings.currencyFromItem) !== Boolean(into.settings.currencyFromItem)) {
    throw new Refusal('conflict', `"${from.name}" and "${into.name}" handle currencies differently.`);
  }
  if ((from.settings.currency ?? null) !== (into.settings.currency ?? null)) {
    throw new Refusal('conflict', `"${from.name}" and "${into.name}" are in different currencies.`);
  }
  const linked = fields.find((f) => [from, into].some((one) => [f.settings.start, f.settings.end].includes(one.id)));
  const duration = linked ?? [from, into].find((f) => f.settings.start);
  if (duration) throw new Refusal('conflict', `"${duration.name}" is linked to its dates. Unlink it first.`);
  return { from, into };
}

/** The choices of both, and which choice of the first is which of the second. The same name is the same choice. */
function joinChoices(from, into) {
  const byName = new Map(into.choices.map((c) => [c.name.toLowerCase(), c]));
  const ids = new Set(into.choices.map((c) => c.id.toLowerCase()));
  const same = new Map();
  const choices = [...into.choices];
  for (const one of from.choices) {
    let match = byName.get(one.name.toLowerCase());
    if (!match) {
      match = { id: ids.has(one.id.toLowerCase()) ? `${one.name.slice(0, 40)}-${crypto.randomUUID()}` : one.id };
      match.name = one.name;
      ids.add(match.id.toLowerCase());
      choices.push(match);
    }
    same.set(one.id, match.id);
  }
  return { choices: into.kind === 'choice' ? readChoices(choices) : into.choices, same };
}

/** What each note has for both, as it would be for the second field. Also on notes in the Bin, which can come back. */
function compare(db, { from, into }) {
  const { choices, same } = joinChoices(from, into);
  const as = { ...into, choices };
  const rename = (text) => text?.replaceAll(`[${from.id}]`, `[${into.id}]`) ?? null;
  const cell = (props, field) => {
    const { value: raw, formula, waiting } = cellOf(props, field);
    const { fits, value: id } = readValue(field, raw);
    const value = field === from && from.kind === 'choice' && fits ? (same.get(id) ?? raw) : raw;
    const isEmpty = isEmptyValue(value) && !formula && !waiting;
    // One that was typed over keeps waiting for the user in the field that stays.
    const answer = waiting ? lastAnswer(props, field) : value;
    return { value, formula: rename(formula ?? waiting), answer, isWaiting: Boolean(waiting), isEmpty };
  };
  const isSame = (a, b) => {
    const [x, y] = [readValue(as, a.value), readValue(as, b.value)];
    return a.formula === b.formula && a.isWaiting === b.isWaiting && x.fits === y.fits && x.value === y.value;
  };
  const nodes = db
    .prepare(
      `SELECT n.* FROM nodes n WHERE ${HAS_FIELDS} AND EXISTS
         (SELECT 1 FROM json_each(n.properties_json) j WHERE j.key = @key
          UNION ALL SELECT 1 FROM json_each(n.properties_json, '$.${FORMULAS}') j WHERE j.key = @key)
       ORDER BY n.deleted_at IS NOT NULL, n.title, n.id`,
    )
    .all({ key: from.key });
  const found = nodes.map((node) => {
    const props = JSON.parse(node.properties_json);
    const [mine, theirs] = [cell(props, from), cell(props, into)];
    const how = mine.isEmpty ? 'empty' : theirs.isEmpty ? 'move' : isSame(mine, theirs) ? 'same' : 'clash';
    return { node, mine, theirs, how };
  });
  return { found: found.filter((one) => one.how !== 'empty'), choices, same };
}

/** What merging would do. Nothing is changed. */
export function tryMerge(db, intoId, { from: fromId } = {}) {
  const fields = listFields(db);
  const pair = readPair(fields, fromId, intoId);
  const { found, choices } = compare(db, pair);
  const side = ({ value, formula }) => ({ value, formula: formula && shownFormula(formula, fields) });
  const clashes = found
    .filter((one) => one.how === 'clash')
    .map(({ node, mine, theirs }) => ({
      node_id: node.id,
      title: node.title,
      rev: node.rev,
      is_deleted: node.deleted_at !== null,
      ...(isCurrencyFromItem(pair.from)
        ? { currency: currencyOnNode(node) || (rawCurrencyOnNode(node) ? '' : pair.from.settings.currency || '') }
        : {}),
      from: side(mine),
      into: side(theirs),
    }));
  return { notes: found.length, clashes, choices };
}

/** The answers of the user, by note. Each has to be about the note as it is now. */
function readPicks(raw, found) {
  if (!Array.isArray(raw)) throw new Refusal('schema', 'picks must be a list.');
  const picks = new Map(raw.filter(isPlainObject).map((one) => [one.node_id, one]));
  for (const { node } of found.filter((one) => one.how === 'clash')) {
    const pick = picks.get(node.id);
    if (!['from', 'into'].includes(pick?.keep) || pick.rev !== node.rev) {
      throw new Refusal(
        'conflict',
        `Pick a value for "${node.title || 'Untitled'}" first. It has both, or was changed.`,
      );
    }
  }
  return picks;
}

/** Where the second copy of a note says that it was checked. */
const CHECK_KEYS = new Set(['trust_status', 'status', 'verified_at', 'verifiedAt']);

/** Writes a note. One in the Bin is written without an entry in the log, and `binned` holds how to take that back. */
function writeNote(db, ctx, node, patch, back = {}) {
  if (!node.deleted_at) {
    return write(db, ctx, 'nodes', node, patch, { trustStatus: patch.trust_status ?? node.trust_status });
  }
  const { trust_status, verified_at } = { ...node, ...patch };
  const content = patch.content_json ? JSON.parse(patch.content_json) : null;
  save(db, node, { props: JSON.parse(patch.properties_json), content, trust: { trust_status, verified_at } });
  const was = ctx.binned.get(node.id) ?? { key: ctx.into.key, texts: {} };
  const isUnchecked = node.trust_status === 'official' && trust_status !== 'official';
  if (isUnchecked) {
    const own = Object.entries(JSON.parse(node.content_json)).filter(([k]) => CHECK_KEYS.has(k));
    const { trust_status: status, verified_at: at } = node;
    was.check = { trust: { trust_status: status, verified_at: at }, content: Object.fromEntries(own) };
  }
  ctx.binned.set(node.id, { ...was, ...back });
}

/** The properties of a note with this change made to them, and to the second copy of them that some notes have. */
function patchOf(node, change) {
  const patch = { properties_json: canonicalJson(change(JSON.parse(node.properties_json))) };
  const content = JSON.parse(node.content_json);
  if (!isPlainObject(content.properties)) return patch;
  const rev = Number.isInteger(content.rev) ? { rev: content.rev + 1 } : {};
  return { ...patch, content_json: canonicalJson({ ...content, ...rev, properties: change(content.properties) }) };
}

/** The value on one note, under the key of the field that stays. */
function moveCell(db, ctx, { node, mine, how }) {
  const { into } = ctx;
  const patch = patchOf(node, (props) => withCell(props, into, mine.value, mine.formula, mine.answer));
  const had = cellUnder(JSON.parse(node.properties_json), into.key);
  const got = cellUnder(JSON.parse(patch.properties_json), into.key);
  // A value that only goes to another name says the same as what was checked. One that takes another's place does not.
  if (how === 'clash') applyOfficialDemotion(node, patch, NODE_SUBSTANTIVE_FIELDS);
  writeNote(db, ctx, node, patch, { had, got });
}

/** Formulas name a field by its id, so those that name the one that goes now name the other, and get their new answers. */
function renameInFormulas(db, ctx) {
  const { from, into } = ctx;
  const inText = (text) => text.replaceAll(`[${from.id}]`, `[${into.id}]`);
  const naming = (props) =>
    Object.keys(isPlainObject(props[FORMULAS]) ? props[FORMULAS] : {}).filter(
      (key) => key !== from.key && String(props[FORMULAS][key]?.text).includes(`[${from.id}]`),
    );
  const holds = `instr(n.properties_json, '[' || ? || ']') > 0`;
  for (const node of db.prepare(`SELECT n.* FROM nodes n WHERE ${HAS_FIELDS} AND ${holds}`).all(from.id)) {
    const { [FORMULAS]: own } = JSON.parse(node.properties_json);
    const renamed = naming({ [FORMULAS]: own }).map((key) => [key, { was: own[key].text, now: inText(own[key].text) }]);
    if (renamed.length === 0) continue;
    const patch = patchOf(node, (props) => {
      const next = structuredClone(props);
      for (const key of naming(next)) next[FORMULAS][key].text = inText(next[FORMULAS][key].text);
      return next;
    });
    writeNote(db, ctx, node, patch, { texts: Object.fromEntries(renamed) });
  }
  for (const field of listFields(db)) {
    if (!formulaOf(field)?.includes(`[${from.id}]`)) continue;
    const row = rowFor(db, ctx, field.id);
    const next = { ...field, settings: { ...field.settings, formula: inText(formulaOf(field)) } };
    refuseCircles(db, next, listFields(db));
    write(db, ctx, 'fields', row, { settings_json: canonicalJson(next.settings) });
  }
  // The field that goes is still there, and what it holds is about to go.
  const fields = listFields(db).filter((f) => f.id !== from.id);
  const isLive = db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL');
  for (const { node, props, content } of newAnswers(db, into.id, { fields, isNew: (id) => Boolean(isLive.get(id)) })) {
    const patch = { properties_json: canonicalJson(props) };
    if (content) patch.content_json = canonicalJson(content);
    // What was checked says something else now.
    applyOfficialDemotion(node, patch, NODE_SUBSTANTIVE_FIELDS);
    writeNote(db, ctx, node, patch);
  }
}

/** The columns, sort, filters, colours and totals of notes that show the field that goes. */
function renameInViews(db, ctx, same) {
  const { from, into } = ctx;
  // A rule holds the id of a choice, and the same choice has another one in the other field.
  const choice = (rule) => {
    if (from.kind !== 'choice' || rule?.field !== from.id) return rule;
    const next = { ...rule };
    for (const part of ['value', 'to']) if (same.has(next[part])) next[part] = same.get(next[part]);
    return next;
  };
  const views = db.prepare(
    `SELECT * FROM view_overrides WHERE owner_id IN ('app:options', ${USER_VIEWS_SQL}) AND deleted_at IS NULL AND instr(deltas_json, ?) > 0`,
  );
  for (const row of views.all(from.id)) {
    const view = JSON.parse(row.deltas_json);
    for (const part of ['widths', 'looks', 'totals']) {
      if (!isPlainObject(view[part]) || !Object.hasOwn(view[part], from.id)) continue;
      const { [from.id]: was, ...rest } = view[part];
      view[part] = { [into.id]: was, ...rest };
    }
    if (Array.isArray(view.colours)) view.colours = view.colours.map(choice);
    if (Array.isArray(view.filter?.rules)) view.filter.rules = view.filter.rules.map(choice);
    const next = JSON.parse(JSON.stringify(view).replaceAll(from.id, into.id));
    if (Array.isArray(next.columns)) next.columns = [...new Set(next.columns)];
    if (Array.isArray(next.sort)) {
      next.sort = next.sort.filter((one, i, all) => all.findIndex((o) => o?.field === one?.field) === i);
    }
    write(db, ctx, 'view_overrides', row, { deltas_json: canonicalJson(next) });
  }
}

/** Puts everything of one field in another, and the first one in the Bin. Only the user does this. */
export function mergeFields(studioDb, intoId, { from: fromId, picks = [] }, rawCtx) {
  const base = fieldCtx(rawCtx);
  assertActorAllowed(base.actorKind, { privileged: true });
  const ctx = { ...base, txId: `${MERGED}${crypto.randomUUID()}` };
  ctx.entry = ctx.txId;
  return studioDb.writeImmediate((db) => {
    const pair = readPair(listFields(db), fromId, intoId);
    const { from, into } = pair;
    Object.assign(ctx, pair, { binned: new Map() });
    const { found, choices, same } = compare(db, pair);
    const picked = readPicks(picks, found);
    for (const { id } of [from, into]) rowFor(db, ctx, id);
    if (choices.length !== into.choices.length) {
      write(db, ctx, 'fields', readRow(db, 'fields', into.id), { choices_json: canonicalJson(choices) });
    }
    const moves = found.filter(
      (one) => one.how === 'move' || (one.how === 'clash' && picked.get(one.node.id).keep === 'from'),
    );
    for (const one of moves) moveCell(db, ctx, one);
    renameInFormulas(db, ctx);
    renameInViews(db, ctx, same);
    const settings_json = canonicalJson({ ...from.settings, merged_into: into.id });
    const gone = { deleted_at: ctx.now, settings_json };
    write(db, ctx, 'fields', readRow(db, 'fields', from.id), gone, { op: 'delete' });
    keepMerge(db, from.id, ctx.binned);
    return { field: listFields(db).find((f) => f.id === into.id), notes: found.length };
  }).result;
}
