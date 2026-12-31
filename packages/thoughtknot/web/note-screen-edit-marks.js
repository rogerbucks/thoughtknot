// Highlights in the box where words are typed (#3377). The box draws them itself. An ordinary text box can't, so a copy of
// the words lies behind that one, which shows nothing but the highlights.

import { followMarks, moveThrough } from './moving-marks.js';
import { smallCommentButton } from './note-screen-comments.js';
import { allMarksOf, isOpenComment, readMarks } from './note-screen-highlights.js';
import { drawInkOn } from './note-screen-ink.js';
import { keepPieces } from './markdown-body.js';
import { barButton, isMac, mk, withKeys } from './note-screen-menus.js';
import { readWords } from './note-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenEditMarks', {
  tooLong: 'A highlight can be on 20,000 letters at most.',
  highlight: 'Highlight',
  selectWordsHighlight: 'Select the words to highlight first.',
});

/** The server keeps no longer ones. */
const MAX_WORDS = 20_000;
const placeName = (place) => (place ? `${place.part}:${place.start}-${place.end}` : '');
/** A drawing on words moves with them as a highlight does, but only the highlight button leaves it alone. */
const markOf = ({ id, color, place, drawing, comment, plan, box }) => ({
  ...{ id, color, start: place.start, end: place.end },
  ...(drawing ? { drawing, box } : {}),
  ...(comment ? { comment } : {}),
  ...(plan ? { plan } : {}),
});

/** What the server has of the highlights in these words: which version of each, and where. */
function keepSaved(edit, marks) {
  edit.kept = new Map(marks.map(({ id, seen, place }) => [id, { seen, at: placeName(place) }]));
}

/**
 * Takes what the server has now. `text` is what the words are there. What another screen changed since the last time is
 * taken over, at its place in the words of the box, and what this box did itself stays.
 */
export function takeMarks(ctx, edit, all, text) {
  const { box, kept, key, marks, removed, sent } = edit;
  const next = new Map();
  for (const id of kept.keys()) {
    if (all.some((one) => one.id === id)) continue;
    if (removed.has(id)) marks.retire(id, ctx.newStep());
    else marks.drop(id);
  }
  const here = new Map(marks.list().map((one) => [one.id, one]));
  for (const one of all) {
    const { id, place, seen, words, color } = one;
    const at = placeName(place);
    // One that was taken off while it was on its way is known too, or it would stay there.
    const isKnown = kept.has(id) || here.has(id) || sent.has(id);
    const isOurs = sent.get(id) === at && (here.get(id)?.color ?? color) === color;
    const isSame = kept.get(id)?.seen === seen || isOurs;
    if (isKnown && !isSame && place && place.part !== key) {
      marks.drop(id);
      continue;
    }
    // One whose words were deleted here goes with them, whatever was done to it.
    const isNews = !isSame && place?.part === key && (here.has(id) || !isKnown);
    const isThere = isNews && text.slice(place.start, place.end) === words;
    const moved = isThere ? moveThrough(markOf(one), text, box.value) : null;
    const mine = here.get(id);
    if (moved) marks.put(moved);
    else if (isNews && mine) marks.put({ ...mine, color });
    if (isKnown || moved) next.set(id, { seen, at });
  }
  edit.kept = next;
  if (ctx.coreBase() === edit.base) {
    ctx.local.marks = [...(ctx.local.marks ?? []).filter((one) => one.node_id !== edit.id), ...all];
  }
  paintMarks(ctx, edit);
}

/** Starts to follow the highlights of the part that is being changed. `tried` is an earlier try, to carry on from. */
export function startMarks(ctx, edit, tried = null) {
  const all = allMarksOf(ctx.local, edit.id);
  Object.assign(edit, { sent: tried?.sent ?? new Map(), removed: tried?.removed ?? new Set(), refused: '' });
  if (tried) {
    Object.assign(edit, { marks: tried.marks, kept: tried.kept });
    takeMarks(ctx, edit, all, edit.saved);
    return;
  }
  const its = all.filter(
    ({ place, words }) => place?.part === edit.key && edit.saved.slice(place.start, place.end) === words,
  );
  keepSaved(edit, its);
  edit.marks = followMarks(edit.saved, its.map(markOf));
}

/** Draws the highlights behind the words. */
export function paintMarks(ctx, edit) {
  const { doc, back, box, marks } = edit;
  const text = box.value;
  const all = marks.list().filter((one) => !one.drawing && !one.plan && isOpenComment(ctx.local, one));
  all.sort((a, b) => a.end - a.start - (b.end - b.start));
  const edges = [...new Set([0, text.length, ...all.flatMap((one) => [one.start, one.end])])].sort((a, b) => a - b);
  back.textContent = '';
  if (box.showMarks) {
    box.showMarks(all);
    keepPieces(back, box.pieces());
    drawInk(ctx, edit);
    return;
  }
  const pieces = [];
  for (const [i, end] of edges.slice(1).entries()) {
    const start = edges[i];
    const top = all.find((one) => one.start <= start && one.end >= end);
    const piece = mk(doc, top ? 'mark' : 'span', top ? 'tk-hl-back' : '', text.slice(start, end));
    if (top) piece.dataset.color = top.color;
    back.append(piece);
    pieces.push({ node: piece.firstChild, at: start });
  }
  // A last line with nothing on it is a line in the box too.
  back.append(mk(doc, 'span', '', '\u200b'));
  back.scrollTop = box.scrollTop;
  keepPieces(back, pieces);
  drawInk(ctx, edit);
}

function drawInk(ctx, { back, marks, syncButton }) {
  drawInkOn(
    ctx,
    back,
    marks.list().filter((one) => one.drawing),
  );
  syncButton?.();
}

/**
 * What to save with the words, or null when no highlight is on them. One whose words are gone is only removed when the
 * user is done, because the words can still be pasted somewhere else. One that the user took off goes at once.
 */
export function marksToSave(edit, words) {
  const { key: part, kept, marks, saved, isEnding } = edit;
  const now = marks.list();
  const fits = now.filter(({ start, end }) => end - start <= MAX_WORDS);
  edit.refused = fits.length < now.length ? say('tooLong') : '';
  const add = [];
  const change = [];
  for (const { id, start, end, color, drawing, comment, plan } of fits) {
    const one = { id, part, start, end, words: words.slice(start, end) };
    const was = kept.get(id);
    // Its lines went with it, so a drawing that was removed comes back with Undo of the note, and not here. The same
    // goes for the place of a comment.
    if (!was && (drawing || comment || plan)) continue;
    if (!was) add.push({ ...one, color });
    else if (words !== saved || was.at !== placeName(one)) change.push({ ...one, seen: was.seen });
  }
  const ids = new Set(now.map((one) => one.id));
  const gone = [...kept].filter(([id]) => !ids.has(id) && (isEnding || marks.isCleared(id)));
  const remove = gone.map(([id, { seen }]) => ({ id, seen }));
  if (add.length + change.length + remove.length === 0) return null;
  for (const one of [...add, ...change]) edit.sent.set(one.id, placeName(one));
  for (const { id } of remove) edit.removed.add(id);
  return { add, change, remove };
}

/** What the server has of the highlights now, after a save that was refused. */
export const readAgain = async (ctx, edit) =>
  (edit.found = (await readMarks(ctx, edit.base)).filter((one) => one.node_id === edit.id));

/** The words of another screen were chosen, so its highlights are too. */
export function takeTheirs(ctx, edit, node) {
  const text = readWords(node, edit.key);
  const its = (edit.found ?? allMarksOf(ctx.local, edit.id)).filter((one) => one.place?.part === edit.key);
  // The ones that can't be placed stay for the user to place, so this box has nothing to do with them.
  keepSaved(edit, its);
  edit.sent = new Map();
  edit.marks = followMarks(text, its.map(markOf));
}

/** The button for it, and what the box and the other buttons tell about each change. `onChange` runs when only a highlight changed. */
export function bindBoxMarks(ctx, edit, onChange) {
  const { box } = edit;
  let chosen = null;
  let signs = null;
  const props = { key: 'mark-highlight', label: say('highlight'), iconName: 'highlight', pressed: false };
  const press = () => {
    const { selectionStart: start, selectionEnd: end, value } = box;
    box.focus({ preventScroll: true });
    if (box.readOnly) return;
    const words = value.slice(start, end);
    if (!words.trim()) return void ctx.setStatus(say('selectWordsHighlight'));
    const from = start + words.length - words.trimStart().length;
    const to = start + words.trimEnd().length;
    if (to - from > MAX_WORDS) return void ctx.setStatus(say('tooLong'));
    if (edit.marks.isOn(from, to)) edit.marks.clear(from, to, ctx.newStep);
    else edit.marks.add({ id: ctx.newStep(), start: from, end: to, color: ctx.local.hl.color });
    onChange();
  };
  const button = barButton(edit.doc, { ...props, run: press });
  withKeys(button, 'Control+Shift+H Meta+Shift+H', isMac() ? '⇧⌘H' : 'Ctrl+Shift+H');
  edit.syncButton = () => {
    const { selectionStart: start, selectionEnd: end, value } = box;
    const words = value.slice(start, end);
    const isOn =
      Boolean(words.trim()) &&
      edit.marks.isOn(start + words.length - words.trimStart().length, start + words.trimEnd().length);
    button.setAttribute('aria-pressed', isOn ? 'true' : 'false');
  };
  for (const name of ['select', 'keyup', 'pointerup']) box.addEventListener(name, () => edit.syncButton());
  box.addEventListener('beforeinput', () => (chosen = [box.selectionStart, box.selectionEnd]));
  box.addEventListener('scroll', () => (edit.back.scrollTop = box.scrollTop));
  box.addEventListener('keydown', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.isComposing) return;
    const key = String(ev.key).toLowerCase();
    const isMark = key === 'h' && ev.shiftKey;
    // Undo goes back through typing and highlights in the order they were made.
    if (!isMark && !(key === 'z' && !ev.shiftKey && edit.marks.undo())) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (isMark) press();
    else onChange();
  });
  edit.typed = (ev) => {
    edit.marks.type(box.value, box.selectionEnd, ev?.inputType, ev?.chosen ?? chosen, signs);
    chosen = null;
  };
  /** The words are saved first, because a comment is on words that are in the note. */
  const comment = async () => {
    const { selectionStart: start, selectionEnd: end, value } = box;
    const words = value.slice(start, end).trim();
    const from = start + value.slice(start, end).indexOf(words);
    const { id, key: part } = edit;
    await ctx.stopEditing();
    const isThere =
      readWords(
        ctx.local.nodes.find((n) => n.id === id),
        part,
      ).slice(from, from + words.length) === words;
    const places = words && isThere ? [{ part, start: from, end: from + words.length, words }] : null;
    ctx.openComments(id, { places, isToggled: false });
  };
  const remark = smallCommentButton(ctx, () => void comment());
  return { more: [button, remark], onSigns: (next) => (signs = next) };
}
