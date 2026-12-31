// Highlights on the words of a note (#3377). Select words in an open note and press Highlight. Press a highlight to
// change its colour, make it longer or shorter, or remove it. One whose words can't be found again waits in a list
// until the user says where it belongs.

import { drawMarks, placeOfRange, wordsIn } from './drawn-words.js';
import { findBy } from './list-index.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { CONTROL, ITEM } from './note-screen-pick.js';
import { isBehind, undoThis } from './note-screen-undo.js';
import { plainWords, readWords } from './note-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const words = wordsFor('noteScreenHighlights', {
  highlightChanged: 'Highlight changed.',
  highlighted: 'Highlighted.',
  wordsChangedSomewhere:
    'The words changed somewhere else, so some of these lost their place. Press one to put it back.',
  toPlace: 'to place',
  toPlaceIn: 'to place in "{title}"',
  drawingToPlace: 'drawing to place',
  drawingToPlaceIn: 'drawing to place in "{title}"',
  highlightsDrawings: 'Highlights and drawings',
  highlights: 'Highlights',
  someToPlace: '{count}, {lost} to place',
  marksToPlace: { one: '{count} highlight to place', other: '{count} highlights to place' },
  drawingsToPlace: { one: '{count} drawing to place', other: '{count} drawings to place' },
  bothToPlace: '{marks} and {drawings} to place',
  marks: { one: '{count} highlight', other: '{count} highlights' },
  drawings: { one: '{count} drawing', other: '{count} drawings' },
});

const SHOWN_MS = 10_000;
/** How long the selection has to stay the same before the bar comes. */
const REST_MS = 150;
const nodeOf = (local, id) => findBy(local.nodes, 'id', id).find((n) => !n.deleted_at) ?? null;
/** Highlights, and drawings and comments on words, which move with them in the same way. */
export const allMarksOf = (local, id) => (local.marks ?? []).filter((one) => one.node_id === id);
export const marksOf = (local, id) => allMarksOf(local, id).filter((one) => !one.drawing && !one.comment && !one.plan);
/** The lists that the server sends, as one. The words of a comment have a look of their own (#3453). */
export const bothOf = ({ marks, drawings, comments, plans }) => [
  ...(marks || []),
  ...(drawings || []),
  ...(comments || []).map((one) => ({ ...one, color: 'comment' })),
  ...(plans || []),
];
const lengthOf = ({ place }) => (place ? place.end - place.start : Infinity);
export const markBy = (local, id) => (id && (local.marks ?? []).find((one) => one.id === id)) || null;
const textOf = (local, { node_id: id, place }) => readWords(nodeOf(local, id), place.part);
/** Read apart from the notes, so it is only drawn where the words are the ones it was put on. */
const isThere = (local, mark) =>
  Boolean(mark.place) && textOf(local, mark).slice(mark.place.start, mark.place.end) === mark.words;

/** The places on the screen where a highlight is drawn, in the order of the words. */
export function shownMark(ctx, id) {
  const all = [...(ctx.ui.treeHost.querySelectorAll?.('.tk-hl') || [])];
  const its = all.filter((el) => el.dataset.marks.split(' ').includes(id));
  // An item can show twice.
  const body = (its.find((el) => el.closest('.is-selected')) || its[0])?.closest('[data-words]');
  return its.filter((el) => el.closest('[data-words]') === body);
}

/** Saves changes to the highlights of one note. `make` gets them as they are by the time it is their turn. With `stays` in `how`, the open panel stays. */
export function saveMarks(ctx, nodeId, make, message, how = {}) {
  const { local } = ctx;
  return ctx.screen.run(async () => {
    const node = nodeOf(local, nodeId);
    const changes = node && make(allMarksOf(local, nodeId));
    if (!changes) return;
    const body = { node_id: nodeId, expected_rev: node.rev, ...changes };
    try {
      await ctx.userApi()(`${ctx.coreBase()}/marks`, { method: 'POST', body });
    } catch (err) {
      // What is on the screen may be out of date, so the next try starts from what is there now.
      await ctx.loadStage();
      throw err;
    }
    await ctx.loadStage();
    showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
  }, how);
}

/** Puts a highlight on other words of the same part, or of another one. `to` gets its place and the words around it. */
export function moveMark(ctx, id, to, message = words('highlightChanged')) {
  const { local } = ctx;
  const { node_id: nodeId } = markBy(local, id);
  const make = (marks) => {
    const mark = marks.find((one) => one.id === id);
    const place = mark && to(mark);
    if (!place) return null;
    const { part, start, end } = place;
    const words = readWords(nodeOf(local, nodeId), part).slice(start, end);
    return { change: [{ id, seen: mark.seen, part, start, end, words }] };
  };
  return saveMarks(ctx, nodeId, make, message);
}

/** The words that can be the ends of a highlight, or none while it is not on the screen. */
export function wordsAround(ctx, mark) {
  const [first] = shownMark(ctx, mark.id);
  return first && mark.place ? wordsIn(first.closest('[data-words]'), textOf(ctx.local, mark)) : [];
}

/** What the user has selected, when it is words that can be highlighted. */
function readChosen(ctx) {
  const { doc, local, ui } = ctx;
  const selection = doc.getSelection?.();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(ui.treeHost)) return null;
  const all = [...ui.treeHost.querySelectorAll('[data-words]')].filter((el) => range.intersectsNode(el));
  let chosen = null;
  for (const el of all) {
    const id = el.closest(ITEM)?.dataset.nodeId;
    if (chosen && chosen.id !== id) continue;
    const node = nodeOf(local, id);
    const place =
      ctx.canEditWords(node) || ctx.canComment(node)
        ? placeOfRange(el, range, readWords(node, el.dataset.words))
        : null;
    if (!place) continue;
    chosen ??= { id, range: range.cloneRange(), parts: [] };
    chosen.parts.push({ part: el.dataset.words, ...place });
  }
  return chosen;
}

/** Puts a highlight on the selected words. If they have one already, that one is picked. */
export async function highlightChosen(ctx) {
  const { doc, local } = ctx;
  const { hl } = local;
  if (!hl.chosen) return;
  const { id: nodeId, parts } = hl.chosen;
  const isSame =
    ({ place }) =>
    (one) =>
      place && ['part', 'start', 'end'].every((key) => place[key] === one[key]);
  const old = parts.length === 1 && marksOf(local, nodeId).find((mark) => isSame(mark)(parts[0]));
  const add = parts.map((one) => ({ id: ctx.newStep(), ...one, color: hl.color }));
  Object.assign(hl, { chosen: null, picked: old ? old.id : add[0].id });
  doc.getSelection?.()?.removeAllRanges();
  if (old) return void ctx.drawMarks();
  await saveMarks(ctx, nodeId, () => ({ add }), words('highlighted'));
}

export function pickMark(ctx, id) {
  ctx.drawings?.letGo();
  Object.assign(ctx.local.hl, { picked: id, chosen: null, placing: null, isSizing: false });
  ctx.drawMarks();
}

/** Lets go of the highlight or the selected words. */
export function leaveMark(ctx) {
  const { doc, local, ui } = ctx;
  const hadFocus = ui.markBar.contains(doc.activeElement);
  if (local.hl.chosen) doc.getSelection?.()?.removeAllRanges();
  Object.assign(local.hl, { picked: null, chosen: null, placing: null, isSizing: false });
  ctx.drawings?.letGo();
  ctx.drawMarks();
  if (hadFocus) (ui.treeHost.querySelector('.is-selected') || ui.scroll).focus?.({ preventScroll: true });
}

export function goToMark(ctx, mark) {
  const { local, screen, ui } = ctx;
  screen.panels.close({ refocus: false });
  const { node_id: id } = mark;
  // Words can only be selected in a note that is open.
  if (!mark.place && local.activeContainerId !== id) ctx.openNote(id);
  if (id !== local.activeContainerId) local.selectedNodeId = id;
  ctx.renderStage();
  if (mark.place) pickMark(ctx, mark.id);
  else {
    pickMark(ctx, null);
    local.hl.placing = mark.id;
    ctx.drawMarks();
  }
  shownMark(ctx, mark.id)[0]?.scrollIntoView?.({ block: 'center' });
  ui.markBar.querySelector('button')?.focus?.({ preventScroll: true });
}

/** What the list shows. A drawing on its words is there to see, so only the ones to place are in it. */
function listed(ctx, node) {
  const { local } = ctx;
  const own = ctx.canEditWords(node) ? allMarksOf(local, node.id) : [];
  // A highlight that lost its place leaves its words where they were, but of a drawing nothing is left to see, so the
  // note that holds the item says it too.
  const inside = node.id === local.activeContainerId ? itemsIn(local, node.id) : [];
  const theirs = inside.filter((id) => ctx.canEditWords(nodeOf(local, id))).flatMap((id) => allMarksOf(local, id));
  const isToPlace = (mark) => mark.drawing && !mark.place;
  return [
    ...own.filter((mark) => !mark.comment && !mark.plan && (!mark.drawing || !mark.place)),
    ...theirs.filter(isToPlace),
  ];
}

/** Everything that is shown in a note, also in the notes in it. */
function itemsIn(local, id, found = new Set([id])) {
  for (const p of findBy(local.placements, 'parent_id', id)) {
    if (p.deleted_at || found.has(p.child_id)) continue;
    found.add(p.child_id);
    itemsIn(local, p.child_id, found);
  }
  return [...found].slice(1);
}

/** The list of highlights in a note, which is also the way to them for the keyboard. */
function openMarks(ctx, node, anchor) {
  const { doc, local, screen } = ctx;
  const body = screen.body.marks;
  body.textContent = '';
  const all = listed(ctx, node).sort((a, b) => Boolean(a.place) - Boolean(b.place));
  if (all.some((mark) => !mark.place)) {
    const why = words('wordsChangedSomewhere');
    body.appendChild(mk(doc, 'p', 'tk-nm-note', why));
  }
  const toPlace = ({ node_id: id, drawing }) => {
    if (id === node.id) return words(drawing ? 'drawingToPlace' : 'toPlace');
    return words(drawing ? 'drawingToPlaceIn' : 'toPlaceIn', { title: nodeOf(local, id)?.title || untitled() });
  };
  for (const mark of all) {
    const label = plainWords(mark.words);
    const hint = mark.place ? mark.color : toPlace(mark);
    body.appendChild(menuRow(doc, { key: `mark-${mark.id}`, label, hint, run: () => goToMark(ctx, mark) }));
  }
  ctx.drawings?.rows(body, node);
  screen.panels.open('marks', anchor);
}

const lostIn = (ctx, node) => listed(ctx, node).filter((mark) => !mark.place);

/** The row in a menu that opens the list, when there is something in it. */
export function marksRow(ctx, body, node, key) {
  const all = listed(ctx, node);
  const drawings = ctx.drawings?.in(node).length ?? 0;
  if (all.length + drawings === 0) return;
  const lost = lostIn(ctx, node).length;
  const label = drawings > 0 || all.some((mark) => mark.drawing) ? words('highlightsDrawings') : words('highlights');
  const hint = lost > 0 ? words('someToPlace', { count: all.length + drawings, lost }) : String(all.length + drawings);
  const run = () => openMarks(ctx, node, ctx.screen.moreButton());
  body.appendChild(menuRow(ctx.doc, { key, label, hint, run }));
}

/** Says in the line under the title that a highlight or a drawing lost its place. */
export function lostMarks(ctx, node) {
  const lost = lostIn(ctx, node);
  if (lost.length === 0) return [];
  const drawings = lost.filter((mark) => mark.drawing).length;
  const marks = lost.length - drawings;
  const text =
    marks > 0 && drawings > 0
      ? words('bothToPlace', {
          marks: words('marks', { count: marks }),
          drawings: words('drawings', { count: drawings }),
        })
      : drawings > 0
        ? words('drawingsToPlace', { count: drawings })
        : words('marksToPlace', { count: marks });
  return [barButton(ctx.doc, { key: 'marks-lost', label: text, text, run: (el) => openMarks(ctx, node, el) })];
}

/** An assistant hears nothing of highlights that lost their place, so the user's own door is asked where there is one. */
export async function readMarks(ctx, base = ctx.coreBase()) {
  return bothOf(await (ctx.userApi() ?? ctx.api)(`${base}/marks`));
}

/** The words of a comment that is resolved look as they did before it. */
export const isOpenComment = (local, { comment }) =>
  !comment || Boolean(local.comments?.find((one) => one.id === comment)?.is_open);

/** Draws the highlights in all words on the screen that do not have them yet. `more` draws what goes over them. */
export function drawAllMarks(ctx, done, more) {
  const { doc, local, ui } = ctx;
  for (const el of ui.treeHost.querySelectorAll?.('[data-words]') || []) {
    if (done.has(el)) continue;
    done.add(el);
    const { words: part } = el.dataset;
    const id = el.closest(ITEM)?.dataset.nodeId;
    const isSeen = (mark) => !mark.drawing && !mark.plan && isOpenComment(local, mark);
    const its = allMarksOf(local, id).filter(
      (mark) => isSeen(mark) && mark.place?.part === part && isThere(local, mark),
    );
    drawMarks(
      doc,
      el,
      its.map((mark) => ({ id: mark.id, color: mark.color, start: mark.place.start, end: mark.place.end })),
    );
    more(el, id, part);
  }
}

/** Presses on a highlight, selected words and the keys for both. */
export function bindMarks(ctx) {
  const { doc, local, ui, hostEl } = ctx;
  const { hl } = local;
  const on = (at, name, fn) => at.addEventListener?.(name, fn, true);
  let isDown = false;
  let resting = null;
  const read = () => {
    // A press on the bar can take the selection away before the button hears of it.
    if (isDown || hl.isHeld || ctx.inkController?.getState().drawMode) return;
    const chosen = readChosen(ctx);
    if (!chosen && !hl.chosen) return;
    if (chosen) {
      Object.assign(hl, { picked: null, isSizing: false });
      ctx.drawings?.letGo();
    }
    hl.chosen = chosen;
    ctx.drawMarks();
  };
  const soon = () => {
    clearTimeout(resting);
    resting = setTimeout(read, REST_MS);
  };
  on(doc, 'selectionchange', soon);
  on(doc, 'pointerdown', (ev) => {
    hl.isHeld = ui.markBar.contains(ev.target);
    isDown = !hl.isHeld;
  });
  for (const name of ['pointerup', 'pointercancel']) {
    on(doc, name, () => {
      isDown = false;
      soon();
      // The press itself is sent after the button or finger is let go.
      setTimeout(() => (hl.isHeld = false), REST_MS / 2);
    });
  }
  // Runs before a press on words opens them for editing.
  on(ui.treeHost, 'click', (ev) => {
    const at = ev.target.closest?.('.tk-hl');
    const id = at?.closest(ITEM)?.dataset.nodeId;
    const isPlain = !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.target.closest?.(CONTROL);
    const isReady = id && (id === local.activeContainerId || id === local.selectedNodeId);
    const isFree = !local.picked && !hl.placing && !String(doc.getSelection?.() ?? '');
    const ids = at?.dataset.marks.split(' ') || [];
    const under = ids.map((one) => markBy(local, one));
    const comment = under.find((one) => one?.comment);
    // A highlight that a comment covers goes first, or it could not be reached. The next press opens the comment.
    const covered =
      comment && under.find((one) => one && !one.comment && !one.plan && lengthOf(one) <= lengthOf(comment));
    const isPicking = covered && covered.id !== hl.picked && ctx.canEditWords(nodeOf(local, id));
    if (comment && !isPicking && isReady && isPlain && isFree) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      return void ctx.openComments(id, { anchor: at, isToggled: false });
    }
    // A second press on it goes to its words.
    const isNew = isReady && isPlain && isFree && !ids.includes(hl.picked);
    if (isNew && ctx.canEditWords(nodeOf(local, id))) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      return void pickMark(ctx, covered?.id ?? ids[0]);
    }
    if (hl.picked) leaveMark(ctx);
  });
  on(doc, 'keydown', (ev) => {
    if (ev.defaultPrevented || !hostEl.getClientRects?.().length || isBehind(doc, hostEl)) return;
    const isKeys = ev.shiftKey && !ev.altKey && (ev.ctrlKey || ev.metaKey) && String(ev.key).toLowerCase() === 'h';
    const isLeaving = ev.key === 'Escape' && !ctx.screen?.panels.current() && !local.editing;
    if (
      !(isKeys && hl.chosen && !hl.placing) &&
      !(isLeaving && (hl.picked || hl.chosen || hl.placing || local.ink.picked))
    )
      return;
    ev.preventDefault();
    ev.stopPropagation();
    if (isKeys && !ctx.canEditWords(nodeOf(local, hl.chosen.id))) return;
    if (isKeys) void highlightChosen(ctx);
    else leaveMark(ctx);
  });
}
