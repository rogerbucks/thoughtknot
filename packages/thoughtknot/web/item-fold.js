// The arrow on an item that is kept as only its title (#3398).

import { FOLDED, SIZED, lookOf } from './item-size.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('itemFold', {
  showFull: 'Show {name} in full',
  makeSmallAgain: 'Make {name} small again',
});

/**
 * An item that is not a note has an arrow only where it is kept small, to open it for now and close it again. A
 * fold-out list has one on each. The layouts that show every item in full have none.
 */
export function foldLeaf(doc, slot, { place, child, isShut, toggle, mode }) {
  const head = slot.querySelector('.tk-element-head, .tk-ext-ref-head');
  if (!head || (!isShut && !FOLDED.includes(mode) && !(lookOf(place).mini && SIZED.includes(mode)))) return;
  slot.classList.toggle('is-mini', isShut);
  const b = doc.createElement('button');
  b.className = 'tk-expander';
  b.dataset.tkNoWords = '';
  b.textContent = isShut ? '▸' : '▾';
  const name = `"${child.title || untitled()}"`;
  const label = isShut ? say('showFull', { name }) : say('makeSmallAgain', { name });
  Object.assign(b, { type: 'button', title: label });
  b.setAttribute('aria-label', label);
  b.setAttribute('aria-expanded', String(!isShut));
  b.dataset.k = `fold-${place.id}`;
  b.onclick = (ev) => {
    ev.stopPropagation();
    toggle();
  };
  head.insertBefore(b, head.firstChild);
}
