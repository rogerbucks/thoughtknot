// Dragging a row of the side bar with a mouse or a pen (#3851): between two others, or onto a group or a topic. A finger
// scrolls the list, and the menu of a row does the same.

import { canMove, listTargets } from './note-screen-move.js';
import { isGroup } from './note-screen-used.js';
import { isSaved } from './saved-here.js';
import { canHold, isStored, putRow, whatIn } from './side-bar-jobs.js';
import { treeOf } from './side-bar-tree.js';

const STARTS = 6;
/** So near to the edge of the list it scrolls by itself. */
const NEAR = 28;
const MARKS = ['is-drop-before', 'is-drop-after', 'is-drop-in'];

/** What letting go over this row does: `{ to, beside, mark }`, or null when it can't go there. */
function dropAt(ctx, held, row, y) {
  const { path } = row.dataset;
  // What is saved at a level has its place after what is in it.
  if (isSaved(row.dataset.side)) return null;
  if (path === held.path || path.startsWith(`${held.path}/`)) return null;
  const [id, holder = null] = path.split('/').reverse();
  const tree = treeOf(ctx);
  const box = row.getBoundingClientRect();
  const part = (y - box.top) / box.height;
  const node = tree.nodesById.get(id);
  const takes = isGroup(node) || tree.isTopic(id);
  const what = whatIn(ctx, held.path);
  const canGoIn = (to) =>
    to === what.from ||
    listTargets(ctx, { ...what, keep: false }).some((note) => note.id === to && canHold(note, what.nodes[0]));
  // Under the name of one that is open is the place of its first item.
  if (row.dataset.open === 'true' && part >= (takes ? 0.75 : 0.5) && !tree.isTopic(id)) {
    const [first] = tree.kidsOf(id).filter((kid) => isStored(ctx, kid));
    if (first === what.nodes[0].id && id === what.from) return null;
    if (first && canGoIn(id)) return { to: id, beside: { before: first }, mark: MARKS[1] };
  }
  if (takes && id !== what.from && (tree.isTopic(id) || (part > 0.25 && part < 0.75)))
    return canGoIn(id) ? { to: id, beside: null, mark: 'is-drop-in' } : null;
  // What is in no topic is a list of its own, and has no order to change.
  if (!isStored(ctx, holder) || !canGoIn(holder)) return null;
  const isAfter = part >= 0.5;
  return { to: holder, beside: { [isAfter ? 'after' : 'before']: id }, mark: isAfter ? MARKS[1] : MARKS[0] };
}

export function bindRowDrag(ctx) {
  const { doc, side } = ctx;
  const { list } = side;
  let held = null;
  const clear = () => {
    for (const el of list.querySelectorAll('.tk-side-row')) el.classList.remove(...MARKS, 'is-dragged');
  };
  const end = (isKept) => {
    if (!held) return;
    const { path, drop, isOn } = held;
    held = null;
    if (!isOn) return;
    clear();
    list.classList.remove('is-dragging');
    // Letting go is no press on the row.
    side.isLetGo = true;
    setTimeout(() => (side.isLetGo = false));
    if (isKept && drop) void putRow(ctx, path, drop.to, drop.beside);
  };
  side.stopDrag = () => end(false);
  list.addEventListener('pointerdown', (ev) => {
    const row = ev.target.closest?.('.tk-side-row');
    if (!row || ev.button > 0 || ev.pointerType === 'touch' || !ctx.userApi()) return;
    if (ev.target.closest('input, .tk-side-dots, .tk-side-arrow')) return;
    if (!canMove(ctx, whatIn(ctx, row.dataset.path).nodes)) return;
    held = { path: row.dataset.path, y: ev.clientY, isOn: false, drop: null };
  });
  const view = doc.defaultView;
  view?.addEventListener?.('pointermove', (ev) => {
    if (!held || (!held.isOn && Math.abs(ev.clientY - held.y) < STARTS)) return;
    if (!held.isOn) {
      held.isOn = true;
      list.classList.add('is-dragging');
    }
    clear();
    const box = list.getBoundingClientRect();
    if (ev.clientY < box.top + NEAR) list.scrollTop -= NEAR / 2;
    if (ev.clientY > box.bottom - NEAR) list.scrollTop += NEAR / 2;
    const row = doc.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.tk-side-row');
    held.drop = row && list.contains(row) ? dropAt(ctx, held, row, ev.clientY) : null;
    if (held.drop) row.classList.add(held.drop.mark);
    [...list.querySelectorAll('.tk-side-row')].find((el) => el.dataset.path === held.path)?.classList.add('is-dragged');
  });
  view?.addEventListener?.('pointerup', () => end(true));
  view?.addEventListener?.('pointercancel', () => end(false));
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (ev.key !== 'Escape' || !held?.isOn) return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    },
    true,
  );
  list.addEventListener(
    'click',
    (ev) => {
      if (!side.isLetGo) return;
      ev.stopPropagation();
      ev.preventDefault();
    },
    true,
  );
}
