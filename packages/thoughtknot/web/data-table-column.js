// The panels of a data table (#3542): one column, a new column, and the filter.

import { DATA_KINDS, readValue } from './field-values.js';
import { usualCurrency } from './note-field-add.js';
import { setOptions } from './note-options.js';
import { directions } from './note-sort.js';
import { totalsFor } from './note-totals.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import {
  MOST_CHOICES,
  changeRequest,
  choiceRows,
  different,
  saveBox,
  setColumn,
  wasClash,
} from './data-table-choices.js';
import { addRule, filterKey, openFilter, openPanel, seg } from './data-table-filter.js';
import { askMatch, askTable } from './data-table-link-column.js';
import { untitled } from './common-words.js';
import { bigSend, valuesOf } from './data-table-big.js';
import { readerOf } from './data-table-kinds.js';
import { nowOf, reload, waysOf } from './data-table-model.js';
import { change, nameColumn, sayDone, undoable } from './data-table-save.js';
import { asNames } from './row-links.js';
import { CURRENCIES, region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataColumn', {
  name: 'Name of the column',
  filterBy: 'Filter by this',
  total: 'Total',
  noTotal: 'None',
  settings: 'Kind, choices, width and place',
  kind: 'Kind',
  currency: 'Currency',
  names: 'Names the rows',
  several: 'Allow several',
  severalHint: 'more than one link in a cell',
  severalNow: '{name} can now have several links in a cell.',
  severalOff: '{name} now takes one link in a cell. A cell that has several keeps them.',
  namesHint: 'links to a row show this',
  namesNow: '{name} now names the rows.',
  width: 'Width',
  narrower: 'Narrower',
  wider: 'Wider',
  automatic: 'Automatic',
  place: 'Place',
  left: 'Move earlier',
  right: 'Move later',
  remove: 'Remove this column',
  addAnother: 'Add a column',
  removed: 'Removed the column {name}. It is in the Bin.',
  renamed: 'Renamed the column to {name}.',
  kindNow: '{name} is now: {kind}.',
  misfits: { one: '{count} value does not fit, and is marked.', other: '{count} values do not fit, and are marked.' },
  newName: 'Name a new column',
  newKind: 'What kind?',
  nameFirst: 'Type a name first.',
  back: 'All columns',
  added: 'Added the column {name}.',
  clash: 'It was changed on another device meanwhile, and stays as it is there.',
  failed: 'That was not changed. {why}',
});

const WIDTH = Object.freeze({ least: 64, most: 800, usual: 160, step: 40 });

export const setSort = ({ ctx, model }, field, down) => {
  const [now] = waysOf(ctx, model).sort;
  // Pressing the one that is on lets it go.
  const isOn = now?.field.id === field.id && (now.down === true) === down;
  return setOptions(ctx, model.id, () => ({ sort: isOn ? [] : [{ field: field.id, part: null, down }] }));
};

const setTotal = ({ ctx, model }, field, kind) =>
  setOptions(ctx, model.id, ({ totals }) => ({ totals: { ...totals, [field.id]: kind ?? 'none' } }));

const setWidth = ({ ctx, model }, field, width) =>
  setOptions(ctx, model.id, ({ widths }) => {
    const { [field.id]: _was, ...rest } = widths;
    return { widths: width === null ? rest : { ...rest, [field.id]: Math.round(width) } };
  });

/** What the values of a column become when its kind is another: a date as the user writes it becomes a plain one. */
async function readAsKind(view, field, next) {
  const { ctx, model } = view;
  // A choice is stored by its id, and what it says is its name.
  const names = new Map(field.kind === 'choice' ? field.choices.map(({ id, name }) => [id, name]) : []);
  const says = (value) => names.get(value) ?? asNames(value, (ref) => field.links.get(ref)?.name);
  const isWords = ['text', 'choice', 'link'].includes(field.kind);
  const all = (await valuesOf(ctx, model, field)).filter((one) => one[field.id] !== null);
  const rows = [];
  let misfits = 0;
  const reader = readerOf(next, { texts: all.map((one) => says(one[field.id])) });
  let unsure = reader.said;
  for (const { row, [field.id]: was } of all) {
    // Text and choices are as the user wrote them. The values of any other kind are plain already.
    if (!isWords && readValue(next, was).fits) continue;
    const read = reader.read(says(was));
    if (read.isMisfit) misfits += 1;
    // A link says its words by then.
    else if (read.value !== says(was)) rows.push({ row, set: [read.value], was: [field.kind === 'link' ? says(was) : was] }); // prettier-ignore
    unsure ||= read.unsure ?? '';
  }
  return {
    rows,
    misfits,
    unsure,
    values: all.map((one) => (field.kind === 'link' ? says(one[field.id]) : one[field.id])),
  };
}

async function setKind(view, field, kind, to = null) {
  const { ctx, model } = view;
  if (kind === field.kind && to?.table === field.link?.table) return;
  const currency = kind === 'money' ? (field.settings.currency ?? usualCurrency(ctx.local.fields)) : null;
  const next = { ...field, kind, settings: { currency } };
  try {
    const read =
      kind === 'text' || kind === 'link' ? { rows: [], misfits: 0, values: [] } : await readAsKind(view, field, next);
    const changes = [
      ...(currency ? [{ what: 'currency', to: currency, was: field.settings.currency ?? null }] : []),
      { what: 'kind', to: kind, was: field.kind, ...(to ? { to_table: to.table } : {}) },
    ];
    const names = kind === 'choice' && field.choices.length === 0 ? different(read.values) : [];
    // More than this are no choices, but words. The user can still add some.
    const isList = names.length <= MOST_CHOICES;
    if (isList) changes.push(...names.map((name) => ({ what: 'choice', to: name, was: null })));
    const isLinked = field.kind === 'link';
    // Links become words first, and those are read as the kind that the user picked.
    const asText = isLinked ? { ...field, kind: 'text', kind_rev: field.kind_rev + 1 } : field;
    const first = changeRequest(model, field, [{ what: 'kind', to: 'text', was: 'link' }]);
    const kindRequest = changeRequest(model, field, changes);
    const lastRequest = changeRequest(model, asText, changes.map((one) => (one.what === 'kind' ? { ...one, was: asText.kind } : one))); // prettier-ignore
    const columns = [nameColumn(asText)];
    // The values go first, while the column still has the kind that they were read with.
    const requests = (from) =>
      read.rows.length > 0 && kind !== 'choice'
        ? [...(isLinked ? [first] : []), { op: 'change_rows', table: model.id, columns, ...from }, lastRequest]
        : [kindRequest];
    const rows = kind === 'choice' ? [] : read.rows;
    const job = bigSend(ctx, model.base, { rows, about: field.name });
    await job.hold();
    const out = await ctx.asStep(() => job.use(requests));
    reload(ctx, model);
    await ctx.readSteps(ctx);
    const words = [say('kindNow', { name: field.name, kind: DATA_KINDS[kind].toLowerCase() })];
    const misfits = kind === 'choice' && isList ? 0 : read.misfits;
    if (misfits > 0) words.push(say('misfits', { count: misfits }));
    sayDone(
      ctx,
      wasClash(out.answers) ? say('clash') : [...words, read.unsure].filter(Boolean).join(' '),
      undoable(out),
    );
  } catch (err) {
    ctx.setStatus(say('failed', { why: err.message }));
    reload(ctx, model);
  }
}

/** Whether a cell can have more than one link. Each press changes it over. */
function severalRow(view, field) {
  const isOn = field.link.several === true;
  const run = () => {
    const words = say(isOn ? 'severalOff' : 'severalNow', field);
    void setColumn(view, field, [{ what: 'several', to: !isOn, was: isOn }], words);
  };
  const row = { key: 'data-several', label: say('several'), hint: say('severalHint'), checked: isOn, run };
  return menuRow(view.ctx.doc, row);
}

function kindRows(view, field, body, back) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const toLink = () => {
    const pick = (to) => {
      const go = () => {
        ctx.screen.panels.close();
        void setKind(view, field, 'link', to);
      };
      void askMatch(ctx, model, body, { field, to, go, back });
    };
    void askTable(ctx, model, body, { pick, back });
  };
  const kinds = mk(doc, 'div', 'tk-f-kinds');
  for (const [kind, label] of Object.entries(DATA_KINDS)) {
    const run = () => (kind === 'link' ? toLink() : void setKind(view, field, kind));
    const hint = kind === 'link' && field.link ? field.link.title || untitled() : undefined;
    kinds.append(menuRow(doc, { key: `data-kind-${kind}`, label, hint, checked: field.kind === kind, run }));
  }
  if (field.kind === 'link') return [kinds, severalRow(view, field)];
  if (field.kind !== 'money') return [kinds];
  const pick = mk(doc, 'select', 'tk-o-pick');
  pick.dataset.k = 'data-currency';
  pick.setAttribute('aria-label', say('currency'));
  for (const code of CURRENCIES) {
    const option = mk(doc, 'option', '', `${code}, ${region().nameOf('currency', code)}`);
    option.value = code;
    option.selected = code === field.settings.currency;
    pick.append(option);
  }
  pick.value = field.settings.currency;
  pick.onchange = () =>
    void setColumn(view, field, [{ what: 'currency', to: pick.value, was: field.settings.currency ?? null }]);
  return [kinds, pick];
}

/** The rarer settings of a column, folded away until they are asked for. */
function settingRows(view, field, { widthNow, body, back }) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const { fields } = model;
  const at = fields.indexOf(field);
  const width = waysOf(ctx, model).widths[field.id] ?? null;
  const from = width ?? widthNow();
  const set = (to) => () => void setWidth(view, field, Math.min(WIDTH.most, Math.max(WIDTH.least, to)));
  const move = (before) => () =>
    void setColumn(view, field, [{ what: 'place', to: before ? nameColumn(before) : null }]);
  return [
    menuHeading(doc, say('kind')),
    ...kindRows(view, field, body, back),
    ...choiceRows(view, field),
    menuRow(doc, {
      key: 'data-names-rows',
      label: say('names'),
      hint: say('namesHint'),
      checked: field.names === true,
      run: () => void (field.names || setColumn(view, field, [{ what: 'names', to: true }], say('namesNow', field))),
    }),
    menuHeading(doc, say('width')),
    seg(
      doc,
      say('width'),
      menuRow(doc, { key: 'data-narrower', label: say('narrower'), run: set(from - WIDTH.step) }),
      menuRow(doc, { key: 'data-wider', label: say('wider'), run: set(from + WIDTH.step) }),
      menuRow(doc, {
        key: 'data-width-auto',
        label: say('automatic'),
        checked: width === null,
        run: () => void setWidth(view, field, null),
      }),
    ),
    menuHeading(doc, say('place')),
    menuRow(doc, { key: 'data-left', label: say('left'), disabled: at === 0, run: move(fields[at - 1]) }),
    menuRow(doc, {
      key: 'data-right',
      label: say('right'),
      disabled: at === fields.length - 1,
      run: move(fields[at + 2] ?? null),
    }),
  ];
}

/** Removes a column. The focus goes to the table, because the heading is gone. */
async function removeColumn(view, field) {
  const { ctx, model } = view;
  ctx.screen.panels.close();
  const request = { op: 'remove_column', table: model.id, column: nameColumn(field) };
  await change(ctx, model, [request], say('removed', { name: field.name }));
  nowOf(view).wrap.focus({ preventScroll: true });
}

/** Every column by name, for a narrow screen, where most of the headings are not on it. */
export function openColumns(view, button, how = {}) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const fill = (body) => {
    const { totals } = waysOf(ctx, model);
    for (const [i, field] of model.fields.entries()) {
      const total = model.totals.find(({ column }) => column === field.id && totals[column]);
      const hint = total ? `${totalsFor(field)[total.total]}: ${total.text}` : DATA_KINDS[field.kind];
      const run = () => openColumn(view, field.id, button, { isFresh: true });
      const row = menuRow(doc, { key: `data-pick-${field.id}`, label: field.name, hint, run });
      if (how.from ? field.id === how.from : i === 0) row.dataset.first = '1';
      body.append(row);
    }
    const add = () => openNewColumn(view, button, { isFresh: true });
    body.append(menuRow(doc, { key: 'data-add-another', label: say('addAnother'), run: add }));
  };
  openPanel(view, 'data-column', button, fill, how);
}

/** The panel of one column, from its heading. */
export function openColumn(view, id, button, how = {}) {
  const { ctx, model } = view;
  const { doc } = ctx;
  let isMore = how.isMore === true;
  const widthNow = () => button.closest?.('th')?.offsetWidth || WIDTH.usual;
  const fill = (body) => {
    const field = model.fields.find((f) => f.id === id);
    if (!field) return;
    const { sort, totals } = waysOf(ctx, model);
    const rename = (to, was) => setColumn(view, field, [{ what: 'name', to, was }], say('renamed', { name: to }));
    body.append(saveBox(doc, { key: 'data-name', label: say('name'), value: field.name, save: rename }));
    for (const [i, label] of directions(field).entries()) {
      const rule = sort[0]?.field.id === id ? sort[0] : null;
      const checked = Boolean(rule) && (rule.down === true) === (i === 1);
      const run = () => void setSort(view, field, i === 1);
      const row = menuRow(doc, { key: `data-sort-${i}`, label, checked, run });
      // Not the name, because on a phone that would bring up the keyboard.
      if (i === 0) row.dataset.first = '1';
      body.append(row);
    }
    const filter = () => {
      // The panel opens beside its button first, because the bar is drawn again with the new rule.
      openFilter(view, nowOf(view).bar.querySelector(`[data-k="${filterKey(view)}"]`));
      void addRule(view, field);
    };
    body.append(menuRow(doc, { key: 'data-filter-by', label: say('filterBy'), run: filter }));
    body.append(menuHeading(doc, say('total')));
    const kinds = mk(doc, 'div', 'tk-f-kinds');
    for (const [kind, label] of [[null, say('noTotal')], ...Object.entries(totalsFor(field))]) {
      const run = () => void setTotal(view, field, kind);
      const checked = (totals[id] ?? null) === kind;
      kinds.append(menuRow(doc, { key: `data-total-${kind ?? 'none'}`, label, checked, run }));
    }
    const more = menuRow(doc, {
      key: 'data-more',
      label: say('settings'),
      run: () => {
        isMore = !isMore;
        ctx.screen.fill['data-column']();
      },
    });
    more.setAttribute('aria-expanded', String(isMore));
    body.append(kinds, more);
    if (isMore) body.append(...settingRows(view, field, { widthNow, body, back: () => openColumn(view, id, button, { ...how, isFresh: true, isMore: true }) })); // prettier-ignore
    // On a narrow screen this is the only way to a new column.
    const add = () => openNewColumn(view, button, { isFresh: true });
    if (how.isFresh) {
      const back = () => openColumns(view, button, { ...how, from: id });
      body.append(menuRow(doc, { key: 'data-all-columns', label: say('back'), run: back }));
    }
    body.append(
      menuRow(doc, { key: 'data-column-off', label: say('remove'), run: () => void removeColumn(view, field) }),
      menuRow(doc, { key: 'data-add-another', label: say('addAnother'), run: add }),
    );
  };
  openPanel(view, 'data-column', button, fill, how);
}

/** A new column: its name, and then its kind. */
export function openNewColumn(view, button, how = {}) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const fill = (body) => {
    const input = mk(doc, 'input', 'tk-nm-input');
    Object.assign(input, { type: 'text', autocomplete: 'off', maxLength: 200, placeholder: say('newName') });
    input.value = how.name ?? '';
    Object.assign(input.dataset, { k: 'data-new-name', first: '1' });
    input.setAttribute('aria-label', say('newName'));
    const told = mk(doc, 'p', 'tk-nm-note');
    told.setAttribute('role', 'status');
    const kinds = mk(doc, 'div', 'tk-f-kinds');
    const make = async (kind, to = null) => {
      const name = input.value.trim();
      if (!name) {
        told.textContent = say('nameFirst');
        return void input.focus();
      }
      if (kind === 'link' && !to) {
        const back = () => openNewColumn(view, button, { isFresh: true, name });
        return void askTable(ctx, model, body, { back, pick: (table) => void make(kind, table) });
      }
      ctx.screen.panels.close();
      const currency = kind === 'money' ? usualCurrency(ctx.local.fields) : null;
      const request = { op: 'add_column', table: model.id, name, kind, ...(currency ? { currency } : {}), ...(to ? { to_table: to.table } : {}) }; // prettier-ignore
      await change(ctx, model, [request], say('added', { name }));
    };
    for (const [kind, label] of Object.entries(DATA_KINDS))
      kinds.append(menuRow(doc, { key: `data-new-${kind}`, label, run: () => void make(kind) }));
    input.oninput = () => (input.dataset.typed = '1');
    input.onkeydown = (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return;
      ev.preventDefault();
      void make('text');
    };
    body.append(input, told, menuHeading(doc, say('newKind')), kinds);
  };
  openPanel(view, 'data-column', button, fill, how);
}
