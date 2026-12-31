// Comments on a note or on its words (#3453): the pin on what has one, and the panel to write, answer and resolve them.
// A comment is kept beside the note. Nothing here changes the words of the note.

import { findBy } from './list-index.js';
import { copyLink, holderOf, linkButton } from './note-link.js';
import { barButton, mk } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { undoThis } from './note-screen-undo.js';
import { hasParts, plainWords } from './note-words.js';
import { region } from './region.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('comments', {
  add: 'Add a comment',
  addTo: 'Comment on "{words}"',
  again: 'Open again',
  answer: 'Reply',
  assistant: 'Assistant',
  cancel: 'Cancel',
  change: 'Edit',
  comment: 'Comment',
  comments: 'Comments',
  empty: 'No comments yet.',
  failed: 'That was not saved: {why}',
  gone: 'These words are no longer in the note.',
  hint: 'What to think through, check or fix',
  onNote: 'On {title}',
  open: { one: '{count} open comment', other: '{count} open comments' },
  remove: 'Delete',
  removed: 'Comment deleted.',
  reply: 'Write a reply',
  resolve: 'Resolve',
  resolved: 'Resolved.',
  save: 'Save',
  settled: { one: 'Show {count} resolved', other: 'Show {count} resolved' },
  showOpen: 'Hide resolved',
  toDo: 'To do',
  untitled: 'Untitled',
  window: "From the assistant's window",
  you: 'You',
});

const MAX_LETTERS = 10_000;
const NOT_ON = new Set(['ink', 'comments', 'journal', 'altitude_band', 'grouping']);
const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

/** Whether this can have comments. An assistant's window can add them too, and they are marked as from there. */
export function canComment(ctx, node) {
  if (!node || node._virtual || node.deleted_at || NOT_ON.has(node.kind) || !hasParts(node)) return false;
  // While the app changes between private and research, the notes on the screen can still be the other ones.
  return (node.privacy_tier === 'tier1_private') === (ctx.getZone() === 'private');
}

export const readComments = async (ctx) => (await ctx.api(`${ctx.coreBase()}/comments`)).comments ?? [];

export const commentsOn = (local, id) => findBy(local.comments, 'node_id', id).filter((one) => !one.reply_to);
const openOn = (local, id) => commentsOn(local, id).filter((one) => one.is_open);
const repliesTo = (local, id) => findBy(local.comments, 'reply_to', id);
const placeOf = (local, id) => (local.marks ?? []).find((one) => one.comment === id && one.place) ?? null;

/** The button that says how many there are. It stands on an item, and beside the name of the open note. */
export function commentPin(ctx, id) {
  const count = openOn(ctx.local, id).length;
  if (count === 0) return null;
  const label = say('open', { count });
  const run = (el) => openComments(ctx, id, { anchor: el });
  const pin = barButton(ctx.doc, { key: `pin-${id}`, label, text: region().number(count), iconName: 'comment', run });
  pin.classList.add('tk-pin');
  pin.dataset.panel = 'comments';
  return pin;
}

/** Puts a pin on every item with an open comment. */
export function drawPins(ctx) {
  const { ui } = ctx;
  for (const old of ui.treeHost.querySelectorAll?.('.tk-pin') || []) old.remove();
  for (const el of ui.treeHost.querySelectorAll?.(ITEM) || []) {
    if (el.classList.contains('is-root')) continue;
    const pin = commentPin(ctx, el.dataset.nodeId);
    if (!pin) continue;
    const head = [...el.children].find((one) => /tk-(?:container|element)-head/.test(one.className));
    const at = head ?? (el.tagName === 'TR' ? el.querySelector('td, th') : null);
    pin.classList.toggle('is-loose', !at);
    pin.addEventListener('click', (ev) => ev.stopPropagation());
    (at ?? el).append(pin);
  }
}

/** Saves one change, reads the comments again, and shows the panel as it is now. */
async function save(ctx, path, opts, after = null) {
  const { local } = ctx;
  try {
    await ctx.asStep(() => ctx.api(`${ctx.coreBase()}/comments${path}`, opts));
    after?.();
  } catch (err) {
    ctx.setStatus(say('failed', { why: err.message }));
    return false;
  } finally {
    await ctx.loadStage();
    if (local.commenting && ctx.screen.panels.current() === 'comments') fill(ctx);
  }
  return true;
}

function toast(ctx, message) {
  showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, onUndo: undoThis(ctx), durationMs: 10_000 });
}

/** Private and research are separate here too, so words from one are never shown as the other's. */
const draftOf = (ctx, key) => `${ctx.coreBase()}/${key}`;

/** The box for new words. What was typed in it is still there after the panel was closed by accident. */
function writeBox(ctx, { key, label, words = '', isFirst = false, extra = [], send, cancel = null }) {
  const { doc, local } = ctx;
  const kept = draftOf(ctx, key);
  const form = mk(doc, 'form', 'tk-say');
  const box = mk(doc, 'textarea', 'tk-nm-input');
  Object.assign(box, { value: local.drafts.get(kept) ?? words, placeholder: label, rows: 2, maxLength: MAX_LETTERS });
  box.setAttribute('aria-label', label);
  box.setAttribute('dir', 'auto');
  box.dataset.k = `say-${key}`;
  if (isFirst) box.dataset.first = '1';
  const go = barButton(doc, { key: `send-${key}`, label: say('save'), text: say('save'), run: () => void press() });
  const sync = () => (go.disabled = !box.value.trim());
  const press = async () => {
    if (go.disabled) return;
    go.disabled = true;
    const draft = box.value;
    local.drafts.take(kept);
    if (await send(draft.trim())) return void local.drafts.sent(kept);
    local.drafts.set(kept, draft);
    fill(ctx);
  };
  box.addEventListener('input', () => {
    local.drafts.set(kept, box.value);
    sync();
  });
  box.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || !(ev.ctrlKey || ev.metaKey) || ev.isComposing) return;
    ev.preventDefault();
    ev.stopPropagation();
    void press();
  });
  form.addEventListener('submit', (ev) => ev.preventDefault());
  const row = mk(doc, 'div', 'tk-say-row');
  const leave =
    cancel && barButton(doc, { key: `stop-${key}`, label: say('cancel'), text: say('cancel'), run: cancel });
  row.append(...extra, ...(leave ? [leave] : []), go);
  form.append(box, row);
  sync();
  return form;
}

/**
 * The same id for the same words until they are saved. When the answer to a save got lost, a second press then finds the
 * comment that is there, and adds no other one.
 */
async function sendNew(ctx, key, given) {
  const { sending } = ctx.local;
  const was = sending.get(key);
  const id = was?.body === given.body ? was.id : `c-${ctx.newStep()}`;
  sending.set(key, { id, body: given.body });
  const isSaved = await save(ctx, '', { method: 'POST', body: { id, ...given } });
  if (isSaved) sending.delete(key);
  return isSaved;
}

function head(ctx, one) {
  const { doc } = ctx;
  const line = mk(doc, 'div', 'tk-remark-by');
  line.append(mk(doc, 'strong', '', say(one.by)), mk(doc, 'span', '', region().moment(one.at)));
  return line;
}

function words(ctx, one) {
  const text = mk(ctx.doc, 'p', 'tk-remark-words', one.body);
  text.setAttribute('dir', 'auto');
  return text;
}

function showPlace({ local, ui }, id) {
  const mark = placeOf(local, id);
  const all = mark ? [...(ui.treeHost.querySelectorAll?.('.tk-hl') ?? [])] : [];
  all.find((el) => el.dataset.marks.split(' ').includes(mark.id))?.scrollIntoView?.({ block: 'center' });
}

/** The words that it is on. Pressing them shows where they are. */
function quoteOf(ctx, one) {
  const { doc, local } = ctx;
  if (!one.quote) return [];
  const mark = placeOf(local, one.id);
  const text = plainWords(mark?.words ?? one.quote, 120);
  if (!mark) {
    const old = mk(doc, 'blockquote', 'tk-remark-quote is-gone', text);
    return [old, mk(doc, 'p', 'tk-nm-note', say('gone'))];
  }
  const show = () => showPlace(ctx, one.id);
  const button = mk(doc, 'button', 'tk-remark-quote', text);
  Object.assign(button, { type: 'button', onclick: show });
  button.dataset.k = `quote-${one.id}`;
  return [button];
}

/** Shows one comment that a link names: the words it is on in the note, and the comment itself in the panel. */
function showComment(ctx, one) {
  const { local, screen } = ctx;
  const first = one.reply_to ? (local.comments.find(({ id }) => id === one.reply_to) ?? one) : one;
  openComments(ctx, one.node_id, { isToggled: false, linked: one.id, showsAll: !first.is_open });
  showPlace(ctx, first.id);
  const el = screen.body.comments.querySelector('[aria-current="true"]');
  el?.focus?.({ preventScroll: true });
  el?.scrollIntoView?.({ block: 'nearest' });
}

function buttonsOf(ctx, one) {
  const { doc, local } = ctx;
  const { commenting: at } = local;
  const row = mk(doc, 'div', 'tk-remark-do');
  const add = (key, name, run) =>
    row.append(barButton(doc, { key: `${key}-${one.id}`, label: say(name), text: say(name), run }));
  const turnTo = (part) => () => {
    Object.assign(at, { answering: null, changing: null, ...part });
    fill(ctx);
  };
  const isMine = Boolean(ctx.userApi());
  if (!one.reply_to) {
    const body = { is_open: !one.is_open };
    const settle = () =>
      save(ctx, `/${one.id}`, { method: 'PATCH', body }, () => one.is_open && toast(ctx, say('resolved')));
    add('settle', one.is_open ? 'resolve' : 'again', () => void settle());
    if (one.is_open) add('answer', 'answer', turnTo({ answering: one.id }));
  }
  if (isMine) {
    add('change', 'change', turnTo({ changing: one.id }));
    const remove = () => save(ctx, `/${one.id}`, { method: 'DELETE' }, () => toast(ctx, say('removed')));
    add('remove', 'remove', () => void remove());
  }
  row.append(...linkButton(ctx, `link-${one.id}`, () => void copyLink(ctx, holderOf(ctx, one.node_id), one.id)));
  return row;
}

function remark(ctx, one) {
  const { doc, local } = ctx;
  const at = local.commenting;
  const el = mk(doc, 'div', `tk-remark${one.is_open ? '' : ' is-settled'}`);
  if (at.linked === one.id) {
    // The user came here by a link, so a screen reader starts here too.
    el.tabIndex = -1;
    el.setAttribute('aria-current', 'true');
  }
  el.append(head(ctx, one), ...quoteOf(ctx, one));
  if (at.changing === one.id) {
    const send = (body) => {
      at.changing = null;
      return save(ctx, `/${one.id}`, { method: 'PATCH', body: { body, expected_rev: one.rev } });
    };
    const cancel = () => {
      at.changing = null;
      local.drafts.delete(draftOf(ctx, `change-${one.id}`));
      fill(ctx);
    };
    const props = { key: `change-${one.id}`, label: say('change'), words: one.body, isFirst: true, send, cancel };
    el.append(writeBox(ctx, props));
  } else {
    el.append(words(ctx, one));
    if (!one.reply_to && one.is_open) el.append(toDoBox(ctx, one));
    el.append(buttonsOf(ctx, one));
  }
  return el;
}

function tickBox(ctx, key, isOn, onChange) {
  const { doc } = ctx;
  const label = mk(doc, 'label', 'tk-remark-to-do');
  const box = mk(doc, 'input');
  Object.assign(box, { type: 'checkbox', checked: isOn });
  box.dataset.k = key;
  box.onchange = () => onChange(box.checked);
  label.append(box, mk(doc, 'span', '', say('toDo')));
  return label;
}

const toDoBox = (ctx, one) =>
  tickBox(ctx, `to-do-${one.id}`, one.is_to_do, (isOn) => {
    void save(ctx, `/${one.id}`, { method: 'PATCH', body: { is_to_do: isOn } });
  });

/** A comment with its replies under it. */
function thread(ctx, one) {
  const { doc, local } = ctx;
  const at = local.commenting;
  const el = mk(doc, 'li', 'tk-remarks-one');
  el.append(remark(ctx, one), ...repliesTo(local, one.id).map((reply) => remark(ctx, reply)));
  if (at.answering !== one.id) return el;
  const done = () => {
    at.answering = null;
  };
  const send = (body) => {
    done();
    return sendNew(ctx, `answer-${one.id}`, { node_id: at.id, reply_to: one.id, body });
  };
  const cancel = () => (done(), fill(ctx));
  el.append(writeBox(ctx, { key: `answer-${one.id}`, label: say('reply'), isFirst: true, send, cancel }));
  return el;
}

function newComment(ctx) {
  const { local } = ctx;
  const at = local.commenting;
  const [place] = at.places ?? [];
  const send = async (body) => {
    const given = { node_id: at.id, body, is_to_do: Boolean(at.isToDo), ...(place ? { place } : {}) };
    const isSaved = await sendNew(ctx, `new-${at.id}`, given);
    if (!isSaved) return false;
    Object.assign(at, { places: null, isToDo: false });
    fill(ctx);
    return true;
  };
  const label = place ? say('addTo', { words: plainWords(place.words, 60) }) : say('add');
  const extra = [tickBox(ctx, 'to-do-new', Boolean(at.isToDo), (isOn) => (at.isToDo = isOn))];
  const isFirst = !at.answering && !at.changing;
  const form = writeBox(ctx, { key: `new-${at.id}`, label: say('hint'), isFirst, extra, send });
  form.prepend(mk(ctx.doc, 'p', 'tk-say-on', label));
  return form;
}

function fill(ctx) {
  const { doc, local, screen } = ctx;
  const body = screen.body.comments;
  const { commenting: at } = local;
  const node = at && nodeOf(local, at.id);
  const had = body.contains(doc.activeElement) ? doc.activeElement.dataset.k : null;
  body.textContent = '';
  if (!node) return;
  const all = commentsOn(local, node.id);
  const settled = all.filter((one) => !one.is_open);
  const seen = at.showsAll ? all : all.filter((one) => one.is_open);
  body.append(mk(doc, 'p', 'tk-nm-note', say('onNote', { title: node.title || say('untitled') })));
  const list = mk(doc, 'ul', 'tk-remarks');
  list.append(...seen.map((one) => thread(ctx, one)));
  if (all.length === 0 && !at.places) body.append(mk(doc, 'p', 'tk-nm-note', say('empty')));
  // For words that were just chosen, the box comes first.
  const box = newComment(ctx);
  body.append(...(at.places ? [box, list] : [list, box]));
  if (settled.length > 0) {
    const text = at.showsAll ? say('showOpen') : say('settled', { count: settled.length });
    const flip = () => {
      at.showsAll = !at.showsAll;
      fill(ctx);
    };
    body.append(barButton(doc, { key: 'comments-all', label: text, text, run: flip }));
  }
  const first = at.answering || at.changing ? body.querySelector('[data-first]') : null;
  const same = had && [...body.querySelectorAll('[data-k]')].find((el) => el.dataset.k === had);
  (first ?? same)?.focus?.({ preventScroll: Boolean(same) });
  screen.panels.holdFocus();
}

/** Opens the panel for one item. `places` are the words that a new comment is going to be on. */
export function openComments(ctx, id, { anchor = null, places = null, isToggled = true, ...more } = {}) {
  const { local, screen } = ctx;
  const { panels } = screen;
  const wasOpen = panels.current() === 'comments' && local.commenting?.id === id;
  if (wasOpen && isToggled && !places) return void panels.close();
  local.commenting = {
    id,
    places,
    answering: null,
    changing: null,
    linked: more.linked ?? null,
    showsAll: more.showsAll || (openOn(local, id).length === 0 && !places),
  };
  fill(ctx);
  panels.open('comments', anchor ?? screen.moreButton());
}

/** The row in a menu that opens the panel. */
export function commentsRow(ctx, node, key) {
  if (!canComment(ctx, node)) return null;
  const count = openOn(ctx.local, node.id).length;
  return {
    key,
    label: count > 0 ? say('comments') : say('add'),
    hint: count > 0 ? region().number(count) : null,
    run: () => openComments(ctx, node.id, { isToggled: false }),
  };
}

/** The button beside chosen words. */
export function commentButton(ctx, run) {
  return barButton(ctx.doc, {
    key: 'comment-words',
    label: say('comment'),
    text: say('comment'),
    iconName: 'comment',
    run,
  });
}

/** The same without its name, for the bar under the words that are being typed. */
export const smallCommentButton = (ctx, run) =>
  barButton(ctx.doc, { key: 'mark-comment', label: say('comment'), iconName: 'comment', run });

/** Starts a comment on the words that are chosen. */
export function commentOnChosen(ctx) {
  const { doc, local, ui } = ctx;
  const { chosen } = local.hl;
  if (!chosen) return;
  const [{ part, start, end, words: on }] = chosen.parts;
  const rect = chosen.range.getBoundingClientRect?.();
  Object.assign(local.hl, { chosen: null, picked: null });
  doc.getSelection?.()?.removeAllRanges();
  ctx.drawMarks();
  const anchor = rect && { getBoundingClientRect: () => rect };
  openComments(ctx, chosen.id, { anchor: anchor ?? ui.toolbar, places: [{ part, start, end, words: on }] });
}

export function bindComments(ctx) {
  const { local } = ctx;
  Object.assign(local, { comments: [], commenting: null, sending: new Map() });
  ctx.canComment = (node) => canComment(ctx, node);
  ctx.settleComment = (id) => save(ctx, `/${id}`, { method: 'PATCH', body: { is_open: false } });
  ctx.showComment = (one) => showComment(ctx, one);
  ctx.openComments = (id, how) => openComments(ctx, id, how);
}
