// A reason that is typed and not saved yet (#3457). A panel shuts at one press of Esc, so what stood in its boxes is kept
// for each reason until it is saved or let go, also when the app closes. The sign says that it waits, and opens it.

import { barButton, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('reasonDrafts', {
  gone: 'That note is no longer here. Copy the words if you still need them.',
  isBack: 'What you typed here is back. It is not saved yet.',
  letGo: 'Let it go',
});

/** Private and research are separate here too, so words from one are never shown as the other's. */
export const draftKey = (ctx, noteId, id = null) => `${ctx.coreBase()}/${noteId}/${id ?? 'new'}`;

/** `boxes` holds only what the user changed, so the rest shows what the note says by then. */
export function keepReason(ctx, key, { noteId, id, newId, boxes }) {
  const { reasonDrafts } = ctx.local;
  if (Object.keys(boxes).length === 0) reasonDrafts.delete(key);
  else reasonDrafts.set(key, { noteId, id, newId, boxes });
}

/** Says that the words are back, with a way to let them go. */
export function backAgain({ doc }, letGo) {
  const notice = mk(doc, 'div', 'tk-kept-form');
  notice.setAttribute('role', 'status');
  const go = barButton(doc, { key: 'reason-let-go', label: say('letGo'), text: say('letGo'), run: letGo });
  notice.append(mk(doc, 'span', '', say('isBack')), go);
  return notice;
}

/** There is no note to save it in, so the words get a line of their own, to copy or to let go. */
function showLost(ctx, key, { noteId, boxes }, write) {
  const { local } = ctx;
  const title = Object.values(boxes).filter(Boolean).join(' / ');
  const lost = { id: noteId, step: 'reason', title, why: say('gone'), drop: () => local.reasonDrafts.delete(key) };
  /** The note can have come out of the Bin since. */
  const again = async () => {
    await ctx.loadStage();
    if (!openWaiting(ctx, write, key)) ctx.setStatus(say('gone'));
  };
  local.unsaved.set(key, { ...lost, again });
  ctx.renderStage();
}

const noteOf = ({ local }, id) => local.nodes.find((n) => n.id === id && !n.deleted_at);

/** Saved or let go, so nothing on the screen speaks of it any more. */
export function letGoOf({ local, renderStage }, key) {
  local.reasonDrafts.delete(key);
  if (local.unsaved.delete(key)) renderStage();
}

/**
 * Opens the first one that waits, or the one with the key `only`. `write` opens the panel for a note and a reason. False
 * when none is to be opened.
 */
export function openWaiting(ctx, write, only = null) {
  const { local, screen } = ctx;
  const isOpen = (key) => screen.panels.current() === 'why' && screen.whyKey === key;
  const waits = ([key, { noteId }]) =>
    key.startsWith(`${ctx.coreBase()}/`) && !isOpen(key) && (noteOf(ctx, noteId) || !local.unsaved.has(key));
  const [key, draft] = [...local.reasonDrafts].find((one) => (only ? one[0] === only : true) && waits(one)) ?? [];
  if (!key) return false;
  const node = noteOf(ctx, draft.noteId);
  if (!node) showLost(ctx, key, draft, write);
  else {
    if (local.unsaved.delete(key)) ctx.renderStage();
    write(node, draft.id);
  }
  return true;
}
