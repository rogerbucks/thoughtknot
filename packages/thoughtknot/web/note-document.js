// A note as one page (#3528): its items follow one another without boxes, and its groups are the headings. This adds the
// contents list and the numbers before the headings. Both are worked out from what is drawn, and neither is stored.

import { optionsOf, setOptions } from './note-options.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('document', {
  contents: 'Contents',
  page: 'On the page',
  numbers: 'Number the headings',
});

/** Fewer headings than this are found without a list. */
const LEAST = 3;
const KEPT = 'tk.document.contents';
const ITEM = '[data-node-id]';
const HEADINGS = `.tk-container-title, .tk-g-head, ${[1, 2, 3, 4, 5, 6].map((no) => `.tk-md-h${no}`).join(', ')}`;

/** Whether the list is open: as the user left it on this device, or open where there is room. */
function isOpen(doc) {
  const view = doc.defaultView ?? globalThis;
  try {
    const kept = view.localStorage?.getItem(KEPT);
    if (kept) return kept === 'open';
  } catch {
    // Without a place to keep it, it goes by the screen.
  }
  return !view.matchMedia?.('(max-width: 699px)').matches;
}

function keepOpen(doc, open) {
  try {
    (doc.defaultView ?? globalThis).localStorage?.setItem(KEPT, open ? 'open' : 'shut');
  } catch {
    // It is open or shut for now only.
  }
}

const isUnderField = ({ parentElement: body }) =>
  body?.classList.contains('tk-container-body') &&
  [...body.children].some((one) => one.classList.contains('tk-g-head'));
const nameOf = (el) => (el.classList.contains('tk-g-head') ? el.querySelector('.tk-g-name') : el)?.textContent.trim();

/** How deep a heading is: 1 for a group of the note, 2 for one in that, and headings in words below what they are in. */
function depthOf(root, el) {
  const isWords = !el.classList.contains('tk-container-title') && !el.classList.contains('tk-g-head');
  let deep = isWords ? Number(/tk-md-h(\d)/.exec(el.className)?.[1] ?? 1) : 0;
  for (let at = el.closest('.tk-container'); at && at !== root; at = at.parentElement?.closest('.tk-container'))
    deep += 1;
  // What stands under the heading of a field, such as a status, is one deeper. Such a heading is under those of the notes
  // around its own.
  const isField = el.classList.contains('tk-g-head');
  if (isField) deep += 1;
  for (let at = isField ? el.closest('.tk-container') : el; at && at !== root; at = at.parentElement)
    if (isUnderField(at)) deep += 1;
  return Math.max(1, deep);
}

/** The headings of the page in order, with the number each would have. A note that shows another way is one heading. */
export function headingsOf(root) {
  const isOnPage = (el) => {
    const own = el.closest('.tk-container');
    const isTitle = el.classList.contains('tk-container-title');
    if (own === root) return !isTitle && !el.closest('.is-mini');
    // The words of an item that is made small, or in a note that is folded up, are not in sight.
    if ((isTitle ? own.parentElement : el).closest('.is-mini, .is-folded')) return false;
    for (
      let at = isTitle ? own.parentElement?.closest('.tk-container') : own;
      at;
      at = at.parentElement?.closest('.tk-container')
    ) {
      if (at === root) return true;
      if (!at.classList.contains('is-group') && !at.classList.contains('layout-document')) return false;
    }
    return false;
  };
  // Not the lines of a box that is being typed in: a number there would become part of the words.
  const found = [...root.querySelectorAll(HEADINGS)]
    .filter((el) => !el.closest('.tk-embed') && !el.classList.contains('tk-w-line') && isOnPage(el) && nameOf(el))
    .map((el) => ({ el, name: nameOf(el), deep: depthOf(root, el) }));
  const counts = [];
  // A step that is left out, such as a small heading right at the start, does not leave a nought in the number.
  const levels = [];
  for (const one of found) {
    while (levels.length > 0 && levels.at(-1) > one.deep) levels.pop();
    if (levels.at(-1) !== one.deep) levels.push(one.deep);
    counts.length = Math.min(counts.length, levels.length);
    counts[levels.length - 1] = (counts[levels.length - 1] ?? 0) + 1;
    Object.assign(one, { level: levels.length, number: counts.join('.') });
  }
  return found;
}

function drawContents(ctx, root, headings, hasNumbers) {
  const { doc } = ctx;
  const box = mk(doc, 'details', 'tk-doc-contents');
  box.open = isOpen(doc);
  const top = mk(doc, 'summary', 'tk-doc-contents-head', say('contents'));
  top.dataset.k = 'document-contents';
  // The note is chosen by a press on it, and this is not one.
  box.onclick = (ev) => ev.stopPropagation();
  // A browser also says so for the state that it was given here, and that one is not the user's choice.
  let was = box.open;
  box.ontoggle = () => {
    if (box.open !== was) keepOpen(doc, box.open);
    was = box.open;
  };
  const list = mk(doc, 'nav', 'tk-doc-contents-list');
  list.setAttribute('aria-label', say('contents'));
  for (const { el, name, level, number } of headings) {
    const b = mk(doc, 'button', 'tk-doc-contents-row', hasNumbers ? `${number} ${name}` : name);
    b.type = 'button';
    b.style.setProperty?.('--tk-level', String(level - 1));
    b.onclick = () => {
      const isStill = doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView?.({ block: 'start', behavior: isStill ? 'auto' : 'smooth' });
      const item = el.querySelector('.tk-g-name')?.closest('button') ?? el.closest(ITEM);
      (el.tabIndex >= 0 ? el : item)?.focus?.({ preventScroll: true });
    };
    list.append(b);
  }
  box.append(top, list);
  const before = [...root.children].find((one) => one.classList.contains('tk-container-body'));
  root.insertBefore(box, before);
}

/** Adds what only a page has, once its items are drawn. */
export function showDocument(ctx) {
  const root = ctx.ui.treeHost.querySelector?.('.is-root.layout-document');
  if (!root) return;
  for (const el of root.querySelectorAll('.tk-doc-contents, .tk-doc-number')) el.remove();
  const headings = headingsOf(root);
  const hasNumbers = optionsOf(ctx, root.dataset.nodeId).hasNumbers;
  if (hasNumbers) {
    for (const { el, number } of headings) {
      const no = mk(ctx.doc, 'span', 'tk-doc-number', number);
      // A title can be typed in, so the number stands before it. Words are drawn again each time.
      if (el.classList.contains('tk-container-title')) el.parentElement.insertBefore(no, el);
      else el.insertBefore(no, el.firstChild);
    }
  }
  if (headings.length >= LEAST) drawContents(ctx, root, headings, hasNumbers);
}

/** What can be chosen for the page, under the layouts in the picker. */
export function documentRows(ctx, body, note) {
  const { doc } = ctx;
  const now = optionsOf(ctx, note.id).hasNumbers;
  const run = () => void setOptions(ctx, note.id, ({ hasNumbers }) => ({ hasNumbers: !hasNumbers }));
  body.append(menuHeading(doc, say('page')), menuRow(doc, { key: 'document-numbers', label: say('numbers'), checked: now, run })); // prettier-ignore
}
