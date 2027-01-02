// Search inside the open note (#3437): every match is marked, counted and stepped through. The marks are drawn over the
// words by the browser, so the words, the highlights and the caret stay as they are, and nothing is stored.

import { insideIn } from './all-notes.js';
import { isAllAreas } from './research-scope.js';
import { buildMaps } from './stage2-scope.js';
import { placesShown } from './note-views.js';
import { buildScopedMaps } from './stage2-slash-actions.js';
import { openPalette } from './app-palette.js';
import { drawDataFind } from './data-table-find.js';
import { findBy } from './list-index.js';
import { ITEM } from './note-screen-pick.js';
import { barButton, isMac, mk, withKeys } from './note-screen-menus.js';
import { isBehind } from './note-screen-undo.js';
import { allWords, plainWords } from './note-words.js';
import { normalizeSearchParams } from './search-filter-ui.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenFind', {
  searchNote: 'Search this note',
  searchAll: 'Search or do anything',
  at: '{at} of {count}',
  none: 'No match',
  hidden: { one: '+{count} hidden', other: '+{count} hidden' },
  inClosed: { one: '{count} in closed notes', other: '{count} in closed notes' },
  openClosed: 'Open the closed notes with a match, and go to the first',
  whyHidden: 'Items that are folded, in another tab or filtered out have a match too',
  matchCapitals: 'Match capitals',
  matchCase: 'Aa',
  showOnlyMatches: 'Show only the matches',
  onlyMatches: 'Only matches',
  previousMatch: 'Previous match',
  nextMatch: 'Next match',
  searchAllNotes: 'Search all notes',
  allNotes: 'All notes',
  closeSearch: 'Close search',
});

const ALL = 'tk-find';
const NOW = 'tk-find-now';
/** What is not part of the words of a note. */
const SKIP = 'select, option, input, textarea, script, style, svg, [hidden], .tk-dt-states, .tk-dt-why';
/** Buttons that show the name of an item. The words on the others belong to the app. */
const NAMES = '.tk-chart-bar-row, .tk-cycle-chip, .tk-diamond-chip, .tk-map-chip, .tk-tab-btn';
const isAppWords = (el) => Boolean(el.closest(SKIP) || (el.closest('button') && !el.closest(NAMES)));
/** Where words are being written now. */
const isWritten = (el) => el.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
/** Words can be found across bold and links, but not from one of these into the next. */
const BLOCK =
  // eslint-disable-next-line thoughtknot/words-in-a-list -- names of elements
  'p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, summary, figcaption, dt, dd, div, section, header, article';

/** Finds the words in one text after another. Any space or line break counts as a space. */
function finderOf(query, { capitals = false } = {}) {
  const words = query.trim();
  if (!words) return () => [];
  const safe = words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const pattern = new RegExp(safe, capitals ? 'gu' : 'giu');
  return (text) => [...text.matchAll(pattern)].map((m) => [m.index, m.index + m[0].length]);
}

/** Where the words are in a text. */
export const placesIn = (text, query, options) => finderOf(query, options)(text);

/** Every item that a note shows, also inside the notes in it. */
export function itemsWithin(local, rootId) {
  const { nodes, placements } = local;
  // The list of everything is not stored as a note.
  if (isAllAreas(rootId)) {
    const { nodesById, placementsByParent } = buildMaps(local);
    const all = insideIn(buildScopedMaps(local, nodesById, placementsByParent).placementsByParent, rootId);
    return nodes.filter((n) => all.has(n.id) && !n.deleted_at);
  }
  const inside = new Set();
  const next = [];
  const take = (places) => {
    for (const p of places) {
      if (p.deleted_at || inside.has(p.child_id) || p.child_id === rootId) continue;
      inside.add(p.child_id);
      next.push(p.child_id);
    }
  };
  take(placesShown(local, rootId));
  while (next.length > 0) take(findBy(placements, 'parent_id', next.pop()));
  return nodes.filter((n) => inside.has(n.id) && !n.deleted_at);
}

/** The items that have a match that the screen does not show: folded, in another tab, or filtered out. */
export function findUnseen(local, rootId, seen, query, options) {
  const find = finderOf(query, options);
  const has = (text) => find(text).length > 0;
  const isFound = (n) => has(n.title || '') || allWords(n).some((words) => has(plainWords(words, Infinity)));
  return itemsWithin(local, rootId).filter((n) => !seen.has(n.id) && isFound(n));
}
export const countUnseen = (...given) => findUnseen(...given).length;

/** The words of the note, in runs that belong together. Some of them can be folded away. */
function runsIn(root) {
  const { doc, view } = { doc: root.ownerDocument, view: root.ownerDocument?.defaultView };
  if (!doc?.createTreeWalker || !view) return [];
  const { SHOW_TEXT, SHOW_ELEMENT } = view.NodeFilter;
  const walker = doc.createTreeWalker(root, SHOW_TEXT | SHOW_ELEMENT);
  const runs = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // A line break in the middle of a paragraph has no text of its own, and counts as a space.
    if (node.tagName === 'BR' && runs.length > 0) runs.at(-1).text += '\n';
    const el = node.parentElement;
    if (!node.data || !el || isAppWords(el)) continue;
    const block = el.closest(BLOCK);
    if (runs.at(-1)?.block !== block) runs.push({ block, parts: [], text: '' });
    const run = runs.at(-1);
    run.parts.push({ node, at: run.text.length });
    run.text += node.data;
  }
  return runs;
}

/** Reads the words of a note once, and again only after something in it changed */
function keepRuns(root, Watcher) {
  let runs = null;
  if (!Watcher) return { read: () => runsIn(root), stop() {} };
  const watcher = new Watcher(() => (runs = null));
  const what = { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] };
  watcher.observe(root, what);
  return {
    read() {
      if (watcher.takeRecords().length > 0) runs = null;
      return (runs ??= runsIn(root));
    },
    stop: () => watcher.disconnect(),
  };
}

/** The matches on the screen, as ranges. */
function rangesIn(runs, query, options) {
  const find = finderOf(query, options);
  return runs.flatMap(({ block, parts, text }) => {
    const places = find(text);
    // Only a match is asked whether it shows, because asking makes the browser lay out the note.
    if (places.length === 0 || !(block?.getClientRects().length > 0)) return [];
    return places.map(([from, to]) => {
      const start = parts.findLast(({ at }) => at <= from);
      const end = parts.findLast(({ at }) => at < to);
      const range = block.ownerDocument.createRange();
      range.setStart(start.node, from - start.at);
      range.setEnd(end.node, to - end.at);
      return range;
    });
  });
}

const itemOf = (range) => range.startContainer.parentElement?.closest(ITEM);
/** The item that a match names, which for a button is not the one that it is in. */
function idOf(range) {
  const button = range.startContainer.parentElement?.closest(NAMES);
  const { names, chipFor, quicklookId, tabId } = button?.dataset ?? {};
  return names ?? chipFor ?? quicklookId ?? tabId ?? itemOf(range)?.dataset.nodeId;
}

/** The items that are being written in. */
function writtenIn({ doc, ui }) {
  const now = doc.activeElement;
  const boxes = ['.tk-edit', '.tk-t-box'].flatMap((box) => [...(ui.treeHost.querySelectorAll?.(box) ?? [])]);
  if (now && isWritten(now) && ui.treeHost.contains(now)) boxes.push(now);
  return boxes.map((el) => el.closest(ITEM)).filter(Boolean);
}

function paint({ defaultView: view }, ranges, now) {
  if (!view?.CSS?.highlights || !view.Highlight) return;
  const put = (name, list) =>
    list.length > 0 ? view.CSS.highlights.set(name, new view.Highlight(...list)) : view.CSS.highlights.delete(name);
  put(
    ALL,
    ranges.filter((one) => one !== now),
  );
  put(NOW, now ? [now] : []);
}

const OUT = 'is-no-match';

/** Hides the items without a match, or fades them on a map, where the others have to stay in their place. */
function showOnly(ctx, isOn, ranges, wasOut) {
  // An item that is being written in stays, also when its words no longer match.
  const matched = ranges.map(itemOf).filter(Boolean);
  const found = new Set([...matched, ...writtenIn(ctx)]);
  const holding = new Set();
  for (const item of found) for (let el = item; el; el = el.parentElement?.closest(ITEM)) holding.add(el);
  let isChanged = false;
  for (const el of ctx.ui.treeHost.querySelectorAll?.(ITEM) ?? []) {
    const isOut = isOn && matched.length > 0 && !holding.has(el) && !el.classList.contains('is-root');
    el.classList.toggle(OUT, isOut);
    if (wasOut.has(el) !== isOut) isChanged = true;
  }
  return isChanged;
}

/** The search bar of a note. */
export function createFind(ctx, screen) {
  const { doc, ui, local, hostEl } = ctx;
  const find = { isOpen: false, query: '', capitals: false, only: false };
  local.find = find;
  let ranges = [];
  let at = -1;
  let waiting = null;
  let watcher = null;
  let words = null;

  const bar = ui.findBar;
  bar.setAttribute('role', 'search');
  bar.setAttribute('aria-label', say('searchNote'));
  bar.hidden = true;
  const input = mk(doc, 'input', 'tk-find-words');
  Object.assign(input, { type: 'search', placeholder: say('searchNote'), autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', say('searchNote'));
  input.dataset.k = 'find-words';
  const count = mk(doc, 'span', 'tk-find-count');
  count.setAttribute('role', 'status');

  /** In the list of everything, a match can be in a note that is closed. What was opened already is not offered again. */
  let closed = [];
  let opened = new Set();
  let toFind = null;
  const openClosed = () => {
    const ids = closed.map((n) => n.id);
    for (const id of ids) opened.add(id);
    toFind = new Set(ids);
    local.openFound = ids;
    ctx.renderStage();
    look();
    bar.querySelector?.('[data-k="find-next"]')?.focus?.();
  };
  const closedButton = barButton(doc, { key: 'find-closed', label: say('openClosed'), text: ' ', run: openClosed });
  closedButton.hidden = true;

  const data = mk(doc, 'div', 'tk-find-row tk-find-data');
  data.hidden = true;

  const showCount = () => {
    drawDataFind(ctx, data, find.isOpen ? find.query : '');
    closedButton.hidden = true;
    if (!find.query.trim()) return void (count.textContent = '');
    const options = { capitals: find.capitals };
    const seen = new Set([...ranges.map(idOf), ...writtenIn(ctx).map((el) => el.dataset.nodeId)]);
    const { activeContainerId: here } = local;
    const all = findUnseen(local, here, seen, find.query, options);
    closed = isAllAreas(here) && local.isShutInAll ? all.filter((n) => !opened.has(n.id)) : [];
    const unseen = all.length - closed.length;
    closedButton.hidden = closed.length === 0;
    const words = say('inClosed', { count: closed.length });
    closedButton.querySelector('.tk-nb-text').textContent = words;
    closedButton.setAttribute('aria-label', `${words}. ${say('openClosed')}`);
    const where = ranges.length > 0 ? say('at', { at: at + 1, count: ranges.length }) : say('none');
    count.textContent = `${where}${unseen > 0 ? ` ${say('hidden', { count: unseen })}` : ''}`;
    count.title = unseen > 0 ? say('whyHidden') : '';
  };

  const goTo = (next, { isMoving = true } = {}) => {
    at = ranges.length > 0 ? (next + ranges.length) % ranges.length : -1;
    const now = ranges[at] ?? null;
    paint(doc, ranges, now);
    if (now && isMoving) now.startContainer.parentElement.scrollIntoView({ block: 'center', inline: 'nearest' });
    showCount();
  };

  /** Looks again. The match that the user was at stays the one, where it is still there. */
  const look = ({ isNew = false } = {}) => {
    const was = ranges[at];
    // What the last search hid is shown first, or the new words would not be found in it.
    const wasOut = new Set(ui.treeHost.querySelectorAll?.(`.${OUT}`) ?? []);
    for (const el of wasOut) el.classList.remove(OUT);
    // The name of the open note is in the bar above it.
    const title = ui.toolbar.querySelector?.('[data-k="title"]');
    const runs = find.isOpen ? [...(title ? runsIn(title) : []), ...words.read()] : [];
    ranges = rangesIn(runs, find.query, { capitals: find.capitals });
    if (showOnly(ctx, find.isOpen && find.only, ranges, wasOut)) ctx.drawMarks?.();
    const first = toFind ? ranges.findIndex((r) => toFind.has(idOf(r))) : -1;
    // The notes that were opened are drawn in steps, so their words can come a little later.
    if (first > -1) {
      toFind = null;
      return goTo(first);
    }
    const same = was
      ? ranges.findIndex((r) => r.startContainer === was.startContainer && r.startOffset === was.startOffset)
      : -1;
    goTo(isNew ? 0 : same > -1 ? same : Math.max(0, Math.min(at, ranges.length - 1)), { isMoving: isNew });
  };
  const soon = () => {
    if (waiting !== null) return;
    const wait = doc.defaultView?.requestAnimationFrame ?? ((fn) => setTimeout(fn, 0));
    waiting = wait(() => {
      waiting = null;
      if (find.isOpen) look();
    });
  };

  const toggles = {
    capitals: barButton(doc, {
      key: 'find-capitals',
      label: say('matchCapitals'),
      text: say('matchCase'),
      pressed: false,
    }),
    only: barButton(doc, { key: 'find-only', label: say('showOnlyMatches'), text: say('onlyMatches'), pressed: false }),
  };
  for (const [key, button] of Object.entries(toggles)) {
    button.onclick = () => {
      find[key] = !find[key];
      button.setAttribute('aria-pressed', String(find[key]));
      look({ isNew: key === 'capitals' });
    };
  }

  const close = ({ refocus = true } = {}) => {
    if (!find.isOpen) return;
    find.isOpen = false;
    watcher?.disconnect();
    words?.stop();
    words = null;
    // The notes that it opened are closed again by what comes next, so they are offered again.
    [opened, toFind] = [new Set(), null];
    bar.hidden = true;
    hostEl.classList.remove('is-finding');
    look();
    screen.showFinding();
    if (refocus) screen.findButton()?.focus?.();
  };
  const open = () => {
    if (ctx.inkController?.getState().drawMode) ctx.toggleDraw();
    screen.panels.close({ refocus: false });
    const isNew = !find.isOpen;
    find.isOpen = true;
    bar.hidden = false;
    hostEl.classList.add('is-finding');
    screen.showFinding();
    if (isNew) {
      const Watcher = doc.defaultView?.MutationObserver;
      words = keepRuns(ui.treeHost, Watcher);
      watcher ??= Watcher ? new Watcher(soon) : null;
      watcher?.observe(ui.treeHost, { childList: true, characterData: true, subtree: true });
      look({ isNew: true });
    }
    input.focus();
    input.select?.();
  };
  const step = (by) => goTo(at + by);
  /** Another vault is opened, and the words that were looked for go as well. */
  const forget = () => {
    close({ refocus: false });
    Object.assign(input, { value: '' });
    find.query = '';
    showCount();
  };

  input.oninput = () => {
    find.query = input.value;
    [opened, toFind] = [new Set(), null];
    look({ isNew: true });
  };
  bar.addEventListener('keydown', (ev) => {
    if (ev.isComposing || !(ev.key === 'Escape' || (ev.key === 'Enter' && ev.target === input))) return;
    // The screen itself can be a dialog, and Escape would close that too.
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.key === 'Escape') close();
    else step(ev.shiftKey ? -1 : 1);
  });
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      const isKey = (ev.metaKey || ev.ctrlKey) && !ev.altKey && !ev.shiftKey && String(ev.key).toLowerCase() === 'f';
      // While presenting there is no place for it, and the browser looks by itself.
      if (!isKey || ctx.show?.isOn() || !hostEl.getClientRects?.().length || isBehind(doc, hostEl)) return;
      ev.preventDefault();
      ev.stopPropagation();
      open();
    },
    true,
  );

  const everywhere = () => {
    // Words from a search that was closed are not carried along.
    const query = find.isOpen ? find.query : '';
    close({ refocus: false });
    if (query.trim()) {
      local.searchParams = normalizeSearchParams({ ...local.searchParams, q: query });
      local.searchQuery = query;
      ctx.renderStage();
    }
    screen.panels.open('search', screen.findButton());
  };
  const main = mk(doc, 'div', 'tk-find-row');
  main.append(
    input,
    count,
    barButton(doc, { key: 'find-back', label: say('previousMatch'), iconName: 'up', run: () => step(-1) }),
    barButton(doc, { key: 'find-next', label: say('nextMatch'), iconName: 'down', run: () => step(1) }),
  );
  const more = mk(doc, 'div', 'tk-find-row');
  more.append(
    toggles.capitals,
    toggles.only,
    barButton(doc, { key: 'find-all', label: say('searchAllNotes'), text: say('allNotes'), run: everywhere }),
    barButton(doc, { key: 'find-close', label: say('closeSearch'), iconName: 'close', run: () => close() }),
  );
  bar.append(main, closedButton, more, data);
  return { open, close, forget, toggle: () => (find.isOpen ? close() : open()), isOpen: () => find.isOpen };
}

/** The round button searches everything. Only where the app has no palette, it looks in this note. */
export const searchButton = (ctx, screen) => {
  const run = () => openPalette() || screen.find.toggle();
  const label = say('searchAll');
  const props = {
    key: 'search',
    label,
    iconName: 'search',
    cls: 'tk-nb-round',
    pressed: Boolean(ctx.local.find?.isOpen),
    run,
  };
  return withKeys(barButton(ctx.doc, props), 'Meta+K Control+K', isMac() ? '⌘K' : 'Ctrl+K');
};
