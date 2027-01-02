// Links to an exact spot in a note (#3506): copying one, and going to the spot when one is opened. A link holds codes
// and no words. An item, a drawing, a highlight or a comment has a code already. Words get one when a link to them is made.

import { spotAt } from './drawn-words.js';
import { afterDrops } from './note-screen-hold.js';
import { itemsWithin } from './note-screen-find.js';
import { goToMark, markBy } from './note-screen-highlights.js';
import { pickInk } from './note-screen-ink-pick.js';
import { barButton, menuRow } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { goToItem } from './note-screen-used.js';
import { plainWords } from './note-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const wording = wordsFor('noteLink', {
  linkCopied: 'Link copied.',
  copyThis: 'Copy this link: {url}',
  noLinkMade: 'No link was made. {message}',
  noteGone: 'The note that this link goes to is not here. It can be in the Bin, or in other notes.',
  copyLink: 'Copy link',
  copyLinkNote: 'Copy link to this note',
  privateHasNone: 'A private note has no link, so that it stays private.',
  openOneFirst: 'Open a note first. A link goes to one note.',
  copyLinkItem: 'Copy link to this item',
  wordsLinkNote: 'The words of this link are in this note, but this view does not show them.',
  wordsLinkWere: 'The words of this link were taken out.',
  theseWordsChanged: 'These words changed since the link was made.',
  theyWere: ' They were: "{was}"',
});

const LIT = 'tk-spot';
/** A link to what waits for the user, or to one change of it. */
const REVIEW = /^review(?::(.+))?$/;
export const reviewSpot = ({ id }) => `review:${id}`;
const SHOWN_MS = 12_000;
const nodeOf = ({ local }, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;
const say = (ctx, message) => void showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, durationMs: SHOWN_MS });

/** A link opens the research notes only, so a private note has none. */
export const canLink = (ctx) => ctx.coreBase() === '/api/core/research' && Boolean(addressOf(ctx, 'x'));

/** The address of a note. The user's own page is asked for where it is now, which on a phone is another place. */
export function addressOf(ctx, noteId, at = null) {
  const { origin } = ctx.userApi() ? (globalThis.location ?? {}) : {};
  const note = /^https?:/.test(origin ?? '')
    ? `${origin}${globalThis.__TK_SPACE__?.page('/app') ?? '/app'}?note=${encodeURIComponent(noteId)}`
    : ctx.checkUrl(noteId);
  return note && at && at !== noteId ? `${note}&at=${encodeURIComponent(at)}` : note;
}

/** Copies a link. Where the browser does not allow that, the address is shown, to be copied by hand. */
export async function copyLink(ctx, noteId, at = null) {
  const url = addressOf(ctx, noteId, at);
  try {
    await globalThis.navigator.clipboard.writeText(url);
    say(ctx, wording('linkCopied'));
  } catch {
    say(ctx, wording('copyThis', { url }));
  }
}

/** Copies a link to the selected words. */
export async function copyWordsLink(ctx) {
  const { chosen } = ctx.local.hl;
  if (!chosen) return;
  const { id, parts } = chosen;
  const [{ part, start, end, words }] = parts;
  const body = { node_id: id, part, start, end, words };
  try {
    const spot = await (ctx.userApi() ?? ctx.api)(`${ctx.coreBase()}/spots`, { method: 'POST', body });
    await copyLink(ctx, id, spot.id);
  } catch (err) {
    ctx.setStatus(wording('noLinkMade', { message: err.message }));
  }
}

/** A link in the words of the open note to another note goes there as any other way does, so Back returns. */
export function followLinks(ctx) {
  const follow = (ev) => {
    const link = ev.target?.closest?.('.tk-tree-host a[data-note]');
    if (!link || ev.button > 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const { note, at } = link.dataset;
    if (!nodeOf(ctx, note)) return void ctx.setStatus(wording('noteGone'));
    afterDrops(ctx, () => {
      ctx.local.wantSpot = at ?? null;
      ctx.openNote(note);
    });
  };
  // Before the page hears of it (web/app-shell-actions.js), which would open the notes again from the start.
  ctx.doc.defaultView?.addEventListener?.('click', (ev) => ctx.hostEl.contains?.(ev.target) && follow(ev), true);
}

/** The button for it in a bar, or nothing where a link can't be made. */
export const linkButton = (ctx, key, run, text = null) =>
  canLink(ctx) ? [barButton(ctx.doc, { key, label: wording('copyLink'), iconName: 'link', text, run })] : [];

/** The note that a link to something in it names: the open one, or the item itself where none is open. */
export function holderOf(ctx, id) {
  const { activeContainerId: open } = ctx.local;
  return nodeOf(ctx, open) ? open : id;
}

/** The button in the bar of the notes. It keeps its place, and where there is no link it says why when it is pressed. */
export function noteLinkButton(ctx, node) {
  const whyNot = node._virtual ? 'openOneFirst' : canLink(ctx) ? null : 'privateHasNone';
  const run = () => (whyNot ? say(ctx, wording(whyNot)) : void copyLink(ctx, node.id));
  const button = barButton(ctx.doc, { key: 'note-link', label: wording('copyLinkNote'), iconName: 'link', run });
  if (whyNot) button.setAttribute('aria-disabled', 'true');
  return button;
}

/** The row for it in the menu of an item. */
export function linkRow(ctx, body, { node, key, run }) {
  if (node._virtual || !canLink(ctx)) return;
  const holder = holderOf(ctx, node.id);
  const copy = () => run(() => copyLink(ctx, holder, node.id));
  body.appendChild(menuRow(ctx.doc, { key, label: wording('copyLinkItem'), run: copy }));
}

function paint({ doc }, range) {
  const { CSS, Highlight } = doc.defaultView ?? {};
  if (!CSS?.highlights || !Highlight) return;
  if (range) CSS.highlights.set(LIT, new Highlight(range));
  else CSS.highlights.delete(LIT);
}

/** Where the words are on the screen, or null when nothing on it shows them. */
function rangeOf({ doc, ui }, { node_id: id, place }) {
  const all = [...(ui.treeHost.querySelectorAll?.('[data-words]') ?? [])];
  const body = all.find((el) => el.dataset.words === place.part && el.closest(ITEM)?.dataset.nodeId === id);
  const [a, b] = body ? [spotAt(body, place.start), spotAt(body, place.end)] : [];
  if (!a || !b) return null;
  const range = doc.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return { range, el: a.node.parentElement };
}

/** From here on the words are lit up each time the note is drawn, until the next press or key. */
function startLight(ctx, spot) {
  const { doc, local } = ctx;
  const names = ['pointerdown', 'keydown'];
  local.lit?.stop();
  const stop = () => {
    for (const name of names) doc.removeEventListener?.(name, stop, true);
    local.lit = null;
    paint(ctx, null);
  };
  for (const name of names) doc.addEventListener(name, stop, true);
  local.lit = { spot, stop, isShown: false };
}

/** Lights the words up, and goes there the first time. Nothing moves, so it is the same with less movement. */
function light(ctx) {
  const { lit, renderer } = ctx.local;
  // A long note is drawn in several steps, and this comes again once all of it is there.
  if (!lit || renderer?._queue.length > 0) return;
  const found = rangeOf(ctx, lit.spot);
  paint(ctx, found?.range);
  if (lit.isShown) return;
  lit.isShown = true;
  if (found) return void found.el?.scrollIntoView?.({ block: 'center' });
  lit.stop();
  if (lit.spot.state === 'same') say(ctx, wording('wordsLinkNote'));
}

/** Goes to an item. The note that is open stays open when the item is anywhere in it. */
function goToIn(ctx, id) {
  const { local } = ctx;
  const open = nodeOf(ctx, local.activeContainerId);
  const isIn = open && itemsWithin(local, open.id).some((one) => one.id === id);
  goToItem(ctx, id, isIn ? open : undefined);
}

async function goToWords(ctx, at) {
  const { local } = ctx;
  let spot;
  try {
    spot = await (ctx.userApi() ?? ctx.api)(`${ctx.coreBase()}/spots/${encodeURIComponent(at)}`);
  } catch (err) {
    return say(ctx, err.message);
  }
  const { node_id: id, state, place, was } = spot;
  if (state !== 'same') {
    const what = state === 'gone' ? wording('wordsLinkWere') : wording('theseWordsChanged');
    say(ctx, `${what}${was ? wording('theyWere', { was: plainWords(was, 160) }) : ''}`);
  }
  if (place) startLight(ctx, spot);
  // The words can be on an item in the note, or on one that was moved to another note.
  if (id !== local.activeContainerId) goToIn(ctx, id);
  light(ctx);
}

/** After the note is drawn: goes to the spot that the opened link names. */
export function arriveAtSpot(ctx) {
  const { local } = ctx;
  const at = local.wantSpot;
  local.wantSpot = null;
  if (!at || local.cannotOpen) return void light(ctx);
  const review = REVIEW.exec(at);
  if (review) return void Promise.resolve().then(() => ctx.showReview({ at: review[1] ?? null }));
  const node = nodeOf(ctx, at);
  if (node && at === local.activeContainerId) return;
  const comment = local.comments?.find((one) => one.id === at);
  // Not in the middle of drawing, because going there draws the note again.
  void Promise.resolve().then(() => {
    if (comment) return void goToComment(ctx, comment);
    if (node?.kind === 'ink') return void goToDrawing(ctx, at);
    if (node) return void goToIn(ctx, at);
    const mark = markBy(local, at);
    if (mark) return void goToMark(ctx, mark);
    void goToWords(ctx, at);
  });
}

async function goToDrawing(ctx, id) {
  await pickInk(ctx, id);
  ctx.ui.inkBox?.scrollIntoView?.({ block: 'center' });
}

function goToComment(ctx, comment) {
  if (comment.node_id !== ctx.local.activeContainerId) goToIn(ctx, comment.node_id);
  ctx.showComment(comment);
}
