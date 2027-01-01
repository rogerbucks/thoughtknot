// The side bar of the notes (#3851): where to go. At the top are Back and Up, and under them the topic that is open with its
// groups and notes, as a tree. It never holds a filter or a link, because those are in the tabs and beside the note.

import { allResearch } from './common-words.js';
import { openPalette } from './app-palette.js';
import { barButton, keepFocus, mk } from './note-screen-menus.js';
import { isFromRight } from './note-way.js';
import { isOthers } from './other-records.js';
import { region } from './region.js';
import { keepSide, openRows, readKept } from './side-bar-keep.js';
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
  none: 'Nothing here yet',
});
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
  };
  ctx.side.list = add('nav', 'tk-side-tree');
  ctx.side.list.addEventListener('keydown', (ev) => onKey(ctx, ev));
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
  return arrow;
}

function rowOf(ctx, row, { isStop }) {
  const { doc } = ctx;
  const { id, path, depth, title, node, isOpen, count, isHere } = row;
  const item = mk(doc, 'li', `tk-side-row${isHere ? ' is-here' : ''}`);
  Object.assign(item.dataset, { side: id, path });
  item.style.setProperty?.('--depth', depth);
  const isGroup = isHeading(node);
  const label = count === null ? title : say('count', { name: title, count });
  const name = barButton(doc, {
    ...{ key: `side-${path}`, label, text: title, cls: isGroup ? 'tk-side-name is-heading' : 'tk-side-name' },
    iconName: isGroup ? (isOpen ? 'opened' : 'closed') : signOf(node),
    run: () => (isGroup ? setOpen(ctx, id, !isOpen) : goTo(ctx, id)),
  });
  if (isGroup) name.setAttribute('aria-expanded', String(isOpen));
  if (isHere) name.setAttribute('aria-current', 'page');
  if (count !== null) name.append(mk(doc, 'span', 'tk-side-count', region().number(count)));
  const hasArrow = isOpen !== null && !isGroup;
  item.append(hasArrow ? arrowOf(ctx, row) : mk(doc, 'span', 'tk-side-arrow'), name);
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

function drawTree(ctx) {
  const { doc, side, local } = ctx;
  const { list } = side;
  const openId = local.activeContainerId;
  const tree = treeOf(ctx);
  openWay(ctx, tree, openId);
  const { most, show } = side;
  const { head, rows, isCut } = rowsOf(tree, { show, openId, topic: local.rootNodeId, setOpen: openRows(ctx), most });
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
  all.append(...rows.map((row) => rowOf(ctx, row, { isStop: row === stop })));
  list.append(name, all);
  if (rows.length === 0) list.append(mk(doc, 'p', 'tk-side-none', say('none')));
  const more = () => ((side.most += ROWS), drawSideBar(ctx));
  const { onNewTopic } = ctx.screen.host;
  if (onNewTopic && !tree.isTopic(head)) {
    const text = { label: say('newTopic'), text: say('newTopic'), iconName: 'add' };
    list.append(barButton(doc, { key: 'side-new-topic', ...text, run: () => void onNewTopic() }));
  }
  if (isCut) list.append(barButton(doc, { key: 'side-more', label: say('more'), text: say('more'), run: more }));
  list.scrollTop = top;
  if (side.shown === side.at) return;
  side.shown = side.at;
  all.querySelector('.is-here')?.scrollIntoView?.({ block: 'nearest' });
}

export function drawSideBar(ctx) {
  const { doc, side } = ctx;
  keepFocus(doc, side.frame, () => {
    drawFold(ctx);
    drawHead(ctx);
    drawWay(ctx, () => drawSideBar(ctx));
    drawTree(ctx);
  });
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
  const isOpen = at.querySelector('[aria-expanded]')?.getAttribute('aria-expanded') ?? null;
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
