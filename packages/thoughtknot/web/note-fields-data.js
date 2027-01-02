// The values of fields on the notes of this screen: which fields a note has, how a value reads, and saving one (#3346).

import { cellOf, withCell } from './field-cells.js';
import { answerFor, isOnNote, openBook, totalOver } from './field-answers.js';
import {
  Mistake,
  canHaveFields,
  currencyDigits,
  formulaOf,
  isCurrency,
  isEmptyValue,
  isNumberKind,
  readValue,
  takesFormula,
} from './field-values.js';
import { notFit } from './field-words.js';
import { checkTotal, fieldsIn, isFormula, parseFormula } from './formula-parse.js';
import { currencyOfItem, fieldForItem } from './money-groups.js';
import { formulaShown, formulaTyped, numberShown, readLocal, signsOf } from './note-typed.js';
import { undoThis } from './note-screen-undo.js';
import { SCORE, factsIn } from './record-facts.js';
import { scoreOf } from './record-scores.js';
import { placesShown } from './note-views.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteFieldsData', {
  goesRoundCircle: 'This goes round in a circle, because it needs its own answer.',
  putField: 'Put a field in it, such as [Cost].',
  notYet: 'It is not saved yet.',
  cleared: '{name} was cleared.',
  now: '{name} is now {value}.',
  changedWhileYou: 'This was changed to "{value}" while you were typing.',
  clearedWhileYou: 'This was cleared while you were typing.',
  nothing: 'nothing',
  alsoChangedSomewhere: '{name} was also changed somewhere else.',
  use: 'Use "{short}"',
  keep: 'Keep "{short}"',
  notChanged: '{name} was not changed. {message}',
  tookOff: 'Took {name} off {title}.',
  tookOffThis: 'Took {name} off this note.',
  days: { one: '{shown} day', other: '{shown} days' },
  yes: 'Yes',
  no: 'No',
});

/** What a note holds for its fields. A record has what it says of itself among them, such as how bad a risk is (#3930). */
export const propsOf = (node) => {
  const facts = factsIn(node);
  if (!facts) return storedProps(node);
  const score = scoreOf(node);
  return { ...storedProps(node), ...facts, ...(score === null ? {} : { [SCORE]: score }) };
};
const storedProps = (node) => {
  try {
    const props = typeof node?.properties_json === 'string' ? JSON.parse(node.properties_json) : node?.properties_json;
    return props && typeof props === 'object' ? props : {};
  } catch {
    return {};
  }
};
export const noteOf = (ctx, id) => ctx.local.nodes.find((n) => n.id === id);
/** What is stored for a field: its formula, with the ids of the fields in it, or else its value. */
const storedOf = (node, field) => storedIn(propsOf(node), field);
const storedIn = (props, field) => {
  const { formula, value } = cellOf(props, field);
  return formula ?? value;
};
/** What a field of a note says: its value, or the answer of the formula in it. */
export const rawOf = (node, field) => answerFor(node, field, propsOf(node));

/** Whether some items of a note may not be here, because the vault has more notes than one screen loads. */
export function isShort({ local }, id) {
  const { isCut, nodes } = local;
  if (isCut?.placements || !isCut?.nodes) return Boolean(isCut?.placements);
  const here = new Set(nodes.map((n) => n.id));
  return placesShown(local, id).some((p) => !here.has(p.child_id));
}

/** Works formulas out from the notes as they are now. An item that a filter hides still counts in the note it is in. */
export function openNotes({ local }, tried = null) {
  let inside = null;
  const byId = new Map((local.nodes ?? []).map((n) => [n.id, n]));
  const insideOf = ({ id }) => {
    // The oldest notes of a very large vault are not on this screen, and then a sum would be short.
    if (local.isCut?.placements) return null;
    inside ??= Map.groupBy(local.placements, (p) => p.parent_id);
    const ids = [...new Set((inside.get(id) ?? []).map((p) => p.child_id))];
    if (local.isCut?.nodes && ids.some((one) => !byId.has(one))) return null;
    return ids.map((one) => byId.get(one)).filter(Boolean);
  };
  const readProps = (node) => (node.id === tried?.id ? tried.props : propsOf(node));
  const fields = local.fields ?? [];
  const all = tried?.field ? [...fields.filter((f) => f.id !== tried.field.id), tried.field] : fields;
  openBook({ fields: all, readProps, insideOf });
}

/** Whether this one note has a formula of its own in a field. */
export const hasFormula = (node, field) => !formulaOf(field) && cellOf(propsOf(node), field).formula !== null;
/** A formula that something was typed over, for example in an older version of the app. */
export const waitingFormula = (node, field) => (formulaOf(field) ? null : cellOf(propsOf(node), field).waiting);

/** The fields of a note that were added and hold nothing yet. They stay in sight until the app is closed. */
export function blanksOf(ctx, nodeId) {
  const key = `${ctx.coreBase()}/${nodeId}`;
  const { blankFields } = ctx.local;
  if (!blankFields.has(key)) blankFields.set(key, new Set());
  return blankFields.get(key);
}

/** The fields that any of these notes has, by name. A start and an end stand before their duration. */
export function fieldsFor(ctx, nodes) {
  const has = (node, f) =>
    blanksOf(ctx, node.id).has(f.id) ||
    (formulaOf(f) ? isOnNote(node, f) : Boolean(waitingFormula(node, f)) || !isEmptyValue(storedOf(node, f)));
  // A day that stands for the date of each kind is that date again, so it is only there where it was chosen.
  const here = ctx.local.fields.filter((f) => !f.isBoth && nodes.some((node) => has(node, f)));
  const linked = new Map();
  for (const f of here.filter((one) => one.kind === 'duration')) {
    for (const [i, id] of [f.settings.start, f.settings.end].entries()) if (id) linked.set(id, [f, i]);
  }
  const place = (f) => {
    const [head, i] = f.kind === 'duration' ? [f, 2] : (linked.get(f.id) ?? [f, 0]);
    return [head.name.toLowerCase(), i];
  };
  return here
    .map((f) => [f, ...place(f)])
    .sort((a, b) => a[1].localeCompare(b[1]) || a[2] - b[2])
    .map(([f]) => f);
}

export const fieldsOn = (ctx, node) => fieldsFor(ctx, [node]);

/**
 * Resolves once no mouse button or finger is down and the focus is where it is going. Saving draws the note again, and a press that has begun on something
 * would come to nothing if that were replaced before it ends.
 */
export function whenReleased({ local }) {
  return local.press ?? new Promise((resolve) => setTimeout(resolve, 0));
}

export function watchPresses(ctx) {
  const { doc, local } = ctx;
  let lift = null;
  const on = (type, fn) => doc.addEventListener?.(type, fn, true);
  on('pointerdown', () => {
    lift?.();
    local.press = new Promise((resolve) => (lift = resolve));
  });
  const end = () => {
    const done = lift;
    lift = null;
    // The click comes just after the button is let go.
    setTimeout(() => {
      if (!lift) local.press = null;
      done?.();
    }, 0);
  };
  ctx.endPress = () => lift && end();
  // Some menus of the browser itself take the end of a press, and then a key or that menu shows that it is over.
  for (const type of ['pointerup', 'pointercancel', 'contextmenu', 'keydown']) on(type, end);
}

/** A stored value in its plain form. */
export function shownValue(field, raw, node = null) {
  const own = fieldForItem(field, node);
  const { empty, fits, value } = readValue(own, raw);
  if (empty) return '';
  if (own.kind === 'yesno' && typeof value === 'boolean') return value ? 'yes' : 'no';
  return own.kind === 'money' && fits ? withCents(value, currencyOfItem(field, node)) : String(value);
}

/** What stands in the box for a stored value, with the decimal sign that the user types. */
export const boxValue = (field, raw, node = null) => {
  const own = fieldForItem(field, node);
  const text = shownValue(field, raw, node);
  return isNumberKind(own.kind) && readValue(own, raw).fits ? numberShown(text, signsOf(own)) : text;
};

/** What stands in the box when a field of a note is changed: its value, or its formula with the names of the fields. */
export const textOf = (ctx, node, field) =>
  hasFormula(node, field)
    ? formulaShown(storedOf(node, field), ctx.local.fields)
    : boxValue(field, storedOf(node, field), node);

/** Reads what was typed for a field. `value` is what to send, and `why` says what is wrong with it. */
export function readTyped(ctx, field, typed, node = null) {
  const text = typed.trim();
  if (takesFormula(field) && isFormula(text)) {
    try {
      return { value: formulaTyped(text, ctx.local.fields) };
    } catch (err) {
      return { why: err.message };
    }
  }
  const own = fieldForItem(field, node);
  const read = readLocal(own, typed);
  const { empty, fits } = readValue(own, read.text);
  if (!fits || read.isWrong) return { why: `${notFit(own.kind, text)}${read.why ?? ''}` };
  return { value: empty ? null : read.text };
}

/** What a formula would give here, without saving it. `isUnread` says that it can't be read, so it can't be saved. */
export function tryFormula(ctx, node, field, typed) {
  const { value, why } = readTyped(ctx, field, typed, node);
  if (why) return { why, isUnread: true };
  const props = withCell(propsOf(node), field, null, value);
  openNotes(ctx, { id: node.id, props });
  const answer = answerFor(node, field, props);
  openNotes(ctx);
  return answer instanceof Mistake ? { why: answer.why } : { answer };
}

/** Reads a formula for every note, and tries it on these until one has an answer. `node` is the one that has it. */
export function tryEverywhere(ctx, nodes, field, typed) {
  let formula;
  try {
    formula = formulaTyped(typed, ctx.local.fields);
    const { own, inside } = fieldsIn(parseFormula(formula));
    if (own.size + inside.size === 0) return { why: say('putField'), isUnread: true };
    if (own.has(field.id)) return { why: say('goesRoundCircle'), isUnread: true };
  } catch (err) {
    return { why: err.message, isUnread: true };
  }
  const tried = { ...field, settings: { ...field.settings, formula } };
  openNotes(ctx, { field: tried });
  let out = { answer: null };
  for (const node of nodes) {
    const answer = answerFor(node, tried, null);
    if (answer === null) continue;
    out = answer instanceof Mistake ? { why: answer.why, isUnread: answer.isLoop, node } : { answer, node };
    if (!out.why) break;
  }
  openNotes(ctx);
  return out;
}

/** Reads a total of the user's own, and works it out over these rows. */
export function tryTotal(ctx, nodes, field, typed) {
  try {
    const formula = formulaTyped(typed, ctx.local.fields);
    checkTotal(parseFormula(formula));
    const answer = totalOver(ctx.local.fields, nodes, field, formula);
    return answer instanceof Mistake ? { why: answer.why } : { answer };
  } catch (err) {
    return { why: err.message, isUnread: true };
  }
}

/** An amount with a part after the point shows all of its cents, so 420.5 dollars reads 420.50. */
function withCents(value, currency) {
  const [whole, part] = value.split('.');
  if (!part || !isCurrency(currency)) return value;
  return `${whole}.${part.padEnd(currencyDigits(currency), '0')}`;
}

export const currencySign = (currency) => region().currencySign(currency);

export const draftKey = (ctx, node, field) => `${ctx.coreBase()}/${node.id}/${field.id}`;
const sameValue = (field, a, b) => {
  if (isFormula(a) || isFormula(b)) return a === b;
  const [x, y] = [readValue(field, a), readValue(field, b)];
  return x.fits === y.fits && x.value === y.value;
};

/** What happened to the other dates that go with the one that was set, in words. One that was cleared stays in sight. */
function movedWords(ctx, id, field, before) {
  const { fields } = ctx.local;
  const duration = fields.find(
    (f) => f.kind === 'duration' && [f.id, f.settings.start, f.settings.end].includes(field.id),
  );
  if (!duration) return [];
  const others = [duration.settings.start, duration.settings.end, duration.id]
    .filter((other) => other !== field.id)
    .map((other) => fields.find((f) => f.id === other))
    .filter(Boolean);
  const words = [];
  for (const other of others) {
    const [was, now] = [before[other.key] ?? null, rawOf(noteOf(ctx, id), other)];
    if (sameValue(other, was, now)) continue;
    if (isEmptyValue(now)) {
      blanksOf(ctx, id).add(other.id);
      words.push(say('cleared', { name: other.name }));
    } else words.push(say('now', { name: other.name, value: inWords(other, now, noteOf(ctx, id)) }));
  }
  return words;
}

/** The value was changed somewhere else while the user was typing, so the user says which one to keep. */
class Clash extends Error {
  constructor(field, now) {
    const value = typedWords(field, now);
    super(value ? say('changedWhileYou', { value }) : say('clearedWhileYou'));
    this.now = now;
  }
}

/**
 * Remembers what this window wrote itself, linked dates included, so that it is never taken for someone else's change.
 * `before` is the note that it was written on.
 */
function noteOwn(ctx, id, before, { nodes }) {
  const after = nodes.find((n) => n.id === id);
  for (const field of ctx.local.fields) {
    const now = textOf(ctx, after, field);
    if (now !== textOf(ctx, before, field)) ctx.local.ownWrites.set(draftKey(ctx, before, field), now);
  }
}

/** Sets one value. If only something else in the note changed since, it goes on top of that. */
async function setValue(ctx, id, field, value) {
  const first = noteOf(ctx, id);
  const was = storedOf(first, field);
  const send = async () => {
    const before = noteOf(ctx, id);
    const out = await ctx.api(`${ctx.coreBase()}/fields/values`, {
      method: 'POST',
      body: { changes: [{ node_id: id, expected_rev: before.rev, set: { [field.id]: value } }] },
    });
    noteOwn(ctx, id, before, out);
    return out;
  };
  const { rev } = noteOf(ctx, id);
  try {
    return await send();
  } catch (err) {
    await ctx.loadStage();
    const now = noteOf(ctx, id);
    if (!now || now.rev === rev) throw err;
    // It was stored, and only the answer got lost.
    if (sameValue(field, storedOf(now, field), value)) return void noteOwn(ctx, id, first, { nodes: [now] });
    if (!sameValue(field, storedOf(now, field), was)) throw new Clash(field, textOf(ctx, now, field));
    return send();
  }
}

/** Typing starts from what stands there now, so only what this window writes after this is its own. */
export const startTyping = ({ local }, key) => void local.ownWrites.delete(key);

/** Takes the question about this value away, once it is answered in another way. */
export function stopAsking({ local }, key) {
  if (local.asking?.key !== key) return;
  local.asking.dismiss();
  local.asking = null;
}

/** Asks which of the two to keep. Until then, what was typed stays where it is, and nothing is saved. */
function askWhich(ctx, id, field, typed, { now }) {
  const key = draftKey(ctx, { id }, field);
  const settle = (run) => () => {
    if (ctx.local.fieldDrafts.get(key)?.text !== typed) return;
    ctx.local.fieldDrafts.delete(key);
    run();
  };
  const short = (raw) => {
    const text = typedWords(field, raw);
    return text.length > 24 ? `${text.slice(0, 23)}…` : text || say('nothing');
  };
  const toast = showUndoToast({
    doc: ctx.doc,
    hostEl: ctx.hostEl,
    message: say('alsoChangedSomewhere', { name: field.name }),
    more: [
      { label: say('use', { short: short(typed) }), run: settle(() => void saveField(ctx, id, field, typed)) },
      { label: say('keep', { short: short(now) }), run: settle(() => void ctx.renderStage()) },
    ],
    durationMs: 0,
  });
  if (toast) ctx.local.asking = { key, dismiss: toast.dismiss };
}

/** Saves what was typed, unless it says the same as what is stored. `from` is what stood there when typing began. */
export async function saveField(ctx, id, field, typed, from = null) {
  const { local } = ctx;
  const base = ctx.coreBase();
  const key = draftKey(ctx, { id }, field);
  // The user went to the other vault meanwhile. It is saved when this one is opened again.
  const isLeft = () => base !== ctx.coreBase();
  const later = () => void local.fieldDrafts.set(key, { text: typed, from, why: say('notYet'), isWaiting: true });
  await whenReleased(ctx);
  if (isLeft()) return later();
  const node = noteOf(ctx, id);
  // Its box is gone as well, so the words get a line of their own.
  if (!node) return void ctx.valueIsLost?.(key, id, { text: typed, from });
  stopAsking(ctx, key);
  const { value, why } = readTyped(ctx, field, typed, node);
  if (why) {
    local.fieldDrafts.set(key, { text: typed, why, from });
    ctx.renderStage();
    // The focus is in the next cell by now, so the words in this one are not read out.
    return void ctx.setStatus?.(say('notChanged', { name: field.name, message: why }));
  }
  try {
    await ctx.asStep(async () => {
      // An earlier change can have finished while this one waited for it.
      const before = propsOf(noteOf(ctx, id));
      if (!sameValue(field, storedIn(before, field), value)) {
        const note = noteOf(ctx, id);
        const now = textOf(ctx, note, field);
        if (from !== null && from !== now && local.ownWrites.get(key) !== now) throw new Clash(field, now);
        await setValue(ctx, id, field, value);
        if (value === null) blanksOf(ctx, id).add(field.id);
        else blanksOf(ctx, id).delete(field.id);
      }
      if (local.fieldDrafts.get(key)?.text === typed) local.fieldDrafts.delete(key);
      await ctx.loadStage();
      const words = movedWords(ctx, id, field, before);
      if (words.length === 0) return;
      ctx.renderStage();
      showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message: words.join(' '), onUndo: undoThis(ctx) });
    });
  } catch (err) {
    if (isLeft()) return later();
    local.fieldDrafts.set(key, { text: typed, from, why: err.message, isClash: err instanceof Clash });
    ctx.renderStage();
    if (err instanceof Clash) askWhich(ctx, id, field, typed, err);
    else ctx.setStatus?.(say('notChanged', { name: field.name, message: err.message }));
  }
}

/** Answers what is to win where something was typed over a formula: what was typed. */
export const keepTyped = (ctx, node, field) =>
  ctx.asStep(async () => {
    try {
      await setValue(ctx, node.id, field, cellOf(propsOf(noteOf(ctx, node.id)), field).value);
    } catch (err) {
      ctx.setStatus(say('notChanged', { name: field.name, message: err.message }));
    }
    await ctx.loadStage();
  });

/** Takes fields off this one note. Undo puts their values back. */
export async function takeOff(ctx, node, field) {
  const { doc, hostEl, local } = ctx;
  local.fieldDrafts.delete(draftKey(ctx, node, field));
  const before = propsOf(noteOf(ctx, node.id));
  const isBlank = isEmptyValue(storedIn(before, field));
  if (!isBlank) await setValue(ctx, node.id, field, null);
  blanksOf(ctx, node.id).delete(field.id);
  await ctx.loadStage();
  if (isBlank) return;
  const words = movedWords(ctx, node.id, field, before);
  if (words.length > 0) ctx.renderStage();
  const { name } = field;
  const took = node.title ? say('tookOff', { name, title: node.title }) : say('tookOffThis', { name });
  const message = [took, ...words].join(' ');
  showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: 10_000 });
}

/** A value in words, such as $420.50 or 3 days. One that doesn't fit its kind is shown as it is. */
export function inWords(field, raw, node = null) {
  const own = fieldForItem(field, node);
  const { fits, value } = readValue(own, raw);
  const text = shownValue(field, raw, node);
  if (!text || !fits) return text;
  if (own.kind === 'number') return region().number(text);
  if (own.kind === 'money') return region().money(text, currencyOfItem(field, node));
  if (own.kind === 'percent') return region().percentOf100(text);
  if (own.kind === 'duration') return say('days', { count: Number(text), shown: region().number(text) });
  if (own.kind === 'date') return region().day(value);
  if (own.kind === 'yesno') return value ? say('yes') : say('no');
  if (own.kind === 'choice') return own.choices.find((c) => c.id === value).name;
  return text;
}

/**
 * A date that is only partly typed. The browser says it is empty, or gives a year such as 0002, so it must not be saved
 * later as if the user meant it.
 */
export const isHalfDate = (box) => box.type === 'date' && Boolean(box.validity?.badInput || box.value.startsWith('0'));

/** What was typed, or picked: a list holds the id of a choice, and its name is what the user picked. */
export const typedWords = (field, text) => (['choice', 'yesno'].includes(field.kind) ? inWords(field, text) : text);

/** What an item shows of its properties, by the names of the fields. Without the ones in the row under the title. */
export function nameFields(ctx, node, values, { hasFieldRow = false } = {}) {
  if (!canHaveFields(node)) return values;
  const props = propsOf(node);
  const byKey = new Map(ctx.local.fields.map((f) => [f.key, f]));
  const entries = Object.entries(values).flatMap(([key, value]) => {
    const field = Object.hasOwn(props, key) ? byKey.get(key) : null;
    if (!field) return [[key, value]];
    return hasFieldRow
      ? []
      : [[field.name, inWords(field, hasFormula(node, field) ? rawOf(node, field) : value, node)]];
  });
  // What is worked out isn't among the values of the note.
  const worked = hasFieldRow ? [] : ctx.local.fields.filter((f) => formulaOf(f) && !isEmptyValue(rawOf(node, f)));
  return Object.fromEntries([...entries, ...worked.map((f) => [f.name, inWords(f, rawOf(node, f), node)])]);
}
