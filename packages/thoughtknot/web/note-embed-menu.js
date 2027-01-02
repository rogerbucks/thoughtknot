// Choosing what to show in the words of a note (#3459): from Add, after typing "/", and in the menu of what is shown.

import { DATA_VIEWS } from './data-table-views.js';
import { makeTable, renderNewTable, startTable, tablesLike } from './new-table.js';
import { readEmbed, writeEmbed } from './note-embed-line.js';
import { isNumberKind } from './field-values.js';
import { startIn, startsOn } from './note-embed-places.js';
import { addEmbed, followAgain, freezePlace, lineOf } from './note-embed-put.js';
import { numberToAdd, showAsKept, takeOutHere, viewHere, viewRows } from './note-embed-view.js';
import { readEverything } from './note-load.js';
import { icon, menuRow, mk } from './note-screen-menus.js';
import { openSince } from './note-since.js';
import { safeObj, tellApartIfNeeded } from './note-screen-used.js';
import { sortOf } from './whats-listed.js';
import { wordsFor } from './words.js';

const MOST_LISTED = 40;
const MOST_TYPED = 8;
/** Each view with its icon and its words in the menu, in the order they are offered. */
const VIEWS = Object.freeze({
  card: ['note', 'showCard'],
  table: ['table', 'showTable'],
  board: ['board', 'showBoard'],
  calendar: ['calendar', 'showCalendar'],
  schedule: ['schedule', 'showSchedule'],
  hierarchy: ['hierarchy', 'showHierarchy'],
  pivot: ['table', 'showPivot'],
  map: ['map', 'showMap'],
  chart: ['chart', 'showChart'],
});

const say = wordsFor('embedMenu', {
  card: 'as a card',
  table: 'as a table',
  board: 'as a board',
  calendar: 'as a calendar',
  schedule: 'as a schedule',
  hierarchy: 'as a hierarchy',
  pivot: 'as a pivot',
  map: 'as a map',
  chart: 'as a chart',
  drawing: 'a drawing',
  image: 'a photo',
  audio: 'a sound',
  video: 'a video',
  file: 'a file',
  showCard: 'Show as a card',
  showTable: 'Show as a table',
  showBoard: 'Show as a board',
  showCalendar: 'Show as a calendar',
  showSchedule: 'Show as a schedule',
  showHierarchy: 'Show as a hierarchy',
  showPivot: 'Show as a pivot',
  showMap: 'Show as a map',
  showChart: 'Show as a chart',
  since: 'What changed?',
  sinceHint: 'since it was frozen',
  freeze: 'Freeze',
  freezeHint: 'keep it as it is now',
  update: 'Update',
  updateHint: 'show the newest version, and freeze that',
  follow: 'Follow',
  followHint: 'change when the note does',
  takeOut: 'Take out of the words',
  original: 'the original stays',
  find: 'Find by name, or type table, photo or drawing',
  findName: 'Find something to show here',
  end: 'It goes after the last words. Press it there to show it another way.',
  none: 'Nothing by that name.',
  more: { one: '{count} more. Type a name to narrow it down.', other: '{count} more. Type a name to narrow it down.' },
  newTable: 'New table',
  newNamed: 'New table: {name}',
  newHint: 'name it and start typing',
  notMade: 'The table was not made. {why}',
  notShown: 'It was not put in the words. {why}',
  list: 'Add here',
  untitled: 'Untitled',
});

/** What a kept file is, by its type. */
function fileKind(node) {
  const [kind] = String(safeObj(node.content_json).mime ?? '').split('/');
  return ['image', 'audio', 'video'].includes(kind) ? kind : 'file';
}

/** What it will be in the words. A drawing and a file have one way only. */
function wayOf(node, as) {
  if (node.kind === 'ink') return say('drawing');
  return say(node.kind === 'media' && as === 'card' ? fileKind(node) : as);
}

/** The notes that hold items, and those that hold two with a link between them. */
function holdersIn({ placements, edges }) {
  const [holders, linked, inside] = [new Set(), new Set(), new Map()];
  for (const { parent_id: holder, child_id: id, deleted_at: isGone } of placements) {
    if (isGone) continue;
    holders.add(holder);
    if (!inside.has(id)) inside.set(id, new Set());
    inside.get(id).add(holder);
  }
  for (const { from_id: from, to_id: to, deleted_at: isGone } of edges) {
    const others = isGone || from === to ? null : inside.get(to);
    if (others) for (const holder of inside.get(from) ?? []) if (others.has(holder)) linked.add(holder);
  }
  return { holders, linked };
}

/**
 * The ways a note can be shown, its own layout first. One without items has nothing for the others, and those that need
 * dates, links or numbers are left out where there are none.
 */
function viewsOf({ local }, node, { holders, linked }, now = null) {
  // Its columns are on the server, so a view that needs another one says so.
  if (node.kind === 'dataset') return ['table', ...DATA_VIEWS];
  if (!holders.has(node.id)) return ['card'];
  const layout = node.default_layout === 'spatial' ? 'map' : node.default_layout;
  const usual = layout !== 'chart' && Object.hasOwn(VIEWS, layout ?? '') ? layout : 'card';
  const hasDates = local.fields.some(({ kind }) => kind === 'date');
  const needs = {
    calendar: hasDates,
    schedule: hasDates,
    hierarchy: linked.has(node.id),
    pivot: local.fields.some(({ kind }) => isNumberKind(kind)),
  };
  const fits = (as) => needs[as] ?? true;
  return [usual, ...Object.keys(VIEWS).filter((as) => as !== usual && (as === now || fits(as)))];
}

/**
 * What can be shown in the words of a note, the last changed first. Without a query each note is there once, in its
 * usual view. A query can name the view too, such as "costs chart".
 */
export function placesToShow(ctx, noteId, query = '') {
  const { local } = ctx;
  const held = holdersIn(local);
  const wanted = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // There can be very many drawings, so they are listed when they are asked for.
  const wantsInk = wanted.some((word) => word.length > 2 && say('drawing').toLowerCase().includes(word));
  const can = local.nodes.filter(
    (n) =>
      !n.deleted_at &&
      n.id !== noteId &&
      n.kind !== 'grouping' &&
      (n.kind !== 'ink' || wantsInk) &&
      sortOf(n) !== 'part',
  );
  const found = can.flatMap((node) => {
    const title = node.title || say('untitled');
    const name = title.toLowerCase();
    const views = viewsOf(ctx, node, held);
    const fits = views.filter((as) =>
      wanted.every((word) => name.includes(word) || wayOf(node, as).toLowerCase().includes(word)),
    );
    const isNamed = wanted.some((word) => name.startsWith(word));
    return (wanted.length > 0 ? fits : views.slice(0, 1))
      .filter((as) => readable(node.id, as))
      .map((as) => ({ node, title, as, isNamed }));
  });
  const changed = ({ node }) => String(node.updated_at ?? '');
  return found.sort(
    (a, b) => b.isNamed - a.isNamed || (changed(a) < changed(b) ? 1 : changed(a) > changed(b) ? -1 : 0),
  );
}

/** An id with a sign that a line can't hold can't be shown. */
function readable(id, as) {
  return Boolean(readEmbed(`[x](tk:note/${id}?as=${as})`));
}

const hintOf = ({ local }, { node, as }) =>
  [wayOf(node, as), tellApartIfNeeded(local, node)].filter(Boolean).join(', ');

/** A table for the words of a note is in the same area, and is no item of the note. */
const areaOf = ({ local }, noteId) => local.nodes.find((n) => n.id === noteId)?.topic;

async function newTableHere(ctx, noteId, wanted, use) {
  const { table, firstRow, unsure } = await makeTable(ctx, { ...wanted, topic: areaOf(ctx, noteId) });
  await use(table);
  startTable(ctx, firstRow);
  if (unsure) ctx.setStatus(unsure);
}

/** What was typed after "/" as a new table: null, or its name. "table suppliers" is one called "suppliers". */
export function tableAsked(query) {
  const [, name] = /^\s*(?:new\s+)?(?:t|ta|tab|tabl|table)(?:\s+(.*))?$/i.exec(query) ?? [null, null];
  if (name === null && query.trim()) return null;
  return (name ?? '').trim();
}

/** The list in the Add panel. */
export function choosePlace(ctx, body, noteId, run) {
  const { doc } = ctx;
  body.textContent = '';
  const input = mk(doc, 'input', 'tk-nm-input');
  Object.assign(input, { type: 'search', placeholder: say('find') });
  Object.assign(input.dataset, { k: 'place-find', first: '1' });
  input.setAttribute('aria-label', say('findName'));
  const list = mk(doc, 'div', 'tk-nm-list');
  const draw = () => {
    list.textContent = '';
    const found = placesToShow(ctx, noteId, input.value);
    if (found.length === 0) list.append(mk(doc, 'p', 'tk-nm-note', say('none')));
    for (const one of found.slice(0, MOST_LISTED)) {
      const { node, as, title: label } = one;
      const go = () => run(() => addEmbed(ctx, noteId, { id: node.id, as, n: numberToAdd(ctx, noteId, node.id) }));
      list.append(menuRow(doc, { key: `place-${node.id}-${as}`, label, hint: hintOf(ctx, one), run: go }));
    }
    const more = found.length - MOST_LISTED;
    if (more > 0) list.append(mk(doc, 'p', 'tk-nm-note', say('more', { count: more })));
  };
  input.oninput = draw;
  draw();
  const use = (node) => addEmbed(ctx, noteId, { id: node.id, as: 'table', title: node.title, isNew: true });
  const make = (_, wanted) => newTableHere(ctx, noteId, wanted, use);
  const fresh = { key: 'place-new-table', label: say('newTable'), hint: say('newHint'), iconName: 'table' };
  const row = menuRow(doc, { ...fresh, run: () => renderNewTable(ctx, body, run, { make, use, not: noteId }) });
  body.append(input, mk(doc, 'p', 'tk-nm-note', say('end')), row, list);
  input.focus?.();
}

/** The rows in the menu of what is shown in the words: the other ways to show it, and taking it out. */
export function embedRows(ctx, body, { el, node, run }) {
  const { doc, local } = ctx;
  const line = lineOf(ctx, el);
  if (!line) return;
  const views = viewsOf(ctx, node, holdersIn(local), line.as);
  const now = views.includes(line.as) ? line.as : views[0];
  const saved = viewHere(ctx, line);
  viewRows(ctx, body, { line, now: saved, run });
  for (const as of views.length > 1 ? views : []) {
    const isNow = as === now && !saved;
    const go = () => !isNow && run(() => showAsKept(ctx, line, as));
    body.append(menuRow(doc, { key: `embed-as-${as}`, label: say(VIEWS[as][1]), checked: isNow, run: go }));
  }
  for (const [key, act] of line.kept
    ? [
        ['since', openSince],
        ['update', freezePlace],
        ['follow', followAgain],
      ]
    : [['freeze', freezePlace]]) {
    const go = () => (act === openSince ? void openSince(ctx, line) : run(() => act(ctx, line)));
    body.append(menuRow(doc, { key: `embed-${key}`, label: say(key), hint: say(`${key}Hint`), run: go }));
  }
  const takeOut = () => run(() => takeOutHere(ctx, line));
  body.append(menuRow(doc, { key: 'embed-out', label: say('takeOut'), hint: say('original'), run: takeOut }));
}

/** Puts the list by the cursor, above it where there is no room below. */
function putBeside(hostEl, menu, at) {
  const host = hostEl.getBoundingClientRect?.();
  if (!host || !at) return;
  const [w, h] = [menu.offsetWidth || 0, menu.offsetHeight || 0];
  const left = Math.max(8, Math.min(at.left - host.left, host.width - w - 8));
  const below = at.bottom - host.top + 6;
  const isRoom = below + h <= host.height - 8;
  const top = isRoom ? below : Math.max(8, at.top - host.top - h - 6);
  Object.assign(menu.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });
}

/** The tables with a name like the one that was typed, and then a new one. */
function tablesFirst(ctx, noteId, text, make) {
  const name = tableAsked(text);
  if (name === null) return [];
  const had = name ? tablesLike(ctx, name).filter((node) => node.id !== noteId && readable(node.id, 'table')) : [];
  const label = name ? say('newNamed', { name }) : say('newTable');
  const fresh = { key: 'slash-new-table', label, iconName: 'table', run: () => make(name) };
  return [...had.map((node) => ({ node, title: node.title || say('untitled'), as: 'table' })), fresh];
}

/** Reads the notes again without drawing them, so that a new table has its row and its columns where it is shown. */
async function readWith(ctx, table) {
  const { local } = ctx;
  const base = ctx.coreBase();
  const all = await readEverything(ctx).catch(() => null);
  if (base !== ctx.coreBase()) return;
  if (all) Object.assign(local, all);
  if (!local.nodes.some((node) => node.id === table.id)) local.nodes = [...local.nodes, table];
}

/** Whether one of the editor's own choices goes by what was typed: a part of its name, or the start of another word for it. */
const isNamed = ({ label, also = '' }, wanted) =>
  label.toLowerCase().includes(wanted) ||
  also
    .toLowerCase()
    .split(' ')
    .some((word) => word.startsWith(wanted.replace(/\s+/g, '')));

let menus = 0;

/**
 * The list that opens on "/" while words are typed in `box`, which keeps the focus. `at` is where the cursor is on the
 * screen, `rows` are the editor's own choices as `{ key, label, hint, also, iconName, run }`, with `isLast` for one after the tables, and `insert` gets the line that
 * was chosen. Returns `update(query, at)`, which says whether anything is left to choose, `press(ev)`, which says whether
 * it took a key, and `close()`.
 */
export function openPlaceMenu({ ctx, box, at, query = '', noteId, rows = [], insert, onClose = null }) {
  const { doc, hostEl } = ctx;
  const id = `tk-place-menu-${(menus += 1)}`;
  const menu = mk(doc, 'div', 'tk-place-menu');
  Object.assign(menu, { id });
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', say('list'));
  // A press must not take the focus from the words.
  menu.onpointerdown = (ev) => ev.preventDefault();
  menu.onmousedown = (ev) => ev.preventDefault();
  hostEl.append(menu);
  let [all, chosen, isOpen, start] = [[], 0, true, null];
  startIn(ctx, noteId).then(
    (got) => (start = got),
    () => {},
  );
  // The words are still being typed, so what is on the screen is not drawn again.
  const newTable = (title) =>
    ctx
      .asStep(() => makeTable(ctx, { title, topic: areaOf(ctx, noteId) }))
      .then(
        async ({ table }) => {
          await readWith(ctx, table);
          insert(writeEmbed({ id: table.id, as: 'table' }));
        },
        (err) => ctx.setStatus(say('notMade', { why: err.message })),
      );
  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    menu.remove();
    for (const name of ['aria-controls', 'aria-activedescendant', 'aria-expanded']) box.removeAttribute(name);
    onClose?.();
  };
  const pick = (one) => {
    close();
    if (one.run) return void one.run();
    const { node, as } = one;
    const n = numberToAdd(ctx, noteId, node.id);
    // Known by now, unless the first thing was chosen at once. Then the words stay as they are typed until it is.
    if (start === 'follows') return void insert(writeEmbed({ id: node.id, as, n }));
    void startsOn(ctx, noteId, node.id).then(
      (kept) => insert(writeEmbed({ id: node.id, as, n, kept })),
      (err) => ctx.setStatus(say('notShown', { why: err.message })),
    );
  };
  const mark = () => {
    for (const [i, el] of [...menu.children].entries()) {
      el.setAttribute('aria-selected', String(i === chosen));
      if (i === chosen) el.scrollIntoView?.({ block: 'nearest' });
    }
    box.setAttribute('aria-activedescendant', `${id}-${chosen}`);
  };
  const update = (text, where = at) => {
    if (!isOpen) return false;
    at = where;
    const wanted = text.trim().toLowerCase();
    const own = rows.filter((one) => isNamed(one, wanted));
    const [last, first] = [own.filter((one) => one.isLast), own.filter((one) => !one.isLast)];
    all = [...first, ...tablesFirst(ctx, noteId, text, newTable), ...last, ...placesToShow(ctx, noteId, text)];
    all = all.filter((one, i) => !one.node || all.findIndex((o) => o.node === one.node && o.as === one.as) === i);
    all = all.slice(0, MOST_TYPED);
    chosen = 0;
    menu.textContent = '';
    if (all.length === 0) return (close(), false);
    for (const [i, one] of all.entries()) {
      const row = mk(doc, 'div', 'tk-place-row');
      row.id = `${id}-${i}`;
      row.setAttribute('role', 'option');
      row.dataset.k = one.key ?? `slash-${one.node.id}-${one.as}`;
      row.append(
        icon(doc, one.iconName ?? (one.node.kind === 'ink' ? 'pen' : VIEWS[one.as][0])),
        mk(doc, 'span', 'tk-place-name', one.label ?? one.title),
      );
      const hint = one.node ? hintOf(ctx, one) : one.hint;
      if (hint) row.append(mk(doc, 'span', 'tk-place-hint', hint));
      row.onclick = () => pick(one);
      menu.append(row);
    }
    mark();
    putBeside(hostEl, menu, at);
    return true;
  };
  const press = (ev) => {
    if (!isOpen || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (!step && !['Enter', 'Tab', 'Escape'].includes(ev.key)) return false;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.key === 'Escape') close();
    else if (step) {
      chosen = (chosen + step + all.length) % all.length;
      mark();
    } else pick(all[chosen]);
    return true;
  };
  box.setAttribute('aria-controls', id);
  box.setAttribute('aria-expanded', 'true');
  update(query);
  return { update, press, close, isOpen: () => isOpen };
}
