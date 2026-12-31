// The panel for a formula (#3346): the words of it, the fields to put in it, and its answer while it is typed. A phone has
// no square brackets at hand, so pressing a field puts it in. What the formula is for is in `note-formula-jobs.js`.

import { inWords } from './note-fields-data.js';
import { formulaHint } from './note-typed.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteFormulaPanel', {
  typedOverFormula: 'Typed over a formula',
  workedOutFormula: 'Worked out by a formula',
  workedOut: 'Worked out',
  formula: 'Formula for {title}',
  showAnswer: 'Show the answer as',
  noLongerThere: 'That is no longer there.',
  thatIsOn: 'That is on {title}.',
  such: 'Such as {example}.',
  answer: 'Answer: {answer}',
  answerOn: 'Answer: {answer} on {title}',
  empty: 'empty',
  formulaNotSaved: 'The formula for {title} is not saved yet.',
  formulaRefused: 'The formula for {title} is not saved. {why}',
  addField: 'Add the field',
  useFormula: 'Use the formula',
  save: 'Save',
  saveFormula: 'Save the formula',
  keep: 'Keep {value}',
  keepEmpty: 'Keep it empty',
  removeFormula: 'Remove the formula',
  remove: 'Remove',
  youCanUse: 'You can use + - * / and brackets, and SUM, AVERAGE, MIN, MAX, COUNT, PRODUCT, ROUND and IF.',
  somethingElseTyped: 'Something else was typed over this formula. Which one do you want?',
});

/** Says that a value is worked out, or that it was typed over a formula. */
export function formulaSign(doc, { isWaiting = false } = {}) {
  const sign = mk(doc, 'span', 'tk-fx', isWaiting ? '≠' : '=');
  sign.title = isWaiting ? say('typedOverFormula') : say('workedOutFormula');
  sign.setAttribute('role', 'img');
  sign.setAttribute('aria-label', isWaiting ? say('typedOverFormula') : say('workedOut'));
  return sign;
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

function formulaBox(doc, job, text) {
  const box = mk(doc, 'textarea', 'tk-nm-input tk-fx-box');
  box.dataset.k = 'formula-text';
  box.dataset.first = '1';
  box.rows = 2;
  box.setAttribute('aria-label', say('formula', { title: job.title }));
  box.setAttribute('autocapitalize', 'off');
  box.setAttribute('autocomplete', 'off');
  box.spellcheck = false;
  box.value = text;
  return box;
}

function pieces(doc, job, box) {
  return job.pieces.flatMap(([title, list]) => {
    if (list.length === 0) return [];
    const row = mk(doc, 'div', 'tk-fx-fields');
    row.append(...list.map((text) => menuRow(doc, { key: `put-${text}`, label: text, run: () => putIn(box, text) })));
    return [menuHeading(doc, title), row];
  });
}

/** The kinds that the answers of a new field can be shown as. */
function shapes(ctx, job, redraw) {
  if (!job.shapes) return [];
  const { doc } = ctx;
  const row = mk(doc, 'div', 'tk-fx-fields');
  for (const [kind, label] of job.shapes) {
    const run = () => {
      job.setShape(kind);
      redraw();
    };
    row.append(menuRow(doc, { key: `formula-as-${kind}`, label, checked: kind === job.field.kind, run }));
  }
  return [menuHeading(doc, say('showAnswer')), row];
}

function drawFormula(ctx, makeJob) {
  const { doc, local, screen } = ctx;
  const { formulaDrafts: drafts } = local;
  const body = screen.body.formula;
  const job = makeJob();
  const old = body.querySelector?.('.tk-fx-box');
  // Some browsers count being taken away as leaving.
  if (old) old.onblur = null;
  body.textContent = '';
  if (!job) return void body.append(mk(doc, 'p', 'tk-nm-note', say('noLongerThere')));
  const { key } = job;
  let saved = job.text ?? '=';
  const box = formulaBox(doc, job, drafts.get(key) ?? saved);
  const said = mk(doc, 'p', 'tk-fx-said');
  said.setAttribute('role', 'status');
  const shapeHost = mk(doc, 'div');
  const typed = () => `=${box.value.trim().replace(/^[=\s]+/, '')}`;
  const show = (why = null) => {
    const isEmpty = typed() === '=';
    const out = isEmpty ? {} : job.try(typed());
    const wrong = why ?? out.why;
    const title = out.node && (out.node.title || untitled());
    said.classList.toggle('is-wrong', Boolean(wrong));
    said.textContent = wrong
      ? [wrong, title && say('thatIsOn', { title })].filter(Boolean).join(' ')
      : isEmpty
        ? [say('such', { example: job.example }), formulaHint()].filter(Boolean).join(' ')
        : say(title ? 'answerOn' : 'answer', { answer: inWords(job.field, out.answer) || say('empty'), title });
    shapeHost.textContent = '';
    shapeHost.append(...shapes(ctx, job, () => show()));
    return { isEmpty, canSave: !isEmpty && !out.isUnread };
  };
  let isSent = false;
  const save = async ({ isLeaving = false } = {}) => {
    if (isSent) return;
    const isOpen = () => !isLeaving && screen.panels.current() === 'formula';
    // One that was typed over is used again only when the user says so.
    if (typed() === saved && (isLeaving || !job.isWaiting)) {
      drafts.delete(key);
      if (isOpen()) screen.panels.close();
      return;
    }
    const { isEmpty, canSave } = show();
    if (isEmpty && isLeaving) return void drafts.delete(key);
    // What can't be read yet is kept, and stands here again the next time. So is a field that isn't made yet.
    if (!canSave || (isLeaving && job.isNew)) {
      if (isLeaving)
        ctx.setStatus([say('formulaNotSaved', { title: job.title }), canSave ? '' : said.textContent].join(' ').trim());
      return;
    }
    isSent = true;
    const words = typed();
    const why = await job.save(words);
    isSent = false;
    if (why) {
      if (isLeaving) return void ctx.setStatus(say('formulaRefused', { title: job.title, why }));
      return void show(why);
    }
    // Going to another window saves too, and then this panel is still open for more.
    saved = words;
    if (typed() === words) drafts.delete(key);
    if (isOpen()) screen.panels.close();
  };
  box.oninput = () => {
    // The sign is there already, and many people type it again.
    if (/^\s*=\s*=/.test(box.value)) {
      box.value = typed();
      box.setSelectionRange?.(box.value.length, box.value.length);
    }
    drafts.set(key, box.value);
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
  const saveWord = job.isNew ? say('addField') : job.isWaiting ? say('useFormula') : say('save');
  row.append(
    barButton(doc, {
      key: 'formula-save',
      label: job.isWaiting ? say('useFormula') : say('saveFormula'),
      text: saveWord,
      cls: 'is-main',
      run: () => void save(),
    }),
  );
  if (job.text && job.remove) {
    const remove = () => {
      isSent = true;
      drafts.delete(key);
      screen.panels.close();
      void job.remove();
    };
    const keep = job.typedOver ? say('keep', { value: job.typedOver }) : say('keepEmpty');
    const [label, text] = job.isWaiting ? [keep, keep] : [say('removeFormula'), say('remove')];
    row.append(barButton(doc, { key: 'formula-remove', label, text, run: remove }));
  }
  show();
  const about = say('youCanUse');
  body.append(menuHeading(doc, job.title));
  const ask = say('somethingElseTyped');
  if (job.isWaiting) body.append(mk(doc, 'p', 'tk-nm-note', ask));
  body.append(box, said, shapeHost, row, ...pieces(doc, job, box));
  body.append(mk(doc, 'p', 'tk-nm-note', about));
}

/** Opens the panel for a job, or closes it when it is open for the same one. `makeJob` looks at the notes as they are. */
export function openFormulaPanel(ctx, id, makeJob, button) {
  const { screen, local } = ctx;
  if (screen.panels.current() === 'formula' && local.openFormula === id) return void screen.panels.close();
  local.openFormula = id;
  screen.fill.formula = () => drawFormula(ctx, makeJob);
  screen.panels.open('formula', button);
}
