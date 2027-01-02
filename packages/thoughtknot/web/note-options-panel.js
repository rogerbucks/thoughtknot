// The Options panel of a note: its columns, the order of its items, the filter and the look (#3346). And the smaller panel
// of one column, which opens from its heading.

import { canHaveFields } from './field-values.js';
import { kindNames } from './field-words.js';
import { makeField } from './note-field-add.js';
import { lookPicker } from './note-looks.js';
import { openNewFormula } from './note-formula-jobs.js';
import { fieldsFor } from './note-fields-data.js';
import {
  WIDTH,
  changeColumns,
  changeSort,
  columnsOf,
  moved,
  optionsOf,
  saveOptions,
  setWidth,
  sortBy,
  sortOf,
} from './note-options.js';
import { openFieldPanel } from './note-field-settings.js';
import { fillColours, fillFilter, fillGroup } from './note-rules-panel.js';
import { CHECKED, NAME, partsOf } from './note-rules.js';
import { PLACE, directions, isPlaced } from './note-sort.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { keyIn } from './note-way.js';
import { placesShown } from './note-views.js';
import { isFact } from './record-facts.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteOptionsPanel', {
  fields: 'Fields',
  sort: 'Sort',
  filter: 'Filter',
  colours: 'Colours',
  group: 'Group',
  look: 'Look',
  options: 'Options',
  areaKindTag: 'By topic, kind or tag, for now',
  findFieldName: 'Find a field, or name a new one',
  newFieldWhat: 'New field: {name}. What kind?',
  formula: 'Formula',
  useHere: 'in use here',
  itemsShowAll: 'Items show all their fields here. In a table you can choose.',
  moveEarlier: 'Move {name} earlier',
  up: 'Up',
  hide: 'Hide {name}',
  onlyNameShows: 'Only the name shows.',
  addColumn: 'Add a column',
  whichPart: 'Which part of {name}',
  all: 'All of it',
  canvasKeepsItems: 'A canvas keeps its items where you put them. Sorting shows in the other layouts.',
  turnRound: '{name}: {way}. Turn it round',
  stopSorting: 'Stop sorting by {name}',
  itemsOrderYou: 'Items are in the order you put them.',
  sortBy: 'Sort by',
  nth: '{n}. {name}',
  width: 'Width',
  narrower: 'Narrower',
  wider: 'Wider',
  automatic: 'Automatic',
  show: 'Show as',
  column: 'Column',
  rename: 'Rename',
  renameHint: 'or change its kind',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  hideColumn: 'Hide this column',
});

const TABS = Object.freeze(['fields', 'sort', 'filter', 'colours', 'group', 'look']);

const itemsOf = ({ local }, id) => {
  const inside = new Set(placesShown(local, id).map((p) => p.child_id));
  return local.nodes.filter((n) => inside.has(n.id) && canHaveFields(n));
};

/** Builds the panel once. What is in the tabs is filled in again with every change. */
export function buildOptions(ctx, body, add) {
  const { doc, ui, local } = ctx;
  const strip = mk(doc, 'div', 'tk-nm-seg tk-o-tabs');
  strip.setAttribute('role', 'tablist');
  strip.setAttribute('aria-label', say('options'));
  body.append(strip);
  const parts = {};
  const tabs = {};
  const show = (key) => {
    local.optionsTab = key;
    for (const one of TABS) {
      const isOn = one === key;
      parts[one].hidden = !isOn;
      const tab = tabs[one];
      tab.setAttribute('aria-selected', String(isOn));
      tab.tabIndex = isOn ? 0 : -1;
      tab.classList.toggle('is-on', isOn);
    }
  };
  for (const key of TABS) {
    const tab = menuRow(doc, { key: `options-${key}`, label: say(key), run: () => show(key) });
    tab.setAttribute('role', 'tab');
    tab.id = `tk-options-tab-${key}`;
    tab.setAttribute('aria-controls', `tk-options-${key}`);
    tab.onkeydown = (ev) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[keyIn(ev.key, tab)];
      if (!by) return;
      ev.preventDefault();
      const next = TABS.at((TABS.indexOf(key) + by) % TABS.length);
      show(next);
      tabs[next].focus();
    };
    strip.append(tab);
    tabs[key] = tab;
    parts[key] = add(`${key}Part`, 'tk-nm-part', body);
    parts[key].id = `tk-options-${key}`;
    parts[key].setAttribute('role', 'tabpanel');
    parts[key].setAttribute('aria-labelledby', tab.id);
  }
  add('rulesPart', 'tk-nm-part', parts.filter);
  parts.filter.append(menuHeading(doc, say('areaKindTag')));
  add('filterHost', 'tk-focus-host', parts.filter);
  add('lookHost', 'tk-nm-part', parts.look);
  ui.showOptions = show;
  // At the foot, so that the tabs stay in place when this gets longer.
  add('onPart', 'tk-nm-part tk-o-on', body);
  show('fields');
}

const small = (doc, key, label, text, run, disabled = false) => {
  const b = barButton(doc, { key, label, text, run });
  b.disabled = disabled;
  return b;
};

/** Finds a field to add as a column, or makes a new one from its name and kind. */
function columnFinder(ctx, id, { shown, rest, inUse, change }) {
  const { doc, local } = ctx;
  const input = mk(doc, 'input', 'tk-nm-input');
  const label = say('findFieldName');
  Object.assign(input, { type: 'text', maxLength: 80, autocomplete: 'off', placeholder: label });
  input.dataset.k = 'col-find';
  input.setAttribute('aria-label', label);
  input.value = local.columnFind;
  const list = mk(doc, 'div', 'tk-nm-list');
  const add = (field) => {
    local.columnFind = '';
    change((ids) => [...ids, field]);
  };
  const makeColumn = async (spec) => {
    local.columnFind = '';
    const field = await makeField(ctx, spec);
    await saveOptions(ctx, id, () => ({ columns: [...shown.map((f) => f.id), field.id] }));
  };
  const make = (name, kind) => ctx.screen.run(() => makeColumn({ name, kind }));
  const draw = () => {
    const name = input.value.trim();
    const q = name.toLowerCase();
    local.columnFind = input.value;
    list.textContent = '';
    const isKnown = [NAME, CHECKED, ...local.fields].some((f) => f.name.toLowerCase() === q);
    if (name && !isKnown) {
      list.append(menuHeading(doc, say('newFieldWhat', { name })));
      const kinds = mk(doc, 'div', 'tk-f-kinds');
      const rows = kindNames().map(([kind, text]) =>
        menuRow(doc, { key: `col-new-${kind}`, label: text, run: () => void make(name, kind) }),
      );
      kinds.append(...rows);
      const button = ctx.hostEl.querySelector?.('[data-k="add-column"], [data-k="options"]');
      const run = () => openNewFormula(ctx, { name, nodes: itemsOf(ctx, id), button, make: makeColumn });
      // Only the user makes one, as in the panel of a note.
      if (ctx.userApi()) kinds.append(menuRow(doc, { key: 'col-new-formula', label: say('formula'), run }));
      list.append(kinds);
    }
    for (const f of rest.filter((one) => one.name.toLowerCase().includes(q))) {
      const hint = inUse.has(f.id) ? say('useHere') : null;
      list.append(menuRow(doc, { key: `col-on-${f.id}`, label: f.name, hint, run: () => add(f.id) }));
    }
  };
  input.oninput = draw;
  draw();
  return [input, list];
}

function fillFields(ctx, note, isTable) {
  const { doc, local, ui } = ctx;
  const box = ui.fieldsPart;
  box.textContent = '';
  if (!isTable) {
    return void box.append(mk(doc, 'p', 'tk-nm-note', say('itemsShowAll')));
  }
  const nodes = itemsOf(ctx, note.id);
  const shown = columnsOf(ctx, note, nodes);
  const change = (fn) => void changeColumns(ctx, note, nodes, fn);
  for (const [i, field] of shown.entries()) {
    const { id, name } = field;
    const row = mk(doc, 'div', 'tk-f-choice');
    row.append(
      mk(doc, 'span', 'tk-o-name', name),
      ...lookPicker(ctx, note.id, field, `col-look-${id}`),
      small(
        doc,
        `col-up-${id}`,
        say('moveEarlier', { name }),
        say('up'),
        () => change((ids) => moved(ids, id, -1)),
        i === 0,
      ),
      barButton(doc, {
        key: `col-off-${id}`,
        label: say('hide', { name }),
        iconName: 'close',
        run: () => change((ids) => ids.filter((one) => one !== id)),
      }),
    );
    box.append(row);
  }
  if (shown.length === 0) box.append(mk(doc, 'p', 'tk-nm-note', say('onlyNameShows')));
  const rest = [...local.fields, CHECKED].filter((f) => !shown.some((one) => one.id === f.id));
  // Those that hold something here stand first.
  const inUse = new Set(fieldsFor(ctx, nodes).map((f) => f.id));
  rest.sort((a, b) => inUse.has(b.id) - inUse.has(a.id) || a.name.localeCompare(b.name));
  box.append(menuHeading(doc, say('addColumn')), ...columnFinder(ctx, note.id, { shown, rest, inUse, change }));
}

const directionOf = ({ field, part, down }) => directions(field, part)[down ? 1 : 0];

/** The part of a value to sort by, where it has more than one. */
function partPicker(doc, rule, key, save) {
  const parts = partsOf(rule.field.kind);
  if (parts.length === 0) return [];
  const pick = mk(doc, 'select', 'tk-o-part');
  pick.dataset.k = key;
  pick.setAttribute('aria-label', say('whichPart', { name: rule.field.name }));
  for (const [value, label] of [['', say('all')], ...parts]) {
    const option = mk(doc, 'option', '', label);
    option.value = value;
    option.selected = value === (rule.part ?? '');
    pick.append(option);
  }
  pick.value = rule.part ?? '';
  pick.onchange = () => save({ ...rule, part: pick.value || null });
  return [pick];
}

/**
 * What something is sorted by, each with its direction, and what else it can be sorted by. `change` gets what makes the
 * next rules from those of now, and `none` says what the order is without any.
 */
export function sortRules({ doc }, { rules, fields, change, none, most = Infinity }) {
  const lineOf = (rule, i) => {
    const { name } = rule.field;
    // By its field, because the list can have changed since it was drawn.
    const put = (next) => change((all) => all.map((one) => (one.field.id === rule.field.id ? next : one)));
    const row = mk(doc, 'div', 'tk-f-choice tk-o-rule');
    row.append(
      mk(doc, 'span', 'tk-o-name', rules.length > 1 ? say('nth', { n: i + 1, name }) : name),
      ...partPicker(doc, rule, `sort-part-${i}`, put),
      small(doc, `sort-way-${i}`, say('turnRound', { name, way: directionOf(rule) }), directionOf(rule), () =>
        put({ ...rule, down: !rule.down }),
      ),
      barButton(doc, {
        key: `sort-off-${i}`,
        label: say('stopSorting', { name }),
        iconName: 'close',
        run: () => change((all) => all.filter((one) => one.field.id !== rule.field.id)),
      }),
    );
    return row;
  };
  // Each field keeps its place, so that what was pressed stays under the pointer. The numbers say which one goes first.
  const gone = rules.map((rule) => rule.field).filter((field) => !fields.some((f) => f.id === field.id));
  return [
    menuHeading(doc, say('sortBy')),
    ...[...fields, ...gone].map((field) => {
      const i = rules.findIndex((rule) => rule.field.id === field.id);
      if (i >= 0) return lineOf(rules[i], i);
      const run = () => change((all) => [...all, { field, part: null, down: false }]);
      const disabled = rules.length >= most;
      return menuRow(doc, { key: `sort-by-${field.id}`, label: field.name, disabled, run });
    }),
    ...(rules.length === 0 ? [mk(doc, 'p', 'tk-nm-note', none)] : []),
  ];
}

function fillSort(ctx, note, { eff }) {
  const { doc, local, ui } = ctx;
  const isCanvas = eff.layout_mode === 'spatial';
  const hasPlaces = isCanvas || placesShown(local, note.id).some(isPlaced);
  const box = ui.sortPart;
  box.textContent = '';
  if (isCanvas) box.append(mk(doc, 'p', 'tk-nm-note', say('canvasKeepsItems')));
  box.append(
    ...sortRules(ctx, {
      rules: sortOf(ctx, note.id),
      fields: [NAME, ...(hasPlaces ? [PLACE] : []), ...local.fields, CHECKED],
      change: (fn) => void changeSort(ctx, note.id, fn),
      none: say('itemsOrderYou'),
    }),
  );
}

export function fillOptions(ctx, view) {
  fillFields(ctx, view.activeNode, view.eff.layout_mode === 'table');
  fillSort(ctx, view.activeNode, view);
  fillFilter(ctx, view.activeNode);
  fillColours(ctx, view.activeNode, view.eff.layout_mode === 'table');
  fillGroup(ctx, view.activeNode, view.eff.layout_mode);
}

function widthRow(ctx, note, col, widthNow) {
  const { doc } = ctx;
  const seg = mk(doc, 'div', 'tk-nm-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('width'));
  const now = optionsOf(ctx, note.id).widths[col.id] ?? null;
  const set = (w) => () => void setWidth(ctx, note.id, col.id, w);
  const from = Math.round(now ?? widthNow());
  const [less, more] = [Math.max(WIDTH.least, from - WIDTH.step), Math.min(WIDTH.most, from + WIDTH.step)];
  seg.append(
    menuRow(doc, { key: 'col-narrower', label: say('narrower'), disabled: from <= WIDTH.least, run: set(less) }),
    menuRow(doc, { key: 'col-wider', label: say('wider'), disabled: from >= WIDTH.most, run: set(more) }),
    menuRow(doc, { key: 'col-auto', label: say('automatic'), checked: now === null, run: set(null) }),
  );
  return seg;
}

const focusTable = ({ hostEl }, note) =>
  [...(hostEl.querySelectorAll?.('.tk-table') ?? [])].find((one) => one.dataset.k === `table-${note.id}`)?.focus?.();

/** The panel of one column. `nodes` are the items of its table. */
export function openColumn(ctx, { note, nodes, col, button, widthNow }) {
  const { doc, screen, local } = ctx;
  const body = screen.body.column;
  const key = button.dataset.k;
  const isOpen = () => screen.panels.current() === 'column' && local.openColumn === key;
  const fill = () => {
    body.textContent = '';
    body.append(menuHeading(doc, col.name));
    if (!col.isFixed && !isFact(col) && col !== NAME) {
      const rename = () => {
        openFieldPanel(ctx, screen, { column: { noteId: note.id, nodes }, fieldId: col.id, button });
        screen.body.field.querySelector?.('[data-k="field-name"]')?.select?.();
      };
      body.append(menuRow(doc, { key: 'col-rename', label: say('rename'), hint: say('renameHint'), run: rename }));
    }
    const rule = sortOf(ctx, note.id).find((one) => one.field.id === col.id);
    for (const [i, label] of directions(col, rule?.part).entries()) {
      const checked = Boolean(rule) && rule.down === (i === 1);
      const run = () => void sortBy(ctx, note.id, col, i === 1);
      body.append(menuRow(doc, { key: `col-sort-${i}`, label, checked, run }));
    }
    body.append(menuHeading(doc, say('width')), widthRow(ctx, note, col, widthNow));
    if (col === NAME) return;
    const looks = lookPicker(ctx, note.id, col, 'col-look');
    if (looks.length > 0) body.append(menuHeading(doc, say('show')), ...looks);
    const ids = columnsOf(ctx, note, nodes).map((f) => f.id);
    const at = ids.indexOf(col.id);
    const change = (fn) => void changeColumns(ctx, note, nodes, fn);
    const row = (key, label, fn, disabled) =>
      body.append(menuRow(doc, { key, label, disabled, run: () => change(fn) }));
    body.append(menuHeading(doc, say('column')));
    row('col-left', say('moveLeft'), (all) => moved(all, col.id, -1), at <= 0);
    row('col-right', say('moveRight'), (all) => moved(all, col.id, 1), at === ids.length - 1);
    const hide = async () => {
      screen.panels.close();
      await changeColumns(ctx, note, nodes, (all) => all.filter((id) => id !== col.id));
      // The heading is gone, so the table itself takes the focus.
      if (doc.activeElement === doc.body) focusTable(ctx, note);
    };
    body.append(menuRow(doc, { key: 'col-hide', label: say('hideColumn'), run: () => void hide() }));
  };
  if (isOpen()) return void screen.panels.close();
  local.openColumn = key;
  screen.fill.column = fill;
  screen.panels.open('column', button);
}
