// The name of a new note on the whiteboard: the cursor is in it from the first press, so the user can type at once.

import { wordsFor } from './words.js';

const say = wordsFor('card-name', { label: 'Name of the new note', hint: 'Name this note' });

/**
 * `save(rec, name)` keeps the name, and hears null when nothing was typed. The whiteboard is drawn again whenever something is stored, so the box is one
 * element that moves to the new card with the words and the cursor in it.
 */
export function createCardName({ doc, save }) {
  let open = null;

  function end() {
    if (!open || open.isMoving) return;
    const { rec, box } = open;
    open = null;
    box.remove();
    save(rec, box.value.trim() || null);
  }

  /** `words` is what stood in it before, for a name that could not be saved. That one waits, and takes no cursor. */
  function start(rec, words = '') {
    end();
    const box = doc.createElement('input');
    Object.assign(box, { type: 'text', className: 'card-name', placeholder: say('hint'), dir: 'auto', value: words });
    box.setAttribute('aria-label', say('label'));
    // The card under it is dragged by a press.
    for (const type of ['pointerdown', 'dblclick', 'click']) box.addEventListener(type, (ev) => ev.stopPropagation());
    box.addEventListener('blur', end);
    box.addEventListener('keydown', (ev) => {
      // The keyboard of some languages uses these keys to choose letters.
      if ((ev.key !== 'Enter' && ev.key !== 'Escape') || ev.isComposing) return;
      ev.preventDefault();
      ev.stopPropagation();
      end();
    });
    box.addEventListener('focus', () => open?.box === box && (open.isWaiting = false));
    open = { rec, box, isMoving: false, isWaiting: words !== '' };
  }

  /** Puts the box in place of the title of its own card, and keeps the cursor in it. */
  function place(id, title) {
    if (open?.rec.id !== id) return;
    const { box } = open;
    const at = [box.selectionStart, box.selectionEnd];
    title.textContent = '';
    title.append(box);
    if (open.isWaiting) return;
    box.focus({ preventScroll: false });
    if (at[0] !== null) box.setSelectionRange?.(...at);
  }

  /** `draw` takes the old cards away. The box loses the focus by that, and that is not the end of it. */
  function during(draw) {
    if (open) open.isMoving = true;
    draw();
    if (open) open.isMoving = false;
  }

  return {
    start,
    place,
    during,
    end,
    of: () => open?.rec ?? null,
    words: () => open?.box.value.trim() ?? '',
    /** Takes away a box that waits for the user, without saving what is in it. */
    takeBack({ isUsed = false } = {}) {
      if (!open || !(open.isWaiting || isUsed)) return;
      const { box } = open;
      // First, because the box says that it is left when it goes.
      open = null;
      box.remove();
    },
    /** Whether the user is in the box of this note. One that waits for them is not in use. */
    isUsed: (id) => open?.rec.id === id && !open.isWaiting,
  };
}
