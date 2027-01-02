// Scatter, Blocks by size, Hill and Dashboard (#3654): which fields they go by, what the items have in them, and what
// letting go on the hill does. Totals are worked out each time, and only the choice of fields is kept with the note.

import { blocksOf, placesIn, placesOn, scaleOf, stepAt } from './amounts.js';
import { canHaveFields, formulaOf, isCurrencyFromItem, isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { renderChartLayout } from './container-render-views.js';
import { boxOf } from './item-size.js';
import { renderBlocksLayout, renderDashboardLayout, renderHillLayout, renderScatterLayout } from './layout-measures.js';
import { fieldForItem, mixedCurrencyBanner, mixedCurrencyNotesIn, scopeToPrimaryCurrency } from './money-groups.js';
import { makeField } from './note-field-add.js';
import { chartRows, styledChart } from './note-chart-style.js';
import { fieldsFor, hasFormula, inWords, isShort, rawOf } from './note-fields-data.js';
import { untitled } from './common-words.js';
import { counted, setOnMany } from './note-many.js';
import { countedIn, itemsIn, optionsOf, saveOptions, setOptions } from './note-options.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { isFromRight } from './note-way.js';
import { totalOf } from './note-totals.js';
import { canKeep } from './record-facts.js';
import { region } from './region.js';
import { placesShown } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-measures', {
  across: 'From side to side',
  up: 'From bottom to top',
  size: 'Size by',
  chart: 'Show the amounts of',
  needBar: 'Items need a number to have a bar, such as a cost.',
  noBar: { one: '{count} item has no {name}', other: '{count} items have no {name}' },
  hill: 'How far, by',
  progress: 'Progress',
  amount: 'Amount',
  amountMore: 'Amount {nth}',
  pair: '{name}: {text}',
  both: '{first}, {second}',
  share: '{text}, {share}',
  needOne: 'Items need a number to have a size, such as a cost.',
  needTwo: 'Items need two numbers to stand here, such as a cost and a score.',
  addOne: 'Add a number field',
  noFields: 'There is no field with numbers yet.',
  set: 'Set {name} to {text}',
  clear: 'Clear {name}',
  didSet: 'Set {name} to {text} on {items}.',
  didClear: 'Cleared {name} on {items}.',
  formula: '{name} is worked out by a formula',
  noField: 'This has no fields',
  noFact: 'This kind of record has no {name}',
  heading: 'How far along the hill',
  none: 'Not started',
  items: 'Items',
  checked: 'Checked',
  ofAll: '{part} of {all}',
  average: 'Average {name}',
  leftOut: { one: '{count} does not fit', other: '{count} do not fit' },
  short: 'There are no totals, because not all items are loaded.',
});

const MODES = ['chart', 'scatter', 'blocks', 'hill', 'dashboard'];
export const isMeasured = (mode) => MODES.includes(mode);
/** More blocks than these can't be told apart, so the smallest ones are one block. */
const MOST_BLOCKS = 60;
const WIDE = 2;
const NARROW = 0.9;
const MOST_TOTALS = 8;
const MOST_FACTS = 3;
const HILL_STEPS = [0, 25, 50, 75, 100];

const hasVal = (node, field) => !isEmptyValue(rawOf(node, field));

/** The number that an item has in a field, or null. `value` is only for a picture, and never for a total. */
function numberIn(node, field) {
  if (!field || !canHaveFields(node)) return null;
  const { empty, fits, value } = readValue(fieldForItem(field, node), rawOf(node, field));
  const size = Number(value);
  return empty || !fits || !Number.isFinite(size) ? null : size;
}

const isPercent = ({ kind }) => kind === 'percent';

/** The fields with numbers that the items have, those of most items first, and after them the others there are. */
function numbersFor(ctx, nodes) {
  const own = nodes.filter(canHaveFields);
  const count = (field) => own.filter((node) => numberIn(node, field) !== null).length;
  const used = fieldsFor(ctx, own).filter(({ kind }) => isNumberKind(kind));
  const sorted = used.map((field) => [field, count(field)]).sort((a, b) => b[1] - a[1]);
  return sorted.map(([field]) => field);
}

/** All items of a note, also those that its filter leaves out, so that filtering never changes what it goes by. */
function nodesIn({ local }, id) {
  const all = itemsIn({ local }, id);
  if (all.length > 0) return all;
  const ids = new Set(placesShown(local, id).map((p) => p.child_id));
  return local.nodes.filter((node) => ids.has(node.id));
}

/** Which fields a note goes by here. Without a choice they are taken from what its items have. */
export function measuresOf(ctx, id, nodes = nodesIn(ctx, id)) {
  const kept = optionsOf(ctx, id).measures;
  const all = ctx.local.fields.filter(({ kind }) => isNumberKind(kind));
  const find = (key) => all.find((field) => field.id === kept[key]) ?? null;
  const used = numbersFor(ctx, nodes);
  const across = find('across') ?? used.find((field) => field.id !== kept.up) ?? null;
  const up = find('up') ?? used.find((field) => field !== across) ?? null;
  const percents = all.filter(isPercent);
  // Its name was stored in the language of the day it was made.
  const names = say.everywhere('progress').flatMap((name) => name?.toLowerCase() ?? []);
  const named = percents.find(({ name }) => names.includes(name.toLowerCase()));
  return {
    all,
    ...{ across, up },
    size:
      find('size') ?? used.find(({ kind }) => kind === 'money') ?? used.find((f) => !isPercent(f)) ?? used[0] ?? null,
    hill: percents.find((field) => field.id === kept.hill) ?? used.find(isPercent) ?? named ?? null,
  };
}

const valueText = (node, field) => inWords(field, rawOf(node, field), node);
const pairText = (node, field) => say('pair', { name: field.name, text: valueText(node, field) });

/** What says that a number is missing, with the way to add one. */
function needs(ctx, note, { text, keys }) {
  const { doc } = ctx;
  const box = mk(doc, 'div', 'tk-dates-none tk-measure-needs');
  box.append(mk(doc, 'p', '', text));
  if (!ctx.userApi()) return box;
  // One step of Undo, so that a field that was not meant goes with one press.
  const add = () =>
    ctx.screen.run(async () => {
      const taken = new Set(ctx.local.fields.map(({ name }) => name.trim().toLowerCase()));
      const chosen = {};
      for (const key of keys) {
        let name = say('amount');
        for (let nth = 2; taken.has(name.toLowerCase()); nth += 1) name = say('amountMore', { nth });
        taken.add(name.toLowerCase());
        chosen[key] = (await makeField(ctx, { name, kind: 'number' })).id;
      }
      await saveOptions(ctx, note.id, ({ measures }) => ({ measures: { ...measures, ...chosen } }));
    });
  box.append(barButton(doc, { key: `measure-add-${note.id}`, label: say('addOne'), text: say('addOne'), run: add }));
  return box;
}

function scatterFor(ctx, note, items, how) {
  const { across, up } = measuresOf(ctx, note.id);
  if (!across || !up) {
    const keys = ['across', 'up'].filter((key) => !{ across, up }[key]);
    const wrap = renderScatterLayout(ctx.doc, { items: [], places: [], axes: [], rest: items }, how);
    wrap.insertBefore(needs(ctx, note, { text: say('needTwo'), keys }), wrap.firstChild);
    return wrap;
  }
  const allNodes = items.map((item) => item.node);
  const scopedAcross = scopeToPrimaryCurrency(across, allNodes, { hasValue: hasVal });
  const scopedUp = scopeToPrimaryCurrency(up, allNodes, { hasValue: hasVal });
  const allowedAcross = new Set(scopedAcross.nodes);
  const allowedUp = new Set(scopedUp.nodes);
  const scopedItems = items.filter(({ node }) => allowedAcross.has(node) && allowedUp.has(node));
  const at = new Map(scopedItems.map((item) => [item, [numberIn(item.node, across), numberIn(item.node, up)]]));
  const isIn = (item) => at.get(item).every((value) => value !== null);
  const shown = scopedItems.filter(isIn);
  const words = ({ node }) => say('both', { first: pairText(node, across), second: pairText(node, up) });
  const axisFields = [
    isCurrencyFromItem(across) && scopedAcross.active
      ? { ...across, settings: { ...across.settings, currency: scopedAcross.active } }
      : across,
    isCurrencyFromItem(up) && scopedUp.active ? { ...up, settings: { ...up.settings, currency: scopedUp.active } } : up,
  ];
  const scales = axisFields.map((field, i) =>
    scaleOf(
      shown.map((item) => at.get(item)[i]),
      { most: isPercent(field) ? 100 : 0 },
    ),
  );
  const axes = axisFields.map((field, i) => ({
    name: field.name,
    marks: scales[i].marks.map((mark) => ({ at: scales[i].at(mark), text: inWords(field, String(mark)) })),
  }));
  const points = shown.map((item) => at.get(item).map((value, i) => scales[i].at(value)));
  const data = {
    items: shown.map((item) => ({ ...item, words: words(item) })),
    places: placesIn(points),
    axes,
    rest: scopedItems.filter((item) => !isIn(item)),
  };
  const wrap = renderScatterLayout(ctx.doc, data, how);
  for (const warning of [scopedAcross.warning, scopedUp.warning].filter(Boolean).toReversed())
    wrap.insertBefore(mixedCurrencyBanner(ctx.doc, warning), wrap.firstChild);
  return wrap;
}

function blocksFor(ctx, note, items, how) {
  const { size: field } = measuresOf(ctx, note.id);
  if (!field) {
    const data = { name: '', items: [], wide: [], narrow: [], others: 0, rest: items };
    const wrap = renderBlocksLayout(ctx.doc, data, how);
    wrap.insertBefore(needs(ctx, note, { text: say('needOne'), keys: ['size'] }), wrap.firstChild);
    return wrap;
  }
  const scoped = scopeToPrimaryCurrency(
    field,
    items.map((item) => item.node),
    { hasValue: hasVal },
  );
  const allowed = new Set(scoped.nodes);
  const scopedItems = items.filter(({ node }) => allowed.has(node));
  const sizes = new Map(scopedItems.map((item) => [item, numberIn(item.node, field) ?? 0]));
  // A size can't be zero or less, so those stand apart with their amount.
  const shown = scopedItems.filter((item) => sizes.get(item) > 0).sort((a, b) => sizes.get(b) - sizes.get(a));
  const all = shown.reduce((sum, item) => sum + sizes.get(item), 0);
  const others = shown.length > MOST_BLOCKS ? shown.length - MOST_BLOCKS + 1 : 0;
  const drawn = shown.slice(0, shown.length - others).map((item) => sizes.get(item));
  if (others > 0) drawn.push(shown.slice(-others).reduce((sum, item) => sum + sizes.get(item), 0));
  const share = (item) => region().percentOf100(String(Math.round((sizes.get(item) / all) * 100)));
  const data = {
    name: field.name,
    items: shown.map((item) => ({
      ...item,
      words: say('share', { text: valueText(item.node, field), share: share(item) }),
    })),
    wide: blocksOf(drawn, WIDE),
    narrow: blocksOf(drawn, NARROW),
    others,
    rest: scopedItems.filter((item) => sizes.get(item) <= 0),
  };
  const wrap = renderBlocksLayout(ctx.doc, data, how);
  if (scoped.warning) wrap.insertBefore(mixedCurrencyBanner(ctx.doc, scoped.warning), wrap.firstChild);
  return wrap;
}

function hillFor(ctx, note, items, how) {
  const { hill: field } = measuresOf(ctx, note.id);
  const scoped = field
    ? scopeToPrimaryCurrency(
        field,
        items.map((item) => item.node),
        { hasValue: hasVal },
      )
    : null;
  const allowed = scoped ? new Set(scoped.nodes) : null;
  const scopedItems = allowed ? items.filter(({ node }) => allowed.has(node)) : items;
  const at = new Map(scopedItems.map((item) => [item, numberIn(item.node, field)]));
  const shown = scopedItems.filter((item) => at.get(item) !== null).sort((a, b) => at.get(a) - at.get(b));
  const data = {
    name: field?.name ?? say('progress'),
    items: shown.map((item) => ({ ...item, words: valueText(item.node, field) })),
    places: placesOn(shown.map((item) => at.get(item))),
    rest: scopedItems.filter((item) => at.get(item) === null),
  };
  const wrap = renderHillLayout(ctx.doc, data, how);
  if (scoped?.warning) wrap.insertBefore(mixedCurrencyBanner(ctx.doc, scoped.warning), wrap.firstChild);
  return wrap;
}

/** The totals of a note: how many there are and are checked, then each field with numbers. */
function totalsOf(ctx, nodes, fields) {
  const { number, percentOf100 } = region();
  const checked = nodes.filter((node) => node.trust_status === 'official').length;
  const share = nodes.length > 0 ? (checked / nodes.length) * 100 : 0;
  const totals = [
    { name: say('items'), text: number(nodes.length) },
    { name: say('checked'), text: say('ofAll', { part: checked, all: nodes.length }), share },
  ];
  for (const field of fields) {
    // Percents don't add up to anything.
    const how = isPercent(field) ? 'average' : 'sum';
    const { text, leftOut, size } = totalOf(field, how, nodes);
    if (!text) continue;
    const name = isPercent(field) ? say('average', { name: field.name }) : field.name;
    const shown = isPercent(field) ? percentOf100(String(Math.round(size))) : text;
    const more = leftOut > 0 ? say('leftOut', { count: leftOut }) : '';
    totals.push({ name, text: shown, more, share: isPercent(field) ? size : null });
  }
  return totals.slice(0, MOST_TOTALS);
}

function dashboardFor(ctx, note, items, how) {
  const nodes = countedIn(ctx, note.id, items.map(({ node }) => node)); // prettier-ignore
  const fields = numbersFor(ctx, nodesIn(ctx, note.id));
  const hill = fields.find(isPercent);
  const isCut = isShort(ctx, note.id);
  const data = {
    totals: isCut || nodes.length === 0 ? [] : totalsOf(ctx, nodes, fields),
    items: items.map((item) => ({
      ...item,
      facts: fields
        .filter((field) => canHaveFields(item.node) && valueText(item.node, field))
        .slice(0, MOST_FACTS)
        .map((field) => ({ name: field.name, text: valueText(item.node, field) })),
      share: hill ? numberIn(item.node, hill) : null,
    })),
  };
  const wrap = renderDashboardLayout(ctx.doc, data, how);
  for (const warning of mixedCurrencyNotesIn(fields, nodes, { hasValue: hasVal }).toReversed())
    wrap.insertBefore(mixedCurrencyBanner(ctx.doc, warning), wrap.firstChild);
  if (isCut) wrap.insertBefore(mk(ctx.doc, 'p', 'tk-linked-say', say('short')), wrap.firstChild);
  return wrap;
}

/** A bar for each item, as long as its amount. What has no number has no bar, and is counted under them. */
function chartFor(ctx, note, items, { callbacks }) {
  const { doc } = ctx;
  const wrap = mk(doc, 'div', 'tk-chart');
  const { size: field } = measuresOf(ctx, note.id);
  const styled = styledChart(doc, {
    ...{ title: note.title, field, isCut: isShort(ctx, note.id), measures: optionsOf(ctx, note.id).measures },
    nodes: countedIn(ctx, note.id, items.map(({ node }) => node)), // prettier-ignore
    fields: fieldsFor(ctx, nodesIn(ctx, note.id).filter(canHaveFields)),
  });
  if (styled) return styled;
  if (!field) {
    wrap.append(needs(ctx, note, { text: say('needBar'), keys: ['size'] }));
    return wrap;
  }
  const scoped = scopeToPrimaryCurrency(
    field,
    items.map((item) => item.node),
    { hasValue: hasVal },
  );
  const allowed = new Set(scoped.nodes);
  const scopedItems = items.filter(({ node }) => allowed.has(node));
  const points = scopedItems.flatMap(({ node }) => {
    const value = numberIn(node, field);
    if (value === null) return [];
    return [{ nodeId: node.id, label: node.title || untitled(), value, text: valueText(node, field) }];
  });
  const maxVal = points.reduce((most, { value }) => Math.max(most, Math.abs(value)), 0) || 1;
  const none = scopedItems.length - points.length;
  if (scoped.warning) wrap.append(mixedCurrencyBanner(doc, scoped.warning));
  wrap.append(
    mk(doc, 'p', 'tk-chart-name', field.name),
    renderChartLayout(doc, { points, maxVal }, { callbacks: { onSelect: callbacks.onPick } }),
  );
  if (none > 0) wrap.append(mk(doc, 'p', 'tk-chart-none', say('noBar', { count: none, name: field.name })));
  return wrap;
}

const DRAW = Object.freeze({
  chart: chartFor,
  scatter: scatterFor,
  blocks: blocksFor,
  hill: hillFor,
  dashboard: dashboardFor,
});

/** Draws a note by the amounts of its items. */
export function renderMeasures(ctx, note, { mode, items: places }, nodesById) {
  const isDrawing = () => ctx.inkController?.getState().drawMode;
  const callbacks = {
    canChange: Boolean(ctx.userApi()),
    onPick: (id) => void (isDrawing() || ctx.selectItem(id)),
    onOpen: (id) => void (isDrawing() || ctx.openNote(id)),
  };
  const items = places
    .map((placement) => ({ placement, node: nodesById.get(placement.child_id) }))
    .filter(({ node }) => node);
  return DRAW[mode](ctx, note, items, { callbacks });
}

/** Whether the pointer is on the hill that these items are in, or on its tray. */
export const isOnHill = (what, under) =>
  Boolean(what.from) && under?.closest?.('.tk-hill')?.closest('[data-node-id]')?.dataset.nodeId === what.from;

/** How far along the hill the pointer is, or null for the tray. */
export function hillUnder(what, under, x) {
  if (!isOnHill(what, under)) return null;
  const spot = { isWide: false, isAfter: true, isDeeper: false };
  const tray = under.closest('.tk-measure-tray');
  if (tray) return { ...spot, lit: tray, box: boxOf(tray), hill: { value: null } };
  const map = under.closest('.tk-hill-map');
  if (!map) return null;
  const box = map.querySelector('.tk-hill-land').getBoundingClientRect();
  const along = (x - box.left) / (box.width || 1);
  return { ...spot, lit: map, box: boxOf(map), hill: { value: stepAt(isFromRight(map) ? 1 - along : along) } };
}

function whyNot(field, nodes) {
  if (nodes.some((node) => !canHaveFields(node))) return say('noField');
  if (field && nodes.some((node) => !canKeep(node, field))) return say('noFact', { name: field.name });
  const isWorked = field && (formulaOf(field) || nodes.some((node) => hasFormula(node, field)));
  return isWorked ? say('formula', { name: field.name }) : null;
}

/** Sets how far these items are. The first one makes the field, and from then on the note keeps to it. */
async function setFar(ctx, { nodes, from }, value) {
  const now = measuresOf(ctx, from).hill;
  const field = now ?? (await makeField(ctx, { name: freeName(ctx), kind: 'percent' }));
  if (optionsOf(ctx, from).measures.hill !== field.id)
    await saveOptions(ctx, from, ({ measures }) => ({ measures: { ...measures, hill: field.id } }), { isFound: true });
  const items = counted(nodes.length);
  const text = value === null ? '' : inWords(field, String(value));
  const said = say(value === null ? 'didClear' : 'didSet', { name: field.name, text, items });
  return setOnMany(ctx, nodes, field, () => value, said);
}

/** A name that no other field has, also where Progress is one of another kind. */
function freeName({ local }) {
  const taken = new Set(local.fields.map(({ name }) => name.trim().toLowerCase()));
  let name = say('progress');
  for (let nth = 2; taken.has(name.toLowerCase()); nth += 1) name = `${say('progress')} ${nth}`;
  return name;
}

/** What letting go on the hill does, in words. */
export function dropOnHill(ctx, what, { hill: { value } }) {
  const { nodes, from } = what;
  const { hill: field } = measuresOf(ctx, from);
  const why = whyNot(field, nodes);
  if (why) return { say: why, run: null };
  if (nodes.every((node) => numberIn(node, field) === value)) return null;
  const name = field?.name ?? say('progress');
  const label =
    value === null ? say('clear', { name }) : say('set', { name, text: region().percentOf100(String(value)) });
  return { say: label, run: () => setFar(ctx, what, value) };
}

/** The steps along the hill in the menu of an item, for what a drag does. */
export function hillRows(ctx, body, { el, node, from, run }) {
  const { doc } = ctx;
  if (!el?.closest?.('.tk-hill') || !ctx.userApi()) return;
  const { hill: field } = measuresOf(ctx, from);
  if (whyNot(field, [node])) return;
  const now = numberIn(node, field);
  const seg = mk(doc, 'div', 'tk-nm-seg tk-box-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('heading'));
  for (const value of [...HILL_STEPS, null]) {
    const label = value === null ? say('none') : region().percentOf100(String(value));
    const go = () => (value === now ? undefined : run(() => setFar(ctx, { nodes: [node], from }, value)));
    seg.append(menuRow(doc, { key: `item-hill-${value ?? 'none'}`, label, checked: value === now, run: go }));
  }
  body.append(menuHeading(doc, say('heading')), seg);
}

const PARTS = Object.freeze({
  chart: ['size'],
  scatter: ['across', 'up'],
  blocks: ['size'],
  hill: ['hill'],
  dashboard: [],
});

/** Which fields a note goes by, under the layouts in the picker. */
export function measureRows(ctx, body, note, mode) {
  const { doc } = ctx;
  const now = measuresOf(ctx, note.id);
  const counts =
    mode === 'chart' &&
    chartRows(doc, body, {
      ...{ measures: optionsOf(ctx, note.id).measures, amount: now.size },
      fields: fieldsFor(ctx, nodesIn(ctx, note.id).filter(canHaveFields)),
      set: (change) => setOptions(ctx, note.id, ({ measures }) => ({ measures: { ...measures, ...change } })),
    });
  for (const key of PARTS[mode]) {
    const fields = key === 'hill' ? now.all.filter(isPercent) : now.all;
    body.append(menuHeading(doc, say(mode === 'chart' ? 'chart' : key)));
    if (counts) body.append(counts);
    else if (fields.length === 0) body.append(mk(doc, 'p', 'tk-nm-note', say('noFields')));
    for (const field of fields) {
      // The one that is on the other side changes places with it.
      const other = { across: 'up', up: 'across' }[key];
      const swap = other && now[other] === field ? { [other]: now[key]?.id ?? null } : {};
      const change = ({ measures }) => ({ measures: { ...measures, [key]: field.id, ...swap } });
      const run = () => void setOptions(ctx, note.id, change);
      const checked = now[key] === field && !counts?.isChosen;
      body.append(menuRow(doc, { key: `measure-${key}-${field.id}`, label: field.name, checked, run }));
    }
  }
}
