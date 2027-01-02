// What is set of a column of a data table (#3542), and the list of its choices.

import { valuesOf } from './data-table-big.js';
import { change, nameColumn } from './data-table-save.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataChoices', {
  choices: 'Choices',
  choice: 'Choice {name}',
  addChoice: 'Add a choice',
  removeChoice: 'Remove the choice {name}',
  choiceUp: 'Move the choice {name} up',
  fromValues: 'Make them from the values',
  tooMany: 'That column has more than {most} different values, so they can not all be choices.',
  clash: 'It was changed on another device meanwhile, and stays as it is there.',
});

export const MOST_CHOICES = 200;

/** A box that saves when it is left or on Enter. `save` gets the new text and the one before it, and gives null when refused. */
export function saveBox(doc, { key, label, value, save }) {
  const box = mk(doc, 'input', 'tk-nm-input');
  Object.assign(box, { type: 'text', autocomplete: 'off', maxLength: 200, value });
  box.dataset.k = key;
  box.setAttribute('aria-label', label);
  // Enter saves, and leaving the box after that is not a second change.
  let saved = value;
  const commit = () => {
    const text = box.value.trim();
    box.dataset.typed = '';
    if (!text) box.value = saved;
    else if (text !== saved) {
      const was = saved;
      saved = text;
      // One that was refused can be tried again.
      void Promise.resolve(save(text, was)).then((out) => {
        if (out === null) saved = was;
      });
    }
  };
  box.oninput = () => void (box.dataset.typed = '1');
  box.onblur = commit;
  box.onkeydown = (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    ev.preventDefault();
    commit();
  };
  return box;
}

export const changeRequest = (model, field, changes) => ({
  op: 'change_column',
  table: model.id,
  column: nameColumn(field),
  changes,
});

export const wasClash = (answers) => answers.some((one) => one.clashes?.some((clash) => clash.result === 'ask'));
export const setColumn = (view, field, changes, words = null) =>
  change(view.ctx, view.model, [changeRequest(view.model, field, changes)], (answers) =>
    wasClash(answers) ? say('clash') : words,
  );

export const different = (values) => {
  const names = new Map(values.map((text) => [text.trim().toLowerCase(), text.trim().slice(0, 80)]));
  names.delete('');
  return [...names.values()];
};

export function choiceRows(view, field) {
  const { ctx } = view;
  const { doc } = ctx;
  if (field.kind !== 'choice') return [];
  const rows = field.choices.map(({ id, name }, i) => {
    const row = mk(doc, 'div', 'tk-f-choice');
    const save = (to, was) => setColumn(view, field, [{ what: 'choice', id, to, was }]);
    const run = () => void setColumn(view, field, [{ what: 'choice', id, to: null, was: name }]);
    const before = field.choices[i - 1]?.id;
    const up = () => void setColumn(view, field, [{ what: 'choice_place', id, to: before, was: name }]);
    row.append(
      saveBox(doc, { key: `data-choice-${id}`, label: say('choice', { name }), value: name, save }),
      ...(i > 0
        ? [barButton(doc, { key: `data-choice-up-${id}`, label: say('choiceUp', { name }), iconName: 'up', run: up })]
        : []),
      barButton(doc, {
        key: `data-choice-off-${id}`,
        label: say('removeChoice', { name }),
        iconName: 'close',
        run,
      }),
    );
    return row;
  });
  const add = saveBox(doc, {
    key: 'data-choice-new',
    label: say('addChoice'),
    value: '',
    save: (to) => setColumn(view, field, [{ what: 'choice', to, was: null }]),
  });
  add.placeholder = say('addChoice');
  const fromValues = async () => {
    const known = new Set(field.choices.flatMap(({ id, name }) => [id, name.toLowerCase()]));
    const values = (await valuesOf(ctx, view.model, field)).map((one) => one[field.id]).filter(Boolean);
    const names = different(values).filter((name) => !known.has(name.toLowerCase()));
    if (names.length + field.choices.length > MOST_CHOICES)
      return void ctx.setStatus(say('tooMany', { most: MOST_CHOICES }));
    const changes = names.map((name) => ({ what: 'choice', to: name, was: null }));
    if (changes.length > 0) await setColumn(view, field, changes);
  };
  return [
    menuHeading(doc, say('choices')),
    ...rows,
    add,
    menuRow(doc, { key: 'data-choices-made', label: say('fromValues'), run: () => void fromValues() }),
  ];
}
