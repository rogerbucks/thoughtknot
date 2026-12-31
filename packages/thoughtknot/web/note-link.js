// Links to an exact spot in a note (#3506): copying one, and going to the spot when one is opened. A link holds codes
// and no words. An item, a drawing or a highlight has a code already. Words get one when a link to them is made.

import { spotAt } from './drawn-words.js';
import { goToMark, markBy } from './note-screen-highlights.js';
import { pickInk } from './note-screen-ink-pick.js';
import { barButton, menuRow } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { goToItem } from './note-screen-used.js';
import { plainWords } from './note-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const LIT = 'tk-spot';
const SHOWN_MS = 12_000;
const nodeOf = ({ local }, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;
const say = (ctx, message) => void showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, durationMs: SHOWN_MS });

/** A link opens the research notes only, so a private note has none. */
export const canLink = (ctx) => ctx.coreBase() === '/api/core/research' && Boolean(addressOf(ctx, 'x'));

/** The address of a note. The user's own page is asked for where it is now, which on a phone is another place. */
export function addressOf(ctx, noteId, at = null) {
  const { origin } = ctx.userApi() ? (globalThis.location ?? {}) : {};
  const note = /^https?:/.test(origin ?? '')
    ? `${origin}/app?note=${encodeURIComponent(noteId)}`
    : ctx.checkUrl(noteId);
  return note && at && at !== noteId ? `${note}&at=${encodeURIComponent(at)}` : note;
}

/** Copies a link. Where the browser does not allow that, the address is shown, to be copied by hand. */
export async function copyLink(ctx, noteId, at = null) {
  const url = addressOf(ctx, noteId, at);
  try {
    await globalThis.navigator.clipboard.writeText(url);
    say(ctx, 'Link copied.');
  } catch {
    say(ctx, `Copy this link: ${url}`);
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
    ctx.setStatus(`No link was made. ${err.message}`);
  }
}

/** The button for it in a bar, or nothing where a link can't be made. */
export const linkButton = (ctx, key, run, text = null) =>
  canLink(ctx) ? [barButton(ctx.doc, { key, label: 'Copy link', iconName: 'link', text, run })] : [];

/** The row for it in the menu of a note or an item. */
export function linkRow(ctx, body, { node, key, run }) {
  if (node._virtual || !canLink(ctx)) return;
  const { activeContainerId: open } = ctx.local;
  const holder = nodeOf(ctx, open) ? open : node.id;
  const label = key === 'note-link' ? 'Copy link to this note' : 'Copy link to this item';
  body.appendChild(menuRow(ctx.doc, { key, label, run: () => run(() => copyLink(ctx, holder, node.id)) }));
}

function paint({ doc }, range) {
  const { CSS, Highlight } = doc.defaultView ?? {};
  if (!CSS?.highlights || !Highlight) return;
  if (range) CSS.highlights.set(LIT, new Highlight(range));
  else CSS.highlights.delete(LIT);
}

/** Lights the words up until the next press or key. Nothing moves, so it is the same with less movement. */
function light(ctx, { node_id: id, place }) {
  const { doc, local, ui } = ctx;
  const all = [...(ui.treeHost.querySelectorAll?.('[data-words]') ?? [])];
  const body = all.find((el) => el.dataset.words === place.part && el.closest(ITEM)?.dataset.nodeId === id);
  const [a, b] = body ? [spotAt(body, place.start), spotAt(body, place.end)] : [];
  if (!a || !b) return false;
  const range = doc.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  local.lit = { id, place };
  paint(ctx, range);
  a.node.parentElement?.scrollIntoView?.({ block: 'center' });
  const stop = () => {
    for (const name of ['pointerdown', 'keydown']) doc.removeEventListener?.(name, stop, true);
    local.lit = null;
    paint(ctx, null);
  };
  for (const name of ['pointerdown', 'keydown']) doc.addEventListener(name, stop, true);
  return true;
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
  // The words can be on an item in the note, or on one that was moved to another note.
  if (id !== local.activeContainerId) goToItem(ctx, id);
  if (place) local.spotToLight = spot;
  lightSpot(ctx);
  if (state === 'same') return;
  const told = was ? ` They were: "${plainWords(was, 160)}"` : '';
  say(
    ctx,
    `${state === 'gone' ? 'The words of this link were taken out.' : 'These words changed since the link was made.'}${told}`,
  );
}

/** A long note is drawn in several steps, so this is tried again once all of it is there. */
function lightSpot(ctx) {
  const { local } = ctx;
  if (local.spotToLight && light(ctx, local.spotToLight)) local.spotToLight = null;
}

/** After the note is drawn: goes to the spot that the opened link names. */
export function arriveAtSpot(ctx) {
  const { local } = ctx;
  const at = local.wantSpot;
  local.wantSpot = null;
  if (!at || local.cannotOpen) return void lightSpot(ctx);
  const node = nodeOf(ctx, at);
  if (node && at === local.activeContainerId) return;
  // Not in the middle of drawing, because going there draws the note again.
  void Promise.resolve().then(() => {
    if (node?.kind === 'ink') return void goToDrawing(ctx, at);
    if (node) return void goToItem(ctx, at);
    const mark = markBy(local, at);
    if (mark) return void goToMark(ctx, mark);
    void goToWords(ctx, at);
  });
}

async function goToDrawing(ctx, id) {
  await pickInk(ctx, id);
  ctx.ui.inkBox?.scrollIntoView?.({ block: 'center' });
}
