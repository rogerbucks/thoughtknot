// The arrow on an item that is kept as only its title (#3398).

import { lookOf } from './item-size.js';

/** An item that is not a note has an arrow only where it is kept small, to open it for now and close it again. */
export function foldLeaf(doc, slot, { place, title, isShut, toggle }) {
  const head = slot.querySelector('.tk-element-head, .tk-ext-ref-head');
  if (!head || (!isShut && !lookOf(place).mini)) return;
  slot.classList.toggle('is-mini', isShut);
  const b = doc.createElement('button');
  b.className = 'tk-expander';
  b.textContent = isShut ? '▸' : '▾';
  const name = `"${title || 'Untitled'}"`;
  const label = isShut ? `Show ${name} in full` : `Make ${name} small again`;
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
