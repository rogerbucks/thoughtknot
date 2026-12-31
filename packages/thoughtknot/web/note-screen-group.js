// Titled groups on the note screen (#3366): turning a note into one and back, and naming one where it stands. Taking a
// group apart is in note-screen-remove.js, because it is the same as deleting it.

import { editTitle, menuRow } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { isGroup, isNote } from './note-screen-used.js';
import { isMirroredTopicNode } from './stage2-slash-actions.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const words = wordsFor('noteScreenGroup', {
  nowGroup: '"{title}" is now a group. Its words, links and check stay.',
  nowNote: '"{title}" is now a note. Its words, links and check stay.',
  makeGroup: 'Make this a group',
  makeNote: 'Make this a note',
  headingItemsUnder: 'a heading with items under it',
});

const SHOWN_MS = 10_000;
const canBeGroup = (node) => !node._virtual && !isMirroredTopicNode(node) && isNote(node) && node.kind !== 'row_note';

async function convert(ctx, node, to) {
  await ctx.userApi()(`${ctx.coreBase()}/groups/convert`, {
    method: 'POST',
    body: { id: node.id, to, expected_rev: node.rev },
  });
  await ctx.loadStage();
  // The rest of the app keeps its own copies, and saving an old one would undo this.
  await ctx.onChecked().catch(() => {});
  showUndoToast({
    doc: ctx.doc,
    hostEl: ctx.hostEl,
    message: words(to === 'group' ? 'nowGroup' : 'nowNote', { title: node.title || untitled() }),
    onUndo: undoThis(ctx),
    durationMs: SHOWN_MS,
  });
}

/** The row that turns a note into a group or back. What kind of thing a note is, is for the user to say. */
export function groupRow(ctx, body, { node, target, run }) {
  const to = isGroup(node) ? 'note' : 'group';
  if (!ctx.userApi() || (to === 'group' && !canBeGroup(node))) return;
  body.appendChild(
    menuRow(ctx.doc, {
      key: `${target}-to-${to}`,
      label: words(to === 'group' ? 'makeGroup' : 'makeNote'),
      hint: to === 'group' ? words('headingItemsUnder') : null,
      run: () => run(() => convert(ctx, node, to)),
    }),
  );
}

/** Once another item is selected, the first press on the heading selects the group again. */
export function endNaming({ local }) {
  const { heading, onkeydown, id } = local.editable || {};
  // While it is still the one selected, the cursor may be in it.
  if (!heading || id === local.selectedNodeId) return;
  local.editable = null;
  // A press that adds an item to the selection does not take the cursor out, so save the new words here.
  heading.blur?.();
  heading.removeAttribute('contenteditable');
  Object.assign(heading, { contentEditable: 'inherit', onkeydown, onblur: null });
}

/** Lets the heading of a selected group be changed. With `now`, it is ready to be typed over. */
export function nameGroup(ctx, node, el, now) {
  const heading = isGroup(node) ? el.querySelector?.('.tk-container-title') : null;
  if (heading && ctx.local.editable?.heading !== heading) {
    ctx.local.editable = { heading, id: node.id, onkeydown: heading.onkeydown };
    editTitle(
      heading,
      node.title || untitled(),
      (next, was = node.title ?? '') => void ctx.saveTitle(node.id, next, was),
    );
  }
  const field = heading || el.querySelector?.('input');
  if (!now || !field) return;
  field.focus?.();
  if (field.select) return void field.select();
  globalThis.getSelection?.()?.selectAllChildren(field);
}
