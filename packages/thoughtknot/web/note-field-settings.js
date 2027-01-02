// The panel of one field: its name, kind and choices, for every note at once, and taking it away (#3346). Only the user
// can change what a field is, so an assistant's window leads to ThoughtKnot for that.

import { formulaOf, isCurrency, isCurrencyFromItem, takesFormula } from './field-values.js';
import { kindInside, kindName, kindNames } from './field-words.js';
import { usualCurrency } from './note-field-add.js';
import { answerKinds, openFieldFormula, openFormula } from './note-formula-jobs.js';
import { mergeRows, renderMerge } from './note-field-merge.js';
import { currencySign, hasFormula, noteOf, takeOff, whenReleased } from './note-fields-data.js';
import { barButton, keepFocus, menuHeading, menuRow, mk, renderElsewhere } from './note-screen-menus.js';
import { region } from './region.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteFieldSettings', {
  notChanged: 'That was not changed. {message}',
  on: '"{value}" on {title}',
  notFit: {
    one: '{count} value does not fit {kind}: {list}. It stays as it is, marked.',
    other: '{count} values do not fit {kind}: {list}. They stay as they are, marked.',
  },
  others: 'others',
  change: 'Change to {kind}',
  keep: 'Keep {kind}',
  choicesLowestFirst: 'Choices, lowest first',
  choice: 'Choice {number}',
  moveUp: 'Move {name} up',
  up: 'Up',
  remove: 'Remove {name}',
  addChoice: 'Add a choice',
  starts: 'Starts on',
  ends: 'Ends on',
  notLinked: 'Not linked',
  deleted: 'Deleted {name}. It is in the Bin.',
  deletedFrom: {
    one: 'Deleted {name} from {count} note. It is in the Bin.',
    other: 'Deleted {name} from {count} notes. It is in the Bin.',
  },
  fieldNoLonger: 'That field is no longer there.',
  name: 'Name',
  kind: 'Kind',
  currencyHasThree: 'A currency has three letters, such as AUD.',
  currencyShown: 'Currency, shown as {sign}',
  currencyFromItem: 'Currency from the item',
  currencyFallback: 'Fallback currency ({sign})',
  currencyFromItemHint: 'Each item keeps its own currency.',
  workedOutEvery: 'Worked out on every note that has what the formula needs.',
  used: { one: 'Used on {count} note.', other: 'Used on {count} notes.' },
  usedAndChanged: {
    one: 'Used on {count} note. The name and kind change on all of them.',
    other: 'Used on {count} notes. The name and kind change on all of them.',
  },
  changeFormula: 'Change the formula',
  everyNote: 'for every note',
  workOutFormula: 'Work it out with a formula',
  takeOff: 'Take off {title}',
  suchAs: 'such as [Cost] * 3',
  takeOffThis: 'Take off this note',
  noteOnly: 'this note only',
  deleteEverywhere: 'Delete everywhere',
  goesBin: 'goes to the Bin',
  fact: 'This is kept in the record itself, so its name and kind stay as they are.',
  onlyYouCan: 'Only you can rename, change or delete a field, so that opens in ThoughtKnot.',
});

const LONG_MS = 10_000;
const at = (ctx, id) => `${ctx.coreBase()}/fields/${encodeURIComponent(id)}`;

/** Runs a change and draws the panel again. What went wrong is said in the panel, where the user is looking. */
async function change(ctx, view, fn) {
  const { ask } = view;
  view.why = '';
  await whenReleased(ctx);
  try {
    await ctx.asStep(async () => {
      await fn();
      await ctx.loadStage();
    });
    // A question that came up in the meantime stays.
    if (view.ask === ask) view.ask = null;
  } catch (err) {
    view.why = err.message;
    if (!view.isOpen()) ctx.setStatus(say('notChanged', { message: err.message }));
  }
  view.draw();
}

/** Changes the field as it is by now: leaving a box can have saved something just before a button was pressed. */
function patchField(ctx, { id }, change) {
  const now = ctx.local.fields.find((f) => f.id === id);
  if (!now) throw new Error('That field is no longer there.');
  return ctx.userApi()(at(ctx, id), { method: 'PATCH', body: { expected_rev: now.rev, patch: change(now) } });
}

function textRow(ctx, view, { key, label, value, save, upper = false, isBare = false, allowEmpty = false }) {
  const { doc } = ctx;
  const row = mk(doc, 'label', 'tk-f-row');
  const input = mk(doc, 'input', 'tk-nm-input');
  input.type = 'text';
  input.dataset.k = key;
  input.maxLength = upper ? 3 : 80;
  input.autocomplete = 'off';
  input.value = view.typed.get(key) ?? value;
  let sent = null;
  const commit = () => {
    const next = upper ? input.value.trim().toUpperCase() : input.value.trim();
    view.typed.delete(key);
    // Enter saves, and leaving the box after it has nothing more to say.
    if (next === sent) return;
    if ((next || allowEmpty) && next !== value) save((sent = next));
    else input.value = value;
  };
  input.oninput = () => {
    sent = null;
    view.typed.set(key, input.value);
  };
  input.onblur = commit;
  input.onkeydown = (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    commit();
  };
  row.append(mk(doc, 'span', isBare ? 'tk-f-hidden' : '', label), input);
  return row;
}

/** Asks first when some values would not fit the new kind. They are kept either way. */
async function pickKind(ctx, view, field, kind) {
  if (kind === field.kind) return;
  const currency = kind === 'money' ? (field.settings.currency ?? usualCurrency(ctx.local.fields)) : null;
  const patch = ({ settings }) => ({ kind, ...(currency ? { settings: { ...settings, currency } } : {}) });
  const apply = () => change(ctx, view, () => patchField(ctx, field, patch));
  try {
    const query = new URLSearchParams({ kind, ...(currency ? { currency } : {}) });
    const out = await ctx.userApi()(`${at(ctx, field.id)}/try?${query}`);
    if (out.misfits === 0) return void (await apply());
    view.ask = { ...out, kind, apply };
    view.why = '';
  } catch (err) {
    view.why = err.message;
  }
  view.draw();
}

function renderAsk(ctx, view, field) {
  const { doc } = ctx;
  const { misfits, examples, kind, apply } = view.ask;
  const box = mk(doc, 'div', 'tk-f-ask');
  box.setAttribute('role', 'alert');
  const few = examples.slice(0, 3).map((e) => say('on', { value: e.value, title: e.title || untitled() }));
  const list = region().list(misfits > few.length ? [...few, say('others')] : few);
  box.append(
    mk(doc, 'p', '', say('notFit', { count: misfits, kind: kindInside(kind), list })),
    barButton(doc, {
      key: 'kind-yes',
      label: say('change', { kind: kindName(kind) }),
      text: say('change', { kind: kindName(kind) }),
      run: () => void apply(),
    }),
    barButton(doc, {
      key: 'kind-no',
      label: say('keep', { kind: kindName(field.kind) }),
      text: say('keep', { kind: kindName(field.kind) }),
      run: () => {
        view.ask = null;
        view.draw();
      },
    }),
  );
  return box;
}

/** The choices in their order, lowest first. A note holds the id, so renaming one changes it everywhere. */
function renderChoices(ctx, view, field) {
  const { doc } = ctx;
  const box = mk(doc, 'div', 'tk-f-choices');
  const save = (next) =>
    void change(ctx, view, () => patchField(ctx, field, ({ choices }) => ({ choices: next(choices) })));
  const isIt = (one) => (c) => c.id === one.id;
  box.append(menuHeading(doc, say('choicesLowestFirst')));
  for (const [i, one] of field.choices.entries()) {
    const row = mk(doc, 'div', 'tk-f-choice');
    const input = textRow(ctx, view, {
      key: `choice-${i}`,
      label: say('choice', { number: i + 1 }),
      isBare: true,
      value: one.name,
      save: (name) => save((all) => all.map((c) => (isIt(one)(c) ? { ...c, name } : c))),
    });
    const up = barButton(doc, {
      key: `choice-up-${i}`,
      label: say('moveUp', { name: one.name }),
      text: say('up'),
      run: () =>
        save((all) => {
          const was = all.findIndex(isIt(one));
          return was < 1 ? all : all.with(was - 1, all[was]).with(was, all[was - 1]);
        }),
    });
    up.disabled = i === 0;
    const drop = barButton(doc, {
      key: `choice-drop-${i}`,
      label: say('remove', { name: one.name }),
      iconName: 'close',
      run: () => save((all) => all.filter((c) => !isIt(one)(c))),
    });
    row.append(input, up, drop);
    box.append(row);
  }
  const add = (name) => {
    // A choice keeps its id when it is renamed, so its first name can be taken as an id and still be free as a name.
    const isTaken = (all) => all.some((c) => c.id.toLowerCase() === name.toLowerCase());
    const id = `${name.slice(0, 40)}-${Date.now().toString(36)}`;
    save((all) => [...all, isTaken(all) ? { id, name } : { name }]);
  };
  box.append(textRow(ctx, view, { key: 'choice-new', label: say('addChoice'), value: '', save: add }));
  return box;
}

/** Which two dates a duration goes with. */
function renderDates(ctx, view, field) {
  const { doc, local } = ctx;
  const box = mk(doc, 'div', 'tk-f-dates');
  const dates = local.fields.filter((f) => f.kind === 'date' && !formulaOf(f));
  const now = view.dates ?? { start: field.settings.start ?? '', end: field.settings.end ?? '' };
  for (const [part, label] of [
    ['start', say('starts')],
    ['end', say('ends')],
  ]) {
    const row = mk(doc, 'label', 'tk-f-row');
    const pick = mk(doc, 'select', '');
    pick.dataset.k = `dates-${part}`;
    for (const { id, name } of [{ id: '', name: say('notLinked') }, ...dates]) {
      const option = mk(doc, 'option', '', name);
      option.value = id;
      option.selected = id === now[part];
      pick.append(option);
    }
    pick.value = now[part];
    pick.onchange = () => {
      const next = { ...now, [part]: pick.value };
      view.dates = next;
      // One of the two says nothing yet, so it is saved once both are chosen, or neither.
      if (Boolean(next.start) !== Boolean(next.end)) return void view.draw();
      const patch = ({ settings: { start: _start, end: _end, ...rest } }) => ({
        settings: next.start ? { ...rest, ...next } : rest,
      });
      void change(ctx, view, () => patchField(ctx, field, patch)).then(() => (view.dates = null));
    };
    row.append(mk(doc, 'span', '', label), pick);
    box.append(row);
  }
  return box;
}

async function deleteEverywhere(ctx, field) {
  const { doc, hostEl } = ctx;
  const out = await ctx.userApi()(at(ctx, field.id), { method: 'DELETE' });
  await ctx.loadStage();
  const { name } = field;
  const message = out.used > 0 ? say('deletedFrom', { name, count: out.used }) : say('deleted', { name });
  showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: LONG_MS });
}

function renderWhy(doc, text) {
  const why = mk(doc, 'p', 'tk-f-why', text);
  why.setAttribute('role', 'alert');
  return why;
}

function offRow(ctx, screen, field, node) {
  const label = node.title ? say('takeOff', { title: node.title }) : say('takeOffThis');
  const run = () => screen.run(() => takeOff(ctx, node, field));
  return menuRow(ctx.doc, { key: 'field-off', label, hint: say('noteOnly'), run });
}

/** A fact of a record (#3930) is no field of the user's, so there is nothing to change about it for every note. */
const factRows = (ctx, screen, field, node) => [
  mk(ctx.doc, 'p', 'tk-nm-note', say('fact')),
  ...(node && !field.isFixed ? [offRow(ctx, screen, field, node)] : []),
];

function drawField(ctx, screen, view) {
  const { doc, local } = ctx;
  const body = screen.body.field;
  const field = local.fields.find((f) => f.id === view.fieldId);
  const node = noteOf(ctx, view.nodeId);
  // Some browsers count being taken away as leaving, and that would save again, or save half a word.
  for (const input of body.querySelectorAll('input')) input.onblur = null;
  body.textContent = '';
  if (!field || (!node && !view.column)) return void body.append(mk(doc, 'p', 'tk-nm-note', say('fieldNoLonger')));
  if (field.isFact) return void body.append(...factRows(ctx, screen, field, node));
  const isUser = Boolean(ctx.userApi());
  if (isUser && view.merge) {
    body.append(renderMerge(ctx, view, field));
    if (view.why) body.append(renderWhy(doc, view.why));
    return;
  }
  const isWorked = Boolean(formulaOf(field));
  if (isUser) {
    const rename = (name) => void change(ctx, view, () => patchField(ctx, field, () => ({ name })));
    body.append(textRow(ctx, view, { key: 'field-name', label: say('name'), value: field.name, save: rename }));
    body.append(menuHeading(doc, say('kind')));
    const kinds = mk(doc, 'div', 'tk-f-kinds');
    kinds.setAttribute('role', 'group');
    kinds.setAttribute('aria-label', say('kind'));
    for (const [kind, label] of isWorked ? answerKinds() : kindNames()) {
      const run = () => void pickKind(ctx, view, field, kind);
      kinds.append(menuRow(doc, { key: `kind-${kind}`, label, checked: kind === field.kind, run }));
    }
    body.append(kinds);
    if (view.ask) body.append(renderAsk(ctx, view, field));
    if (field.kind === 'money') {
      const isFromItem = isCurrencyFromItem(field);
      const currency = field.settings.currency ?? '';
      const toggle = () => {
        const patch = ({ settings }) => ({ settings: { ...settings, currencyFromItem: !isFromItem } });
        void change(ctx, view, () => patchField(ctx, field, patch));
      };
      body.append(
        menuRow(doc, {
          key: 'field-currency-from-item',
          label: say('currencyFromItem'),
          hint: say('currencyFromItemHint'),
          checked: isFromItem,
          run: toggle,
        }),
      );
      const save = (code) => {
        if (isFromItem && !code) {
          const patch = ({ settings: { currency: _drop, ...rest } }) => ({ settings: rest });
          return void change(ctx, view, () => patchField(ctx, field, patch));
        }
        if (isCurrency(code)) {
          const patch = ({ settings }) => ({ settings: { ...settings, currency: code } });
          return void change(ctx, view, () => patchField(ctx, field, patch));
        }
        view.why = say('currencyHasThree');
        return view.draw();
      };
      const label = isFromItem
        ? say('currencyFallback', { sign: currencySign(currency) || '—' })
        : say('currencyShown', { sign: currencySign(currency) });
      body.append(
        textRow(ctx, view, {
          key: 'field-currency',
          label,
          value: currency,
          save,
          upper: true,
          allowEmpty: isFromItem,
        }),
      );
    }
    if (field.kind === 'choice') body.append(renderChoices(ctx, view, field));
    if (field.kind === 'duration' && !isWorked) body.append(renderDates(ctx, view, field));
  }
  if (view.why) body.append(renderWhy(doc, view.why));
  const used = isWorked ? say('workedOutEvery') : say(isUser ? 'usedAndChanged' : 'used', { count: field.used });
  body.append(mk(doc, 'p', 'tk-nm-note', used));
  const run = (fn) => () => screen.run(fn);
  if (isWorked && isUser) {
    const go = () =>
      openFieldFormula(ctx, { nodes: node ? [node] : view.column.nodes, fieldId: field.id, button: view.button });
    body.append(menuRow(doc, { key: 'field-formula', label: say('changeFormula'), hint: say('everyNote'), run: go }));
  } else if (node && !isWorked && takesFormula(field)) {
    const label = hasFormula(node, field) ? say('changeFormula') : say('workOutFormula');
    const go = () => openFormula(ctx, { nodeId: node.id, fieldId: field.id, button: view.button });
    body.append(menuRow(doc, { key: 'field-formula', label, hint: say('suchAs'), run: go }));
  }
  if (node && !isWorked) body.append(offRow(ctx, screen, field, node));
  if (isUser) {
    body.append(...mergeRows(ctx, view, field));
    const go = run(() => deleteEverywhere(ctx, field));
    body.append(menuRow(doc, { key: 'field-delete', label: say('deleteEverywhere'), hint: say('goesBin'), run: go }));
  } else {
    const text = say('onlyYouCan');
    renderElsewhere(doc, body, { text, url: ctx.checkUrl(node?.id ?? view.column.noteId), key: 'field-elsewhere' });
  }
}

/**
 * Opens the panel under the name of the field, or closes it when it is open there. From the heading of a table there is a
 * `column` instead of a node: the note that the table is of, and the notes in it.
 */
export function openFieldPanel(ctx, screen, { nodeId = null, column = null, fieldId, button }) {
  const view = { nodeId, column, fieldId, button, ask: null, why: '', dates: null, merge: null, typed: new Map() };
  view.isOpen = () => screen.panels.current() === 'field' && ctx.local.openField === fieldId;
  view.close = () => view.isOpen() && screen.panels.close();
  view.draw = () => {
    if (!view.isOpen()) return;
    keepFocus(ctx.doc, ctx.hostEl, () => drawField(ctx, screen, view));
    screen.panels.holdFocus();
  };
  if (view.isOpen()) return void screen.panels.close();
  ctx.local.openField = fieldId;
  screen.fill.field = () => drawField(ctx, screen, view);
  screen.panels.open('field', button);
}
