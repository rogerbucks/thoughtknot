// What a formula can be for (#3346): one field of one note, a field that is worked out on every note, a new one of those,
// or a total. Each says how the formula is tried, saved and taken away.

import { formulaOf, isNumberKind, takesFormula } from './field-values.js';
import { kindNames } from './field-words.js';
import { fieldsIn, parseFormula } from './formula-parse.js';
import {
  draftKey,
  fieldsFor,
  hasFormula,
  inWords,
  keepTyped,
  noteOf,
  rawOf,
  saveField,
  textOf,
  tryEverywhere,
  tryFormula,
  isShort,
  tryTotal,
  waitingFormula,
} from './note-fields-data.js';
import { formulaShown, formulaTyped } from './note-typed.js';
import { openFormulaPanel } from './note-formula-panel.js';
import { barButton } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteFormulaJobs', {
  putField: 'Put in a field',
  addUpWhat: 'Add up what is inside',
  workOutFormula: 'Work it out with a formula',
  onlyYouCan: 'Only you can change this formula, in ThoughtKnot.',
  everyNote: '{name}, on every note',
  total: 'Total of {name}',
  putSum: 'Put in a sum',
  notAllRows: 'Not all rows are loaded, so there is no total.',
});

const MOST_FIELDS = 12;
/** What the answers of a field can be. A choice is picked from a list, so it can't be worked out. */
export const answerKinds = () => kindNames().filter(([kind]) => kind !== 'choice');

const usable = (fields, not) => fields.filter((f) => f.id !== not?.id && f.kind !== 'text').slice(0, MOST_FIELDS);

const summable = (fields) => fields.filter((f) => isNumberKind(f.kind)).slice(0, MOST_FIELDS);

/** The fields of these notes to put in, and a sum of each field of what is inside them. */
function piecesFor(ctx, nodes, field) {
  const { nodes: all, placements } = ctx.local;
  const ids = new Set(nodes.map((n) => n.id));
  const under = new Set(placements.filter((p) => ids.has(p.parent_id)).map((p) => p.child_id));
  const inside = fieldsFor(
    ctx,
    all.filter((n) => under.has(n.id)),
  );
  return [
    [say('putField'), usable(fieldsFor(ctx, nodes), field).map((f) => `[${f.name}]`)],
    [say('addUpWhat'), summable(inside).map((f) => `SUM(inside [${f.name}])`)],
  ];
}

/** One field of one note. */
export function openFormula(ctx, { nodeId, fieldId, button }) {
  const { local } = ctx;
  const job = () => {
    const node = noteOf(ctx, nodeId);
    const field = local.fields.find((f) => f.id === fieldId);
    if (!node || !field || formulaOf(field) || !takesFormula(field)) return null;
    const key = draftKey(ctx, node, field);
    const waiting = waitingFormula(node, field);
    return {
      key,
      field,
      title: field.name,
      example: '[Cost] * 3',
      text: waiting ? formulaShown(waiting, local.fields) : hasFormula(node, field) ? textOf(ctx, node, field) : null,
      isWaiting: Boolean(waiting),
      // What was typed over the formula, in words. It can be nothing.
      typedOver: waiting ? inWords(field, rawOf(node, field)) : '',
      pieces: piecesFor(ctx, [node], field),
      try: (typed) => tryFormula(ctx, node, field, typed),
      save: async (typed) => {
        // What was refused in the cell before is over.
        local.fieldDrafts.delete(key);
        await saveField(ctx, node.id, field, typed);
        const refused = local.fieldDrafts.get(key);
        if (!refused?.why || refused.text !== typed) return null;
        local.fieldDrafts.delete(key);
        ctx.renderStage();
        return refused.why;
      },
      remove: () => {
        local.fieldDrafts.delete(key);
        return waiting ? keepTyped(ctx, node, field) : saveField(ctx, node.id, field, '');
      },
    };
  };
  openFormulaPanel(ctx, `${nodeId}|${fieldId}`, job, button);
}

/** Beside the box of a cell: goes on in the panel, with what was typed so far. */
export function formulaButton(ctx, { node, field, leave, anchor }) {
  const run = () => {
    const typed = leave();
    // `=` stands in front of it from here on, also when a plain amount was typed.
    // Over a formula that waits, the panel asks first.
    if (typed !== null && !waitingFormula(node, field))
      ctx.local.formulaDrafts.set(draftKey(ctx, node, field), `=${typed.trim().replace(/^=/, '')}`);
    openFormula(ctx, { nodeId: node.id, fieldId: field.id, button: anchor });
  };
  const b = barButton(ctx.doc, { key: 'cell-formula', label: say('workOutFormula'), text: '=', run });
  b.tabIndex = -1;
  b.dataset.panel = 'formula';
  // The box keeps the focus until the panel takes over, so that nothing is saved in between.
  b.onpointerdown = (ev) => ev.preventDefault();
  b.onmousedown = (ev) => ev.preventDefault();
  return b;
}

/** Runs a change as one step of Undo, and gives back what went wrong. */
async function asked(ctx, fn) {
  try {
    await ctx.asStep(async () => {
      await fn();
      await ctx.loadStage();
    });
    return null;
  } catch (err) {
    return err.message;
  }
}

/** A field that is worked out on every note. Only the user changes it, as with everything about a field. */
export function openFieldFormula(ctx, { nodes, fieldId, button }) {
  const { local } = ctx;
  if (!ctx.userApi()) return void ctx.setStatus(say('onlyYouCan'));
  const job = () => {
    const field = local.fields.find((f) => f.id === fieldId);
    if (!field) return null;
    const now = nodes.map((n) => noteOf(ctx, n.id)).filter(Boolean);
    const formula = formulaOf(field);
    return {
      key: `${ctx.coreBase()}/every/${field.id}`,
      field,
      title: say('everyNote', { name: field.name }),
      example: '[Cost] * [Quantity]',
      text: formula ? formulaShown(formula, local.fields) : null,
      pieces: piecesFor(ctx, now, field),
      try: (typed) => tryEverywhere(ctx, now, field, typed),
      save: (typed) =>
        asked(ctx, () => {
          const latest = local.fields.find((f) => f.id === fieldId);
          const settings = { ...latest.settings, formula: formulaTyped(typed, local.fields) };
          const url = `${ctx.coreBase()}/fields/${encodeURIComponent(fieldId)}`;
          return ctx.userApi()(url, { method: 'PATCH', body: { expected_rev: latest.rev, patch: { settings } } });
        }),
    };
  };
  openFormulaPanel(ctx, `every|${fieldId}`, job, button);
}

/** A new field with a formula. `make` makes it, and shows it where the user is. */
export function openNewFormula(ctx, { name, nodes, button, make }) {
  const { local } = ctx;
  let shape = null;
  /** Money stays money, and anything else is a number until the user says otherwise. */
  const guess = (formula) => {
    const { own, inside } = fieldsIn(parseFormula(formula));
    const money = local.fields.find((f) => f.kind === 'money' && (own.has(f.id) || inside.has(f.id)));
    return money
      ? { kind: 'money', settings: { currency: money.settings.currency } }
      : { kind: 'number', settings: {} };
  };
  const shapeOf = (formula) => {
    const guessed = guess(formula);
    return shape === null || shape === guessed.kind ? guessed : { kind: shape, settings: {} };
  };
  const job = () => ({
    key: `${ctx.coreBase()}/new/${name.toLowerCase()}`,
    isNew: true,
    field: { id: 'new', key: '\u0000new', name, kind: 'number', choices: [], settings: {} },
    title: name,
    example: '[Cost] * [Quantity]',
    text: null,
    shapes: answerKinds(),
    setShape: (kind) => (shape = kind),
    pieces: piecesFor(ctx, nodes, null),
    try(typed) {
      try {
        Object.assign(this.field, shapeOf(formulaTyped(typed, local.fields)));
      } catch {
        // It says below what can't be read.
      }
      return tryEverywhere(ctx, nodes, this.field, typed);
    },
    async save(typed) {
      const formula = formulaTyped(typed, local.fields);
      const { kind, settings } = shapeOf(formula);
      return asked(ctx, () => make({ name, kind, settings: { ...settings, formula } }));
    },
  });
  openFormulaPanel(ctx, `new|${name}`, job, button);
}

/** A total of the user's own under a column. */
export function openTotalFormula(ctx, { noteId, nodes, col, text, button, set }) {
  const job = () => ({
    key: `${ctx.coreBase()}/total/${noteId}/${col.id}`,
    field: col,
    title: say('total', { name: col.name }),
    example: 'SUM([Cost]) / COUNT([Cost])',
    text: text && formulaShown(text, ctx.local.fields),
    pieces: [[say('putSum'), summable(fieldsFor(ctx, nodes)).map((f) => `SUM([${f.name}])`)]],
    try: (typed) => {
      const out = tryTotal(ctx, nodes, col, typed);
      return isShort(ctx, noteId) && !out.why ? { why: say('notAllRows') } : out;
    },
    save: async (typed) => void (await set(formulaTyped(typed, ctx.local.fields))),
    remove: () => set('none'),
  });
  openFormulaPanel(ctx, `total|${noteId}|${col.id}`, job, button);
}
