// The panel that adds a field to a note: find one, make a new one, or take a ready-made set (#3346).

import { isCurrency, isKnownAs } from './field-values.js';
import { kindInside, kindName, kindNames } from './field-words.js';
import { openNewFormula } from './note-formula-jobs.js';
import { blanksOf, fieldsOn, noteOf } from './note-fields-data.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { ownFields } from './record-facts.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteFieldAdd', {
  onlyYouLink: 'Only you can link "{name}" to its dates, in ThoughtKnot.',
  isKindHere: '"{name}" is {kind} here. Rename it first.',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  durationWorksItself: 'the duration works itself out',
  start: 'Start',
  end: 'End',
  duration: 'Duration',
  addsUpTotals: 'adds up in totals',
  cost: 'Cost',
  whoHowFar: 'who, how far and done',
  owner: 'Owner',
  progress: 'Progress',
  done: 'Done',
  howLikelyHow: 'how likely and how bad',
  likelihood: 'Likelihood',
  impact: 'Impact',
  findFieldName: 'Find a field, or name a new one',
  noteAlready: '{name} is on this note already.',
  newFieldWhat: 'New field: {name}. What kind?',
  formula: 'Formula',
  readyMadeSets: 'Ready-made sets',
  fieldsYouAlready: 'Fields you already use',
  moreTypeName: '{count} more. Type a name to narrow it down.',
  fieldSharedSame: 'A field is shared, so the same one lines up across your notes.',
});

const MAX_LISTED = 30;

const levels = () => ['low', 'medium', 'high'].map((level) => say(level));
/** Each set, with the fields it is made of. A field is named by its key in the list above. */
const SETS = Object.freeze([
  {
    id: 'dates',
    hint: 'durationWorksItself',
    fields: [
      { word: 'start', kind: 'date' },
      { word: 'end', kind: 'date' },
      { word: 'duration', kind: 'duration' },
    ],
  },
  { id: 'money', hint: 'addsUpTotals', fields: [{ word: 'cost', kind: 'money' }] },
  {
    id: 'task',
    hint: 'whoHowFar',
    fields: [
      { word: 'owner', kind: 'text' },
      { word: 'progress', kind: 'percent' },
      { word: 'done', kind: 'yesno' },
    ],
  },
  {
    id: 'risk',
    hint: 'howLikelyHow',
    fields: [
      { word: 'likelihood', kind: 'choice', hasLevels: true },
      { word: 'impact', kind: 'choice', hasLevels: true },
    ],
  },
]);

/** The currency of the latest money field, or else the one that the user has set or that their region uses. */
export function usualCurrency(fields, now = region()) {
  const used = fields.findLast((f) => f.kind === 'money' && isCurrency(f.settings.currency));
  return used?.settings.currency ?? (now.currency || 'USD');
}

/** What a record says of itself is no field that a note can get. */
const named = (ctx, name) => ownFields(ctx.local.fields).find((f) => f.name.toLowerCase() === name.toLowerCase());
/** What a field of a set is called when it is made. The name of a field can hold no square brackets. */
const nameFor = (word) => say(word).replace(/[[\]]/g, '').trim();
/** The field of a set that is there already: by its name in the user's language or in English, or by what it was made as. */
const namedAs = (ctx, { word, kind }) =>
  named(ctx, nameFor(word)) ??
  named(ctx, word) ??
  ownFields(ctx.local.fields).find((f) => f.kind === kind && isKnownAs(f, word));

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
  if (!ctx.userApi()) throw new Error(say('onlyYouLink', { name: field.name }));
  const patch = { settings: { ...field.settings, start, end } };
  const url = `${ctx.coreBase()}/fields/${encodeURIComponent(id)}`;
  await ctx.userApi()(url, { method: 'PATCH', body: { expected_rev: field.rev, patch } });
}

/** A set uses the fields that are there already. A name that is used for something else is not taken over. */
export async function addSet(ctx, nodeId, set) {
  const { fields } = ctx.local;
  const isDates = set.id === 'dates';
  // One of its dates can have been deleted since.
  const isDate = (id) => fields.some((f) => f.id === id && f.kind === 'date');
  const linked =
    isDates && fields.find((f) => f.kind === 'duration' && isDate(f.settings.start) && isDate(f.settings.end));
  if (linked) return show(ctx, nodeId, [linked.settings.start, linked.settings.end, linked.id]);
  const other = set.fields.map((f) => [namedAs(ctx, f), f]).find(([had, f]) => had && had.kind !== f.kind);
  if (other) {
    throw new Error(say('isKindHere', { name: other[0].name, kind: kindInside(other[0].kind) }));
  }
  const ids = [];
  for (const spec of set.fields) {
    const settings = spec.kind === 'duration' ? { start: ids[0], end: ids[1] } : undefined;
    const { word, kind, hasLevels } = spec;
    const made = { name: nameFor(word), kind, choices: hasLevels ? levels() : [], settings };
    ids.push((namedAs(ctx, spec) ?? (await makeKnownField(ctx, madeAs(word), made))).id);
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
  input.placeholder = say('findFieldName');
  input.setAttribute('aria-label', say('findFieldName'));
  const list = mk(doc, 'div', 'tk-nm-list');
  const has = new Set(fieldsOn(ctx, node).map((f) => f.id));
  const add = (fn) => () => screen.run(fn);
  const make = (name, kind) => async () => {
    const field = await makeField(ctx, { name, kind });
    await show(ctx, nodeId, [field.id]);
    if (kind === 'choice') ctx.openField(nodeId, field.id);
  };
  const back = () => {
    draw();
    input.focus();
  };
  const draw = () => {
    const name = input.value.trim();
    const q = name.toLowerCase();
    list.textContent = '';
    const exact = name && named(ctx, name);
    if (exact && has.has(exact.id)) list.append(mk(doc, 'p', 'tk-nm-note', say('noteAlready', { name: exact.name })));
    if (name && !exact) {
      list.append(menuHeading(doc, say('newFieldWhat', { name })));
      const kinds = mk(doc, 'div', 'tk-f-kinds');
      kinds.append(
        ...kindNames().map(([kind, label]) => menuRow(doc, { key: `new-${kind}`, label, run: add(make(name, kind)) })),
      );
      const button = ctx.ui.treeHost.querySelector?.('[data-k="add-field"]');
      const makeIt = async (spec) => {
        const field = await makeField(ctx, spec);
        await show(ctx, nodeId, [field.id]);
      };
      const run = () => openNewFormula(ctx, { name, nodes: [node], button, make: makeIt });
      // It is worked out on every note, so only the user makes one.
      if (ctx.userApi()) kinds.append(menuRow(doc, { key: 'new-formula', label: say('formula'), run }));
      list.append(kinds);
    }
    if (!name) {
      const sets = SETS.filter((set) => set.fields.some((f) => !has.has(namedAs(ctx, f)?.id)));
      if (sets.length > 0) list.append(menuHeading(doc, say('readyMadeSets')));
      for (const set of sets) {
        const label = set.fields.map((f) => namedAs(ctx, f)?.name ?? nameFor(f.word)).join(', ');
        const run = add(() => addSet(ctx, nodeId, set));
        list.append(menuRow(doc, { key: `set-${set.id}`, label, hint: say(set.hint), run }));
      }
    }
    const found = ownFields(local.fields).filter((f) => !has.has(f.id) && f.name.toLowerCase().includes(q));
    if (found.length > 0) list.append(menuHeading(doc, say('fieldsYouAlready')));
    for (const f of found.slice(0, MAX_LISTED)) {
      const run = add(() => show(ctx, nodeId, [f.id]));
      list.append(menuRow(doc, { key: `use-${f.id}`, label: f.name, hint: kindName(f.kind), run }));
    }
    if (found.length > MAX_LISTED) {
      const more = say('moreTypeName', { count: found.length - MAX_LISTED });
      list.append(mk(doc, 'p', 'tk-nm-note', more));
    }
    ctx.addRowLinks?.(ctx, node, { name, list, back });
    list.append(mk(doc, 'p', 'tk-nm-note', say('fieldSharedSame')));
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
