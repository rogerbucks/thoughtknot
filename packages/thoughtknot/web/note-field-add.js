// The panel that adds a field to a note: find one, make a new one, or take a ready-made set (#3346).

import { FIELD_KINDS, isCurrency, isKnownAs } from './field-values.js';
import { openNewFormula } from './note-formula-jobs.js';
import { blanksOf, fieldsOn, noteOf } from './note-fields-data.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { region } from './region.js';

const LEVELS = ['Low', 'Medium', 'High'];
const MAX_LISTED = 30;

/** Each set, with the fields it is made of. */
export const SETS = Object.freeze([
  {
    name: 'Dates',
    hint: 'the duration works itself out',
    fields: [
      { name: 'Start', kind: 'date' },
      { name: 'End', kind: 'date' },
      { name: 'Duration', kind: 'duration' },
    ],
  },
  { name: 'Money', hint: 'adds up in totals', fields: [{ name: 'Cost', kind: 'money' }] },
  {
    name: 'Task',
    hint: 'who, how far and done',
    fields: [
      { name: 'Owner', kind: 'text' },
      { name: 'Progress', kind: 'percent' },
      { name: 'Done', kind: 'yesno' },
    ],
  },
  {
    name: 'Risk',
    hint: 'how likely and how bad',
    fields: [
      { name: 'Likelihood', kind: 'choice', choices: LEVELS },
      { name: 'Impact', kind: 'choice', choices: LEVELS },
    ],
  },
]);

/** The currency of the latest money field, or else the one that the user has set or that their region uses. */
export function usualCurrency(fields, now = region()) {
  const used = fields.findLast((f) => f.kind === 'money' && isCurrency(f.settings.currency));
  return used?.settings.currency ?? (now.currency || 'USD');
}

const named = (ctx, name) => ctx.local.fields.find((f) => f.name.toLowerCase() === name.toLowerCase());
/** The field of a set that is there already: by its name, or by what it was made as. */
const namedAs = (ctx, { name, kind }) =>
  named(ctx, name) ?? ctx.local.fields.find((f) => f.kind === kind && isKnownAs(f, name));

export async function makeField(ctx, { name, kind, choices = [], settings = {} }) {
  const all = kind === 'money' ? { currency: usualCurrency(ctx.local.fields), ...settings } : settings;
  const body = { name, kind, choices, settings: all };
  const { field } = await ctx.api(`${ctx.coreBase()}/fields`, { method: 'POST', body });
  ctx.local.fields = [...ctx.local.fields, field];
  return field;
}

/**
 * Makes a field that the app itself looks for, such as Done. A field keeps the name it was made with as its key, so it is
 * made with the English word and then gets its name. The user can give it any other one, and the language can change.
 */
export async function makeKnownField(ctx, word, { name, ...more }) {
  const isTaken = ctx.local.fields.some((f) => isKnownAs(f, word) || f.name.toLowerCase() === word.toLowerCase());
  // Only the user can give a field another name, so an assistant's window makes it with the one that shows.
  const change = ctx.userApi();
  if (isTaken || name === word || !change) return makeField(ctx, { name, ...more });
  const made = await makeField(ctx, { name: word, ...more });
  const url = `${ctx.coreBase()}/fields/${encodeURIComponent(made.id)}`;
  const { field } = await change(url, { method: 'PATCH', body: { expected_rev: made.rev, patch: { name } } });
  ctx.local.fields = ctx.local.fields.map((f) => (f.id === made.id ? field : f));
  return field;
}

/** What the field of a set or of a matrix is made as. */
export const madeAs = (word) => word[0].toUpperCase() + word.slice(1);

/** Shows these fields on the note, ready to be filled in, starting with the first. */
async function show(ctx, nodeId, ids) {
  const blanks = blanksOf(ctx, nodeId);
  for (const id of ids) blanks.add(id);
  [ctx.local.wantField] = ids;
  ctx.local.allFields = true;
  await ctx.loadStage();
}

/** A duration that was there before the set may not be linked to these dates yet. */
async function linkDuration(ctx, [start, end, id]) {
  const field = ctx.local.fields.find((f) => f.id === id);
  if (field.settings.start === start && field.settings.end === end) return;
  if (!ctx.userApi()) throw new Error(`Only you can link "${field.name}" to its dates, in ThoughtKnot.`);
  const patch = { settings: { ...field.settings, start, end } };
  const url = `${ctx.coreBase()}/fields/${encodeURIComponent(id)}`;
  await ctx.userApi()(url, { method: 'PATCH', body: { expected_rev: field.rev, patch } });
}

/** A set uses the fields that are there already. A name that is used for something else is not taken over. */
export async function addSet(ctx, nodeId, set) {
  const { fields } = ctx.local;
  const isDates = set.name === 'Dates';
  // One of its dates can have been deleted since.
  const isDate = (id) => fields.some((f) => f.id === id && f.kind === 'date');
  const linked =
    isDates && fields.find((f) => f.kind === 'duration' && isDate(f.settings.start) && isDate(f.settings.end));
  if (linked) return show(ctx, nodeId, [linked.settings.start, linked.settings.end, linked.id]);
  const other = set.fields.map((f) => [namedAs(ctx, f), f]).find(([had, f]) => had && had.kind !== f.kind);
  if (other) {
    throw new Error(`"${other[0].name}" is ${FIELD_KINDS[other[0].kind].toLowerCase()} here. Rename it first.`);
  }
  const ids = [];
  for (const spec of set.fields) {
    const settings = spec.kind === 'duration' ? { start: ids[0], end: ids[1] } : undefined;
    ids.push((namedAs(ctx, spec) ?? (await makeField(ctx, { ...spec, settings }))).id);
  }
  if (isDates) await linkDuration(ctx, ids);
  return show(ctx, nodeId, ids);
}

export function renderAddField(ctx, screen, nodeId) {
  const { doc, local } = ctx;
  const body = screen.body['add-field'];
  const node = noteOf(ctx, nodeId);
  body.textContent = '';
  if (!node) return;
  const input = mk(doc, 'input', 'tk-nm-input');
  input.type = 'text';
  Object.assign(input.dataset, { k: 'field-find', first: '1' });
  input.maxLength = 80;
  input.autocomplete = 'off';
  input.placeholder = 'Find a field, or name a new one';
  input.setAttribute('aria-label', 'Find a field, or name a new one');
  const list = mk(doc, 'div', 'tk-nm-list');
  const has = new Set(fieldsOn(ctx, node).map((f) => f.id));
  const add = (fn) => () => screen.run(fn);
  const make = (name, kind) => async () => {
    const field = await makeField(ctx, { name, kind });
    await show(ctx, nodeId, [field.id]);
    if (kind === 'choice') ctx.openField(nodeId, field.id);
  };
  const draw = () => {
    const name = input.value.trim();
    const q = name.toLowerCase();
    list.textContent = '';
    const exact = name && named(ctx, name);
    if (exact && has.has(exact.id)) list.append(mk(doc, 'p', 'tk-nm-note', `${exact.name} is on this note already.`));
    if (name && !exact) {
      list.append(menuHeading(doc, `New field: ${name}. What kind?`));
      const kinds = mk(doc, 'div', 'tk-f-kinds');
      kinds.append(
        ...Object.entries(FIELD_KINDS).map(([kind, label]) =>
          menuRow(doc, { key: `new-${kind}`, label, run: add(make(name, kind)) }),
        ),
      );
      const button = ctx.ui.treeHost.querySelector?.('[data-k="add-field"]');
      const makeIt = async (spec) => {
        const field = await makeField(ctx, spec);
        await show(ctx, nodeId, [field.id]);
      };
      const run = () => openNewFormula(ctx, { name, nodes: [node], button, make: makeIt });
      // It is worked out on every note, so only the user makes one.
      if (ctx.userApi()) kinds.append(menuRow(doc, { key: 'new-formula', label: 'Formula', run }));
      list.append(kinds);
    }
    if (!name) {
      const sets = SETS.filter((set) => set.fields.some((f) => !has.has(namedAs(ctx, f)?.id)));
      if (sets.length > 0) list.append(menuHeading(doc, 'Ready-made sets'));
      for (const set of sets) {
        const label = set.fields.map((f) => namedAs(ctx, f)?.name ?? f.name).join(', ');
        const run = add(() => addSet(ctx, nodeId, set));
        list.append(menuRow(doc, { key: `set-${set.name}`, label, hint: set.hint, run }));
      }
    }
    const found = local.fields.filter((f) => !has.has(f.id) && f.name.toLowerCase().includes(q));
    if (found.length > 0) list.append(menuHeading(doc, 'Fields you already use'));
    for (const f of found.slice(0, MAX_LISTED)) {
      const run = add(() => show(ctx, nodeId, [f.id]));
      list.append(menuRow(doc, { key: `use-${f.id}`, label: f.name, hint: FIELD_KINDS[f.kind] ?? 'Text', run }));
    }
    if (found.length > MAX_LISTED) {
      const more = `${found.length - MAX_LISTED} more. Type a name to narrow it down.`;
      list.append(mk(doc, 'p', 'tk-nm-note', more));
    }
    list.append(mk(doc, 'p', 'tk-nm-note', 'A field is shared, so the same one lines up across your notes.'));
  };
  input.oninput = draw;
  // Enter takes the field that has this name. A new one needs a kind first.
  input.onkeydown = (ev) => {
    const name = input.value.trim();
    if (ev.key !== 'Enter' || !name) return;
    ev.preventDefault();
    const exact = named(ctx, name);
    if (exact) void add(() => show(ctx, nodeId, [exact.id]))();
    else list.querySelector('button')?.focus();
  };
  draw();
  body.append(input, list);
}
