// The values of fields on the notes of this screen: which fields a note has, how a value reads, and saving one (#3346).

import { NOT_A, canHaveFields, isCurrency, isEmptyValue, readValue } from './field-values.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

export const propsOf = (node) => {
  try {
    const props = typeof node?.properties_json === 'string' ? JSON.parse(node.properties_json) : node?.properties_json;
    return props && typeof props === 'object' ? props : {};
  } catch {
    return {};
  }
};
export const noteOf = (ctx, id) => ctx.local.nodes.find((n) => n.id === id);
export const rawOf = (node, field) => (Object.hasOwn(propsOf(node), field.key) ? propsOf(node)[field.key] : null);

/** The fields of a note that were added and hold nothing yet. They stay in sight until the app is closed. */
export function blanksOf(ctx, nodeId) {
  const key = `${ctx.coreBase()}/${nodeId}`;
  const { blankFields } = ctx.local;
  if (!blankFields.has(key)) blankFields.set(key, new Set());
  return blankFields.get(key);
}

/** The fields that any of these notes has, by name. A start and an end stand before their duration. */
export function fieldsFor(ctx, nodes) {
  const has = (node, f) => blanksOf(ctx, node.id).has(f.id) || !isEmptyValue(rawOf(node, f));
  const here = ctx.local.fields.filter((f) => nodes.some((node) => has(node, f)));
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

export function watchPresses({ doc, local }) {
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
  // Some menus of the browser itself take the end of a press, and then a key or that menu shows that it is over.
  for (const type of ['pointerup', 'pointercancel', 'contextmenu', 'keydown']) on(type, end);
}

/** What stands in the box for a stored value. */
export function shownValue(field, raw) {
  const { empty, fits, value } = readValue(field, raw);
  if (empty) return '';
  if (field.kind === 'yesno' && typeof value === 'boolean') return value ? 'yes' : 'no';
  return field.kind === 'money' && fits ? withCents(value, field.settings.currency) : String(value);
}

/** An amount with a part after the point shows all of its cents, so 420.5 dollars reads 420.50. */
function withCents(value, currency) {
  const [whole, part] = value.split('.');
  if (!part || !isCurrency(currency)) return value;
  const { maximumFractionDigits: digits } = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
  }).resolvedOptions();
  return `${whole}.${part.padEnd(digits, '0')}`;
}

export function currencySign(currency) {
  try {
    const about = { style: 'currency', currency, currencyDisplay: 'narrowSymbol' };
    return new Intl.NumberFormat(undefined, about).formatToParts(1).find((p) => p.type === 'currency').value;
  } catch {
    return currency || '';
  }
}

export const draftKey = (ctx, node, field) => `${ctx.coreBase()}/${node.id}/${field.id}`;
const sameValue = (field, a, b) => {
  const [x, y] = [readValue(field, a), readValue(field, b)];
  return x.fits === y.fits && x.value === y.value;
};

const shortDay = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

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
      words.push(`${other.name} was cleared.`);
    } else words.push(`${other.name} is now ${inWords(other, now)}.`);
  }
  return words;
}

/** Sets one value. If only something else in the note changed since, it goes on top of that. */
async function setValue(ctx, id, field, value) {
  const was = rawOf(noteOf(ctx, id), field);
  const send = () =>
    ctx.api(`${ctx.coreBase()}/fields/values`, {
      method: 'POST',
      body: { changes: [{ node_id: id, expected_rev: noteOf(ctx, id).rev, set: { [field.id]: value } }] },
    });
  const { rev } = noteOf(ctx, id);
  try {
    return await send();
  } catch (err) {
    await ctx.loadStage();
    const now = noteOf(ctx, id);
    if (!now || now.rev === rev || !sameValue(field, rawOf(now, field), was)) throw err;
    return send();
  }
}

/** Saves what was typed, unless it says the same as what is stored. */
export async function saveField(ctx, id, field, typed) {
  const { local } = ctx;
  await whenReleased(ctx);
  const node = noteOf(ctx, id);
  if (!node) return void ctx.setStatus('That note is no longer here.');
  const key = draftKey(ctx, node, field);
  const read = readValue(field, typed);
  if (!read.fits) {
    local.fieldDrafts.set(key, { text: typed, why: `"${read.value}" ${NOT_A[field.kind] ?? NOT_A.text}.` });
    return void ctx.renderStage();
  }
  try {
    await ctx.asStep(async () => {
      // An earlier change can have finished while this one waited for it.
      const before = propsOf(noteOf(ctx, id));
      if (!sameValue(field, before[field.key] ?? null, typed)) {
        await setValue(ctx, id, field, read.empty ? null : typed);
        if (read.empty) blanksOf(ctx, id).add(field.id);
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
    // A date that can't be, such as an end before the start, goes back to the one that was there.
    if (field.kind === 'date') local.fieldDrafts.delete(key);
    else local.fieldDrafts.set(key, { text: typed, why: err.message });
    if (field.kind === 'date') ctx.setStatus(`${field.name} was not changed. ${err.message}`);
    ctx.renderStage();
  }
}

/** Takes fields off this one note. Undo puts their values back. */
export async function takeOff(ctx, node, field) {
  const { doc, hostEl, local } = ctx;
  local.fieldDrafts.delete(draftKey(ctx, node, field));
  const before = propsOf(noteOf(ctx, node.id));
  const isBlank = isEmptyValue(before[field.key]);
  if (!isBlank) await setValue(ctx, node.id, field, null);
  blanksOf(ctx, node.id).delete(field.id);
  await ctx.loadStage();
  if (isBlank) return;
  const words = movedWords(ctx, node.id, field, before);
  if (words.length > 0) ctx.renderStage();
  const message = [`Took ${field.name} off ${node.title || 'this note'}.`, ...words].join(' ');
  showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: 10_000 });
}

/** A value in words, such as $420.50 or 3 days. One that doesn't fit its kind is shown as it is. */
export function inWords(field, raw) {
  const { fits, value } = readValue(field, raw);
  const text = shownValue(field, raw);
  if (!text || !fits) return text;
  if (field.kind === 'money') return `${currencySign(field.settings.currency)}${text}`.replace(/^(.*?)-/, '-$1');
  if (field.kind === 'percent') return `${text}%`;
  if (field.kind === 'duration') return `${text} ${text === '1' ? 'day' : 'days'}`;
  if (field.kind === 'date') return shortDay(value);
  if (field.kind === 'yesno') return value ? 'Yes' : 'No';
  if (field.kind === 'choice') return field.choices.find((c) => c.id === value).name;
  return text;
}

/** What an item shows of its properties, by the names of the fields. Without the ones in the row under the title. */
export function nameFields(ctx, node, values, { hasFieldRow = false } = {}) {
  if (!canHaveFields(node)) return values;
  const props = propsOf(node);
  const byKey = new Map(ctx.local.fields.map((f) => [f.key, f]));
  const entries = Object.entries(values).flatMap(([key, value]) => {
    const field = Object.hasOwn(props, key) ? byKey.get(key) : null;
    if (!field) return [[key, value]];
    return hasFieldRow ? [] : [[field.name, inWords(field, value)]];
  });
  return Object.fromEntries(entries);
}
