// The panel for a formula of one field on one note (#3346): the words of it, the fields to put in it, and its answer while
// it is typed. A phone has no square brackets at hand, so pressing a field puts it in.

import { takesFormula } from './field-values.js';
import { draftKey, fieldsOn, hasFormula, inWords, noteOf, saveField, textOf, tryFormula } from './note-fields-data.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';

const MOST_FIELDS = 12;

/** Says that a value is worked out. */
export function formulaSign(doc) {
  const sign = mk(doc, 'span', 'tk-fx', '=');
  sign.title = 'Worked out by a formula';
  sign.setAttribute('role', 'img');
  sign.setAttribute('aria-label', 'Worked out');
  return sign;
}

/** Beside the box of a cell: goes on in the panel, with what was typed so far. */
export function formulaButton(ctx, { node, field, leave, anchor }) {
  const run = () => {
    const typed = leave();
    // `=` stands in front of it from here on, also when a plain amount was typed.
    if (typed !== null) ctx.local.formulaDrafts.set(draftKey(ctx, node, field), `=${typed.trim().replace(/^=/, '')}`);
    openFormula(ctx, { nodeId: node.id, fieldId: field.id, button: anchor });
  };
  const b = barButton(ctx.doc, { key: 'cell-formula', label: 'Work it out with a formula', text: '=', run });
  b.tabIndex = -1;
  b.dataset.panel = 'formula';
  // The box keeps the focus until the panel takes over, so that nothing is saved in between.
  b.onpointerdown = (ev) => ev.preventDefault();
  b.onmousedown = (ev) => ev.preventDefault();
  return b;
}

/** Puts words where the caret is, and leaves it after them. */
function putIn(box, words) {
  const from = box.selectionStart ?? box.value.length;
  const to = box.selectionEnd ?? from;
  box.value = `${box.value.slice(0, from)}${words}${box.value.slice(to)}`;
  box.focus();
  box.setSelectionRange?.(from + words.length, from + words.length);
  box.oninput();
}

function fieldRows(ctx, node, field, box) {
  const { doc, local } = ctx;
  const own = new Set(fieldsOn(ctx, node).map((f) => f.id));
  const isUsable = (f) => f.id !== field.id && f.kind !== 'text';
  const here = local.fields.filter((f) => isUsable(f) && own.has(f.id)).slice(0, MOST_FIELDS);
  const childIds = new Set(local.placements.filter((p) => p.parent_id === node.id).map((p) => p.child_id));
  const inside = new Set(
    local.nodes.filter((n) => childIds.has(n.id)).flatMap((n) => fieldsOn(ctx, n).map((f) => f.id)),
  );
  const under = local.fields.filter((f) => f.kind !== 'text' && inside.has(f.id)).slice(0, MOST_FIELDS);
  const list = (title, fields, words) => {
    if (fields.length === 0) return [];
    const row = mk(doc, 'div', 'tk-fx-fields');
    for (const f of fields) {
      const text = words(f);
      row.append(menuRow(doc, { key: `put-${text}`, label: text, run: () => putIn(box, text) }));
    }
    return [menuHeading(doc, title), row];
  };
  return [
    ...list('Put in a field', here, (f) => `[${f.name}]`),
    ...list('Add up what is inside', under, (f) => `SUM(inside [${f.name}])`),
  ];
}

function drawFormula(ctx, view) {
  const { doc, local, screen } = ctx;
  const body = screen.body.formula;
  const node = noteOf(ctx, view.nodeId);
  const field = local.fields.find((f) => f.id === view.fieldId);
  body.textContent = '';
  if (!node || !field || !takesFormula(field)) {
    return void body.append(mk(doc, 'p', 'tk-nm-note', 'That field is no longer there.'));
  }
  const key = draftKey(ctx, node, field);
  const isThere = hasFormula(node, field);
  let saved = isThere ? textOf(ctx, node, field) : '=';
  const box = mk(doc, 'textarea', 'tk-nm-input tk-fx-box');
  box.dataset.k = 'formula-text';
  box.dataset.first = '1';
  box.rows = 2;
  box.setAttribute('aria-label', `Formula for ${field.name}`);
  box.setAttribute('autocapitalize', 'off');
  box.setAttribute('autocomplete', 'off');
  box.spellcheck = false;
  box.value = local.formulaDrafts.get(key) ?? saved;
  const said = mk(doc, 'p', 'tk-fx-said');
  said.setAttribute('role', 'status');
  const typed = () => `=${box.value.trim().replace(/^[=\s]+/, '')}`;
  const show = (why = null) => {
    const isEmpty = typed() === '=';
    const out = isEmpty ? {} : tryFormula(ctx, node, field, typed());
    const wrong = why ?? out.why;
    said.classList.toggle('is-wrong', Boolean(wrong));
    said.textContent = wrong ?? (isEmpty ? 'Such as [Cost] * 3' : `Answer: ${inWords(field, out.answer) || 'empty'}`);
    return { isEmpty, canSave: !isEmpty && !out.isUnread };
  };
  let isSent = false;
  const save = async ({ isLeaving = false } = {}) => {
    if (isSent) return;
    if (typed() === saved) {
      local.formulaDrafts.delete(key);
      if (!isLeaving) screen.panels.close();
      return;
    }
    const { isEmpty, canSave } = show();
    if (isEmpty && isLeaving) return void local.formulaDrafts.delete(key);
    // What can't be read yet is kept, and stands here again the next time.
    if (!canSave) {
      if (isLeaving) ctx.setStatus(`The formula for ${field.name} is not saved yet. ${said.textContent}`);
      return;
    }
    isSent = true;
    const words = typed();
    // What was refused in the cell before is over.
    local.fieldDrafts.delete(key);
    await saveField(ctx, node.id, field, words);
    const refused = local.fieldDrafts.get(key);
    if (refused?.why && refused.text === words) {
      isSent = false;
      local.fieldDrafts.delete(key);
      ctx.renderStage();
      if (isLeaving) return void ctx.setStatus(`The formula for ${field.name} is not saved. ${refused.why}`);
      return void show(refused.why);
    }
    // Going to another window saves too, and then this panel is still open for more.
    [saved, isSent] = [words, false];
    if (typed() === words) local.formulaDrafts.delete(key);
    if (!isLeaving && screen.panels.current() === 'formula') screen.panels.close();
  };
  box.oninput = () => {
    // The sign is there already, and many people type it again.
    if (/^\s*=\s*=/.test(box.value)) {
      box.value = typed();
      box.setSelectionRange?.(box.value.length, box.value.length);
    }
    local.formulaDrafts.set(key, box.value);
    show();
  };
  box.onkeydown = (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return;
    ev.preventDefault();
    void save();
  };
  // Leaving saves, as it does in every field. Going to a button in this panel is not leaving.
  box.onblur = (ev) => {
    if (!ev?.relatedTarget || !body.contains(ev.relatedTarget)) void save({ isLeaving: true });
  };
  // Pressing a button leaves the box where it is. Some browsers would say that it was left.
  const stay = (ev) => {
    if (ev.target.closest?.('button')) ev.preventDefault();
  };
  body.onpointerdown = stay;
  body.onmousedown = stay;
  const row = mk(doc, 'div', 'tk-fx-do');
  row.append(barButton(doc, { key: 'formula-save', label: 'Save the formula', text: 'Save', run: () => void save() }));
  if (isThere) {
    const remove = () => {
      isSent = true;
      local.formulaDrafts.delete(key);
      local.fieldDrafts.delete(key);
      screen.panels.close();
      void saveField(ctx, node.id, field, '');
    };
    row.append(barButton(doc, { key: 'formula-remove', label: 'Remove the formula', text: 'Remove', run: remove }));
  }
  show();
  const about = 'You can use + - * / and brackets, and SUM, AVERAGE, MIN, MAX, COUNT, PRODUCT, ROUND and IF.';
  body.append(menuHeading(doc, field.name), box, said, row, ...fieldRows(ctx, node, field, box));
  body.append(mk(doc, 'p', 'tk-nm-note', about));
}

/** Opens the panel, or closes it when it is open for this field. */
export function openFormula(ctx, { nodeId, fieldId, button }) {
  const { screen, local } = ctx;
  const key = `${nodeId}|${fieldId}`;
  if (screen.panels.current() === 'formula' && local.openFormula === key) return void screen.panels.close();
  local.openFormula = key;
  screen.fill.formula = () => drawFormula(ctx, { nodeId, fieldId });
  screen.panels.open('formula', button);
}
