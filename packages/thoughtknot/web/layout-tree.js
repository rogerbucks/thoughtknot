// Drawing the items of a note by what sits under what (#3488): from the top down, from left to right, or as an outline.
// The three are one list in lists, and the styles do the rest, so nothing has to be measured. It takes plain data.

import { renderBandedTree } from './layout-tree-bands.js';
import { buildGenericBands } from './layout-tree-bands-data.js';
import { renderMini } from './layout-dates.js';
import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('tree', {
  show: 'Show the {count} under {name}',
  fold: 'Fold away what is under {name}',
  also: 'Also under {name}',
  untitled: 'Untitled',
});

export const WAYS = Object.freeze(['down', 'across', 'outline', 'bands']);

/** How many items are under this one, at any depth. */
export const countUnder = ({ under }) => under.reduce((sum, one) => sum + 1 + countUnder(one), 0);

/** The items of a list, each with the ones under it. `alsoText` says what one of the others in its `also` is. */
export function branchList(doc, all, { callbacks, alsoText }, cls = '') {
  const list = mk(doc, 'ul', `tk-tree-list ${cls}`);
  for (const branch of all) {
    const { node, also, isFolded, under } = branch;
    const name = node.title || say('untitled');
    const row = mk(doc, 'li', 'tk-tree-one');
    const { slot, el } = renderMini(doc, branch, { callbacks });
    const line = mk(doc, 'div', 'tk-tree-line');
    for (const other of also) {
      const link = mk(doc, 'button', 'tk-tree-also', alsoText({ ...other, name: other.title || say('untitled') }));
      link.classList.toggle('is-loop', other.isLoop === true);
      link.type = 'button';
      link.onclick = (ev) => {
        ev?.stopPropagation?.();
        callbacks.onPick?.(other.id);
      };
      el.append(link);
    }
    line.append(slot);
    row.append(line);
    if (under.length > 0) {
      const count = countUnder(branch);
      const fold = mk(doc, 'button', 'tk-tree-fold', isFolded ? String(count) : '−');
      Object.assign(fold, { type: 'button' }).dataset.k = `tree-fold-${node.id}`;
      fold.setAttribute('aria-expanded', String(!isFolded));
      fold.setAttribute('aria-label', isFolded ? say('show', { count, name }) : say('fold', { name }));
      fold.onclick = (ev) => {
        ev?.stopPropagation?.();
        callbacks.onFold?.(node.id);
      };
      line.append(fold);
      if (!isFolded) row.append(branchList(doc, under, { callbacks, alsoText }));
    }
    list.append(row);
  }
  return list;
}

/**
 * `branches` are `{ node, placement, also, isFolded, under }`, with the ones under each in `under`, and in `also` the
 * others that it belongs to. `callbacks` also has `onFold(id)`.
 */
export function renderTreeLayout(doc, data, how) {
  const { way, branches } = data;
  if (way === 'bands') {
    const model = data.model ?? buildGenericBands({ rootId: 'root', rootTitle: '', branches });
    return renderBandedTree(doc, model, how);
  }
  const { callbacks } = how;
  const wrap = mk(doc, 'div', `tk-tree is-${way}`);
  const scroll = mk(doc, 'div', 'tk-tree-scroll');
  scroll.append(branchList(doc, branches, { callbacks, alsoText: ({ name }) => say('also', { name }) }, 'is-top'));
  wrap.append(scroll);
  return wrap;
}
