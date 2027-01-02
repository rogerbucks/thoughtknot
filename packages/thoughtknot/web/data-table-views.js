// A data table in the words of a note as a board, a calendar, a schedule, a pivot or a chart (#3542). The rows are made into
// items of a small screen of their own, so the layouts of notes draw them as they draw notes. The table stays the one place
// where they are kept: pressing a row opens the same panel as its number in the table does.

import { barsBy, drawGroups, pickBy } from './data-table-bars.js';
import { letRowsMove } from './data-table-drag.js';
import { lookAgain, modelOf, optionsIn, reload, waysOf } from './data-table-model.js';
import { drawBar } from './data-table-parts.js';
import { openRow } from './data-table-row.js';
import { lostRows, readCell } from './data-table-save.js';
import { openBook } from './field-answers.js';
import { isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { getLayout } from './layout-registry.js';
import { drawPickers } from './layout-pivot.js';
import { canEnd } from './date-fields.js';
import { datesOf, renderDates } from './note-dates.js';
import { inWords, propsOf } from './note-fields-data.js';
import { headGroups } from './note-groups-view.js';
import { measuresOf } from './note-measures.js';
import { arrangeNote, groupsIn, optionsOf, setOptions } from './note-options.js';
import { optionsHome } from './note-views.js';
import { renderPivot } from './note-pivot.js';
import { barButton, keepFocus, mk } from './note-screen-menus.js';
import { isLinkIn } from './row-links.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataViews', {
  reading: 'Reading the rows...',
  again: 'Try again',
  row: 'Row {n}',
  rowOpen: '{name}. Press to open the row.',
  notSaved: 'Not saved yet. Open the row to see why.',
  some: { one: '{count} of {all} rows, by the filter of the table.', other: '{count} of {all} rows, by the filter of the table.' }, // prettier-ignore
  first: 'These are the first {shown} of {count} rows. Sort or filter the table to choose which.',
  tooMany: 'This works with {most} rows at most, and there are {count}. Filter the table to have fewer.',
  undated: {
    one: '{count} more row has no date, and is not shown here.',
    other: '{count} more rows have no date, and are not shown here.',
  },
  empty: 'There are no rows in this table yet.',
  none: 'No row fits the filter of this table.',
  needsChoice: 'A board needs a column with a list to choose from. Add one in the table.',
  needsDate: 'This needs a column with dates. Add one in the table.',
  needsNumber: 'A chart needs a column with numbers. Add one in the table.',
  noneOf: 'No row here has a number in {name}.',
  needsValue: 'The rows are still empty.',
  pickers: 'What this shows',
  lanes: 'Lanes',
  date: 'Date',
  start: 'Starts on',
  end: 'Ends on, or takes',
  oneDay: 'One day each',
  bars: 'Bars show',
  value: '{name}: {text}',
});

/** How many rows each view takes. One that adds up takes all or says that it can't, because a part would look right. */
const MOST = Object.freeze({ board: 500, calendar: 20_000, schedule: 500, pivot: 20_000, chart: 100 });
const IS_WHOLE = Object.freeze({ calendar: true, pivot: true });
const MOST_UNDATED = 100;
const MOST_ON_CARD = 4;
const SOON_MS = 5000;
const SCROLLERS = '.tk-container-body, .tk-sch-scroll, .tk-pv-scroll';

export const DATA_VIEWS = Object.freeze(Object.keys(MOST));

const idOf = (row) => `row-${row.row}`;
const isLanes = ({ kind }) => kind === 'choice';

const isTooMany = ({ count }, as) => Boolean(IS_WHOLE[as]) && count > MOST[as];

/** Asks for as many rows as the views on the screen take. */
function want(model) {
  const needs = [...model.views].filter((one) => !one.isGone()).map(({ as }) => (isTooMany(model, as) ? 1 : MOST[as]));
  model.want = [0, Math.max(1, ...needs) - 1];
}

/** The rows once all that a view needs are here, or those it had before while newer ones are on their way. */
function rowsNow(model, as) {
  const key = [model.turn, model.asAt, model.touched, model.drafts.size].join();
  if (model.fresh === model.turn && model.fields && model.last.get(as)?.key !== key) {
    const need = isTooMany(model, as) ? 0 : Math.min(model.count, MOST[as]);
    const rows = [];
    for (let at = 0; at < need && model.pages.has(at); at += model.page) rows.push(...model.pages.get(at));
    if (rows.length >= need) {
      const { fields, count, all } = model;
      model.last.set(as, { key, rows: rows.slice(0, need), fields, count, all });
    }
  }
  return model.last.get(as) ?? null;
}

/** The columns as fields. What a link says is its value here, because the layouts know nothing of rows elsewhere. */
function itemsOf({ rows, fields }) {
  const name = fields.find((field) => field.names) ?? fields[0];
  const textOf = (field, raw) => (isLinkIn(field, raw) ? readCell(field, raw, true).text : raw);
  return rows.map((row, i) => {
    const values = fields
      .filter((field) => !isEmptyValue(row[field.id]))
      .map((field) => [field.id, textOf(field, row[field.id])]);
    const title = name ? readCell(name, row[name.id], true).text : '';
    const properties_json = Object.fromEntries(values);
    return { id: idOf(row), kind: 'row', role: 'element', title: title || say('row', { n: i + 1 }), properties_json };
  });
}

/** A screen with only these rows in it. What is chosen for the views is the table's own, or that of its dated copy. */
function screenFor(view, { rows, fields: columns }) {
  const { ctx, node, model, as } = view;
  const { local } = ctx;
  const fields = columns.map((field) => ({ ...field, kind: field.kind === 'link' ? 'text' : field.kind }));
  const items = itemsOf({ rows, fields: columns });
  const placements = items.map(({ id }, i) => ({ id, parent_id: node.id, child_id: id, order_idx: i }));
  const { lanes, dates, pivot, measures, totals, sort } = optionsIn(ctx, model);
  // The server has sorted and filtered them already.
  const deltas_json = { lanes, dates, pivot, measures, totals, ...(as === 'schedule' ? { sort } : {}) };
  const maps = Object.fromEntries(['itemsIn', 'datesIn', 'treeItems', 'fieldDrafts', 'lookFor', 'triedOptions', 'blankFields'].map((key) => [key, new Map()])); // prettier-ignore
  const own = {
    ...{ nodes: [node, ...items], placements, fields, edges: [], inkStrokes: [], isCut: null, ...maps },
    noteOptions: [{ target_container_id: node.id, deltas_json }],
    // They are chosen already, by the view that is open or for the place.
    ...{ views: null, dataFrom: null },
    ...{ newItems: new Set(), changedRow: null, cellEdit: null, activeContainerId: view.isFixed ? null : node.id },
    ...{ pivotAt: model.pivotAt, monthIn: model.monthIn, foldedGroups: model.folded },
  };
  openBook({ fields, readProps: propsOf, insideOf: () => [] });
  const open = (id) => openItem(view, id);
  const screen = { ...ctx, local: { ...local, ...own }, rowsOf: ctx, selectItem: open, openNote: open };
  return Object.assign(screen, { renderStage: view.drawNow, canEditWords: () => false });
}

function openItem(view, id) {
  const { ctx, model } = view;
  const el = view.marks.get(id);
  const { rows } = model.last.get(view.as);
  const at = rows.findIndex((row) => idOf(row) === id);
  // A second press, as in a double one, leaves it open.
  const isOpen = ctx.screen.panels.current() === 'data-row' && ctx.local.dataPanel === el?.dataset.k;
  if (at < 0 || !el || isOpen || ctx.inkController?.getState().drawMode) return;
  openRow(view, el, { row: rows[at].row, at });
}

/** What was drawn as items of a note is no note: it can't be chosen, dragged or linked, and a press opens the row. */
function markRows(view, body) {
  view.marks.clear();
  const waiting = new Set([...view.model.drafts.values()].map(idOf));
  for (const el of body.querySelectorAll('[data-node-id], [data-names]')) {
    const id = el.dataset.nodeId ?? el.dataset.names;
    delete el.dataset.nodeId;
    delete el.dataset.names;
    el.dataset.k = `data-item-${view.nth}-${view.marks.has(id) ? `${view.marks.size}-` : ''}${id}`;
    if (!view.marks.has(id)) view.marks.set(id, el);
    el.classList.add('tk-dtv-item');
    el.dataset.item = id;
    if (waiting.has(id)) el.append(mk(view.ctx.doc, 'span', 'tk-f-why', say('notSaved')));
    if (el.tagName === 'BUTTON') continue;
    el.setAttribute('role', 'button');
    el.onkeydown = (ev) => {
      if (ev.target !== el || !['Enter', ' '].includes(ev.key)) return;
      ev.preventDefault();
      ev.stopPropagation();
      openItem(view, id);
    };
    if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', say('rowOpen', { name: el.textContent }));
  }
  for (const el of body.querySelectorAll('[data-place]')) delete el.dataset.place;
}

function card(ctx, item, lanes) {
  const { doc, local } = ctx;
  const el = mk(doc, 'article', 'tk-element tk-dtv-card');
  el.dataset.nodeId = item.id;
  el.tabIndex = 0;
  el.append(mk(doc, 'span', 'tk-element-title', item.title));
  const values = item.properties_json;
  const own = local.fields.filter((field) => field !== lanes && Object.hasOwn(values, field.id));
  const more = own.map((field) => ({ name: field.name, text: inWords(field, values[field.id]) }));
  // The first column is the title already.
  for (const one of more.filter(({ text }) => text && text !== item.title).slice(0, MOST_ON_CARD))
    el.append(mk(doc, 'span', 'tk-dtv-value', say('value', one)));
  el.onclick = (ev) => {
    ev.stopPropagation();
    ctx.selectItem(item.id);
  };
  return el;
}

function drawBoard(ctx, { node, places, nodesById, pick, isCut }) {
  const { doc, local } = ctx;
  const all = local.fields.filter(isLanes);
  if (all.length === 0) return say('needsChoice');
  const [own] = local.noteOptions;
  const lanes = all.find(({ id }) => id === own.deltas_json.lanes) ?? all[0];
  own.deltas_json.lanes = lanes.id;
  pick('lanes', say('lanes'), lanes.id, all, (id) => ({ lanes: id }));
  const shown = arrangeNote(ctx, node.id, { places, nodesById, layout: 'board' });
  const body = mk(doc, 'div', 'tk-container-body layout-body-board');
  for (const item of getLayout('board').compute({ placements: shown }).items) {
    const slot = mk(doc, 'div', 'tk-slot');
    slot.append(card(ctx, nodesById.get(item.child_id), lanes));
    body.append(slot);
  }
  headGroups(ctx, node.id, body, groupsIn(ctx, node.id) ?? []);
  // Of a part, they would look right and be wrong.
  if (isCut) for (const el of body.querySelectorAll('.tk-g-totals, .tk-g-count')) el.remove();
  return [body];
}

function drawDated(ctx, { node, places, nodesById, pick, as }) {
  const { fields, nodes } = ctx.local;
  const days = fields.filter(({ kind }) => kind === 'date');
  if (days.length === 0) return say('needsDate');
  const now = datesOf(ctx, node.id, nodes.slice(1));
  pick('start', as === 'schedule' ? say('start') : say('date'), now.start.id, days, (start, { dates }) => ({ dates: { ...dates, start } })); // prettier-ignore
  if (as === 'schedule') {
    const ends = [{ id: '', name: say('oneDay') }, ...fields.filter((field) => canEnd(field) && field !== now.start)];
    pick('end', say('end'), now.end?.id ?? '', ends, (end, { dates }) => ({ dates: { ...dates, end: end || null } }));
  }
  const isBare = ({ child_id: id }) => isEmptyValue(nodesById.get(id).properties_json[now.start.id]);
  const left = new Set(places.filter(isBare).slice(MOST_UNDATED));
  const shown = places.filter((place) => !left.has(place));
  const drawn = renderDates(ctx, node, { mode: as, items: shown }, nodesById);
  return [drawn, ...(left.size > 0 ? [mk(ctx.doc, 'p', 'tk-embed-say', say('undated', { count: left.size }))] : [])];
}

function drawPivot(ctx, { node, places, nodesById }) {
  const isBare = [...nodesById.values()].every(({ properties_json: values }) => Object.keys(values).length === 0);
  return isBare ? say('needsValue') : [renderPivot(ctx, node, { items: places }, nodesById)];
}

function drawBars(ctx, { view, node, places, nodesById, pick, drawChart }) {
  const numbers = ctx.local.fields.filter(({ kind }) => isNumberKind(kind));
  const axis = barsBy(ctx, chartOf(ctx, node));
  view.hasGroups = axis !== null;
  pickBy(ctx, axis, pick);
  if (axis) {
    const size = measuresOf(ctx, node.id, [...nodesById.values()]).size ?? numbers[0] ?? null;
    return drawGroups(view, ctx, { axis, size, how: chartOf(ctx, node).how, numbers, pick });
  }
  if (numbers.length === 0) return say('needsNumber');
  const { size } = measuresOf(ctx, node.id, [...nodesById.values()]);
  if (!size) return say('needsValue');
  pick('size', say('bars'), size.id, numbers, (id, { measures }) => ({ measures: { ...measures, size: id } }));
  const isIt = (item) => {
    const { fits, empty } = readValue(size, item.properties_json[size.id]);
    return fits && !empty;
  };
  // The chart of a note would take the next number, and the list above would name another.
  if (![...nodesById.values()].some(isIt)) return say('noneOf', size);
  const drawn = drawChart({ ctx, node, places, nodesById, callbacks: { onSelect: ctx.selectItem } });
  // The list above says which number it is, where there is one.
  return ctx.local.activeContainerId ? drawn.slice(-1) : drawn;
}

const chartOf = (ctx, node) => optionsOf(ctx, node.id).measures;

const DRAWS = { board: drawBoard, calendar: drawDated, schedule: drawDated, pivot: drawPivot, chart: drawBars };

/** What a view shows, with the choices for it above. Words alone say what is missing. */
function drawRows(view, got) {
  const { ctx, node, as } = view;
  const screen = screenFor(view, got);
  view.screen = screen;
  const [, ...items] = screen.local.nodes;
  const pickers = [];
  const changes = {};
  const pick = (key, label, value, fields, change) => {
    pickers.push({ key, label, value, options: fields.map(({ id, name }) => [id, name]) });
    changes[key] = change;
  };
  const nodesById = new Map(items.map((item) => [item.id, item]));
  const job = { view, node, as, places: screen.local.placements, nodesById, pick };
  Object.assign(job, { drawChart: view.drawChart, isCut: got.count > got.rows.length });
  const drawn = DRAWS[as](screen, job);
  const parts = typeof drawn === 'string' ? [mk(ctx.doc, 'p', 'tk-embed-say', drawn)] : drawn;
  if (view.isFixed || pickers.length === 0) return parts;
  const onSet = (key, value) => {
    if (as === 'calendar') view.model.monthIn.clear();
    void setOptions(ctx, node.id, (kept) => changes[key](value, kept));
  };
  const make = (tag, cls, text) => mk(ctx.doc, tag, cls, text);
  const bar = drawPickers(make, pickers, { onSet });
  bar.setAttribute('aria-label', say('pickers'));
  return [bar, ...parts];
}

/** What to say about how many rows there are, or nothing when all of them show. */
function aboutRows(view, { count, all }) {
  const { ctx, model, as } = view;
  const isFiltered = waysOf(ctx, model).filter.rules.length > 0 && count < all;
  return [
    isFiltered && count > 0 && say('some', { count, all }),
    count > MOST[as] && !IS_WHOLE[as] && !view.hasGroups && say('first', { shown: MOST[as], count }),
  ].filter(Boolean);
}

/** With `isTold` it is about the table, and what is drawn stays while its rows are the same. */
function drawAll(view, { isTold = false } = {}) {
  const { ctx, model, wrap, state, body, as } = view;
  const { doc } = ctx;
  const line = (text) => mk(doc, 'p', 'tk-embed-say', text);
  const got = rowsNow(model, as);
  if (view.isOpen) drawBar(view);
  state.textContent = '';
  state.append(...lostRows(ctx, model, view));
  if (model.why) {
    const run = () => reload(ctx, model);
    const text = say('again');
    state.append(line(model.why), barButton(doc, { key: `data-view-again-${view.nth}`, label: text, text, run }));
  }
  if (!got && !model.why && body.children.length === 0) body.append(line(say('reading')));
  want(model);
  if (!got) return;
  const isSame = got.key === view.drawnKey;
  // Only its name is kept: the rows go when the vault is left.
  view.drawnKey = got.key;
  const about = () => state.append(...aboutRows(view, got).map(line));
  if (isTold && isSame) return void about();
  const { count, all } = got;
  const [was] = body.querySelectorAll(SCROLLERS);
  const at = was && { scrollLeft: was.scrollLeft, scrollTop: was.scrollTop };
  keepFocus(doc, wrap, () => {
    body.textContent = '';
    if (count === 0) body.append(line(say(all > 0 ? 'none' : 'empty')));
    else if (isTooMany(got, as)) body.append(line(say('tooMany', { most: MOST[as], count })));
    else body.append(...drawRows(view, got));
    markRows(view, body);
  });
  // Once it is drawn, because bars for groups cover all rows.
  about();
  const [now] = body.querySelectorAll(SCROLLERS);
  if (now && at) Object.assign(now, at);
}

/** `drawChart` draws the bars, as for a note. `kept` names the dated copy that the place is frozen on. */
export function renderDataView(ctx, node, { as, nth = 0, isFixed = false, kept = null, drawChart }) {
  const { doc } = ctx;
  const model = modelOf(ctx, node.id, kept, { isWhole: true });
  const parts = ['tk-dtv', 'tk-dt-bar', 'tk-dt-why', 'tk-dtv-state', 'tk-dtv-body'];
  const [wrap, bar, live, state, body] = parts.map((cls) => mk(doc, 'div', cls));
  live.setAttribute('role', 'status');
  wrap.tabIndex = -1;
  // On its own screen the filter and the order are above it, as they are above the table.
  const isOpen = ctx.local.activeContainerId === optionsHome(ctx, node.id) && !kept;
  wrap.append(...(isOpen ? [bar] : []), live, state, body);
  const view = {
    ctx,
    node,
    model,
    as,
    nth,
    isFixed,
    isOpen,
    drawChart,
    wrap,
    bar,
    live,
    state,
    body,
    marks: new Map(),
  };
  // A press that has begun ends on what it began on.
  const told = () => drawAll(view, { isTold: true });
  view.draw = () => (ctx.local.press ? void ctx.local.press.then(told) : told());
  view.drawNow = () => drawAll(view);
  view.rows = () => model.last.get(as)?.rows ?? [];
  letRowsMove(view);
  // Two presses on a row are about the row, and don't open the table.
  body.ondblclick = (ev) => ev.stopPropagation();
  // Else they would be about the table as a whole, which is the item of the note here.
  wrap.onkeydown = (ev) => {
    if (['Delete', 'Backspace'].includes(ev.key)) ev.stopPropagation();
  };
  const born = Date.now();
  let wasThere = false;
  view.isGone = () => {
    wasThere ||= wrap.isConnected;
    return !wrap.isConnected && (wasThere || Date.now() - born > SOON_MS);
  };
  model.views.add(view);
  want(model);
  lookAgain(ctx, model);
  view.drawNow();
  return wrap;
}
