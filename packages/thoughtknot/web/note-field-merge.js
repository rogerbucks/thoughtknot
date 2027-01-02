// Putting a field together with another one, such as Cost with cost (#3346). It says what will happen first. Where a note
// has both and they differ, the user picks, and nothing is merged until every one of those has an answer.

import { takeAll } from './note-views-held.js';
import { formulaOf, isCurrency, isCurrencyFromItem } from './field-values.js';
import { kindInside } from './field-words.js';
import { inWords, whenReleased } from './note-fields-data.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { ownFields } from './record-facts.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteFieldMerge', {
  mergedIntoBin: {
    one: 'Merged {name} into {name2} on {count} note. {name} is in the Bin.',
    other: 'Merged {name} into {name2} on {count} notes. {name} is in the Bin.',
  },
  notes: { one: '{count} note', other: '{count} notes' },
  empty: 'Empty',
  valueFrom: '{value}, from {formula}',
  inBin: '{name} (in the Bin)',
  allFrom: 'All from {name}',
  mergeWhere: 'Merge {name} into',
  thereNoOther: 'There is no other field of the kind "{kind}". Change the kind of one of them first.',
  mergeBoth: 'Merge {name} into {name2}',
  whatSaysGoes: {
    one: 'What {name} says on {count} note goes into {name2}. Then {name} goes to the Bin.',
    other: 'What {name} says on {count} notes goes into {name2}. Then {name} goes to the Bin.',
  },
  bothWhichOne: { one: '{count} note has both. Which one stays?', other: '{count} notes have both. Which one stays?' },
  stillPick: '{count} still to pick',
  merge: 'Merge',
  dont: "Don't merge",
  mergeIntoAnother: 'Merge into another field',
  mergeTwin: 'Merge into {name}',
  hasSameName: 'it has the same name',
});

const LONG_MS = 10_000;
const urlOf = (ctx, id) => `${ctx.coreBase()}/fields/${encodeURIComponent(id)}/merge`;

/** The field with the same name in other letters. Two of those are most often one field. */
export const twinOf = (fields, field) =>
  ownFields(fields).find((f) => f.id !== field.id && f.name.toLowerCase() === field.name.toLowerCase());

const canGoInto = (field) => (other) =>
  other.id !== field.id &&
  other.kind === field.kind &&
  !formulaOf(other) &&
  Boolean(other.settings.currencyFromItem) === Boolean(field.settings.currencyFromItem) &&
  (other.settings.currency ?? null) === (field.settings.currency ?? null);

async function look(ctx, view, field, into) {
  view.why = '';
  try {
    const query = new URLSearchParams({ from: field.id });
    const out = await ctx.userApi()(`${urlOf(ctx, into.id)}?${query}`);
    view.merge = { ...out, intoId: into.id, picks: new Map() };
  } catch (err) {
    view.merge = null;
    view.why = err.message;
  }
  view.draw();
}

async function merge(ctx, view, field, into) {
  const { doc, hostEl } = ctx;
  const { clashes, picks } = view.merge;
  view.why = '';
  await whenReleased(ctx);
  try {
    await ctx.asStep(async () => {
      const answers = clashes.map(({ node_id, rev }) => ({ node_id, rev, keep: picks.get(node_id) }));
      const body = { from: field.id, picks: answers };
      const out = await ctx.userApi()(urlOf(ctx, into.id), { method: 'POST', body });
      view.close();
      takeAll(ctx);
      await ctx.loadStage();
      const message = say('mergedIntoBin', { name: field.name, name2: into.name, count: out.notes });
      showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: LONG_MS });
    });
  } catch (err) {
    // A note was changed in the meantime, so what it says now is asked about.
    await look(ctx, view, field, into);
    view.why = err.message;
    view.draw();
  }
}

/** What one side of a clash says, such as `$9` or `$9, from =[Hours]*3`. */
function words(field, { value, formula }, currency = '') {
  const own =
    isCurrencyFromItem(field) && isCurrency(currency) ? { ...field, settings: { ...field.settings, currency } } : field;
  const text = inWords(own, value);
  if (!formula) return text || say('empty');
  return text ? say('valueFrom', { value: text, formula }) : formula;
}

function pickRow(ctx, view, field, into, clash) {
  const { doc } = ctx;
  const { picks, choices } = view.merge;
  const row = mk(doc, 'div', 'tk-f-clash');
  const name = clash.title || untitled();
  const title = clash.is_deleted ? say('inBin', { name }) : name;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', title);
  row.append(mk(doc, 'span', 'tk-f-clash-on', title));
  for (const [keep, from] of [
    ['from', field],
    ['into', into],
  ]) {
    const text = words({ ...into, choices }, clash[keep], clash.currency);
    const run = () => {
      picks.set(clash.node_id, keep);
      view.draw();
    };
    const checked = picks.get(clash.node_id) === keep;
    row.append(menuRow(doc, { key: `keep-${keep}-${clash.node_id}`, label: text, hint: from.name, checked, run }));
  }
  return row;
}

function pickAll(ctx, view, field, into) {
  const { doc } = ctx;
  const { clashes, picks } = view.merge;
  const row = mk(doc, 'div', 'tk-fx-do');
  for (const [keep, { name }] of [
    ['from', field],
    ['into', into],
  ]) {
    const run = () => {
      for (const one of clashes) picks.set(one.node_id, keep);
      view.draw();
    };
    row.append(
      barButton(doc, { key: `keep-all-${keep}`, label: say('allFrom', { name }), text: say('allFrom', { name }), run }),
    );
  }
  return row;
}

/** What merging would do, and the button that does it. */
export function renderMerge(ctx, view, field) {
  const { doc, local } = ctx;
  const box = mk(doc, 'div', 'tk-f-merge');
  if (!view.merge.intoId) {
    box.append(menuHeading(doc, say('mergeWhere', { name: field.name })));
    const list = ownFields(local.fields).filter(canGoInto(field));
    const go = (into) => () => void look(ctx, view, field, into);
    const row = (f) =>
      menuRow(doc, { key: `into-${f.id}`, label: f.name, hint: say('notes', { count: f.used }), run: go(f) });
    box.append(...list.map(row));
    const none = say('thereNoOther', { kind: kindInside(field.kind) });
    if (list.length === 0) box.append(mk(doc, 'p', 'tk-nm-note', none));
    return box;
  }
  const into = local.fields.find((f) => f.id === view.merge.intoId);
  if (!into) return box;
  const { clashes, picks, notes: count } = view.merge;
  const left = clashes.filter((one) => !picks.has(one.node_id)).length;
  box.append(menuHeading(doc, say('mergeBoth', { name: field.name, name2: into.name })));
  const what = say('whatSaysGoes', { name: field.name, count, name2: into.name });
  box.append(mk(doc, 'p', 'tk-nm-note', what));
  if (clashes.length > 0) {
    const ask = say('bothWhichOne', { count: clashes.length });
    box.append(mk(doc, 'p', 'tk-f-clash-ask', ask));
    if (clashes.length > 1) box.append(pickAll(ctx, view, field, into));
    box.append(...clashes.map((one) => pickRow(ctx, view, field, into, one)));
  }
  const row = mk(doc, 'div', 'tk-fx-do');
  const text = left > 0 ? say('stillPick', { count: left }) : say('merge');
  const run = () => void merge(ctx, view, field, into);
  const yes = barButton(doc, { key: 'merge-yes', label: text, text, cls: 'is-main', run });
  yes.disabled = left > 0;
  const stop = () => {
    view.merge = null;
    view.draw();
  };
  row.append(yes, barButton(doc, { key: 'merge-no', label: say('dont'), text: say('dont'), run: stop }));
  box.append(row);
  return box;
}

/** The way in: straight to the field with the same name, when there is one. */
export function mergeRows(ctx, view, field) {
  const { doc, local } = ctx;
  if (formulaOf(field)) return [];
  const twin = twinOf(local.fields, field);
  const other = () => {
    view.merge = {};
    view.draw();
  };
  const rows = [menuRow(doc, { key: 'field-merge', label: say('mergeIntoAnother'), hint: null, run: other })];
  if (twin) {
    const run = () => void look(ctx, view, field, twin);
    const label = say('mergeTwin', { name: twin.name });
    rows.unshift(menuRow(doc, { key: 'field-merge-twin', label, hint: say('hasSameName'), run }));
  }
  return rows;
}
