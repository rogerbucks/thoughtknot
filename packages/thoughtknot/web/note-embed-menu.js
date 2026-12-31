// Choosing what to show in the words of a note (#3459): from Add, after typing "/", and in the menu of what is shown.

import { readEmbed, writeEmbed } from './note-embed-line.js';
import { addEmbed, lineOf, showAs, takeOutOfWords } from './note-embed-put.js';
import { icon, menuRow, mk } from './note-screen-menus.js';
import { tellApartIfNeeded } from './note-screen-used.js';
import { sortOf } from './whats-listed.js';
import { wordsFor } from './words.js';

const MOST_LISTED = 40;
const MOST_TYPED = 8;
const ICONS = { card: 'note', table: 'table', chart: 'chart' };

const say = wordsFor('embedMenu', {
  card: 'as a card',
  table: 'as a table',
  chart: 'as a chart',
  showCard: 'Show as a card',
  showTable: 'Show as a table',
  showChart: 'Show as a chart',
  takeOut: 'Take out of the words',
  original: 'the original stays',
  find: 'Find by name, or type table or chart',
  findName: 'Find something to show here',
  end: 'It goes after the last words. Press it there to show it another way.',
  none: 'Nothing by that name.',
  more: { one: '{count} more. Type a name to narrow it down.', other: '{count} more. Type a name to narrow it down.' },
  list: 'Add here',
  untitled: 'Untitled',
});

/** The ways a note can be shown. One without items has nothing for a table or a chart. */
function viewsOf(node, holders) {
  if (!holders.has(node.id)) return ['card'];
  return node.default_layout === 'table' ? ['table', 'chart', 'card'] : ['card', 'table', 'chart'];
}

/**
 * What can be shown in the words of a note, the last changed first. Without a query each note is there once, in its
 * usual view. A query can name the view too, such as "costs chart".
 */
export function placesToShow({ local }, noteId, query = '') {
  const holders = new Set(local.placements.filter((p) => !p.deleted_at).map((p) => p.parent_id));
  const wanted = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const can = local.nodes.filter(
    (n) => !n.deleted_at && n.id !== noteId && !['grouping', 'ink'].includes(n.kind) && sortOf(n) !== 'part',
  );
  const found = can.flatMap((node) => {
    const title = node.title || say('untitled');
    const name = title.toLowerCase();
    const views = viewsOf(node, holders);
    const fits = views.filter((as) =>
      wanted.every((word) => name.includes(word) || say(as).toLowerCase().includes(word)),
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

const hintOf = ({ local }, { node, as }) => [say(as), tellApartIfNeeded(local, node)].filter(Boolean).join(', ');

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
      const go = () => run(() => addEmbed(ctx, noteId, { id: node.id, as }));
      list.append(menuRow(doc, { key: `place-${node.id}-${as}`, label, hint: hintOf(ctx, one), run: go }));
    }
    const more = found.length - MOST_LISTED;
    if (more > 0) list.append(mk(doc, 'p', 'tk-nm-note', say('more', { count: more })));
  };
  input.oninput = draw;
  draw();
  body.append(input, mk(doc, 'p', 'tk-nm-note', say('end')), list);
  input.focus?.();
}

/** The rows in the menu of what is shown in the words: the other ways to show it, and taking it out. */
export function embedRows(ctx, body, { el, node, run }) {
  const { doc, local } = ctx;
  const line = lineOf(ctx, el);
  if (!line) return;
  const holders = new Set(local.placements.filter((p) => !p.deleted_at).map((p) => p.parent_id));
  const names = { card: 'showCard', table: 'showTable', chart: 'showChart' };
  const views = viewsOf(node, holders);
  for (const as of views.length > 1 ? views : []) {
    const go = () => as !== line.as && run(() => showAs(ctx, line, as));
    body.append(menuRow(doc, { key: `embed-as-${as}`, label: say(names[as]), checked: as === line.as, run: go }));
  }
  const takeOut = () => run(() => takeOutOfWords(ctx, line));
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

let menus = 0;

/**
 * The list that opens on "/" while words are typed in `box`, which keeps the focus. `at` is where the cursor is on the
 * screen, `rows` are the editor's own choices as `{ key, label, hint, iconName, run }`, and `insert` gets the line that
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
  let [all, chosen, isOpen] = [[], 0, true];
  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    menu.remove();
    for (const name of ['aria-controls', 'aria-activedescendant', 'aria-expanded']) box.removeAttribute(name);
    onClose?.();
  };
  const pick = (one) => {
    close();
    if (one.run) one.run();
    else insert(writeEmbed({ id: one.node.id, as: one.as }));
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
    const own = rows.filter((one) => one.label.toLowerCase().includes(wanted));
    all = [...own, ...placesToShow(ctx, noteId, text)].slice(0, MOST_TYPED);
    chosen = 0;
    menu.textContent = '';
    if (all.length === 0) return (close(), false);
    for (const [i, one] of all.entries()) {
      const row = mk(doc, 'div', 'tk-place-row');
      row.id = `${id}-${i}`;
      row.setAttribute('role', 'option');
      row.dataset.k = one.key ?? `slash-${one.node.id}-${one.as}`;
      row.append(icon(doc, one.iconName ?? ICONS[one.as]), mk(doc, 'span', 'tk-place-name', one.label ?? one.title));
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
