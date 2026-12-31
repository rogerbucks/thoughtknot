// Where the filter and the colours of a note are set, in Options, and the chips that say what is on (#3346).

import { NOT_A, isNumberKind, readValue } from './field-values.js';
import { boxesText } from './note-box-sets.js';
import { COLOURS, canMarkWords } from './note-colours.js';
import { fieldsFor, whenReleased } from './note-fields-data.js';
import { datesText, fillDates, goesByDates } from './note-dates.js';
import { GROUPED_LAYOUTS, TAGS, partsFor } from './note-groups.js';
import {
  changeColours,
  changeFilter,
  changeRule,
  changeSort,
  clearFilterOf,
  coloursOf,
  filterOf,
  groupOf,
  groupedBy,
  leftIn,
  setGroup,
  sortOf,
} from './note-options.js';
import { CHECKED, NAME, PARTS, kindOf, needs, opsFor, ruleWords, testOf } from './note-rules.js';
import { directions } from './note-sort.js';
import { numberShown, readLocal, readingLine, signsOf } from './note-typed.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { region } from './region.js';

const PIVOT = 'What goes down and across, and what is added up, is chosen above the numbers.';

function picker(doc, { key, label, value, options, save }) {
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
  box.placeholder = isNumber ? 'number' : 'words';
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
    if (read.isWrong) return void ctx.setStatus(`"${text}" ${NOT_A[field.kind]}.${read.why}`);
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
  return [picker(ctx.doc, { key, label, value, options: [['', 'Choose'], ...options], save })];
}

/** One rule: its field, what is asked of it, and the value. */
function ruleEditor(ctx, rule, { key, fields, forColour, put, remove }) {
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
      label: 'Field',
      value: field.id,
      options: fields.map((f) => [f.id, f.name]),
      save: (id) =>
        start(
          fields.find((f) => f.id === id),
          null,
        ),
    }),
  );
  if (PARTS[field.kind]) {
    const options = [['', 'All of it'], ...PARTS[field.kind]];
    const save = (next) => start(field, next || null);
    head.append(picker(doc, { key: `${key}-part`, label: 'Which part of it', value: part ?? '', options, save }));
  }
  head.append(
    barButton(doc, { key: `${key}-off`, label: `Remove: ${ruleWords(rule)}`, iconName: 'close', run: remove }),
  );
  const line = mk(doc, 'div', 'tk-o-line');
  // A field can have changed kind since, and then what was asked of it can't be any more.
  const ops = opsFor(field, part, { forColour });
  line.append(
    picker(doc, {
      key: `${key}-op`,
      label: 'What to look for',
      value: op,
      options: ops.some(([one]) => one === op) ? ops : [['', 'Choose'], ...ops],
      save: (next) => put({ op: next }),
    }),
  );
  const count = needs(rule);
  if (count > 0) line.append(...valuePart(ctx, rule, { key: `${key}-value`, name: 'value', label: 'Value', put }));
  if (count > 1) {
    const to = valuePart(ctx, rule, { key: `${key}-to`, name: 'to', label: 'And this value', put });
    line.append(mk(doc, 'span', 'tk-o-and', 'and'), ...to);
  }
  box.append(head, line);
  const filled = [rule.value, rule.to].slice(0, count);
  if (count > 0 && filled.every(Boolean) && !testOf(rule, [])) {
    const kind = kindOf(field, part);
    const isPicked = kind === 'choice' || kind === 'month';
    const why = NOT_A[kind === 'number' && field.kind !== 'text' ? field.kind : kind];
    const words = isPicked ? 'That choice is not there any more.' : `"${filled.join('" or "')}" ${why}.`;
    box.append(mk(doc, 'p', 'tk-t-why', words));
  }
  return box;
}

const fieldsHere = ({ local }) => [NAME, ...local.fields, CHECKED];
/** A new rule starts with the first field that is in use, because most rules are about those. */
function newRule(ctx, id, forColour) {
  const inside = new Set(ctx.local.placements.filter((p) => p.parent_id === id).map((p) => p.child_id));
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
    seg.setAttribute('aria-label', 'How many of these must be true');
    for (const [key, label, value] of [
      ['filter-all', 'All are true', false],
      ['filter-any', 'Any is true', true],
    ]) {
      const run = () => change((now) => ({ ...now, any: value }));
      seg.append(menuRow(doc, { key, label, checked: any === value, run }));
    }
    box.append(seg);
  }
  const add = () => change((now) => ({ ...now, rules: [...now.rules, newRule(ctx, note.id, false)] }));
  box.append(
    menuRow(doc, { key: 'filter-add', label: rules.length > 0 ? 'Add another filter' : 'Filter by a field', run: add }),
  );
  const count = leftIn(ctx, note.id);
  if (count) box.append(mk(doc, 'p', 'tk-nm-note', `Showing ${count.left} of ${count.all}.`));
}

function colourLine(ctx, rule, { key, put, isTable }) {
  const { doc } = ctx;
  const line = mk(doc, 'div', 'tk-o-line');
  const options = [
    ['field', 'Colour the field'],
    ['row', isTable ? 'Colour the row' : 'Colour the item'],
    ...(canMarkWords(rule) ? [['words', 'Colour those words']] : []),
  ];
  const on = options.some(([one]) => one === rule.on) ? rule.on : 'field';
  line.append(
    picker(doc, {
      key: `${key}-on`,
      label: 'What to colour',
      value: on,
      options,
      save: (next) => put({ on: next }),
    }),
  );
  const dots = mk(doc, 'div', 'tk-o-dots');
  dots.setAttribute('role', 'group');
  dots.setAttribute('aria-label', 'Colour');
  for (const [colour, [name, sign]] of Object.entries(COLOURS)) {
    const run = () => put({ colour });
    const dot = barButton(doc, {
      key: `${key}-${colour}`,
      label: name,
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
      label: rules.length > 0 ? 'Add another colour rule' : 'Add a colour rule',
      run: add,
    }),
  );
  box.append(mk(doc, 'p', 'tk-nm-note', 'Each colour has its own mark, so it never relies on colour alone.'));
}

export function fillGroup(ctx, note, layout) {
  const { doc, ui, local } = ctx;
  const box = ui.groupPart;
  box.textContent = '';
  if (layout === 'pivot') return void box.append(mk(doc, 'p', 'tk-nm-note', PIVOT));
  if (goesByDates(layout)) return void fillDates(ctx, note, layout, box);
  const now = groupOf(ctx, note.id);
  if (!GROUPED_LAYOUTS.includes(layout)) {
    box.append(mk(doc, 'p', 'tk-nm-note', 'Groups show in Table, List, Document, Grid and Board.'));
  }
  const parts = now ? partsFor(now.field) : [];
  if (parts.length > 0) {
    const seg = mk(doc, 'div', 'tk-nm-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', `Which part of ${now.field.name}`);
    for (const [part, label] of parts) {
      const run = () => void setGroup(ctx, note.id, { field: now.field, part });
      seg.append(menuRow(doc, { key: `group-part-${part ?? 'all'}`, label, checked: now.part === part, run }));
    }
    box.append(seg);
  }
  box.append(
    menuRow(doc, {
      key: 'group-none',
      label: layout === 'board' ? 'Automatic' : 'No groups',
      checked: !now,
      run: () => void setGroup(ctx, note.id, null),
    }),
  );
  for (const field of [TAGS, ...local.fields, CHECKED]) {
    const checked = now?.field === field;
    const run = () => void setGroup(ctx, note.id, checked ? null : { field });
    box.append(menuRow(doc, { key: `group-by-${field.id}`, label: field.name, checked, run }));
  }
}

function chip(ctx, { tab, text, label, clear, panel = 'options' }) {
  const { doc, ui, screen } = ctx;
  const box = mk(doc, 'span', 'tk-o-chip');
  const open = (el) => {
    if (panel === 'options') ui.showOptions(tab);
    screen.panels.open(panel, el);
  };
  box.append(barButton(doc, { key: `chip-${tab}`, label: `${label}: ${text}. Change`, text, run: open }));
  if (clear)
    box.append(barButton(doc, { key: `chip-${tab}-off`, label: clear.label, iconName: 'close', run: clear.run }));
  return box;
}

/** The chips above the items: how they are sorted, filtered and coloured. */
export function renderChips(ctx, { activeNode: { id }, eff }) {
  const chips = [];
  const [first, ...more] = sortOf(ctx, id);
  if (first && eff.layout_mode !== 'spatial') {
    const way = directions(first.field, first.part)[first.down ? 1 : 0].toLowerCase();
    const text = `${first.field.name}, ${way}${more.length > 0 ? `, and ${more.length} more` : ''}`;
    const run = () => void changeSort(ctx, id, () => []);
    chips.push(
      chip(ctx, { tab: 'sort', label: 'Sorted by', text: `Sorted by ${text}`, clear: { label: 'Stop sorting', run } }),
    );
  }
  const count = leftIn(ctx, id);
  if (count) {
    const { rules } = filterOf(ctx, id);
    const on = rules.filter((rule) => testOf(rule, []));
    const words = on.length === 1 ? ruleWords(on[0]) : `${on.length} filters`;
    const text = `${words} · ${count.left} of ${count.all}`;
    const run = () => void clearFilterOf(ctx, id);
    chips.push(chip(ctx, { tab: 'filter', label: 'Filter', text, clear: { label: 'Clear the filters', run } }));
  }
  const group = groupedBy(ctx, id);
  if (group && GROUPED_LAYOUTS.includes(eff.layout_mode)) {
    const isBoard = eff.layout_mode === 'board';
    const text = `${isBoard ? 'Lanes' : 'Grouped'} by ${group.field.name}`;
    const run = () => void setGroup(ctx, id, null);
    // A board always has lanes.
    const clear = isBoard ? null : { label: 'Stop grouping', run };
    chips.push(chip(ctx, { tab: 'group', label: isBoard ? 'Lanes' : 'Groups', text, clear }));
  }
  // Which boxes there are is chosen with the layout.
  if (group?.layout && group.layout === eff.layout_mode)
    chips.push(chip(ctx, { tab: 'boxes', panel: 'layout', ...boxesText(group) }));
  const dates = goesByDates(eff.layout_mode) ? datesText(ctx, id, eff.layout_mode) : null;
  if (dates) chips.push(chip(ctx, { tab: 'group', label: 'Dates', text: dates }));
  const colours = coloursOf(ctx, id).filter((rule) => testOf(rule, []) && COLOURS[rule.colour]);
  if (colours.length > 0) {
    const signs = colours.map((rule) => COLOURS[rule.colour][1]).join(' ');
    const words = colours.length === 1 ? ruleWords(colours[0]) : `${colours.length} colour rules`;
    chips.push(chip(ctx, { tab: 'colours', label: 'Colours', text: `${signs} ${words}` }));
  }
  return chips;
}
