// What the filter of a view leaves out (#3851): "5 hidden" above the items opens them in a list under the view. It counts what
// the saved view hides and what a change hides together.

import { itemsIn, leftIn } from './note-options.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteLeftOut', {
  hidden: { one: '{count} hidden', other: '{count} hidden' },
  show: { one: 'Show {count} item that this view hides', other: 'Show {count} items that this view hides' },
  hide: 'Hide them again',
  title: 'Hidden by the filter of this view',
});

/** The items that the filter of the open note hides, in their own order. */
function leftOut(ctx) {
  const id = ctx.local.activeContainerId;
  if (!leftIn(ctx, id)) return [];
  const { fits } = ctx.local.itemsIn.get(id);
  return itemsIn(ctx, id).filter((node) => !fits.has(node.id));
}

/** The button that says how many are hidden, or nothing when none is. */
export function hiddenButton(ctx) {
  const count = leftOut(ctx).length;
  if (count === 0) return [];
  const { doc, local } = ctx;
  const isOpen = local.showsHidden === local.activeContainerId;
  const run = () => {
    local.showsHidden = isOpen ? null : local.activeContainerId;
    ctx.screen.drawSubline();
    drawLeftOut(ctx);
    if (!isOpen) ctx.ui.leftOut.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  };
  const button = barButton(doc, {
    ...{ key: 'left-out', label: isOpen ? say('hide') : say('show', { count }), text: say('hidden', { count }), run },
  });
  button.setAttribute('aria-expanded', String(isOpen));
  return [button];
}

/** The list under the view. An item opens from it as from anywhere else. */
export function drawLeftOut(ctx) {
  const { doc, ui, local } = ctx;
  const items = local.showsHidden === local.activeContainerId ? leftOut(ctx) : [];
  ui.leftOut.textContent = '';
  ui.leftOut.hidden = items.length === 0;
  if (items.length === 0) return;
  ui.leftOut.append(mk(doc, 'h3', 'tk-nm-head', say('title')));
  for (const node of items) {
    const label = node.title || untitled();
    ui.leftOut.append(menuRow(doc, { key: `hidden-${node.id}`, label, run: () => ctx.openNote(node.id) }));
  }
}
