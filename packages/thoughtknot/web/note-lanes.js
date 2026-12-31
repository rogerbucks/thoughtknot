// The lanes of a board (#3488). A board is the groups of a note (`note-groups.js`) with each one in a box of its own.

/** The layouts that put each group of the note in a box. */
export const LANED = Object.freeze(['board', 'boxes', 'matrix', 'fishbone', 'overlap']);

/** A folded lane shows no items either, and must stay to be opened again. */
const isBare = ({ children: [head, ...items] }) =>
  items.length === 0 && head.querySelector('.tk-g-fold')?.getAttribute('aria-expanded') !== 'false';

/** Puts each heading with the items after it in a lane. `body` has the headings between its items already. */
export function makeLanes(doc, body) {
  let lane = null;
  for (const el of [...body.children]) {
    if (el.dataset.group !== undefined) {
      lane = doc.createElement('section');
      lane.className = `tk-lane${el.dataset.group === '' ? ' is-rest' : ''}`;
      lane.dataset.lane = el.dataset.group;
      lane.setAttribute('aria-label', el.querySelector('.tk-g-name')?.textContent ?? '');
      body.insertBefore(lane, el);
    }
    lane?.append(el);
  }
  for (const one of body.children) if (one.dataset.lane !== undefined) one.classList.toggle('is-empty', isBare(one));
}

/** The boxes of the items of a note, also where those stand in lanes. */
export const slotsOf = (body) =>
  [...body.children].flatMap((el) => (el.dataset?.lane === undefined ? [el] : [...el.children]));

/** The body of a note itself, and not one that is shown in its words, which comes first on the page. */
export const ownBody = (el) => [...el.children].find((one) => one.classList.contains('tk-container-body')) ?? null;

/** The body of the note that an item's box is in. */
export const bodyOf = (slot) =>
  slot?.parentElement?.dataset?.lane === undefined ? slot?.parentElement : slot.parentElement.parentElement;
