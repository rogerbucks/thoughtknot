// Where the filter and the colours of a note are set, in Options, (#3346). What is on is in note-options-on.js.

import { isNumberKind, readValue } from './field-values.js';
import { notFit } from './field-words.js';
import { COLOURS, canMarkWords, colourName } from './note-colours.js';
import { fieldsFor, whenReleased } from './note-fields-data.js';
import { fillDates, goesByDates } from './note-dates.js';
import { GROUPED_LAYOUTS, TAGS, partsFor } from './note-groups.js';
import {
  changeColours,
  changeFilter,
  changeRule,
  coloursOf,
  filterOf,
  groupOf,
  leftIn,
  setGroup,
} from './note-options.js';
import { CHECKED, NAME, kindOf, needs, opsFor, partsOf, ruleWords, testOf } from './note-rules.js';
import { numberShown, readLocal, readingLine, signsOf } from './note-typed.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { placesShown } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteRulesPanel', {
  whatGoesDown: 'What goes down and across, and what is added up, is chosen above the numbers.',
  choose: 'Choose',
  field: 'Field',
  all: 'All of it',
  whichPart: 'Which part of it',
  remove: 'Remove: {rule}',
  whatLook: 'What to look for',
  value: 'Value',
  andValue: 'And this value',
  choiceNotThere: 'That choice is not there any more.',
  and: 'and',
  aNumber: 'number',
  someWords: 'words',
  howManyThese: 'How many of these must be true',
  allTrue: 'All are true',
  anyTrue: 'Any is true',
  addAnotherFilter: 'Add another filter',
  filterField: 'Filter by a field',
  showing: 'Showing {left} of {all}.',
  colourField: 'Colour the field',
  colourRow: 'Colour the row',
  colourItem: 'Colour the item',
  colourThoseWords: 'Colour those words',
  whatColour: 'What to colour',
  colour: 'Colour',
  addAnotherColour: 'Add another colour rule',
  addColourRule: 'Add a colour rule',
  eachColourHas: 'Each colour has its own mark, so it never relies on colour alone.',
  groupsShowTable: 'Groups show in Table, List, Document, Grid and Board.',
  whichPartOf: 'Which part of {name}',
  automatic: 'Automatic',
  noGroups: 'No groups',
});

export function picker(doc, { key, label, value, options, save }) {
  const pick = mk(doc, 'select', 'tk-o-pick');
  pick.dataset.k = key;
  pick.setAttribute('aria-label', label);
  for (const [id, text] of options) {
    const option = mk(doc, 'option', '', text);
    option.value = id;
    option.selected = id === value;
    pick.append(option);
  }
  pick.value = options.some(([id]) => id === value) ? value : '';
  pick.onchange = () => save(pick.value);
  return pick;
}

/** A box for a value of a rule, and the line that says how it is read. What is typed is taken when the box is left, and waits here while the panel is redrawn. */
function valueBox(ctx, { key, draft, field, label, value: stored, save }) {
  const isDate = field.kind === 'date';
  const isNumber = isNumberKind(field.kind);
  const { doc, local } = ctx;
  const box = mk(doc, 'input', 'tk-nm-input tk-o-value');
  const kept = isNumber ? readValue(field, stored) : { fits: false };
  const value = isNumber ? numberShown(kept.fits && !kept.empty ? String(kept.value) : stored, signsOf(field)) : stored;
  box.type = isDate ? 'date' : 'text';
  if (isNumber) box.inputMode = 'decimal';
  box.placeholder = isNumber ? say('aNumber') : say('someWords');
  box.autocomplete = 'off';
  box.dataset.k = key;
  box.setAttribute('aria-label', label);
  box.value = local.ruleDraft?.key === draft ? local.ruleDraft.text : value;
  let isTyped = false;
  const commit = async () => {
    const text = box.value.trim();
    // A redraw of the panel takes the box away, and then what was typed goes on in the new one.
    if (text === value || !box.isConnected) return;
    const read = isNumber ? readLocal(field, text) : { text };
    if (read.isWrong) return void ctx.setStatus(`${notFit(field.kind, text)}${read.why}`);
    await whenReleased(ctx);
    local.ruleDraft = null;
    // Without its % or its sign, the box can show the number in the user's own form again.
    const { empty, fits, value: plain } = isNumber ? readValue(field, read.text) : {};
    save(!empty && fits ? String(plain) : read.text);
  };
  const reading = isNumber || isDate ? readingLine(doc, field, box) : null;
  box.oninput = () => {
    local.ruleDraft = { key: draft, text: box.value };
    reading?.show();
  };
  box.onkeydown = (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      void commit();
    } else isTyped = true;
  };
  box.onchange = () => {
    if (isDate && !isTyped) void commit();
  };
  box.onblur = () => void commit();
  return reading ? [box, reading.line] : [box];
}

/** The value of a rule, as the parts that stand on its line. */
function valuePart(ctx, rule, { key, name, label, put }) {
  const kind = kindOf(rule.field, rule.part);
  const value = rule[name] ?? '';
  const save = (next) => put({ [name]: next });
  const options = {
    choice: () => rule.field.choices.map((c) => [c.id, c.name]),
    month: () =>
      region()
        .months()
        .map((month, i) => [String(i + 1), month]),
  }[kind]?.();
  // An amount is typed as in its own field. The year of a date, and other parts, are only numbers.
  const field = kind === 'number' && isNumberKind(rule.field.kind) ? rule.field : { kind };
  if (!options) return valueBox(ctx, { key, draft: `${rule.id}|${name}`, field, label, value, save });
  return [picker(ctx.doc, { key, label, value, options: [['', say('choose')], ...options], save })];
}

/** One rule: its field, what is asked of it, and the value. */
export function ruleEditor(ctx, rule, { key, fields, forColour, put, remove }) {
  const { doc } = ctx;
  const { field, part, op } = rule;
  const box = mk(doc, 'div', 'tk-o-box');
  const start = (next, nextPart) => {
    const isSame = next === field && kindOf(next, nextPart) === kindOf(field, part);
    if (isSame) return put({ part: nextPart });
    const [[first]] = opsFor(next, nextPart, { forColour });
    return put({ field: next, part: nextPart, op: first, value: '', to: '' });
  };
  const head = mk(doc, 'div', 'tk-o-line');
  head.append(
    picker(doc, {
      key: `${key}-field`,
      label: say('field'),
      value: field.id,
      options: fields.map((f) => [f.id, f.name]),
      save: (id) =>
        start(
          fields.find((f) => f.id === id),
          null,
        ),
    }),
  );
  const parts = partsOf(field.kind);
  if (parts.length > 0) {
    const options = [['', say('all')], ...parts];
    const save = (next) => start(field, next || null);
    head.append(picker(doc, { key: `${key}-part`, label: say('whichPart'), value: part ?? '', options, save }));
  }
  head.append(
    barButton(doc, {
      key: `${key}-off`,
      label: say('remove', { rule: ruleWords(rule) }),
      iconName: 'close',
      run: remove,
    }),
  );
  const line = mk(doc, 'div', 'tk-o-line');
  // A field can have changed kind since, and then what was asked of it can't be any more.
  const ops = opsFor(field, part, { forColour });
  line.append(
    picker(doc, {
      key: `${key}-op`,
      label: say('whatLook'),
      value: op,
      options: ops.some(([one]) => one === op) ? ops : [['', say('choose')], ...ops],
      save: (next) => put({ op: next }),
    }),
  );
  const count = needs(rule);
  if (count > 0) line.append(...valuePart(ctx, rule, { key: `${key}-value`, name: 'value', label: say('value'), put }));
  if (count > 1) {
    const to = valuePart(ctx, rule, { key: `${key}-to`, name: 'to', label: say('andValue'), put });
    line.append(mk(doc, 'span', 'tk-o-and', say('and')), ...to);
  }
  box.append(head, line);
  const filled = [rule.value, rule.to].slice(0, count);
  if (count > 0 && filled.every(Boolean) && !testOf(rule, [])) {
    const kind = kindOf(field, part);
    const isPicked = kind === 'choice' || kind === 'month';
    const asked = kind === 'number' && field.kind !== 'text' ? field.kind : kind;
    const words = isPicked ? say('choiceNotThere') : notFit(asked, ...filled);
    box.append(mk(doc, 'p', 'tk-t-why', words));
  }
  return box;
}

const fieldsHere = ({ local }) => [NAME, ...local.fields, CHECKED];
/** A new rule starts with the first field that is in use, because most rules are about those. */
function newRule(ctx, id, forColour) {
  const inside = new Set(placesShown(ctx.local, id).map((p) => p.child_id));
  const field =
    fieldsFor(
      ctx,
      ctx.local.nodes.filter((n) => inside.has(n.id)),
    )[0] ?? NAME;
  return {
    id: crypto.randomUUID(),
    field,
    part: null,
    op: opsFor(field, null, { forColour })[0][0],
    value: '',
    to: '',
  };
}

export function fillFilter(ctx, note) {
  const { doc, ui } = ctx;
  const box = ui.rulesPart;
  box.textContent = '';
  const { any, rules } = filterOf(ctx, note.id);
  const change = (fn) => void changeFilter(ctx, note.id, fn);
  for (const [i, rule] of rules.entries()) {
    const put = (patch) =>
      change((now) => {
        const next = changeRule(now.rules, rule.id, patch);
        return next && { ...now, rules: next };
      });
    const remove = () => put(null);
    box.append(ruleEditor(ctx, rule, { key: `filter-${i}`, fields: fieldsHere(ctx), forColour: false, put, remove }));
  }
  if (rules.length > 1) {
    const seg = mk(doc, 'div', 'tk-nm-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', say('howManyThese'));
    for (const [key, label, value] of [
      ['filter-all', say('allTrue'), false],
      ['filter-any', say('anyTrue'), true],
    ]) {
      const run = () => change((now) => ({ ...now, any: value }));
      seg.append(menuRow(doc, { key, label, checked: any === value, run }));
    }
    box.append(seg);
  }
  const add = () => change((now) => ({ ...now, rules: [...now.rules, newRule(ctx, note.id, false)] }));
  box.append(
    menuRow(doc, {
      key: 'filter-add',
      label: rules.length > 0 ? say('addAnotherFilter') : say('filterField'),
      run: add,
    }),
  );
  const count = leftIn(ctx, note.id);
  if (count) box.append(mk(doc, 'p', 'tk-nm-note', say('showing', { left: count.left, all: count.all })));
}

function colourLine(ctx, rule, { key, put, isTable }) {
  const { doc } = ctx;
  const line = mk(doc, 'div', 'tk-o-line');
  const options = [
    ['field', say('colourField')],
    ['row', isTable ? say('colourRow') : say('colourItem')],
    ...(canMarkWords(rule) ? [['words', say('colourThoseWords')]] : []),
  ];
  const on = options.some(([one]) => one === rule.on) ? rule.on : 'field';
  line.append(
    picker(doc, {
      key: `${key}-on`,
      label: say('whatColour'),
      value: on,
      options,
      save: (next) => put({ on: next }),
    }),
  );
  const dots = mk(doc, 'div', 'tk-o-dots');
  dots.setAttribute('role', 'group');
  dots.setAttribute('aria-label', say('colour'));
  for (const [colour, sign] of Object.entries(COLOURS)) {
    const run = () => put({ colour });
    const dot = barButton(doc, {
      key: `${key}-${colour}`,
      label: colourName(colour),
      text: sign,
      pressed: rule.colour === colour,
      run,
    });
    dot.dataset.rule = colour;
    dots.append(dot);
  }
  line.append(dots);
  return line;
}

export function fillColours(ctx, note, isTable) {
  const { doc, ui } = ctx;
  const box = ui.coloursPart;
  box.textContent = '';
  const rules = coloursOf(ctx, note.id);
  const change = (fn) => void changeColours(ctx, note.id, fn);
  for (const [i, rule] of rules.entries()) {
    const key = `colour-${i}`;
    const put = (patch) => change((all) => changeRule(all, rule.id, patch));
    const remove = () => put(null);
    const editor = ruleEditor(ctx, rule, { key, fields: fieldsHere(ctx), forColour: true, put, remove });
    editor.append(colourLine(ctx, rule, { key, put, isTable }));
    box.append(editor);
  }
  const add = () => change((all) => [...all, { ...newRule(ctx, note.id, true), on: 'field', colour: 'red' }]);
  box.append(
    menuRow(doc, {
      key: 'colour-add',
      label: rules.length > 0 ? say('addAnotherColour') : say('addColourRule'),
      run: add,
    }),
  );
  box.append(mk(doc, 'p', 'tk-nm-note', say('eachColourHas')));
}

/** What something is grouped by, and what else it can be. `set` gets a field and which part of it counts, or null. */
export function groupRules({ doc }, { now, fields, set, none = say('noGroups') }) {
  const box = [];
  box.push(menuRow(doc, { key: 'group-none', label: none, checked: !now, run: () => set(null) }));
  for (const field of fields) {
    const checked = now?.field === field;
    const run = () => set(checked ? null : { field });
    box.push(menuRow(doc, { key: `group-by-${field.id}`, label: field.name, checked, run }));
  }
  // Under the list, so that what was pressed stays under the pointer.
  const parts = now ? partsFor(now.field) : [];
  if (parts.length > 0) {
    const seg = mk(doc, 'div', 'tk-nm-seg tk-o-under');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', say('whichPartOf', { name: now.field.name }));
    for (const [part, label] of parts) {
      const run = () => set({ field: now.field, part });
      seg.append(menuRow(doc, { key: `group-part-${part ?? 'all'}`, label, checked: now.part === part, run }));
    }
    box.push(seg);
  }
  return box;
}

export function fillGroup(ctx, note, layout) {
  const { doc, ui, local } = ctx;
  const box = ui.groupPart;
  box.textContent = '';
  if (layout === 'pivot') return void box.append(mk(doc, 'p', 'tk-nm-note', say('whatGoesDown')));
  if (goesByDates(layout)) return void fillDates(ctx, note, layout, box);
  const now = groupOf(ctx, note.id);
  if (!GROUPED_LAYOUTS.includes(layout)) {
    box.append(mk(doc, 'p', 'tk-nm-note', say('groupsShowTable')));
  }
  box.append(
    ...groupRules(ctx, {
      now,
      fields: [TAGS, ...local.fields, CHECKED],
      set: (group) => void setGroup(ctx, note.id, group),
      ...(layout === 'board' ? { none: say('automatic') } : {}),
    }),
  );
}
