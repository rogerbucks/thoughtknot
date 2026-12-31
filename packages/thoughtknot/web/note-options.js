// How a note shows its items: which columns, how wide, and in what order (#3346). It is the note's own setting, the same
// for everyone who opens it, and it is kept beside the note, so changing it takes no check off. Fields go by their id, so
// renaming one changes nothing here.

import { dayOf, isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { fieldsFor, rawOf } from './note-fields-data.js';

const OWNER = 'app:options';
const VERSION = 1;
export const WIDTH = Object.freeze({ least: 64, most: 800, usual: 160, step: 40 });

export const NAME = Object.freeze({ id: 'name', name: 'Name', kind: 'text' });
export const CHECKED = Object.freeze({ id: 'checked', name: 'Checked', kind: 'yesno', isFixed: true });

const parse = (raw) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) || {};
  } catch {
    return {};
  }
};

export async function readOptions(ctx) {
  const out = await ctx.api(`${ctx.coreBase()}/view-overrides?owner_id=${encodeURIComponent(OWNER)}&limit=1000`);
  return (out?.view_overrides || []).filter((row) => row.owner_id === OWNER);
}

const isId = (x) => typeof x === 'string' && x !== '';
const tidied = new WeakMap();

/** What is stored, without anything that can't be read. */
function tidy({ columns, widths, sort }) {
  const wide = Object.entries(widths ?? {}).filter(([, w]) => Number.isFinite(w));
  return {
    columns: Array.isArray(columns) ? columns.filter(isId) : null,
    widths: Object.fromEntries(wide.map(([id, w]) => [id, Math.min(WIDTH.most, Math.max(WIDTH.least, w))])),
    sort: Array.isArray(sort) ? sort.filter((one) => isId(one?.field)) : [],
  };
}

const rowOf = ({ local }, id) => local.noteOptions.find((row) => row.target_container_id === id);
const triedKey = (ctx, id) => `${ctx.coreBase()}/${id}`;

/** The settings of a note. `columns` is null while it shows every field its items have. */
export function optionsOf(ctx, id) {
  const from = ctx.local.triedOptions.get(triedKey(ctx, id)) ?? rowOf(ctx, id);
  if (!from) return tidy({});
  if (!tidied.has(from)) tidied.set(from, tidy(parse(from.deltas_json)));
  return tidied.get(from);
}

/** Changes the settings of a note. An assistant's window can only try them, because the note is the user's. */
export async function saveOptions(ctx, id, change) {
  const { local } = ctx;
  const row = rowOf(ctx, id);
  const user = ctx.userApi();
  const patch = change(optionsOf(ctx, id));
  if (!user || local.nodes.every((n) => n.id !== id)) {
    const was = local.triedOptions.get(triedKey(ctx, id)) ?? row;
    local.triedOptions.set(triedKey(ctx, id), { deltas_json: { ...parse(was?.deltas_json), ...patch } });
    return void ctx.renderStage();
  }
  // What a newer app keeps in here stays.
  const deltas = { v: VERSION, ...parse(row?.deltas_json), ...patch };
  const url = `${ctx.coreBase()}/view-overrides`;
  if (row) {
    const body = { expected_rev: row.rev, patch: { deltas_json: deltas } };
    await user(`${url}/${encodeURIComponent(row.id)}`, { method: 'PATCH', body });
  } else {
    const body = { target_container_id: id, owner_id: OWNER, persistence: 'saved', deltas_json: deltas };
    await user(url, { method: 'POST', body });
  }
  await ctx.loadStage();
}

/** Makes one change as one step of Undo, and leaves an open panel open. */
export async function setOptions(ctx, id, change) {
  try {
    await ctx.asStep(() => saveOptions(ctx, id, change));
  } catch (err) {
    await ctx.loadStage();
    ctx.setStatus(`That was not changed. ${err.message}`);
  }
}

/** The columns of a table, without its name, which always comes first. */
export function columnsOf(ctx, note, nodes) {
  const { columns } = optionsOf(ctx, note.id);
  if (!columns) return [...fieldsFor(ctx, nodes), CHECKED];
  const byId = new Map([...ctx.local.fields, CHECKED].map((f) => [f.id, f]));
  return [...new Set(columns)].map((id) => byId.get(id)).filter(Boolean);
}

/** The parts of a value to sort by, besides all of it. */
export const PARTS = Object.freeze({
  date: [['month', 'Month']],
  text: [
    ['word', 'First word'],
    ['number', 'Number in it'],
  ],
});

/** What the two directions are called for a field, the usual one first. */
export function directions(field, part = null) {
  if (part === 'number' || isNumberKind(field.kind) || field.kind === 'choice') return ['Low to high', 'High to low'];
  if (part === 'month') return ['January first', 'December first'];
  if (field.kind === 'date') return ['Earliest first', 'Latest first'];
  if (field.kind === 'yesno') return ['Yes first', 'No first'];
  return ['A to Z', 'Z to A'];
}

/** Exact, also for amounts that a plain number can't hold. */
function compareNumbers(a, b) {
  const rough = Number(a) - Number(b);
  if (rough !== 0) return rough;
  if (a === b) return 0;
  const digits = (x) => (x.split('.')[1] ?? '').length;
  const scale = Math.max(digits(a), digits(b));
  const whole = (x) => BigInt(x.replace('.', '') + '0'.repeat(scale - digits(x)));
  const [x, y] = [whole(a), whole(b)];
  return x < y ? -1 : Number(x > y);
}

const words = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const NOTHING = Object.freeze({ rank: 2 });

/** What a note is sorted by. Something that doesn't fit its field comes after what does, and nothing comes last. */
function keyFor(node, field, part) {
  if (field === CHECKED) return { rank: 0, value: node.trust_status === 'official' ? 0 : 1 };
  const raw = field === NAME ? node.title : rawOf(node, field);
  if (isEmptyValue(raw)) return NOTHING;
  const { fits, value } = readValue(field, raw);
  if (!fits) return { rank: 1, value, isText: true };
  if (field.kind === 'date') return { rank: 0, value: part === 'month' ? Number(value.slice(5, 7)) : dayOf(value) };
  if (field.kind === 'yesno') return { rank: 0, value: value ? 0 : 1 };
  if (field.kind === 'choice') return { rank: 0, value: field.choices.findIndex((c) => c.id === value) };
  if (isNumberKind(field.kind)) return { rank: 0, value, isExact: true };
  if (part === 'number') {
    const found = /-?\d+(?:\.\d+)?/.exec(value.replace(/(\d),(?=\d{3}\b)/g, '$1'));
    return found ? { rank: 0, value: found[0], isExact: true } : { rank: 1, value, isText: true };
  }
  return { rank: 0, value: part === 'word' ? value.trim().split(/\s+/)[0] : value, isText: true };
}

function compareKeys(a, b, isDown) {
  if (a.rank !== b.rank || a.rank === 2) return a.rank - b.rank;
  let by = a.value - b.value;
  if (a.isExact) by = compareNumbers(a.value, b.value);
  else if (a.isText) by = words.compare(a.value, b.value);
  return isDown ? -by : by;
}

/** The rules of a note whose field is still there. */
export function sortOf(ctx, id) {
  const byId = new Map([NAME, CHECKED, ...ctx.local.fields].map((f) => [f.id, f]));
  return optionsOf(ctx, id)
    .sort.map((rule) => ({ ...rule, field: byId.get(rule.field) }))
    .filter((rule) => rule.field)
    .map((rule) => {
      const has = (PARTS[rule.field.kind] ?? []).some(([part]) => part === rule.part);
      return { field: rule.field, part: has ? rule.part : null, down: rule.down === true };
    });
}

/** The places in a note, in the order it asks for. The stored order is not touched, so turning the sort off brings it back. */
export function inOrder(ctx, id, places, nodesById) {
  const rules = sortOf(ctx, id);
  if (rules.length === 0) return places;
  const own = [...places].sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0) || (a.id < b.id ? -1 : 1));
  const keyed = own.map((place) => {
    const node = nodesById.get(place.child_id);
    return { place, keys: rules.map(({ field, part }) => (node ? keyFor(node, field, part) : NOTHING)) };
  });
  keyed.sort((a, b) => {
    for (const [i, { down }] of rules.entries()) {
      const by = compareKeys(a.keys[i], b.keys[i], down);
      if (by !== 0) return by;
    }
    return 0;
  });
  return keyed.map(({ place }, i) => ({ ...place, order_idx: i }));
}

/** The same for every note that is sorted. */
export function allInOrder(ctx, placementsByParent, nodesById) {
  const sorted = [...placementsByParent.keys()].filter((id) => optionsOf(ctx, id).sort.length > 0);
  if (sorted.length === 0) return placementsByParent;
  const next = new Map(placementsByParent);
  for (const id of sorted) next.set(id, inOrder(ctx, id, next.get(id), nodesById));
  return next;
}

const only = (rules) => rules.map(({ field, part, down }) => ({ field: field.id ?? field, part, down }));

/** Sorts by one field alone, or by nothing when `rule` is null. */
export const sortBy = (ctx, id, rule) => setOptions(ctx, id, () => ({ sort: rule ? only([rule]) : [] }));

/** Changes the list of rules. What is no longer there goes at the same time. */
export const changeSort = (ctx, id, change) => setOptions(ctx, id, () => ({ sort: only(change(sortOf(ctx, id))) }));

/** Changes which columns there are and their order. The first change settles the ones that are there now. */
export const changeColumns = (ctx, note, nodes, change) =>
  setOptions(ctx, note.id, () => ({ columns: change(columnsOf(ctx, note, nodes).map((f) => f.id)) }));

export const setWidth = (ctx, id, column, width) =>
  setOptions(ctx, id, ({ widths }) => {
    const { [column]: _was, ...rest } = widths;
    return { widths: width === null ? rest : { ...rest, [column]: Math.round(width) } };
  });

/** Moves one of a list up or down by one. */
export function moved(list, id, by) {
  const at = list.indexOf(id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= list.length) return list;
  return list.with(at, list[to]).with(to, id);
}
