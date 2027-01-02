// What the screen has of a data table (#3542): its columns, and the pages of rows that are in sight. The same table can show
// in several places, and all of them share one of these. The rows stay on the server, which sorts, filters and adds up.

import { cleanRegion, region } from './region.js';
import { optionsOf, readKeptOptions } from './note-options.js';
import { partsFor } from './note-groups.js';
import { partsOf, testOf } from './note-rules.js';
import { totalKind } from './note-totals.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataTable', {
  failed: 'The rows could not be read. {why}',
  moved: 'The rows changed places meanwhile, so nothing was done. Look at them again first.',
});

const PAGE = 100;
/** A view that needs all rows asks for more of them at a time. */
const LARGE_PAGE = 1000;
/** Pages that stay in memory. The ones furthest from what is in sight go first. */
const MOST_PAGES = 60;
/** Requests at the same time, so that a quick scroll through a long table doesn't ask for all of it. */
const MOST_ASKED = 2;

/** A column as the rest of the app knows a field. */
export const asField = ({ id, name, kind, currency, choices = [], kind_rev, names, link }, links = new Map()) => ({
  ...{ id, key: id, name, kind, kind_rev, choices },
  settings: { currency },
  ...(names ? { names } : {}),
  // What the links of its cells say. It is one list for a whole table, and gets longer as rows are read.
  ...(link ? { link } : {}),
  links,
});

/** The links that came with an answer, as a list to look them up in. */
export const linksOf = (links) => new Map(Object.entries(links ?? {}));

/** Keeps what the links in an answer say. */
export function takeLinks(model, links) {
  for (const [ref, about] of Object.entries(links ?? {})) model.links.set(ref, about);
}

/** How the user writes dates and numbers, for the server, which sorts and writes totals for them. */
export function regionToSend() {
  const { language, region: country, set } = region();
  return cleanRegion({ language, region: country, ...set });
}

/**
 * `kept` names a dated copy of the table, which a frozen place shows. It is read in the same way and never changes. With
 * `isWhole` it is for a board, a chart and the like, which need all rows and not those in sight.
 */
export function modelOf(ctx, id, kept = null, { isWhole = false } = {}) {
  const { local } = ctx;
  const shared = `${ctx.coreBase()}/${id}${kept ? `/${kept}` : ''}`;
  const key = `${shared}${isWhole ? '/whole' : ''}`;
  const all = (local.dataTables ??= new Map());
  if (!all.has(key)) {
    // What is typed and not saved yet is the table's, wherever it was typed.
    const drafts = all.get(isWhole ? shared : `${shared}/whole`)?.drafts ?? new Map();
    all.set(key, {
      ...{
        id,
        kept,
        base: ctx.coreBase(),
        title: '',
        fields: null,
        all: 0,
        count: 0,
        totals: [],
        groups: [],
        asAt: null,
        // The change that the rows are from. `asAt` can be later, when only the totals were read again.
        rowsAt: null,
      },
      ...{ pages: new Map(), links: new Map(), views: new Set(), drafts, why: null },
      // `turn` goes up when what is shown is out of date, and `fresh` is the turn that the pages are from.
      ...{ turn: 1, fresh: 0, asked: new Set(), want: [0, 1], query: null, shown: ctx.shown, version: 0 },
      ...{ top: 0, side: 0, at: null, range: null, ends: [], edit: null, lost: [], words: null },
      // Values on their way to the server, and how many of them have had an answer.
      ...{ pending: new Map(), answered: 0, isLeft: false },
      // The last rows that each view had, and where the user is in it.
      ...{ isWhole, page: isWhole ? LARGE_PAGE : PAGE, last: new Map(), touched: 0 },
      ...{ pivotAt: new Map(), monthIn: new Map(), folded: new Set() },
    });
  }
  return Object.assign(all.get(key), { isLeft: false });
}

/** Another vault is opened: the rows go, and only what was typed and isn't saved stays with the table it belongs to. */
export function leaveTables({ dataTables: all }) {
  for (const [key, model] of all ?? []) {
    // One that is on its way can still be refused, and then its words are kept here.
    if (model.drafts.size + model.pending.size + model.lost.length === 0) all.delete(key);
    model.pages.clear();
    model.links.clear();
    model.last.clear();
    model.views.clear();
    Object.assign(model, {
      turn: model.turn + 1,
      words: null,
      range: null,
      at: null,
      edit: null,
      isLeft: true,
      query: null,
      totals: [],
      groups: [],
    });
  }
}

const fieldOf = (model, id) => model.fields?.find((f) => f.id === id);

/** The rules of a list whose column is still there, with that column in place of its id. */
function withFields(model, rules) {
  return rules.flatMap((rule) => {
    const field = fieldOf(model, rule.field);
    if (!field) return [];
    const has = partsOf(field.kind).some(([part]) => part === rule.part);
    return [{ ...rule, field, part: has ? rule.part : null }];
  });
}

/** What the rows are grouped by, or null. The groups turn round with a sort that starts with the same column. */
function groupIn(model, group, [first]) {
  const field = group && fieldOf(model, group.field);
  // A board and a chart have lanes and bars of their own.
  if (!field || model.isWhole) return null;
  const part = partsFor(field).some(([one]) => one === group.part) ? group.part : null;
  return { field, part, down: first?.field === field && first.down === true };
}

/** What is set for the table. A dated copy has its own, or those of the view that it was made of. */
export const optionsIn = (ctx, model) =>
  model.kept ? (ctx.lookThen ?? model.options ?? readKeptOptions({})) : optionsOf(ctx, model.id);

/** How the user has this table: sorted, filtered, grouped and added up. It is kept with the table, and a dated copy has its own. */
export const waysOf = (ctx, model) => waysIn(model, optionsIn(ctx, model));

/** The same, of settings that were read already. A change uses those of the view that it is made in. */
export function waysIn(model, { sort, filter, group, totals, widths }) {
  const kinds = (model.fields ?? []).map((f) => [f.id, totalKind(totals, f)]).filter(([, kind]) => kind);
  const rules = withFields(model, sort);
  return {
    sort: rules,
    group: groupIn(model, group, rules),
    filter: { any: filter.any, rules: withFields(model, filter.rules) },
    totals: Object.fromEntries(kinds),
    widths,
  };
}

/** As many as the server sorts by. */
export const MOST_SORTS = 5;

const plain = ({ field, part, ...rest }) => ({ column: field.id, ...(part ? { part } : {}), ...rest });

export function queryOf(ctx, model) {
  const { sort, filter, group, totals } = waysOf(ctx, model);
  // A rule that is not filled in yet does nothing.
  const rules = filter.rules.filter((rule) => testOf(rule, []));
  return {
    sort: sort.slice(0, MOST_SORTS).map(({ field, part, down }) => plain({ field, part, down: down === true })),
    filters: rules.slice(0, 20).map(({ field, part, op, value, to }) => plain({ field, part, op, value, to })),
    match: filter.any ? 'any' : 'all',
    ...(group ? { group: plain(group) } : {}),
    totals: Object.entries(totals).map(([column, total]) => ({ column, total })),
    ...(model.words ? { words: model.words } : {}),
    region: regionToSend(),
  };
}

/** Whether some rows may not show: by the filter, or because the user looks for words. */
export const isNarrowed = (ctx, model) => Boolean(model.words) || waysOf(ctx, model).filter.rules.length > 0;

/** Whether the user has the rows in an order of their own. A new row then goes where that puts it. */
export function isOrdered(ctx, model) {
  const { sort, group } = waysOf(ctx, model);
  return sort.length > 0 || group !== null;
}

export async function askRows(ctx, model, asked) {
  const out = await ctx.ask(`${model.base}/data/read`, {
    table: model.id,
    ...(model.kept ? { kept: model.kept } : {}),
    ...asked,
  });
  takeLinks(model, out.links);
  return out;
}

/** Marks the rows from one place to another. The rows at both ends are remembered, because places can change. */
export function markRange(model, a, b) {
  const first = model.range?.[0] === a ? model.ends[0] : null;
  model.range = [a, b];
  model.ends = [first ?? rowAt(model, a)?.row ?? null, rowAt(model, b)?.row ?? null];
}

/** Lets the marks go when other rows are in their places now. */
function checkRange(model) {
  const isOther = (i, n) => {
    const row = rowAt(model, i);
    model.ends[n] ??= row?.row ?? null;
    return i >= model.count || (row !== null && row.row !== model.ends[n]);
  };
  if (model.range?.some(isOther)) model.range = null;
}

export function tell(model) {
  if (model.fresh === model.turn) checkRange(model);
  model.version += 1;
  for (const view of [...model.views]) {
    if (view.isGone()) model.views.delete(view);
    else view.draw();
  }
  model.refill?.();
}

const SOON_MS = 60;

/** Says something for a screen reader. The note can be drawn again right now, and only a line that is there is read out. */
export function announce(model, words) {
  setTimeout(() => {
    for (const { live, wrap } of model.views) if (wrap.isConnected) live.textContent = words;
  }, SOON_MS);
}

function takeHead(model, out) {
  Object.assign(model, {
    ...{ title: out.title, asAt: out.as_at, all: out.all, count: out.count, totals: out.totals },
    groups: out.groups ?? [],
    fields: out.columns.map((one) => asField(one, model.links)),
    why: null,
    ...(model.kept ? { options: readKeptOptions(out.options), frozenAt: out.frozen_at } : {}),
  });
}

function dropFar(model, near) {
  const starts = [...model.pages.keys()].sort((a, b) => Math.abs(b - near) - Math.abs(a - near));
  for (const start of starts.slice(0, Math.max(0, starts.length - MOST_PAGES))) model.pages.delete(start);
}

async function readPage(ctx, model, start) {
  const { turn, answered } = model;
  const key = `${turn}/${start}`;
  model.asked.add(key);
  let isOld = false;
  try {
    // The names of the columns come first, because what is asked of one that has gone since is refused.
    if (!model.fields) takeHead(model, await askRows(ctx, model, { limit: 1, region: regionToSend() }));
    const out = await askRows(ctx, model, { ...queryOf(ctx, model), from: start, limit: model.page });
    if (turn !== model.turn) return;
    // A cell was saved while this was on its way, so it can hold the value from before. It is asked again.
    if (answered !== model.answered) return void (isOld = true);
    for (const { row, field, value } of model.pending.values())
      for (const one of out.rows) if (one.row === row) one[field.id] = value;
    // The first answer of a turn, or one after somebody else changed the table, makes the other pages out of date.
    if (model.fresh !== turn || model.asAt !== out.as_at) model.pages.clear();
    Object.assign(model, { fresh: turn, rowsAt: out.as_at });
    takeHead(model, out);
    model.pages.set(start, out.rows);
    dropFar(model, start);
  } catch (err) {
    if (turn !== model.turn) return;
    // A column that is asked about can be gone. The next turn reads the columns again.
    if (model.fields && !model.isAgain && /column/i.test(err.message)) {
      Object.assign(model, { fields: null, isAgain: true });
      return void reload(ctx, model);
    }
    model.why = say('failed', { why: err.message });
  } finally {
    model.asked.delete(key);
    if (isOld) ensure(ctx, model, ...model.want);
  }
  model.isAgain = false;
  tell(model);
  if (!model.why) ensure(ctx, model, ...model.want);
}

/** Asks for the rows from `first` to `last` that are not here yet. */
export function ensure(ctx, model, first, last) {
  model.want = [first, last];
  if (model.why || model.isLeft) return;
  const end = model.fresh === model.turn ? Math.min(last, model.count - 1) : first;
  for (let start = Math.max(0, first - (first % model.page)); start <= Math.max(0, end); start += model.page) {
    if (model.asked.size >= MOST_ASKED) return;
    const isHere = model.fresh === model.turn && (model.pages.has(start) || model.count === 0);
    if (!isHere && !model.asked.has(`${model.turn}/${start}`)) void readPage(ctx, model, start);
  }
}

/** Reads what is in sight again. What was there stays on the screen until the new rows are in. */
export function reload(ctx, model) {
  model.turn += 1;
  model.why = null;
  model.isBehind = false;
  model.asked.clear();
  ensure(ctx, model, ...model.want);
}

/** Reads only the counts and totals, for after a change that moves no row. */
export async function readHead(ctx, model) {
  if (model.isLeft) return;
  const { turn } = model;
  if (!model.fields) {
    try {
      takeHead(model, await askRows(ctx, model, { limit: 1, region: regionToSend() }));
    } catch (err) {
      return void (model.why = say('failed', { why: err.message }));
    }
  }
  const out = await askRows(ctx, model, { ...queryOf(ctx, model), limit: 1 }).catch(() => null);
  if (!out || turn !== model.turn) return;
  // Somebody added or removed rows meanwhile, or moved one to another group, so those on the screen may be elsewhere.
  const placesOf = (groups = []) => JSON.stringify(groups.map(({ key, from }) => [key, from]));
  // While the user is still in the table, its rows and their headings stay where they are.
  if (model.isBehind) out.groups = model.groups;
  const isMoved = placesOf(out.groups) !== placesOf(model.groups);
  if (isMoved || out.all !== model.all || out.count !== model.count) reload(ctx, model);
  else takeHead(model, out);
}

/**
 * Somebody may have changed a table elsewhere: reads those on the screen again that did change. `isOwn` is for a change from
 * this browser, which the window that made it has already. A table that the user types in waits until they leave it.
 */
export async function freshen(ctx, { isOwn = false } = {}) {
  const all = [...(ctx.local.dataTables?.values() ?? [])];
  const isShown = (model) => [...model.views].some((view) => !view.isGone());
  const shown = all.filter((one) => one.fields && !one.kept && !one.isLeft && !one.isBehind && isShown(one));
  let isLeft = false;
  for (const model of shown) {
    const { turn } = model;
    const out = await askRows(ctx, model, { limit: 1, region: regionToSend() }).catch(() => null);
    if (!out || turn !== model.turn || model.isLeft || model.isBehind) continue;
    // What is being saved here would be drawn over. It is looked at again once that is done.
    if (model.pending.size > 0) {
      isLeft = true;
      continue;
    }
    if (out.as_at === (isOwn ? model.asAt : model.rowsAt)) continue;
    if (model.edit) model.isBehind = true;
    else reload(ctx, model);
  }
  return isLeft;
}

const FRESH_MS = 300;

/** Gives what to call when notes may have changed elsewhere. Coming back to the window counts too, as in Antigravity. */
export function watchTables(ctx) {
  const { doc } = ctx;
  let waiting = null;
  let isOwn = true;
  const look = ({ by = null } = {}) => {
    if (!ctx.local.dataTables?.size) return;
    isOwn &&= by === ctx.device;
    waiting ??= setTimeout(() => {
      const how = { isOwn };
      [waiting, isOwn] = [null, true];
      void freshen(ctx, how).then((isLeft) => isLeft && look({ by: how.isOwn ? ctx.device : null }));
    }, FRESH_MS);
  };
  doc.addEventListener?.('visibilitychange', () => doc.visibilityState === 'visible' && look());
  doc.defaultView?.addEventListener?.('focus', () => look());
  return look;
}

/** The same table as a board or a chart elsewhere on the screen reads its rows again, and so does the table of such a view. */
export function twinsToo(ctx, { id, kept = null, isWhole = false }, act = again) {
  for (const one of ctx.local.dataTables?.values() ?? []) {
    const isTwin = one.id === id && !one.kept && !kept && one.isWhole !== isWhole;
    if (isTwin && one.fields && !one.isLeft) act(ctx, one);
  }
}

/** Reads a table again that is on the screen. Any other one is read when it is shown next. */
export function again(ctx, model) {
  if ([...model.views].some((view) => !view.isGone())) reload(ctx, model);
  else Object.assign(model, { shown: null, query: null });
}

/** Looks whether the notes were read again since, or the user sorts or filters another way now. */
export function lookAgain(ctx, model) {
  ctx.readsItself = true;
  const query = model.fields ? JSON.stringify(queryOf(ctx, model)) : null;
  const isSame = model.shown === ctx.shown && (model.query === null || model.query === query);
  Object.assign(model, { shown: ctx.shown, query });
  if (isSame) ensure(ctx, model, ...model.want);
  else reload(ctx, model);
  model.refill?.();
}

/** The same place on the screen as it is now, when the note was drawn again since. */
export const nowOf = (view) =>
  [...view.model.views].findLast((one) => one.nth === view.nth && one.wrap.isConnected) ?? view;

export const rowAt = (model, i) => model.pages.get(i - (i % model.page))?.[i % model.page] ?? null;

/**
 * The rows from one place to another as the user sees them, with their values. Those that are not here are read, and only
 * when the table is still the one on the screen. If not, it says so, shows the table as it is now, and gives null.
 */
export async function rowsSeen(ctx, model, from, to) {
  const seen = Array.from({ length: Math.max(0, to - from + 1) }, (_, n) => rowAt(model, from + n));
  const rows = seen.every(Boolean) ? seen : await rowsRead(ctx, model, from, seen);
  if (rows) return rows.map((row) => ({ ...row }));
  model.range = null;
  ctx.setStatus(say('moved'));
  reload(ctx, model);
  return null;
}

async function rowsRead(ctx, model, from, seen) {
  const { turn, asAt } = model;
  // Until the table is sorted again after a change, the places on the screen are not those on the server.
  if (model.isBehind || model.fresh !== turn) return null;
  const { totals: _none, ...query } = queryOf(ctx, model);
  const rows = [];
  while (rows.length < seen.length) {
    const limit = Math.min(1000, seen.length - rows.length);
    const out = await askRows(ctx, model, { ...query, from: from + rows.length, limit });
    if (out.as_at !== asAt || out.rows.length === 0) return null;
    rows.push(...out.rows);
  }
  const isSame = turn === model.turn && seen.every((one, n) => !one || one.row === rows[n].row);
  return isSame ? rows.map((row, n) => seen[n] ?? row) : null;
}

const WAIT_MS = 20;
const MOST_WAITS = 500;

/** The row at a place, once what is on the screen is up to date and that row is here. Null when it can't be read. */
export async function rowWhenHere(ctx, model, placeOf) {
  for (let n = 0; n < MOST_WAITS && !model.why; n += 1) {
    if (model.fresh === model.turn) {
      const i = placeOf(model);
      if (rowAt(model, i)) return rowAt(model, i);
      ensure(ctx, model, i, i);
    }
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
  return null;
}
