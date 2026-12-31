// A drawing goes over the edge of its item, as a pen goes over the edge of a card. An item that scrolls has to cut off
// what is outside it, so the drawings on it stay inside, and scroll along.

const OPEN = 'is-ink-open';
/** For each element that is open, the drawings that go over its edge. */
const openers = new WeakMap();
const px = (n) => Number.parseFloat(n) || 0;
const styleOf = (el) => el.ownerDocument?.defaultView?.getComputedStyle?.(el) ?? { overflow: 'visible' };

/** The room that is kept for a scrollbar stays, or everything in the item would get wider. */
export function openEdge(el, one) {
  const its = openers.get(el) ?? new Set();
  openers.set(el, its.add(one));
  if (its.size > 1) return;
  const { borderLeftWidth, borderRightWidth, paddingInlineEnd } = styleOf(el);
  const bar = el.offsetWidth - el.clientWidth - px(borderLeftWidth) - px(borderRightWidth);
  el.classList.add(OPEN);
  if (bar > 0) el.style.paddingInlineEnd = `${px(paddingInlineEnd) + bar}px`;
}

export function shutEdge(el, one) {
  const its = openers.get(el);
  if (!its?.delete(one) || its.size > 0) return;
  el.classList.remove(OPEN);
  el.style.paddingInlineEnd = '';
}

/** What cuts off a drawing on `el`, up to the open note or `root`, and has nothing to scroll to. */
export function edgesOf(el, root = null) {
  const found = [];
  for (let at = el; at && at !== root && !at.classList.contains('is-root'); at = at.parentElement) {
    const isFull = at.scrollHeight > at.clientHeight + 1 || at.scrollWidth > at.clientWidth + 1;
    // One that is open already is so for another drawing, and that one can make it look full.
    if (at.classList.contains(OPEN) || (!isFull && styleOf(at).overflow !== 'visible')) found.push(at);
  }
  return found;
}

/**
 * Opens the edges round drawings, or closes them again. Each of `all` is `one`, which holds the `el` and the `svg` on it,
 * and `isOver`: whether a line goes over the edge of `el`.
 */
export function openEdges(all) {
  for (const { one } of all) {
    for (const el of one.opened ?? []) shutEdge(el, one);
    one.opened = [];
  }
  const over = all.filter(({ one, isOver }) => isOver && one.svg && !one.el.classList.contains('is-root'));
  // The drawing itself is not something to scroll to.
  for (const { one } of over) one.svg.style.display = 'none';
  for (const { one } of over) one.opened = edgesOf(one.el);
  for (const { one } of over) one.svg.style.display = '';
  for (const { one } of over) for (const el of one.opened) openEdge(el, one);
}
