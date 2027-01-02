// The side bar of the notes (#3851): where to go. At the top are Back and Up, and under them the topic that is open with its
// groups and notes, as a tree. It never holds a filter or a link, because those are in the tabs and beside the note.

import { allResearch } from './common-words.js';
import { ALWAYS, SCREEN_IDS, screenIcon, screenSources, screenTitle } from './app-screens.js';
import { liveNodes } from './live-search.js';
import { openPalette } from './app-palette.js';
import { nameBox, watchPress } from './name-box.js';
import { barButton, keepFocus, mk } from './note-screen-menus.js';
import { canMove } from './note-screen-move.js';
import { isFromRight } from './note-way.js';
import { isOthers } from './other-records.js';
import { region } from './region.js';
import { isOpenNow, isSaved, renameSaved, savedIn } from './saved-here.js';
import { openSaved } from './kept-copy.js';
import { viewSign } from './note-tabs.js';
import { keepSide, openRows, readKept } from './side-bar-keep.js';
import { bindRowDrag } from './side-bar-drag.js';
import { makeGroup, nameRow, whatIn } from './side-bar-jobs.js';
import { bindMenu, dotsFor, hasMenu, nameMenu } from './side-bar-menu.js';
import { drawPins } from './side-bar-pins.js';
import { bindEdge, drawFold, foldButton } from './side-bar-size.js';
import { ROWS, SHOWS, isHeading, rowsOf, titleIn, treeOf, wayDown } from './side-bar-tree.js';
import { goTo } from './side-bar-way.js';
import { drawWay } from './side-bar-way-rows.js';
import { wordsFor } from './words.js';

const say = wordsFor('sideBar', {
  bar: 'Notes and topics',
  howMuch: 'How much to show',
  topic: 'This topic',
  topics: 'All topics',
  all: 'Everything',
  search: 'Search',
  open: 'Show what is in {name}',
  close: 'Close {name}',
  count: { one: '{name}, {count} note', other: '{name}, {count} notes' },
  more: 'Show more',
  newTopic: 'New topic',
  newGroup: 'New group',
  name: 'Name',
  none: 'Nothing here yet',
  saved: 'Saved here: {name}',
  savedView: 'Saved here: {name}, in {note}',
  savedCopy: 'Saved here: {name}. {note}',
});
/** Two presses this close together on the name of a group rename it. */
const TWICE_MS = 400;
const SHOW_ICONS = { topic: 'oneTopic', topics: 'allTopics', all: 'everything' };

/** Builds the bar beside the notes, and gives the part that the notes go in. */
export function createSideBar(doc, hostEl) {
  hostEl.textContent = '';
  hostEl.classList.add('tk-side-frame');
  const add = (tag, cls) => hostEl.appendChild(mk(doc, tag, cls));
  const bar = add('aside', 'tk-side');
  const edge = add('div', 'tk-side-edge');
  const strip = add('div', 'tk-side-strip');
  const main = add('div', '');
  return { main, parts: { frame: hostEl, bar, edge, strip, main } };
}

export function bindSideBar(ctx, parts) {
  const { doc } = ctx;
  const { bar } = parts;
  const add = (tag, cls) => bar.appendChild(mk(doc, tag, cls));
  ctx.side = {
    ...readKept(ctx),
    ...parts,
    most: ROWS,
    head: add('div', 'tk-side-head'),
    way: add('div', 'tk-side-way'),
    pins: add('div', 'tk-side-pins'),
    screens: add('div', 'tk-side-screens'),
  };
  ctx.side.list = add('nav', 'tk-side-tree');
  ctx.side.list.addEventListener('keydown', (ev) => onKey(ctx, ev));
  ctx.side.isPressed = watchPress(doc, bar);
  bindMenu(ctx);
  bindRowDrag(ctx);
  bindEdge(ctx, () => drawSideBar(ctx));
}

function drawHead(ctx) {
  const { doc, side } = ctx;
  const { head } = side;
  const shows = mk(doc, 'div', 'tk-side-shows');
  shows.setAttribute('role', 'group');
  shows.setAttribute('aria-label', say('howMuch'));
  for (const show of SHOWS) {
    const run = () => {
      openRows(ctx).clear();
      side.most = ROWS;
      keepSide(ctx, { show });
      drawSideBar(ctx);
    };
    shows.append(
      barButton(doc, {
        key: `side-show-${show}`,
        label: say(show),
        iconName: SHOW_ICONS[show],
        pressed: side.show === show,
        run,
      }),
    );
  }
  const search = () => openPalette() || ctx.screen.find.toggle();
  head.textContent = '';
  head.append(
    shows,
    barButton(doc, { key: 'side-search', label: say('search'), iconName: 'search', run: search }),
    foldButton(ctx),
  );
}

/** What the sign before a row says: a table, a list of records, or a note. */
const signOf = ({ kind, id }) =>
  kind === 'dataset' ? 'table' : kind === 'external_ref' ? 'link' : isOthers(id) ? 'list' : 'note';

function setOpen(ctx, id, isOpen) {
  openRows(ctx).set(id, isOpen);
  keepSide(ctx);
  drawSideBar(ctx);
}

function arrowOf(ctx, { id, path, title, isOpen }) {
  const label = say(isOpen ? 'close' : 'open', { name: title });
  const arrow = barButton(ctx.doc, {
    ...{ key: `side-arrow-${path}`, label, iconName: isOpen ? 'opened' : 'closed', cls: 'tk-side-arrow' },
    run: () => setOpen(ctx, id, !isOpen),
  });
  arrow.setAttribute('aria-expanded', String(isOpen));
  // With words beside every picture there is no room for the names of the notes.
  arrow.dataset.tkNoWords = '';
  return arrow;
}

/** Lets the user type another name in the row. */
export function startNaming(ctx, id, path = null) {
  Object.assign(ctx.side, { naming: id, namingAt: path });
  drawSideBar(ctx);
}

/** The first press on the name of a group opens or closes it. A second one right after it puts that back, and renames it. */
function pressGroup(ctx, { id, path, isOpen }) {
  const { side } = ctx;
  const { pressed } = side;
  const isTwice = pressed?.id === id && Date.now() - pressed.at < TWICE_MS && Boolean(ctx.userApi());
  side.pressed = isTwice ? null : { id, at: Date.now() };
  if (isTwice) Object.assign(side, { naming: id, namingAt: path });
  setOpen(ctx, id, !isOpen);
}

function boxFor(ctx, { id, path, node, saved }) {
  const { side, doc } = ctx;
  // Another window can give it another name while this one is typed.
  const was = saved ? saved.title : (node.title ?? '');
  const end = (text) => {
    side.naming = null;
    drawSideBar(ctx);
    (saved ? renameSaved : nameRow)(ctx, id, text, was);
  };
  const after = () => findRow(side.list, path)?.querySelector('.tk-side-name')?.focus();
  const { isPressed } = side;
  const more = { label: say('name'), value: was, cls: 'tk-side-box', most: 300 };
  return nameBox(doc, { key: 'side-name', ...more, isPressed, end, after });
}

const findRow = (list, path) => [...list.querySelectorAll('.tk-side-row')].find((el) => el.dataset.path === path);

/** The name of something that is saved at this level, with the note that it is in. */
function savedName(ctx, { path, saved }) {
  const { doc } = ctx;
  const { title, where, view, kept } = saved;
  const label = say(kept ? 'savedCopy' : view ? 'savedView' : 'saved', { name: title, note: where });
  const run = () => openSaved(ctx, saved);
  const more = view ? {} : { iconName: kept ? 'kept' : 'saved' };
  const name = barButton(doc, { key: `side-${path}`, label, text: title, cls: 'tk-side-name is-saved', run, ...more });
  if (view) name.prepend(viewSign(doc, view));
  if (where !== title) name.querySelector('.tk-nb-text')?.append(mk(doc, 'small', '', where));
  if (isOpenNow(ctx, saved)) name.setAttribute('aria-current', 'true');
  return name;
}

function rowOf(ctx, row, { isStop, isNaming }) {
  const { doc } = ctx;
  const { id, path, depth, title, node, isOpen, count, isHere } = row;
  const item = mk(doc, 'li', `tk-side-row${isHere ? ' is-here' : ''}`);
  Object.assign(item.dataset, { side: id, path, ...(isOpen === null ? {} : { open: String(isOpen) }) });
  item.style.setProperty?.('--depth', depth);
  const isGroup = isHeading(node);
  const label = count === null ? title : say('count', { name: title, count });
  const plain = () =>
    barButton(doc, {
      ...{ key: `side-${path}`, label, text: title, cls: isGroup ? 'tk-side-name is-heading' : 'tk-side-name' },
      iconName: isGroup ? (isOpen ? 'opened' : 'closed') : signOf(node),
      run: () => (isGroup ? pressGroup(ctx, row) : goTo(ctx, id)),
    });
  const name = row.saved ? savedName(ctx, row) : plain();
  if (isGroup) name.setAttribute('aria-expanded', String(isOpen));
  if (isHere) name.setAttribute('aria-current', 'page');
  if (count !== null) name.append(mk(doc, 'span', 'tk-side-count', region().number(count)));
  const hasArrow = isOpen !== null && !isGroup;
  item.append(hasArrow ? arrowOf(ctx, row) : mk(doc, 'span', 'tk-side-arrow'));
  if (isNaming) {
    item.append(boxFor(ctx, row));
    return item;
  }
  item.append(name);
  const of = { id, path, saved: row.saved, startNaming: (one) => startNaming(ctx, one, path) };
  if (hasMenu(ctx, row)) item.append(dotsFor(ctx, of, { key: `side-more-${path}`, name: title }));
  // One row at a time takes the Tab key. The arrow keys go to the others.
  for (const el of item.querySelectorAll('button')) el.tabIndex = isStop ? 0 : -1;
  return item;
}

/** What holds the note that was just opened has to be open, so that its row is in sight. Later the user can close it. */
function openWay(ctx, tree, openId) {
  const { side, local } = ctx;
  const key = `${ctx.coreBase()}/${openId}`;
  if (side.at === key || !tree.nodesById.has(openId)) return;
  side.at = key;
  const opened = openRows(ctx);
  const [top, ...way] = wayDown(tree, openId, local.rootNodeId);
  for (const id of [...(side.show === 'topic' && tree.isTopic(top) ? [] : [top]), ...way].filter(
    (one) => one !== openId,
  ))
    opened.set(id, true);
  keepSide(ctx);
}

/** Strategy, References and Watchers always show, as the first source and watcher are made there. Another screen does once there is something in it, so that the list stays short. */
const isInUse = ({ local }, id) =>
  ALWAYS.includes(id) ||
  id === local.activeContainerId ||
  screenSources(id).some((from) => liveNodes(local, from).length > 0);

/** The screens that the app itself keeps, such as Strategy (#3930). */
function drawScreens(ctx) {
  const { doc, side, local } = ctx;
  side.screens.textContent = '';
  if (local.nodes.length === 0) return;
  for (const id of SCREEN_IDS.filter((one) => isInUse(ctx, one))) {
    const text = screenTitle(id);
    const run = () => goTo(ctx, id);
    const more = { iconName: screenIcon(id), cls: 'tk-side-top' };
    const row = barButton(doc, { key: `side-${id}`, label: text, text, run, ...more });
    if (id === local.activeContainerId) row.setAttribute('aria-current', 'page');
    side.screens.append(row);
  }
}

function drawTree(ctx) {
  const { doc, side, local } = ctx;
  const { list } = side;
  const openId = local.activeContainerId;
  // A name that is being typed stays where it is, unless what it names is gone.
  const box = list.querySelector('.tk-side-box');
  const { naming } = side;
  if (!isSaved(naming) && !local.nodes.some((n) => n.id === naming)) side.naming = null;
  if (side.naming && box && doc.activeElement === box) return;
  const tree = treeOf(ctx);
  openWay(ctx, tree, openId);
  const { most, show } = side;
  const { head, rows, isCut } = rowsOf(tree, {
    show,
    openId,
    topic: local.rootNodeId,
    setOpen: openRows(ctx),
    most,
    savedIn: (id) => savedIn(ctx, id),
  });
  const top = list.scrollTop;
  list.textContent = '';
  list.setAttribute('aria-label', say('bar'));
  if (local.nodes.length === 0) return;
  const isHead = head === openId;
  const text = tree.isTopic(head) ? titleIn(tree, head) : allResearch();
  const name = barButton(doc, { key: 'side-head', label: text, text, cls: 'tk-side-top', run: () => goTo(ctx, head) });
  if (isHead) name.setAttribute('aria-current', 'page');
  const all = mk(doc, 'ul', 'tk-side-list');
  const stop = rows.find((row) => row.isHere) ?? rows[0];
  // It can show in several places, and the box goes in the row that was pressed.
  const sames = rows.filter((row) => row.id === side.naming);
  const named = sames.find((row) => row.path === side.namingAt) ?? sames[0];
  // One that is not in sight can't be named, and must not take the keyboard later.
  if (!named) side.naming = null;
  all.append(...rows.map((row) => rowOf(ctx, row, { isStop: row === stop, isNaming: row === named })));
  list.append(name, all);
  if (rows.length === 0) list.append(mk(doc, 'p', 'tk-side-none', say('none')));
  const more = () => ((side.most += ROWS), drawSideBar(ctx));
  const { onNewTopic } = ctx.screen.host;
  if (onNewTopic && !tree.isTopic(head)) {
    const text = { label: say('newTopic'), text: say('newTopic'), iconName: 'add' };
    list.append(barButton(doc, { key: 'side-new-topic', ...text, run: () => void onNewTopic() }));
  }
  if (ctx.userApi() && tree.isTopic(head)) {
    const text = { label: say('newGroup'), text: say('newGroup'), iconName: 'add' };
    list.append(barButton(doc, { key: 'side-new-group', ...text, run: () => void makeGroup(ctx, head) }));
  }
  if (isCut) list.append(barButton(doc, { key: 'side-more', label: say('more'), text: say('more'), run: more }));
  list.scrollTop = top;
  const typed = list.querySelector('.tk-side-box');
  typed?.focus?.();
  typed?.select?.();
  if (side.shown === side.at) return;
  side.shown = side.at;
  all.querySelector('.is-here')?.scrollIntoView?.({ block: 'nearest' });
}

/** When the row with the focus goes, the focus is for where it went, or for the row that has its place now. */
function rowInFocus({ doc, side: { list } }) {
  const el = doc.activeElement;
  const was = el && list.contains(el) && el.closest?.('.tk-side-row');
  if (!was) return null;
  const nth = [...list.querySelectorAll('.tk-side-row')].indexOf(was);
  const { side: id } = was.dataset;
  return () => {
    const rows = [...list.querySelectorAll('.tk-side-row')];
    if (rows.includes(was) || list.contains(doc.activeElement)) return;
    const next = rows.find((row) => row.dataset.side === id) ?? rows[Math.min(nth, rows.length - 1)];
    next?.querySelector('.tk-side-name')?.focus();
  };
}

export function drawSideBar(ctx) {
  const { doc, side } = ctx;
  const back = rowInFocus(ctx);
  keepFocus(doc, side.frame, () => {
    drawFold(ctx);
    drawHead(ctx);
    drawWay(ctx, () => drawSideBar(ctx));
    drawPins(ctx, (pin) =>
      ctx.userApi() ? [dotsFor(ctx, { pin }, { key: `side-more-pin-${pin.row.id}`, name: pin.title })] : [],
    );
    drawScreens(ctx);
    drawTree(ctx);
  });
  back?.();
  nameMenu(ctx);
  side.panels.syncButtons();
}

/** The arrow keys go from row to row, and open and close them, as in any tree. */
function onKey(ctx, ev) {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const { list } = ctx.side;
  const at = ev.target.closest?.('.tk-side-row');
  if (!at) return;
  const rows = [...list.querySelectorAll('.tk-side-row')];
  const nth = rows.indexOf(at);
  const inward = isFromRight(list) ? 'ArrowLeft' : 'ArrowRight';
  const outward = isFromRight(list) ? 'ArrowRight' : 'ArrowLeft';
  const isOpen = at.dataset.open ?? null;
  const { side: id, path } = at.dataset;
  const go = (row) => {
    if (!row) return;
    for (const el of at.querySelectorAll('button')) el.tabIndex = -1;
    for (const el of row.querySelectorAll('button')) el.tabIndex = 0;
    row.querySelector('.tk-side-name').focus();
  };
  const jobs = {
    ArrowDown: () => go(rows[nth + 1]),
    ArrowUp: () => go(rows[nth - 1]),
    F2: () =>
      (isSaved(id) ? Boolean(ctx.userApi()) : canMove(ctx, whatIn(ctx, path).nodes)) && startNaming(ctx, id, path),
    Home: () => go(rows[0]),
    End: () => go(rows.at(-1)),
    [inward]: () =>
      isOpen === 'false'
        ? setOpen(ctx, id, true)
        : isOpen && go(rows[nth + 1]?.dataset.path.startsWith(`${path}/`) ? rows[nth + 1] : null),
    [outward]: () =>
      isOpen === 'true'
        ? setOpen(ctx, id, false)
        : go(rows.find((row) => row.dataset.path === path.slice(0, path.lastIndexOf('/')))),
  };
  if (!jobs[ev.key]) return;
  ev.preventDefault();
  ev.stopPropagation();
  jobs[ev.key]();
}
