// Changing the words of a note where they are read (#3374). The words are typed in a box that takes the place of the
// drawn ones, and look there as they will when they are read (#3451). They are saved while the user types, and all of it is one step of Undo.

import { placeOfSpot } from './drawn-words.js';
import { piecesOf } from './markdown-body.js';
import { isFixed } from './note-embed-line.js';
import {
  bindBoxMarks,
  marksToSave,
  paintMarks,
  readAgain,
  startMarks,
  takeMarks,
  takeTheirs,
} from './note-screen-edit-marks.js';
import { bothOf } from './note-screen-highlights.js';
import { markButtons } from './note-screen-marks.js';
import { followMarks } from './moving-marks.js';
import { barButton, mk } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { undoThis } from './note-screen-undo.js';
import { drawEmbed } from './note-embed.js';
import { createTypedAhead } from './note-typed-ahead.js';
import { turnShown } from './note-way.js';
import { optionsOf } from './note-options.js';
import { canShowLooks, createWordsBox } from './note-screen-words-box.js';
import { isMirroredTopicNode } from './stage2-slash-actions.js';
import { renamed } from './note-screen-write.js';
import { warnShared } from './note-screen-used.js';
import { firstWords, hasParts, newPart, partIn, placeInWords, readWords, withWords } from './note-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenEdit', {
  elsewhere: 'The same words were also changed somewhere else.',
  changed: 'These words were also changed somewhere else:',
  removed: 'All of them were removed.',
  keepMine: 'Keep my words',
  mine: 'Keep mine',
  useTheirs: 'Use the other words',
  theirs: 'Use the other',
  rearranged: 'This note was rearranged somewhere else.',
  highlights: { one: '{count} highlight', other: '{count} highlights' },
  drawings: { one: '{count} drawing', other: '{count} drawings' },
  went: '{what} went with the words you deleted.',
  notHighlight: 'A highlight was not saved. {reason}',
  savedCheck: 'Saved. It needs checking again.',
  saved: 'Saved.',
  dated: 'This is a dated version. Open the note to change it.',
  cantChange: "The words of this can't be changed here.",
  wordsOf: 'Words of {name}',
  thisNote: 'this note',
  add: 'Add words',
  done: 'Done',
  trySave: 'Try to save again',
  tryAgain: 'Try again',
  notSaved: 'Not saved: {reason}',
  notAdded: 'Not added, because the words were not open: {text}',
});

const PAUSE_MS = 900;
const SHOWN_MS = 10_000;
/** How long a press on a selected item waits, in case it is the first of a double one. */
const DOUBLE_MS = 280;
const NO_WORDS = new Set(['dataset', 'external_ref', 'grouping', 'ink', 'altitude_band', 'journal', 'section']);
const CONTROL = 'a, button, summary, select, input, textarea, audio, video';
/** In a box that is open, the box itself is not a control beside the words. */
const CONTROL_BESIDE = 'a, button';
const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

/** Whether a note has words of its own that the user can change. An assistant's window has no way to. */
function hasOwnWords(ctx, node) {
  if (!node || node._virtual || node.deleted_at || node.role === 'lens' || NO_WORDS.has(node.kind)) return false;
  // While the app changes between private and research, the notes on the screen can still be the other ones.
  if (!hasParts(node) || (node.privacy_tier === 'tier1_private') !== (ctx.getZone() === 'private')) return false;
  return Boolean(ctx.userApi()) && !isMirroredTopicNode(node);
}

/** While drawing, a press on words draws. */
export const canEditWords = (ctx, node) => hasOwnWords(ctx, node) && !ctx.inkController?.getState().drawMode;

/** While words are being typed the screen is not drawn again, so the cursor stays where it is. */
export const isTyping = (ctx) => Boolean(ctx.local.editing?.box.isConnected);

/** Shows what was saved, unless the screen already has something newer. */
function keep(ctx, node) {
  const { nodes } = ctx.local;
  const at = nodes.findIndex((n) => n.id === node.id);
  // A new list, because what was looked up in the old one is remembered (`findBy`).
  if (at > -1 && nodes[at].rev < node.rev) ctx.local.nodes = nodes.with(at, { ...nodes[at], ...node });
}

function tell(edit, message, buttons = []) {
  edit.line.textContent = '';
  if (message) edit.line.append(mk(edit.doc, 'span', 'tk-edit-say', message), ...buttons);
}

/** Someone else changed the same words. Nothing is written until the user has chosen. */
function askWhich(ctx, edit, theirs) {
  const { doc } = edit;
  edit.theirs = theirs;
  const text = readWords(theirs, edit.key);
  const pick = (words) => () => {
    Object.assign(edit, { node: theirs, theirs: null, saved: text });
    edit.box.value = words();
    if (edit.box.value === text) takeTheirs(ctx, edit, theirs);
    paintMarks(ctx, edit);
    fit(edit);
    edit.box.focus();
    tell(edit, '');
    void edit.saveNow();
  };
  tell(edit, say('changed'), [
    mk(doc, 'blockquote', 'tk-edit-theirs', text || say('removed')),
    barButton(doc, { key: 'edit-mine', label: say('keepMine'), text: say('mine'), run: pick(() => edit.box.value) }),
    barButton(doc, { key: 'edit-theirs', label: say('useTheirs'), text: say('theirs'), run: pick(() => text) }),
  ]);
}

/** Sends the words, and where the highlights in them are now, in one go. */
async function send(ctx, edit, words, changes) {
  const { door } = edit;
  const patch = words === edit.saved ? {} : { content_json: withWords(edit.node, edit.key, words) };
  const { rev } = edit.node;
  const at = `${edit.base}/nodes/${encodeURIComponent(edit.id)}`;
  const out = changes
    ? await door(`${edit.base}/marks`, {
        method: 'POST',
        body: { node_id: edit.id, expected_rev: rev, ...patch, ...changes },
      })
    : await door(at, { method: 'PATCH', body: { expected_rev: rev, patch } });
  Object.assign(edit, { node: out.node, saved: words, changed: true });
  if (changes) takeMarks(ctx, edit, bothOf(out), words);
  if (ctx.coreBase() === edit.base) keep(ctx, out.node);
}

/** After a save that was refused, finds out what changed since. Returns whether it can be tried again. */
async function catchUp(ctx, edit, words, err) {
  const { node } = await ctx
    .userApi()(`${edit.base}/nodes/${encodeURIComponent(edit.id)}`)
    .catch(() => ({}));
  if (!node) throw err;
  const marks = await readAgain(ctx, edit);
  const isMoved = node.rev !== edit.node.rev;
  const key = isMoved ? partIn(edit.node, node, edit.key, edit.saved, words) : edit.key;
  if (!key) throw new Error(say('rearranged'), { cause: err });
  edit.key = key;
  const theirs = isMoved ? readWords(node, key) : edit.saved;
  takeMarks(ctx, edit, marks, theirs);
  // The answer to a save can get lost on the way back, and then the words are there already.
  if (isMoved && theirs === words) Object.assign(edit, { saved: words, changed: true });
  else if (theirs !== edit.saved) return void askWhich(ctx, edit, node);
  edit.node = node;
  return true;
}

/** Writes the words once. If only something else in the note changed since, they go on top of that. */
async function write(ctx, edit, tries = 2, why = '') {
  const words = edit.box.value;
  const isNew = words !== edit.saved;
  const changes = marksToSave(edit, words);
  if ((!isNew && !changes) || edit.theirs) return;
  // Words are never held up by a highlight, so the last try is for the words alone.
  const isAlone = tries === 0;
  if (isAlone && changes) edit.refused = why;
  if (isAlone && !isNew) return;
  try {
    await send(ctx, edit, words, isAlone ? null : changes);
  } catch (err) {
    const wasRev = edit.node.rev;
    if (!(await catchUp(ctx, edit, words, err))) return;
    if (isAlone || (!changes && edit.node.rev === wasRev)) throw err;
    await write(ctx, edit, tries - 1, err.message);
  }
}

/** Whether everything in the box is saved, so that nothing of it has to be kept. */
const isAllSaved = (edit) => !edit.theirs && edit.box.value === edit.saved && !marksToSave(edit, edit.saved);

// One at a time, so that each save starts from what the one before it wrote.
const saveInTurn = (ctx, edit) => () => (edit.last = edit.last.catch(() => {}).then(() => write(ctx, edit)));

/** Goes on with words that were typed before the app was closed (#3497). There is no box on the screen for them. */
export function carryOn(ctx, base, { words, marks, kept, sent, removed, ...was }) {
  const { doc } = ctx;
  const edit = { ...was, doc, base, box: { value: words }, back: mk(doc, 'div'), line: mk(doc, 'div') };
  Object.assign(edit, { kept: new Map(kept), sent: new Map(sent), removed: new Set(removed), refused: '' });
  Object.assign(edit, { marks: followMarks(words, marks), changed: false, isEnding: true, last: Promise.resolve() });
  edit.door = ctx.inOwnStep(edit.step);
  edit.save = saveInTurn(ctx, edit);
  return edit;
}

/** Fallback for browsers where the box does not grow with its words by itself. */
function fit({ box }) {
  if (box.showMarks) return;
  if (globalThis.CSS?.supports?.('field-sizing', 'content')) return;
  box.style.height = 'auto';
  box.style.height = `${box.scrollHeight}px`;
}

function wentToo(marks) {
  const [marked, drawn] = [marks.lost(), marks.lostDrawings()];
  const all = [marked > 0 && say('highlights', { count: marked }), drawn > 0 && say('drawings', { count: drawn })];
  const what = all.filter(Boolean);
  return what.length > 0 ? say('went', { what: region().list(what) }) : '';
}

/** Leaves the box, and saves what is not saved yet. Words that can't be saved stay on the screen, above the note. */
export async function stopEditing(ctx) {
  const { local } = ctx;
  const edit = local.editing;
  if (!edit) return;
  local.editing = null;
  edit.slash?.close();
  clearTimeout(edit.timer);
  Object.assign(edit.box, { readOnly: true, oninput: null });
  edit.isEnding = true;
  local.closing = edit;
  let isClosed;
  edit.closed = new Promise((resolve) => (isClosed = resolve));
  const words = edit.box.value;
  let why = '';
  try {
    await edit.save();
    if (edit.theirs) why = say('elsewhere');
  } catch (err) {
    why = err.message;
  }
  if (why) {
    // Letting go of the words also lets go of what is kept of them.
    const drop = () => ctx.wordsAreSaved(edit);
    local.unsaved.set(`${edit.base}/${edit.step}`, { id: edit.id, title: words, why, edit, drop });
    ctx.wordsAreNotSaved(edit, why);
  } else ctx.wordsAreSaved(edit);
  // The press that ended this still has to reach what was pressed, so nothing is drawn again before it does.
  await edit.pressed;
  if (!why && edit.changed) await renameAfter(edit).catch(() => {});
  // The stage waits while a box is open, so this one makes place for its words by itself.
  if (edit.frame.isConnected) {
    const plain = mk(ctx.doc, 'div', 'tk-edit-was', words);
    plain.dataset.words = edit.key;
    edit.frame.replaceWith(plain);
  }
  if (local.closing === edit) local.closing = null;
  isClosed(!why);
  // First from what is here, because the notes can't be read again either when there is no connection.
  if (why || !edit.isWanted) ctx.renderStage();
  if (edit.changed || why) await ctx.loadStage();
  const refused = edit.refused && !why ? say('notHighlight', { reason: edit.refused }) : '';
  if (!edit.changed) return void (refused && ctx.setStatus(refused));
  await ctx.onChecked().catch(() => {});
  // In the other vault there is nothing to undo of it.
  if (why || ctx.coreBase() !== edit.base) return;
  const lost = edit.wasChecked && nodeOf(local, edit.id)?.trust_status !== 'official';
  showUndoToast({
    doc: ctx.doc,
    hostEl: ctx.hostEl,
    message: [say(lost ? 'savedCheck' : 'saved'), wentToo(edit.marks), refused].filter(Boolean).join(' '),
    onUndo: undoThis(ctx, { entry: `step/${edit.step}` }),
    durationMs: SHOWN_MS,
  });
}

/** The first words of a note are its name, until the user gives it another. It is one step of Undo with the words. */
export async function renameAfter(edit) {
  const { node, door } = edit;
  const title = renamed(node, edit.first, edit.saved);
  if (!title || edit.key !== firstWords(node)) return;
  await door(`${edit.base}/nodes/${encodeURIComponent(edit.id)}`, {
    method: 'PATCH',
    body: { expected_rev: node.rev, patch: { title } },
  });
}

function frameOf(ctx, id, shown) {
  const frames = [...ctx.ui.treeHost.querySelectorAll(ITEM)].filter((el) => el.dataset.nodeId === id);
  return frames.find((el) => el === shown) || frames[0];
}

/** The drawn words of an item, without those of the items in it. */
const wordsOn = (frame) =>
  [...(frame?.querySelectorAll('[data-words]') || [])].filter((el) => el.closest(ITEM) === frame);

/** Stops editing, and goes on from the item, so that the keyboard has a place on the page. */
async function leave(ctx) {
  const { doc, local, ui } = ctx;
  const { id, frame } = local.editing || {};
  if (!frame) return;
  await stopEditing(ctx);
  // The user went on to something else in the meantime.
  const at = doc.activeElement;
  if (local.editing || (at && at !== doc.body && !frame.contains(at))) return;
  const shown = [...ui.treeHost.querySelectorAll(ITEM)].find((el) => el.dataset.nodeId === id);
  (shown && id !== local.activeContainerId ? shown : ui.scroll).focus?.({ preventScroll: true });
}

/** The place on the page where the words are drawn, or the one where new words go. */
function findWords(ctx, id, key, shown) {
  const frame = frameOf(ctx, id, shown);
  if (!frame) return null;
  const drawn = wordsOn(frame).find((el) => el.dataset.words === key);
  if (drawn) return { put: (box) => drawn.replaceWith(box), like: drawn };
  const head = [...frame.children].find((el) => /tk-(?:container|element)-head/.test(el.className));
  return { put: (box) => frame.insertBefore(box, head ? head.nextSibling : frame.firstChild), like: null };
}

/**
 * Opens a text box in the place of the words, and says whether it did. `at` is where the cursor goes, and without it,
 * after the last word. `from` is an earlier try that could not be saved, which is carried on from here.
 */
export async function startEditing(ctx, id, { key = null, el = null, at = null, from = null } = {}) {
  const { doc, local } = ctx;
  if (local.editing) await stopEditing(ctx);
  // Its last words are still on their way, and this has to start from them.
  if (local.closing?.id === id) {
    local.closing.isWanted = true;
    if (!(await local.closing.closed) || local.editing) return false;
  }
  const node = nodeOf(local, id);
  if (!canEditWords(ctx, node) || isFixed(el)) {
    const why = isFixed(el) ? say('dated') : null;
    ctx.setStatus(why ?? say('cantChange'));
    return false;
  }
  // If the part is gone, the words go in one of their own, so nothing is written over.
  const { edit: tried, title: words } = from || {};
  const again = from && (partIn(tried.node, node, tried.key, tried.saved, words) ?? newPart(node));
  const part = again || key || wordsOn(frameOf(ctx, id, el))[0]?.dataset.words || firstWords(node);
  const place = findWords(ctx, id, part, el);
  if (!place) return false;
  const stored = readWords(node, part);
  const frame = mk(doc, 'div', 'tk-edit');
  const box = canShowLooks(doc)
    ? createWordsBox(doc, '', {
        way: optionsOf(ctx, id).way,
        embed: (line, i) => turnShown(ctx, drawEmbed(ctx, line, { within: id, nth: 90 + i })),
      })
    : mk(doc, 'textarea');
  box.classList.add('tk-edit-box');
  box.value = words ?? stored;
  box.setAttribute('aria-label', say('wordsOf', { name: node.title || say('thisNote') }));
  box.placeholder = say('add');
  box.spellcheck = true;
  const line = mk(doc, 'div', 'tk-edit-line');
  line.setAttribute('role', 'status');
  const done = barButton(doc, { key: 'edit-done', label: say('done'), text: say('done'), run: () => void leave(ctx) });
  const field = mk(doc, 'div', 'tk-edit-field');
  const back = mk(doc, 'div', 'tk-edit-back');
  back.setAttribute('aria-hidden', 'true');
  field.append(back, box);
  const edit = {
    doc,
    back,
    id,
    key: part,
    frame,
    box,
    line,
    node,
    saved: stored,
    first: tried?.first ?? stored,
    base: ctx.coreBase(),
    step: ctx.newStep(),
  };
  edit.door = ctx.inOwnStep(edit.step);
  Object.assign(edit, { wasChecked: node.trust_status === 'official', changed: false, last: Promise.resolve() });
  edit.save = saveInTurn(ctx, edit);
  const saveNow = async () => {
    try {
      await edit.save();
      if (edit.theirs) return void ctx.wordsAreNotSaved(edit, say('elsewhere'));
      tell(edit, '');
      if (isAllSaved(edit)) ctx.wordsAreSaved(edit);
    } catch (err) {
      ctx.wordsAreNotSaved(edit, err.message);
      const again = { key: 'edit-again', label: say('trySave'), text: say('tryAgain'), run: () => void saveNow() };
      tell(edit, ctx.whyNotSaved(err) ?? say('notSaved', { reason: err.message }), [barButton(doc, again)]);
    }
  };
  edit.saveNow = saveNow;
  const soon = () => {
    ctx.wordsAreTyped(edit);
    paintMarks(ctx, edit);
    clearTimeout(edit.timer);
    edit.timer = setTimeout(saveNow, PAUSE_MS);
  };
  box.oninput = (ev) => {
    edit.typed(ev);
    fit(edit);
    soon();
    edit.slash?.typed(ev);
  };
  // An ordinary text box can't say where the cursor is.
  if (box.putLine) edit.slash = ctx.slashFor?.(box, id);
  startMarks(ctx, edit, tried);
  frame.append(field, markButtons(doc, box, bindBoxMarks(ctx, edit, soon)), done, line);
  // A button in the box must not take the focus, or the box would close before the button is pressed.
  frame.addEventListener('mousedown', (ev) => ev.target.closest('button') && ev.preventDefault());
  // Presses in the box are for the words, and not for the item around it.
  for (const name of ['click', 'dblclick', 'mousedown']) frame.addEventListener(name, (ev) => ev.stopPropagation());
  frame.addEventListener('focusout', (ev) => {
    if (local.editing !== edit || frame.contains(ev.relatedTarget)) return;
    // Another window has the focus now. The box still has it in this one.
    if (doc.activeElement === box) return void saveNow();
    void stopEditing(ctx);
  });
  place.put(frame);
  local.editing = edit;
  Object.assign(local.hl, { picked: null, chosen: null, placing: null });
  ctx.drawMarks();
  for (const el of [ctx.ui.itemBar, ctx.ui.sizer, ctx.ui.turner]) if (el) el.hidden = true;
  box.focus({ preventScroll: true });
  const cursor = at === null ? box.value.length : cursorAt(box.value, at);
  box.setSelectionRange(cursor, cursor);
  fit(edit);
  paintMarks(ctx, edit);
  box.scrollIntoView?.({ block: 'nearest' });
  warnShared(ctx, node);
  const isNew = again === newPart(node);
  if (from) ctx.wordsAreTyped(edit);
  if (from && !isNew && stored !== tried.saved && stored !== words) {
    askWhich(ctx, edit, node);
    ctx.wordsAreNotSaved(edit, say('elsewhere'));
  } else if (from) void saveNow();
  return true;
}

/**
 * Where in the stored words a press was: `from` is the last place before it that is known, and `before` the drawn
 * letters since then. What is shown inside the words has letters too, which are not in them.
 */
function spotOf(doc, drawn, { clientX: x, clientY: y }) {
  const spot = doc.caretPositionFromPoint?.(x, y);
  const old = spot ? null : doc.caretRangeFromPoint?.(x, y);
  const [node, offset] = spot ? [spot.offsetNode, spot.offset] : [old?.startContainer, old?.startOffset];
  if (!node || !drawn.contains(node)) return null;
  const exact = placeOfSpot(drawn, node, offset);
  if (exact !== null) return { from: exact, before: '' };
  const range = doc.createRange();
  range.setStart(drawn, 0);
  range.setEnd(node, offset);
  const isBefore = ({ node: one }) => range.intersectsNode(one);
  const texts = piecesOf(drawn).map((one) => ({ ...one, end: one.at + one.node.textContent.length }));
  const lines = [...drawn.querySelectorAll('.tk-embed')]
    .filter((one) => one.closest('[data-words]') === drawn)
    .map((one) => ({ node: one, at: Number(one.dataset.embedAt), end: null }));
  const known = [...texts, ...lines].filter(isBefore).sort((a, b) => a.at - b.at);
  const last = known.at(-1);
  if (!last) return { from: 0, before: range.toString() };
  range.setStartAfter(last.node);
  range.setEnd(node, offset);
  return { from: last.end, line: last.at, before: range.toString() };
}

/** The same place in the words of the box. After a line that shows something, it is counted from the end of that line. */
function cursorAt(words, { from, line, before }) {
  const end = words.indexOf('\n', line);
  const start = Math.min(from ?? (end < 0 ? words.length : end), words.length);
  return start + placeInWords(words.slice(start), before);
}

export function bindEditing(ctx) {
  const { doc, local, ui, hostEl } = ctx;
  ctx.editWords = (id, how) => startEditing(ctx, id, how);
  ctx.stopEditing = () => stopEditing(ctx);
  ctx.canEditWords = (node) => canEditWords(ctx, node);
  ctx.hasOwnWords = (node) => hasOwnWords(ctx, node);
  const ahead = createTypedAhead(ctx);
  let isDown = false;
  let letGo = null;
  const on = (at, name, fn) => at.addEventListener?.(name, fn, true);
  on(doc, 'pointerdown', () => {
    isDown = true;
    const { editing } = local;
    if (editing) editing.pressed = new Promise((resolve) => (letGo = resolve));
  });
  const lift = () => {
    isDown = false;
    // The press itself is sent after the button or finger is let go.
    setTimeout(() => isDown || letGo?.(), 0);
  };
  on(doc, 'pointerup', lift);
  on(doc, 'pointercancel', lift);
  on(doc, 'visibilitychange', () => doc.hidden && void local.editing?.saveNow());
  on(ui.treeHost, 'dblclick', () => ahead.isOpening() || ahead.drop());
  // Runs before the press selects anything, so it can tell whether the item was selected already.
  on(ui.treeHost, 'click', (ev) => {
    const { closing } = local;
    // A second press in a box that is on its way back changes nothing, so that no letter is lost.
    if (closing?.isWanted && closing.frame.contains(ev.target) && ahead.isOpening()) return;
    ahead.drop();
    const openSoon = (go, ms) => ahead.hold(go, ms, (text) => ctx.setStatus(say('notAdded', { text })));
    // The box that was just left is still saving. The words open again after that, and what is typed meanwhile goes in.
    if (closing?.frame.contains(ev.target) && !ev.target.closest(CONTROL_BESIDE)) {
      const at = { from: closing.box.selectionStart ?? closing.box.value.length, before: '' };
      return openSoon(() => startEditing(ctx, closing.id, { key: closing.key, at }), 0);
    }
    const drawn = ev.target.closest?.('[data-words]');
    if (!drawn || ev.target.closest(CONTROL) || ev.shiftKey || ev.ctrlKey || ev.metaKey || local.picked) return;
    // Something shown inside the words is not a part of them.
    if (ev.target.closest('.tk-embed') !== drawn.closest('.tk-embed')) return;
    const el = drawn.closest(ITEM);
    const id = el?.dataset.nodeId;
    const isOpen = id === local.activeContainerId;
    // An empty place is there for one thing, so it does not have to be selected first.
    const isEmpty = drawn.classList.contains('tk-write-here');
    if ((!isOpen && !isEmpty && local.selectedNodeId !== id) || isFixed(el)) return;
    if (!canEditWords(ctx, nodeOf(local, id)) || String(doc.getSelection?.() ?? '')) return;
    const at = spotOf(doc, drawn, ev);
    const part = drawn.dataset.words;
    // A table opens by itself, so that it is not typed as signs (#3456).
    const go = () =>
      ctx.pressTable({ target: ev.target, noteId: id, part }) ? null : startEditing(ctx, id, { key: part, el, at });
    openSoon(go, isOpen ? 0 : DOUBLE_MS);
  });
  on(ui.treeHost, 'keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing || ev.target.dataset?.tableAt === undefined || isFixed(ev.target)) return;
    const drawn = ev.target.closest('[data-words]');
    const id = drawn?.closest(ITEM)?.dataset.nodeId;
    if (!canEditWords(ctx, nodeOf(local, id))) return;
    ev.preventDefault();
    ev.stopPropagation();
    ctx.pressTable({ target: ev.target, noteId: id, part: drawn.dataset.words });
  });
  on(hostEl, 'keydown', (ev) => {
    const { editing } = local;
    // The list that opens on "/" closes first.
    if (!editing || ev.key !== 'Escape' || ev.isComposing || editing.slash?.isOpen()) return;
    ev.preventDefault();
    ev.stopPropagation();
    void leave(ctx);
  });
}
