// The fields under a note's title, such as Cost or Due, filled in where they are read (#3346). A value is saved when the
// user leaves it or presses Enter. One that can't be saved stays on screen, with the reason beside it.

import { canHaveFields, formulaOf, isNumberKind, readValue } from './field-values.js';
import { thisIsNotFit } from './field-words.js';
import { currencyOfItem, fieldForItem } from './money-groups.js';
import { renderAddField } from './note-field-add.js';
import { openFieldPanel } from './note-field-settings.js';
import { openFieldFormula, openFormula } from './note-formula-jobs.js';
import { formulaSign } from './note-formula-panel.js';
import {
  currencySign,
  draftKey,
  fieldsOn,
  hasFormula,
  inWords,
  isHalfDate,
  rawOf,
  saveField,
  boxValue,
  startTyping,
  stopAsking,
  textOf,
  waitingFormula,
  whenReleased,
} from './note-fields-data.js';
import { addRowLinks, renderRowLinks } from './note-row-links.js';
import { barButton, mk, panelButton } from './note-screen-menus.js';
import { readingLine } from './note-typed.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteFields', {
  notSet: 'Not set',
  noChoices: 'No choices yet. Add them under the name of the column or field.',
  notChoice: '"{value}" is not a choice',
  yes: 'Yes',
  no: 'No',
  notChangedBecause: '{name} was not changed, because the date was not complete.',
  renameChangeRemove: '{name}: rename, change or remove',
  changeFormula: '{name}: {value}. Change the formula',
  changeNoAnswer: '{name}: no answer. Change the formula',
  empty: 'Empty',
  noAnswer: 'No answer',
  somethingTypedOver: '{name}: something was typed over its formula. Choose which one to keep',
  typedOverFormula: 'Typed over a formula',
  days: { one: 'day', other: 'days' },
  fields: 'Fields',
  showFewer: 'Show fewer',
  more: '{count} more',
  showFewerFields: 'Show fewer fields',
  showMoreFields: { one: 'Show {count} more field', other: 'Show {count} more fields' },
  addFieldSuch: 'Add a field, such as a cost or a start date',
  field: 'Field',
});

/** With more than this, the rest fold away, so that the words of the note stay in sight. */
const SHOWN = 6;
const MAX_WIDE = 32;

function choiceBox(doc, options, value, misfit) {
  const box = mk(doc, 'select', 'tk-f-in');
  const option = (id, name) => {
    const one = mk(doc, 'option', '', name);
    one.value = id;
    one.selected = id === value;
    box.append(one);
    return one;
  };
  option('', say('notSet'));
  if (misfit) option(value, say('notChoice', { value }));
  for (const { id, name } of options) option(id, name);
  // It only tells where they come from, so it can't be picked.
  if (options.length === 0) option('none', say('noChoices')).disabled = true;
  box.value = value;
  return box;
}

const yesNo = () => [
  { id: 'yes', name: say('yes') },
  { id: 'no', name: say('no') },
];

function textBox(doc, field, value) {
  // A box of one line would drop the line breaks of a longer text.
  const isLong = /[\r\n]/.test(value);
  const box = mk(doc, isLong ? 'textarea' : 'input', 'tk-f-in');
  if (isLong) box.rows = 3;
  else box.type = 'text';
  box.autocomplete = 'off';
  box.setAttribute('enterkeyhint', 'done');
  const isNumber = isNumberKind(field.kind);
  if (isNumber) box.setAttribute('inputmode', field.kind === 'duration' ? 'numeric' : 'decimal');
  box.value = value;
  const fit = () => isLong || (box.size = Math.min(MAX_WIDE, Math.max(isNumber ? 5 : 10, box.value.length + 1)));
  fit();
  return { box, fit, isLong };
}

/** The control for one value. A date that can't be read as one is shown as text, so it can be put right. */
export function makeBox(doc, field, value, fits) {
  if (field.kind === 'choice') return { box: choiceBox(doc, field.choices, value, !fits), isPick: true };
  if (field.kind === 'yesno') return { box: choiceBox(doc, yesNo(), value, !fits), isPick: true };
  if (field.kind !== 'date' || !fits) return textBox(doc, field, value);
  const box = mk(doc, 'input', 'tk-f-in');
  box.type = 'date';
  box.max = '9999-12-31';
  box.value = value;
  return { box, isDate: true };
}

function bindBox(ctx, node, field, { box, fit, isLong, isPick, isDate, reading }) {
  // What the box makes of the value, so that only what is typed counts as a change.
  const saved = box.value;
  const from = textOf(ctx, node, field);
  const { fieldDrafts } = ctx.local;
  const key = draftKey(ctx, node, field);
  if (!fieldDrafts.has(key)) startTyping(ctx, key);
  let isTyped = false;
  const commit = ({ again = false } = {}) => {
    isTyped = false;
    if (box.value === saved && !fieldDrafts.has(key)) return;
    if (box.value === saved) {
      const hadWhy = fieldDrafts.get(key).why;
      fieldDrafts.delete(key);
      stopAsking(ctx, key);
      if (hadWhy) void whenReleased(ctx).then(ctx.renderStage);
      return;
    }
    if (!again && fieldDrafts.get(key)?.why && fieldDrafts.get(key).text === box.value) return;
    void saveField(ctx, node.id, field, box.value, fieldDrafts.get(key)?.from ?? from);
  };
  box.oninput = () => {
    // The note can be drawn again with a newer value, so what stood here when typing began is kept.
    const isHalf = isHalfDate(box);
    fieldDrafts.set(key, { text: box.value, from: fieldDrafts.get(key)?.from ?? from, ...(isHalf && { isHalf }) });
    box.removeAttribute('aria-invalid');
    fit?.();
    reading?.show();
  };
  // A date that is typed changes with every digit, so it waits. One that is picked is done.
  // The same goes for a choice: some browsers tell of a change at every arrow key.
  box.onchange = () => {
    if ((isPick || isDate) && !isTyped) commit();
  };
  box.onpointerdown = () => void (isTyped = false);
  box.onblur = (_ev, how) => {
    // A date that is only half typed says nothing, and must not clear the one that is stored.
    if (isDate && box.validity?.badInput) {
      fieldDrafts.delete(key);
      box.value = saved;
      return void ctx.setStatus(say('notChangedBecause', { name: field.name }));
    }
    commit(how);
  };
  box.onkeydown = (ev) => {
    if (ev.key === 'Escape') {
      // Only out of the field. On its own, Escape would close the whole note too.
      ev.preventDefault();
      ev.stopPropagation();
      // Leaving saves what was typed, so Escape never loses it.
      box.blur();
    } else if (ev.key === 'Enter' && !isLong && (!isPick || box.value !== saved)) {
      ev.preventDefault();
      box.onblur?.(ev, { again: true });
    } else if (ev.key !== 'Tab') isTyped = true;
  };
}

function frameOf(ctx, node, field) {
  const { doc, screen } = ctx;
  const wrap = mk(doc, 'div', 'tk-f');
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', field.name);
  const name = panelButton(screen, doc, `field-${field.id}`, 'field', {
    label: say('renameChangeRemove', { name: field.name }),
    text: field.name,
    cls: 'tk-f-name',
    run: (el) => openFieldPanel(ctx, screen, { nodeId: node.id, fieldId: field.id, button: el }),
  });
  name.dataset.each = 'field';
  return { wrap, name };
}

/** The answer of a formula. Pressing it opens the formula. */
function renderAnswer(ctx, node, field) {
  const { doc, screen } = ctx;
  const { wrap, name } = frameOf(ctx, node, field);
  const raw = rawOf(node, field);
  const { fits } = readValue(fieldForItem(field, node), raw);
  const text = fits ? inWords(field, raw, node) : '';
  const b = panelButton(screen, doc, `value-${field.id}`, 'formula', {
    label: text ? say('changeFormula', { name: field.name, value: text }) : say('changeNoAnswer', { name: field.name }),
    text: text || (fits ? say('empty') : say('noAnswer')),
    cls: 'tk-f-answer',
    run: (button) =>
      formulaOf(field)
        ? openFieldFormula(ctx, { nodes: [node], fieldId: field.id, button })
        : openFormula(ctx, { nodeId: node.id, fieldId: field.id, button }),
  });
  b.dataset.each = 'formula';
  b.prepend(formulaSign(doc));
  wrap.append(name, b);
  if (!fits) wrap.append(mk(doc, 'p', 'tk-f-why', String(raw)));
  return wrap;
}

/** Something was typed over the formula here, such as in an older version. The user says which one to keep. */
function renderAsk(ctx, node, field) {
  const { doc, screen } = ctx;
  const b = panelButton(screen, doc, `value-ask-${field.id}`, 'formula', {
    label: say('somethingTypedOver', { name: field.name }),
    text: say('typedOverFormula'),
    cls: 'tk-f-answer',
    run: (button) => openFormula(ctx, { nodeId: node.id, fieldId: field.id, button }),
  });
  b.dataset.each = 'formula';
  b.prepend(formulaSign(doc, { isWaiting: true }));
  return b;
}

function renderOne(ctx, node, field) {
  const { doc, local } = ctx;
  if (formulaOf(field) || (hasFormula(node, field) && !local.fieldDrafts.has(draftKey(ctx, node, field))))
    return renderAnswer(ctx, node, field);
  const raw = rawOf(node, field);
  const own = fieldForItem(field, node);
  const saved = boxValue(field, raw, node);
  const draft = local.fieldDrafts.get(draftKey(ctx, node, field));
  const fits = readValue(own, raw).fits;
  const { wrap, name } = frameOf(ctx, node, field);
  // A date box takes only whole dates, and shows anything else as empty. So that stays text.
  const isRaw = field.kind === 'date' && Boolean(draft?.text) && !/^\d{4,}-\d\d-\d\d$/.test(draft.text);
  const made = makeBox(doc, field, saved, fits && !isRaw);
  const { box } = made;
  if (!made.isPick) made.reading = readingLine(doc, own, box);
  box.dataset.k = `value-${field.id}`;
  box.setAttribute('aria-label', field.name);
  bindBox(ctx, node, field, made);
  if (draft) box.value = draft.text;
  made.fit?.();
  made.reading?.show();
  const unit = (text) => mk(doc, 'span', 'tk-f-unit', text);
  wrap.append(name);
  if (field.kind === 'money') wrap.append(unit(currencySign(currencyOfItem(field, node))));
  wrap.append(box);
  if (field.kind === 'percent') wrap.append(unit('%'));
  if (field.kind === 'duration') wrap.append(unit(say('days', { count: Number(box.value) })));
  if (waitingFormula(node, field)) wrap.append(renderAsk(ctx, node, field));
  if (made.reading) wrap.append(made.reading.line);
  const why = draft?.why ?? (fits || draft ? '' : thisIsNotFit(field.kind));
  if (why) {
    const note = mk(doc, 'p', 'tk-f-why', why);
    note.id = `tk-why-${field.id}`;
    if (draft) note.setAttribute('role', 'alert');
    box.setAttribute('aria-invalid', 'true');
    box.setAttribute('aria-describedby', note.id);
    wrap.append(note);
  }
  return wrap;
}

/** The row under the title: each field with its value, and the button that adds one. */
export function renderFieldRow(ctx, node) {
  if (!canHaveFields(node)) return null;
  const { doc, local, screen } = ctx;
  const row = mk(doc, 'div', 'tk-fields');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', say('fields'));
  // Pressing in the row is about the field, and not about the note around it.
  for (const type of ['onclick', 'ondblclick']) row[type] = (ev) => ev.stopPropagation();
  const here = fieldsOn(ctx, node);
  const isLong = here.length > SHOWN + 1;
  const shown = isLong && !local.allFields ? here.slice(0, SHOWN) : here;
  row.append(...shown.map((f) => renderOne(ctx, node, f)));
  if (isLong) {
    const text = local.allFields ? say('showFewer') : say('more', { count: here.length - SHOWN });
    const label = local.allFields ? say('showFewerFields') : say('showMoreFields', { count: here.length - SHOWN });
    const run = () => {
      local.allFields = !local.allFields;
      ctx.renderStage();
    };
    const more = barButton(doc, { key: 'more-fields', label, text, run });
    more.setAttribute('aria-expanded', String(Boolean(local.allFields)));
    row.append(more);
  }
  // The panel that adds a field is also a part of what the tables are made with, so it gets this from here.
  ctx.addRowLinks = addRowLinks;
  const links = renderRowLinks(ctx, node);
  if (links) row.append(links);
  screen.fill['add-field'] = () => renderAddField(ctx, screen, node.id);
  ctx.openField = (nodeId, fieldId) => {
    const button = ctx.ui.treeHost.querySelector?.(`[data-k="field-${fieldId}"]`);
    openFieldPanel(ctx, screen, { nodeId, fieldId, button });
  };
  row.append(
    panelButton(screen, doc, 'add-field', 'add-field', {
      label: say('addFieldSuch'),
      text: say('field'),
      iconName: 'add',
      cls: 'tk-f-add',
    }),
  );
  return row;
}

/** Remembers which control in the row is in use, because drawing the note replaces it. */
export function holdField(ctx) {
  const { doc, local } = ctx;
  const at = doc.activeElement;
  if (
    !at?.dataset?.k ||
    !at.closest?.(
      '.tk-fields, .tk-table, .tk-pivot, .tk-g-head, .tk-read-bar, .tk-tick, .tk-done-add, .tk-cards, .tk-expander',
    )
  )
    return;
  // Some browsers count being replaced as leaving, and that would save half a word.
  if (at.onblur) at.onblur = null;
  let caret = null;
  if (at.type === 'text' || at.tagName === 'TEXTAREA') caret = [at.selectionStart, at.selectionEnd];
  local.heldField = { note: local.activeContainerId, k: at.dataset.k, caret, el: at };
}

/** Puts the focus back there, or on a field that was just added. */
export function returnToField(ctx) {
  const { doc, local, ui, screen } = ctx;
  const { heldField: held, wantField, wantCell } = local;
  const want = wantField || wantCell;
  local.heldField = null;
  local.wantField = null;
  local.wantCell = null;
  screen.panels.syncButtons();
  const k = wantCell
    ? `box-${wantCell}`
    : wantField
      ? `value-${wantField}`
      : held?.note === local.activeContainerId
        ? held.k
        : null;
  if (!k || (!want && ![null, doc.body, held.el].includes(doc.activeElement))) return;
  const el = [...(ui.treeHost.querySelectorAll?.('[data-k]') || [])].find((one) => one.dataset.k === k);
  el?.focus?.({ preventScroll: !want });
  if (el && !want && held.caret) el.setSelectionRange?.(...held.caret);
}
