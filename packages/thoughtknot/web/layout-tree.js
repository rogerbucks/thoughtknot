// Drawing the items of a note by what sits under what (#3488): from the top down, from left to right, or as an outline.
// The three are one list in lists, and the styles do the rest, so nothing has to be measured. It takes plain data.

import { renderMini } from './layout-dates.js';
import { wordsFor } from './words.js';

const say = wordsFor('tree', {
  show: 'Show the {count} under {name}',
  fold: 'Fold away what is under {name}',
  also: 'Also under {name}',
  untitled: 'Untitled',
});

export const WAYS = Object.freeze(['down', 'across', 'outline']);

/** How many items are under this one, at any depth. */
export const countUnder = ({ under }) => under.reduce((sum, one) => sum + 1 + countUnder(one), 0);

/**
 * `branches` are `{ node, placement, also, isFolded, under }`, with the ones under each in `under`, and in `also` the
 * others that it belongs to. `callbacks` also has `onFold(id)`.
 */
export function renderTreeLayout(doc, { way, branches }, { callbacks }) {
  const make = (tag, cls, text) => {
    const el = doc.createElement(tag);
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const listOf = (all, cls = '') => {
    const list = make('ul', `tk-tree-list ${cls}`);
    for (const branch of all) {
      const { node, also, isFolded, under } = branch;
      const name = node.title || say('untitled');
      const row = make('li', 'tk-tree-one');
      const { slot, el } = renderMini(doc, branch, { callbacks });
      const line = make('div', 'tk-tree-line');
      for (const { id, title } of also) {
        const link = make('button', 'tk-tree-also', say('also', { name: title || say('untitled') }));
        link.type = 'button';
        link.onclick = (ev) => {
          ev?.stopPropagation?.();
          callbacks.onPick?.(id);
        };
        el.append(link);
      }
      line.append(slot);
      row.append(line);
      if (under.length > 0) {
        const count = countUnder(branch);
        const fold = make('button', 'tk-tree-fold', isFolded ? String(count) : '−');
        Object.assign(fold, { type: 'button' }).dataset.k = `tree-fold-${node.id}`;
        fold.setAttribute('aria-expanded', String(!isFolded));
        fold.setAttribute('aria-label', isFolded ? say('show', { count, name }) : say('fold', { name }));
        fold.onclick = (ev) => {
          ev?.stopPropagation?.();
          callbacks.onFold?.(node.id);
        };
        line.append(fold);
        if (!isFolded) row.append(listOf(under));
      }
      list.append(row);
    }
    return list;
  };
  const wrap = make('div', `tk-tree is-${way}`);
  const scroll = make('div', 'tk-tree-scroll');
  scroll.append(listOf(branches, 'is-top'));
  wrap.append(scroll);
  return wrap;
}
