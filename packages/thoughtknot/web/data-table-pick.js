// Picking a row of another data table in a cell (#3542): a box to type in, with the rows that have those words under it. When
// there is none, it can be added there and then. And the way from a link to its row.

import { askRows, modelOf, nowOf, queryOf, rowWhenHere } from './data-table-model.js';
import { mk } from './note-screen-menus.js';
import { isRef, readRef } from './row-links.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataPick', {
  list: 'Rows of {table}',
  noName: 'Row {n}, which has no name',
  about: '{column}: {value}',
  add: 'Add "{name}" to {table}',
  open: 'Open {name}',
  more: { one: '{count} more. Type to narrow it down.', other: '{count} more. Type to narrow it down.' },
  none: 'There is no such row in {table}.',
  empty: 'There are no rows in {table} yet.',
  failed: 'The rows could not be read. {why}',
  found: { one: '{count} row', other: '{count} rows' },
  hidden: 'That row is there, but the filter or the search of its table hides it.',
  gone: 'That row is not in its table now.',
  kept: 'No row in {table} is called "{typed}", so the cell still says {name}.',
  keptMany: 'More than one row in {table} is called "{typed}", so the cell still says {name}. Pick one in the list.',
});

const SOON_MS = 120;
const MOST = 8;
const GAP = 4;
let made = 0;

export const askLinks = (ctx, what, asked) => ctx.ask(`${ctx.coreBase()}/data/links`, { what, ...asked });

/** Opens the table of a row and goes to that row. */
export async function goToRow(ctx, table, row) {
  ctx.screen.panels.close({ refocus: false });
  ctx.openNote(table);
  const model = modelOf(ctx, table);
  if (!(await rowWhenHere(ctx, model, () => 0))) return;
  const { totals: _none, ...query } = queryOf(ctx, model);
  // The row that comes after it says where it is.
  const { from } = await askRows(ctx, model, { ...query, after: row, limit: 1 });
  const found = from > 0 ? await rowWhenHere(ctx, model, () => from - 1) : null;
  if (found?.row !== row) return void ctx.setStatus(say(model.count < model.all ? 'hidden' : 'gone'));
  const view = [...model.views].find((one) => one.wrap.isConnected);
  if (view) nowOf(view).go(from - 1, 0);
}

/** The name of the row that a value points to, for a box or a button. */
export const nameOfLink = ({ links }, raw) => links?.get(raw)?.name ?? (isRef(raw) ? say('noName', { n: readRef(raw).row }) : ''); // prettier-ignore

/** Puts the list under the box, or over it where there is no room. It lies above everything, so no edge cuts it off. */
function place(list, box) {
  if (!list.showPopover) return;
  const at = box.getBoundingClientRect();
  const zoom = list.currentCSSZoom || 1;
  const wide = globalThis.innerWidth;
  const high = globalThis.innerHeight;
  const [over, under] = [at.top, high - at.bottom];
  const isOver = under < 240 && over > under;
  const room = Math.max(120, (isOver ? over : under) - 2 * GAP);
  const own = Math.min(wide - 2 * GAP, Math.max(260 * zoom, at.width));
  const left = Math.max(GAP, Math.min(at.left, wide - own - GAP));
  Object.assign(list.style, {
    ...{ left: `${left / zoom}px`, width: `${own / zoom}px`, maxHeight: `${Math.min(320 * zoom, room) / zoom}px` },
    top: isOver ? 'auto' : `${(at.bottom + GAP) / zoom}px`,
    bottom: isOver ? `${(high - at.top + GAP) / zoom}px` : 'auto',
  });
}

/**
 * The box of a link. `picked` is what the user chose: `{ ref, name }`, or `{ add, before }` for a row that is made along with
 * it, or null for words that were only typed. `onPick` is called when they chose, and gets where to go next.
 */
export function linkBox(ctx, field, raw, { onPick }) {
  const { doc } = ctx;
  const { table, title } = field.link;
  const box = mk(doc, 'input', 'tk-f-in');
  const list = mk(doc, 'ul', 'tk-dt-pick');
  const told = mk(doc, 'span', 'tk-dt-why');
  const isLinked = isRef(raw);
  const start = isLinked ? nameOfLink(field, raw) : (raw ?? '');
  const name = title || untitled();
  const id = `tk-pick-${(made += 1)}`;
  Object.assign(box, { type: 'text', autocomplete: 'off', value: start });
  Object.assign(list, { id, hidden: true });
  list.setAttribute('popover', 'manual');
  const roles = { role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': id };
  for (const [key, value] of Object.entries(roles)) box.setAttribute(key, value);
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', say('list', { table: name }));
  told.setAttribute('role', 'status');
  const own = { box, list, told, picked: null, stored: start };
  let [options, at, turn, timer, waiting] = [[], -1, 0, null, null];

  const mark = (next) => {
    at = next;
    for (const [i, { el }] of options.entries()) el.setAttribute('aria-selected', String(i === at));
    if (at < 0) return void box.removeAttribute('aria-activedescendant');
    box.setAttribute('aria-activedescendant', options[at].el.id);
    options[at].el.scrollIntoView?.({ block: 'nearest' });
  };
  own.close = () => {
    turn += 1;
    clearTimeout(timer);
    [waiting, options, at] = [null, [], -1];
    if (list.isConnected && !list.hidden) list.hidePopover?.();
    list.hidden = true;
    box.setAttribute('aria-expanded', 'false');
    delete box.dataset.hasList;
    box.removeAttribute('aria-activedescendant');
  };
  const choose = (one, next) => {
    if (one.go) return void one.go();
    own.picked = one.picked;
    box.value = one.picked.name;
    own.close();
    onPick(next);
  };
  const line = (text, hint, one) => {
    const el = mk(doc, 'li', `tk-dt-pick-one${one ? '' : ' is-said'}`);
    el.append(mk(doc, 'span', '', text));
    if (hint) el.append(mk(doc, 'span', 'tk-dt-pick-hint', hint));
    list.append(el);
    if (!one) return void el.setAttribute('role', 'presentation');
    el.id = `${id}-${options.length}`;
    el.setAttribute('role', 'option');
    // The box keeps the focus, or leaving it would count as being done.
    el.onpointerdown = (ev) => ev.preventDefault();
    el.onmousedown = (ev) => ev.preventDefault();
    el.onclick = (ev) => {
      ev.stopPropagation();
      choose(one, null);
    };
    options.push({ el, ...one });
  };
  const show = (words, { rows, count, exact, name_column: first }) => {
    options = [];
    list.textContent = '';
    for (const { row, ref, name: called, also } of rows) {
      const text = called ?? say('noName', { n: row });
      const hint = also.map((one) => say('about', one)).join(', ');
      line(text, hint, { isRow: true, picked: { ref, name: text } });
    }
    if (count > rows.length) line(say('more', { count: count - rows.length }), '');
    const canAdd = words && exact === 0 && first?.kind === 'text';
    if (count === 0 && !canAdd) line(say(words ? 'none' : 'empty', { table: name }), '');
    if (canAdd) {
      const { id: col, kind_rev } = first;
      const before = [{ op: 'add_rows', table, columns: [{ id: col, kind_rev }], rows: [[words]], unique: col }];
      line(say('add', { name: words, table: name }), '', { picked: { add: true, name: words, before } });
    }
    // Last, so that the arrow keys come to the rows first.
    if (isLinked && box.value === start && !field.links?.get(raw)?.state) {
      const { row } = readRef(raw);
      line(say('open', { name: start }), '', { go: () => void goToRow(ctx, table, row) });
    }
    list.hidden = false;
    if (list.isConnected && !list.matches?.(':popover-open')) list.showPopover?.();
    place(list, box);
    box.setAttribute('aria-expanded', 'true');
    box.dataset.hasList = '1';
    told.textContent = say('found', { count });
    // With two of one name the user has to say which.
    const isClear = rows.length < 2 || rows[0].name !== rows[1].name;
    mark(words && box.value !== start && isClear ? options.findIndex((one) => one.picked) : -1);
  };
  const look = async () => {
    const mine = (turn += 1);
    const typed = box.value.trim();
    // All of them, until something is typed.
    const words = box.value === start && isLinked ? '' : typed;
    try {
      const out = await askLinks(ctx, 'rows', { table, words, limit: MOST });
      if (mine !== turn || !box.isConnected) return;
      show(words, out);
    } catch (err) {
      if (mine !== turn) return;
      told.textContent = say('failed', { why: err.message });
      ctx.setStatus(told.textContent);
    }
    timer = null;
    const go = waiting;
    waiting = null;
    go?.();
  };
  own.typed = () => {
    own.picked = null;
    clearTimeout(timer);
    // What it finds for the letters before this one says nothing any more.
    turn += 1;
    timer = setTimeout(look, SOON_MS);
  };
  own.open = () => void ((timer ??= -1), look());
  /** Takes the keys that are about the list. The others are for the table. */
  own.key = (ev, next) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (options.length === 0) own.open();
      else mark((at + (ev.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + options.length) % options.length);
      return true;
    }
    if (ev.key !== 'Enter' && ev.key !== 'Tab') return false;
    if (timer !== null && box.value !== start) {
      // The rows are on their way, and the first of them is what the user means.
      const take = () => (options[at]?.picked ? choose(options[at], next) : onPick(next));
      waiting = take;
      ev.preventDefault();
      return true;
    }
    const one = options[at];
    // Tab goes on, and adds nothing by itself.
    if (!one || (ev.key === 'Tab' && !one.isRow)) return false;
    ev.preventDefault();
    choose(one, next);
    return true;
  };
  return own;
}

/**
 * Typing in a cell that has a link is looking for another row. When the user leaves without picking one, the link stays,
 * unless the words are the name of exactly one row. True when that is how this ends, and then `use` gets that row.
 */
export function stays(ctx, field, raw, { box, picked, stored }, use) {
  const typed = box.value.trim();
  if (!isRef(raw) || picked || !typed || box.value === stored) return false;
  const { table, title } = field.link;
  const keep = (exact) =>
    ctx.setStatus(say(exact > 1 ? 'keptMany' : 'kept', { typed, name: stored, table: title || untitled() }));
  askLinks(ctx, 'rows', { table, words: typed, limit: 1 }).then(
    ({ exact, rows: [one] }) => (exact === 1 ? use({ value: one.ref, name: one.name }) : keep(exact)),
    () => keep(0),
  );
  return true;
}

/** What tells a row apart from the others with its name, or nothing when there are none. */
export async function apart(ctx, field, raw) {
  const about = field.links.get(raw);
  if (!about?.name || about.state) return '';
  const { table } = readRef(raw);
  about.apart ??= askLinks(ctx, 'rows', { table, words: about.name, limit: 50 }).then(
    ({ exact, rows }) => {
      const also = exact > 1 ? (rows.find(({ ref }) => ref === raw)?.also ?? []) : [];
      return also.map((one) => say('about', one)).join(', ');
    },
    () => '',
  );
  return about.apart;
}

/** What to save for a box of a link. */
export function fromPick({ box, picked, stored }) {
  if (picked?.ref) return { value: picked.ref, name: picked.name };
  if (picked?.add) return { value: picked.name, before: picked.before };
  const text = box.value.trim();
  return box.value === stored ? null : { value: text || null };
}
