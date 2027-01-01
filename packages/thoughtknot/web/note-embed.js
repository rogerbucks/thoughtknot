// Something else shown inside the words of a note (#3459): the original itself, in a view that belongs to the place. A
// change made in it changes the original, unless the place shows another version than the one the original has now. The line it stands for is in `note-embed-line.js`.

import { renderExternalRefCard } from './altitude-and-media-ui.js';
import { renderChartLayout, renderLeafElement } from './container-render-views.js';
import { sizeSlot } from './item-size.js';
import { renderSmallMap } from './layout-map-small.js';
import { getLayout } from './layout-registry.js';
import { renderUnifiedMultimediaBody } from './multimedia-block-view.js';
import { canHaveFields, isNumberKind, readValue } from './field-values.js';
import { embedPlace, isFixed as isInFixed, keepLanesOf } from './note-embed-line.js';
import { isLive, placeShows, screenOf } from './note-embed-places.js';
import { lineOf } from './note-embed-put.js';
import { inWords, isShort, rawOf } from './note-fields-data.js';
import { renderDataTable } from './data-table.js';
import { DATA_VIEWS, renderDataView } from './data-table-views.js';
import { colourItem, hitsFor, showRules } from './note-colours.js';
import { renderDates, showDays } from './note-dates.js';
import { showDocument } from './note-document.js';
import { showBoxLayouts } from './note-box-layouts.js';
import { showIdeaLayouts } from './note-idea-layouts.js';
import { showLinkLayouts } from './note-links.js';
import { showReadLayouts } from './note-read-layouts.js';
import { markPictures } from './markdown-body.js';
import { headGroups, showGroups } from './note-groups-view.js';
import { measuresOf } from './note-measures.js';
import { arrangeNote, columnsOf, groupsIn, leftIn } from './note-options.js';
import { layoutHere, viewHere } from './note-embed-view.js';
import { nameOf as viewName } from './note-view-jobs.js';
import { goTo } from './side-bar-way.js';
import { deltasOf, lookingLike } from './note-views.js';
import { drawInk } from './note-embed-ink.js';
import { renderPivot } from './note-pivot.js';
import { barButton, icon, mk } from './note-screen-menus.js';
import { offerInItems } from './note-screen-write.js';
import { openSince } from './note-since.js';
import { ITEM } from './note-screen-pick.js';
import { picturesOf } from './note-screen-pictures.js';
import { putBack } from './note-screen-remove.js';
import { showSizes } from './note-screen-space.js';
import { renderNoteTable } from './note-table.js';
import { showLooks } from './note-theme.js';
import { renderTree } from './note-tree.js';
import { region } from './region.js';
import { makeTreeCallbacks } from './stage2-workspace-actions.js';
import { wordsFor } from './words.js';

const PLACE = '.tk-embed';
/** What is shown inside something that is shown. Deeper than this it is a line that opens it. */
const MOST_DEEP = 2;
/** A note with more than these still opens quickly, because the rest are lines too. */
const MOST = 40;
/** Rows of the same item in the other tables of a screen are told apart by a number, which starts here for each place. */
const COPIES = 1000;

const say = wordsFor('embed', {
  open: 'Open "{title}"',
  untitled: 'Untitled',
  asCard: '{title}, shown in this note',
  asTable: '{title}, shown as a table',
  asPivot: '{title}, shown as a pivot',
  asChart: '{title}, shown as a chart',
  asBoard: '{title}, shown as a board',
  asCalendar: '{title}, shown as a calendar',
  asSchedule: '{title}, shown as a schedule',
  asHierarchy: '{title}, shown as a hierarchy',
  asMap: '{title}, shown as a map',
  asDrawing: '{title}, a drawing',
  asData: '{title}, a data table',
  bare: 'This drawing has no lines.',
  drawnOn: 'The drawings on this map show when the note is open.',
  held: { one: '{count} item in it', other: '{count} items in it' },
  left: '{left} of {all} shown',
  none: 'Nothing here matches the filter of that note.',
  empty: 'Nothing is in this note yet.',
  short: 'Not all of its items are here, because there are so many notes.',
  noNumbers: 'A chart needs numbers. Give its items a field with a number.',
  looking: 'Looking for this note...',
  gone: '"{title}" was deleted.',
  bringBack: 'Bring it back',
  missing: "This can't be shown here. It may be in your other set of notes, or be gone for good.",
  failed: "This can't be shown now. {why}",
  cut: 'Open the note to see what is in it.',
  frozen: 'Frozen, {when}',
  since: 'What changed?',
  sinceIt: 'What changed in "{title}" since {when}',
  waiting: 'This is how it was on {when}. Later changes wait for you in the note itself.',
  waitingInside: 'This is how it was before newer changes. They wait for you in the notes themselves.',
  unseen: 'An assistant made this note. It shows here after you check it, in Review.',
  ofView: '{title}: {view}',
  openToChange: 'This is a saved view. Open it to change something.',
  noCopy: 'The dated copy that was shown here is gone. Its menu can show the note as it is now.',
});

const dayOf = (at) => region().dayOfInstant(at);
const nameOf = (node) => node.title || say('untitled');

/** One line that opens the note, where showing it would go round in a circle or on for too long. */
function drawLink(ctx, node) {
  const run = () => ctx.openNote(node.id);
  const title = nameOf(node);
  const key = `embed-link-${node.id}`;
  const button = barButton(ctx.doc, { key, label: say('open', { title }), text: title, iconName: 'open', run });
  button.classList.add('tk-embed-link');
  return button;
}

const note = (ctx, text) => mk(ctx.doc, 'p', 'tk-embed-say', text);

const drawWords = ({ ctx, node, nodesById, callbacks }) =>
  renderUnifiedMultimediaBody({
    ...{ doc: ctx.doc, node, nodesById, edges: ctx.local.edges, inkStrokes: ctx.local.inkStrokes, callbacks },
    activeZone: ctx.getZone(),
  });

function drawCard(job) {
  const { ctx, node, places, callbacks, isLoaded } = job;
  if (node.kind === 'external_ref') return [renderExternalRefCard({ doc: ctx.doc, node, callbacks })];
  const body = drawWords(job);
  if (!isLoaded) return [body, note(ctx, say('cut'))];
  return places.length > 0 ? [body, note(ctx, say('held', { count: places.length }))] : [body];
}

function drawTable({ ctx, node, places, nodesById, nth, isFixed }) {
  const computed = getLayout('table').compute({ placements: places, nodesById });
  const table = renderNoteTable(ctx, node, computed, { firstCopy: nth * COPIES, readOnly: isFixed });
  return [table];
}

/** The items in lanes, by the field that the note has them in. Letting go in another lane sets it, as in the note itself. */
function drawBoard({ ctx, node, places, nodesById, callbacks, isFixed }) {
  const { doc, local } = ctx;
  const groups = groupsIn(ctx, node.id) ?? [];
  const isBare = groups.every((group) => group.nodes.length === 0);
  if (isBare) return [note(ctx, say(leftIn(ctx, node.id)?.left === 0 ? 'none' : 'empty'))];
  const { edges, inkStrokes } = local;
  const body = mk(doc, 'div', 'tk-container-body layout-body-board');
  for (const item of getLayout('board').compute({ placements: places }).items) {
    const slot = mk(doc, 'div', 'tk-slot');
    sizeSlot(slot, item);
    const child = nodesById.get(item.child_id);
    const how = {
      readOnly: isFixed,
      stepInOnDoubleClick: true,
      placement: item,
      nodesById,
      edges,
      inkStrokes,
      callbacks,
    };
    const card = renderLeafElement(doc, child, { ...how, activeZone: ctx.getZone() });
    card.ondblclick = (ev) => {
      ev.stopPropagation();
      if (!ev.target?.closest?.('a, button, input, textarea, select')) ctx.openNote(item.child_id);
    };
    slot.append(card);
    body.append(slot);
  }
  headGroups(ctx, node.id, body, groups);
  return [body];
}

/** The items by their dates, or by what is under what, as in the note itself. A change made there is one in the original. */
const drawWhole =
  (as, render) =>
  ({ ctx, node, places, nodesById }) => {
    if (places.length === 0) return [note(ctx, say(leftIn(ctx, node.id)?.left === 0 ? 'none' : 'empty'))];
    const body = mk(ctx.doc, 'div', `tk-container-body layout-body-${as}`);
    body.append(render(ctx, node, getLayout(as).compute({ placements: places, nodesById }), nodesById));
    return [body];
  };

/** Each item by its name, where it is on the map. */
function drawMap({ ctx, node, places, nodesById, callbacks }) {
  if (places.length === 0) return [note(ctx, say(leftIn(ctx, node.id)?.left === 0 ? 'none' : 'empty'))];
  const { items } = getLayout('spatial').compute({ placements: places, nodesById });
  const map = renderSmallMap(
    ctx.doc,
    { items: items.map((item) => ({ ...item, node: nodesById.get(item.placement.child_id) })) },
    { callbacks },
  );
  const isDrawnOn = picturesOf(ctx.local, node.id).some(({ kept }) => kept.as === 'page');
  return isDrawnOn ? [map, note(ctx, say('drawnOn'))] : [map];
}

const drawDrawing = ({ ctx, node }) => [
  drawInk(ctx, node.id, say('asDrawing', { title: nameOf(node) })) ?? note(ctx, say('bare')),
];

/** A bar for each item that has a number, from the first column that has any. */
function drawChart({ ctx, node, places, nodesById, callbacks }) {
  if (places.length === 0) return [note(ctx, say(leftIn(ctx, node.id)?.left === 0 ? 'none' : 'empty'))];
  const nodes = [...new Set(places.map((p) => nodesById.get(p.child_id)))].filter(canHaveFields);
  const numbersOf = (field) =>
    nodes.flatMap((one) => {
      const raw = rawOf(one, field);
      const { fits, empty, value } = readValue(field, raw);
      return fits && !empty
        ? [{ nodeId: one.id, label: nameOf(one), value: Number(value), text: inWords(field, raw) }]
        : [];
    });
  const { size } = measuresOf(ctx, node.id, nodes);
  const has = columnsOf(ctx, node, nodes).filter((one) => isNumberKind(one.kind) && numbersOf(one).length > 0);
  // The one that the note's own chart goes by.
  const field = has.find(({ id }) => id === size?.id) ?? has[0];
  if (!field) return [note(ctx, say('noNumbers'))];
  const points = numbersOf(field);
  const maxVal = Math.max(...points.map(({ value }) => Math.abs(value))) || 1;
  return [note(ctx, field.name), renderChartLayout(ctx.doc, { points, maxVal }, { callbacks })];
}

/** The views that can be drawn inside words. Any other one is a card, until the note screen has that layout. */
const VIEWS = {
  card: { name: 'asCard', iconName: 'note', draw: drawCard },
  table: { name: 'asTable', iconName: 'table', draw: drawTable },
  board: { name: 'asBoard', iconName: 'board', draw: drawBoard },
  calendar: { name: 'asCalendar', iconName: 'calendar', draw: drawWhole('calendar', renderDates) },
  schedule: { name: 'asSchedule', iconName: 'schedule', draw: drawWhole('schedule', renderDates) },
  hierarchy: { name: 'asHierarchy', iconName: 'hierarchy', draw: drawWhole('hierarchy', renderTree) },
  pivot: { name: 'asPivot', iconName: 'table', draw: drawWhole('pivot', renderPivot) },
  map: { name: 'asMap', iconName: 'map', draw: drawMap },
  chart: { name: 'asChart', iconName: 'chart', draw: drawChart },
};

/** The rows come from the server: those of now, or those of the dated copy that the place is frozen on. */
const drawData = ({ ctx, node, nth, isFixed, got }) => [
  renderDataTable(ctx, node, { nth: `in-${nth}`, readOnly: isFixed, kept: got?.kept ?? null }),
];

const drawRowsAs =
  (as) =>
  ({ ctx, node, nth, isFixed, got }) => [
    renderDataView(ctx, node, { as, nth: `in-${nth}`, isFixed, kept: got?.kept ?? null, drawChart }),
  ];

/** An open data table in another layout than its own. */
export const renderRowsAs = (ctx, node, as) => renderDataView(ctx, node, { as, drawChart });

const DATA = { name: 'asData', iconName: 'table', draw: drawData };
/** How a place shows a data table: itself, unless the line names one of the other views. */
const dataAs = (as) => (DATA_VIEWS.includes(as) ? { ...VIEWS[as], draw: drawRowsAs(as) } : DATA);
const DRAWING = { name: 'asDrawing', iconName: 'pen', draw: drawDrawing };

/** Since when a place stands still, and the way to what is newer. */
function drawDate(ctx, el, node, { frozen_at: at, is_newer: isNewer, stays }) {
  const { doc } = ctx;
  const parts = [mk(doc, 'span', 'tk-embed-left', say('frozen', { when: dayOf(at) }))];
  const line = isNewer && !stays && ctx.userApi() && lineOf(ctx, { parentElement: el });
  if (!line) return parts;
  const run = () => void openSince(ctx, line);
  const label = say('sinceIt', { title: nameOf(node), when: dayOf(at) });
  parts.push(barButton(doc, { key: `embed-since-${node.id}`, label, text: say('since'), run }));
  return parts;
}

function drawHead(ctx, node, { iconName, left, saved, run }) {
  const { doc } = ctx;
  const title = nameOf(node);
  const head = mk(doc, 'div', 'tk-embed-head tk-element-head');
  const open = { key: `embed-open-${node.id}`, label: say('open', { title }), iconName: 'open' };
  head.append(
    icon(doc, iconName),
    mk(doc, 'span', 'tk-embed-title', saved ? say('ofView', { title, view: viewName(saved) }) : title),
  );
  if (left && left.left < left.all) head.append(mk(doc, 'span', 'tk-embed-left', say('left', left)));
  head.append(barButton(doc, { ...open, run }));
  return head;
}

/** Colours the items by the rules of their note. Only while they are drawn is it known which items those are about. */
function colour(ctx, node, box, nodesById) {
  const hitsOf = hitsFor(ctx, node.id);
  if (!hitsOf) return;
  for (const el of box.querySelectorAll(ITEM)) {
    const isOwn = el.tagName !== 'TR' && el.parentElement.closest(ITEM) === box;
    const item = isOwn && nodesById.get(el.dataset.nodeId);
    if (item) colourItem(ctx.doc, el, hitsOf(item));
  }
}

/** The original in one view, as an item of its own, so it is chosen, changed and gone to like any other. */
function drawOriginal(real, given, { el, as: asked, nth, nodesById: now, got, saved = null, hasWords = false }) {
  const isFixed = Boolean(saved) || (Boolean(got) && !isLive(got));
  const ctx = isFixed ? screenOf(real, got) : real;
  if (saved) ctx.local.noteOptions = lookingLike(real, given.id, deltasOf(real, given.id, { ...saved, draft: null }));
  const as = saved ? layoutHere(saved.look.layout, got.items.length > 0) : asked;
  const open = () => (saved ? goTo(real, given.id, { view: saved.id }) : ctx.openNote(given.id));
  const { doc, local } = ctx;
  const nodesById = isFixed ? new Map(local.nodes.map((n) => [n.id, n])) : now;
  const node = isFixed ? nodesById.get(given.id) : given;
  // One of a very long list of notes is not read with what is in it.
  const isLoaded = nodesById.has(node.id);
  const own = { ink: DRAWING, dataset: dataAs(as) }[node.kind];
  const view = own ?? ((isLoaded && VIEWS[as]) || VIEWS.card);
  const stored = local.placements.filter((p) => p.parent_id === node.id && !p.deleted_at && nodesById.has(p.child_id));
  // The note may also be drawn as an item here, in another layout, and then its own places are the ones to keep.
  const before = local.itemsIn.get(node.id);
  const places = arrangeNote(ctx, node.id, { places: stored, nodesById, layout: as === 'map' ? 'spatial' : as });
  const box = mk(doc, 'section', `tk-embed-box as-${as}${isFixed ? ' is-fixed' : ''}`);
  box.dataset.nodeId = node.id;
  box.setAttribute('aria-label', say(view.name, { title: nameOf(node) }));
  // Choosing an item is about the open note, also when it is chosen in here.
  const { selectItem } = ctx;
  const callbacks = makeTreeCallbacks(ctx, nodesById, node);
  ctx.selectItem = selectItem;
  if (isFixed) Object.assign(callbacks, { onSelect: selectItem, onPick: selectItem, onJumpToNode: selectItem });
  const job = { ctx, node, places, nodesById, callbacks, nth, isLoaded, isFixed, got };
  const shown = view.draw(job);
  const words = hasWords && !own && view !== VIEWS.card ? drawWords(job) : null;
  if (words?.children.length > 0) shown.unshift(words);
  const head = drawHead(ctx, node, { iconName: view.iconName, left: leftIn(ctx, node.id), saved, run: open });
  if (got?.state === 'frozen') head.lastChild.before(...drawDate(real, el, node, got));
  box.append(head, ...shown);
  colour(ctx, node, box, nodesById);
  if (isFixed) {
    // The items are the older ones too, so none can be chosen, moved or changed here.
    for (const one of box.querySelectorAll('[data-node-id]')) delete one.dataset.nodeId;
    // Its words are not those of the note now: without this no tick, highlight, comment or link is about a place in them.
    for (const one of box.querySelectorAll('[data-words]')) delete one.dataset.words;
    box.querySelector('[data-k="dates-add"]')?.remove();
    const since = got.baseline_at ? say('waiting', { when: dayOf(got.baseline_at) }) : say('waitingInside');
    if (got.is_waiting) box.append(note(ctx, since));
    if (saved) box.append(note(ctx, say('openToChange')));
  }
  // A table and a pivot say it themselves.
  if (view !== VIEWS.table && view !== VIEWS.pivot && isShort(ctx, node.id)) box.append(note(ctx, say('short')));
  // An item that is dragged asks for its lanes later.
  if (as === 'board' && !own) keepLanesOf(box, local.itemsIn.get(node.id));
  if (before) local.itemsIn.set(node.id, before);
  else local.itemsIn.delete(node.id);
  box.onclick = (ev) => {
    ev.stopPropagation();
    // One press chooses it, also when it holds others, because its menu is the only way to change how it is shown.
    const isDrawing = ctx.inkController?.getState().drawMode;
    if (!isDrawing && !ev.target?.closest?.('a, button')) ctx.selectItem(node.id);
  };
  box.ondblclick = (ev) => {
    ev.stopPropagation();
    if (!ev.target?.closest?.('a, button, input, textarea, select')) open();
  };
  return box;
}

/** Notes that are not on this screen, asked for once for each time that the notes are read. */
const asked = new WeakMap();
function askFor(ctx, id) {
  const { nodes } = ctx.local;
  const answers = asked.get(nodes) ?? new Map();
  asked.set(nodes, answers);
  if (!answers.has(id)) {
    const url = `${ctx.coreBase()}/nodes/${encodeURIComponent(id)}?include_deleted=true`;
    const keep = (answer) => (answers.set(id, answer), answer);
    const isNone = (err) => err.code === 'not_found' || /not found/i.test(err.message);
    const answer = (ctx.userApi() ?? ctx.api)(url).then(
      ({ node }) => keep({ node }),
      (err) => keep(isNone(err) ? {} : { why: err.message }),
    );
    answers.set(id, answer);
  }
  return answers.get(id);
}

/** What stands in the place of an original that was deleted. Only the user can bring it back. */
function drawGone(ctx, node) {
  const { doc } = ctx;
  const box = mk(doc, 'div', 'tk-embed-gone');
  box.append(note(ctx, say('gone', { title: nameOf(node) })));
  if (!ctx.userApi()) return box;
  const run = () => ctx.screen.run(async () => ctx.setStatus(await putBack(ctx, node)));
  const text = say('bringBack');
  box.append(barButton(doc, { key: `embed-back-${node.id}`, label: text, text, run }));
  return box;
}

/** The notes that a place is in: showing one of them there would never end. */
function around(el, within) {
  const ids = new Set(within ? [within] : []);
  for (let at = el.closest(ITEM); at; at = at.parentElement?.closest(ITEM)) ids.add(at.dataset.nodeId);
  return ids;
}

const deepOf = (el) => {
  let deep = 0;
  for (let at = el.parentElement?.closest(PLACE); at; at = at.parentElement?.closest(PLACE)) deep += 1;
  return deep;
};

function put(el, ...parts) {
  el.textContent = '';
  el.append(...parts);
  markPictures(el);
}

/** What came after the rest of the screen gets its looks and sizes too. Those that come together are done at once. */
function finishLate({ wholeScreen, ...own }) {
  const ctx = wholeScreen ?? own;
  const { local } = ctx;
  local.lateInWords ??= Promise.resolve().then(() => {
    local.lateInWords = null;
    offerInItems(ctx);
    showLooks(ctx);
    showSizes(ctx);
    ctx.timeline?.inner.cameLate();
    ctx.timeline?.paint();
    ctx.drawItemBar?.();
    ctx.lookForMotion?.();
  });
}

function fill(run, el, nth) {
  const { ctx, within } = run;
  const { local } = ctx;
  const { embedId: id, embedAs: as, embedN: n, embedKept: kept = null } = el.dataset;
  const noteId = el.closest('[data-words]')?.closest(ITEM)?.dataset.nodeId ?? within;
  run.nodesById ??= new Map(local.nodes.filter((n) => !n.deleted_at).map((n) => [n.id, n]));
  const { nodesById } = run;
  const show = (node, got = null) => {
    // An older version doesn't have what was shown inside it then, so that is a line that opens it.
    const isLine = isInFixed(el) || around(el, within).has(id) || deepOf(el) >= MOST_DEEP || run.count >= MOST;
    if (isLine) return put(el, drawLink(ctx, node));
    run.count += 1;
    const saved = got && noteId ? viewHere(ctx, { noteId, id, n: n ? Number(n) : 0 }) : null;
    put(el, drawOriginal(ctx, node, { el, as, nth, nodesById, got, saved, hasWords: run.wordsIn === el }));
    for (const [i, inner] of el.querySelectorAll(PLACE).entries()) fill(run, inner, nth * 100 + i + 1);
  };
  /** Runs `take` with the answer, now when it is known and otherwise when it comes. */
  const when = (answer, take) => {
    if (!(answer instanceof Promise)) return void take(answer);
    put(el, note(ctx, say('looking')));
    const { nodes } = local;
    void answer.then((got) => {
      // Another version of the notes was drawn since, and asks for itself.
      if (local.nodes !== nodes) return;
      take(got);
      finishLate(ctx);
    });
  };
  const failed = (why) => put(el, note(ctx, say('failed', { why })));
  const asItIs = () => {
    const known = nodesById.get(id);
    if (known) return void show(known);
    when(askFor(ctx, id), ({ node, why }) => {
      if (why) return failed(why);
      if (!node) return put(el, note(ctx, say('missing')));
      return node.deleted_at ? put(el, drawGone(ctx, node)) : show(node);
    });
  };
  // An assistant's window has the notes as they are, and never what the user stands behind.
  if (!ctx.userApi()) return kept ? put(el, note(ctx, say('missing'))) : asItIs();
  // A note that shows itself is a line that opens it, whatever it would show.
  if (isInFixed(el) || around(el, within).has(id)) return asItIs();
  return when(placeShows(ctx, { id, kept }), (got) => {
    if (got.why) return failed(got.why);
    if (got.state === 'gone') return kept && nodesById.has(id) ? put(el, drawNoCopy(ctx, nodesById.get(id))) : asItIs();
    if (got.state === 'new') return put(el, drawUnseen(ctx, nodesById.get(id) ?? { id }));
    return show(isLive(got) ? (nodesById.get(id) ?? got.node) : got.node, got);
  });
}

/** Where the workflow says "use after I check": a new note by an assistant that the user has not looked at. */
const drawUnseen = (ctx, node) => drawSaying(ctx, node, say('unseen'));
/** A place whose dated copy is gone. */
const drawNoCopy = (ctx, node) => drawSaying(ctx, node, say('noCopy'));

/** Words in place of the note. It can still be chosen, because its menu is the way on. */
function drawSaying(ctx, node, words) {
  const box = mk(ctx.doc, 'div', 'tk-embed-gone');
  box.dataset.nodeId = node.id;
  box.append(note(ctx, words));
  box.onclick = (ev) => {
    ev.stopPropagation();
    ctx.selectItem(node.id);
  };
  return box;
}

/** Shows the originals in every place there is on the screen. */
export function fillEmbeds(ctx, root = ctx.ui.treeHost) {
  const run = { ctx, count: 0 };
  ctx.local.placesDrawn = new Map();
  for (const [i, el] of (root.querySelectorAll?.(PLACE) ?? []).entries()) fill(run, el, i + 1);
  const { wantEmbed: want, activeContainerId } = ctx.local;
  if (want?.noteId !== activeContainerId) return;
  ctx.local.wantEmbed = null;
  const its = [...root.querySelectorAll(PLACE)].filter((el) => el.dataset.embedId === want.id);
  its.at(-1)?.scrollIntoView?.({ block: 'center' });
}

/** What goes in the notes once their items are drawn. */
export function drawInNotes(ctx) {
  fillEmbeds(ctx);
  offerInItems(ctx);
  showRules(ctx);
  showGroups(ctx);
  showReadLayouts(ctx);
  showBoxLayouts(ctx);
  showIdeaLayouts(ctx);
  showLinkLayouts(ctx);
  showDays(ctx);
  showDocument(ctx);
}

/**
 * The place for one line, filled, or null when the line is ordinary text. `within` is the note whose words they are.
 * With `hasWords` the words of the note stand above its items, where a place has only the items.
 */
export function drawEmbed(ctx, line, { within, nth = 90, hasWords = false } = {}) {
  const el = embedPlace(ctx.doc, line);
  if (el) fill({ ctx, within, count: 0, wordsIn: hasWords ? el : null }, el, nth);
  return el;
}
