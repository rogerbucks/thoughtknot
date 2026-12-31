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
function showLost(ctx, key, { noteId, boxes }) {
  const { local } = ctx;
  const title = Object.values(boxes).filter(Boolean).join(' / ');
  const lost = { id: noteId, step: 'reason', title, why: say('gone'), drop: () => local.reasonDrafts.delete(key) };
  local.unsaved.set(key, { ...lost, again: () => ctx.setStatus(say('gone')) });
  ctx.renderStage();
}

/** Opens the first one that waits. `write` opens the panel for a note and a reason. False when none is to be opened. */
export function openWaiting(ctx, write) {
  const { local, screen } = ctx;
  const [key, draft] = [...local.reasonDrafts].find(([at]) => at.startsWith(`${ctx.coreBase()}/`)) ?? [];
  if (!key || local.unsaved.has(key)) return false;
  if (screen.panels.current() === 'why' && screen.whyKey === key) return false;
  const node = local.nodes.find((n) => n.id === draft.noteId && !n.deleted_at);
  if (node) write(node, draft.id);
  else showLost(ctx, key, draft);
  return true;
}
