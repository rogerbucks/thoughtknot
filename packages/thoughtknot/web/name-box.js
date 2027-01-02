// A box to type another name in, where the name stands: for a tab (#3851) and for a row of the side bar. Enter, Escape and
// leaving it all save, as everywhere that words are typed (#3989).

import { mk } from './note-screen-menus.js';

const MOST = 80;

/**
 * `end` gets the text, and draws again. `isPressed` says whether the mouse is down on
 * something beside it.
 */
export function nameBox(doc, { key, label, value, cls = '', most = MOST, isPressed, end, after = null }) {
  const box = mk(doc, 'input', `tk-view-name ${cls}`.trim());
  Object.assign(box, { type: 'text', maxLength: most, autocomplete: 'off', value });
  box.dataset.k = key;
  box.setAttribute('aria-label', label);
  let isOver = false;
  const finish = () => {
    if (isOver) return;
    isOver = true;
    end(box.value);
  };
  box.onkeydown = (ev) => {
    // The arrow keys and the rest are for the text.
    ev.stopPropagation?.();
    if (ev.isComposing || !['Enter', 'Escape'].includes(ev.key)) return;
    ev.preventDefault?.();
    finish();
    after?.();
  };
  // A press on another button takes the focus first. Drawing again waits until that press is done, or the button would be
  // gone before it is let go.
  box.onblur = () => {
    if (!isPressed()) return finish();
    doc.defaultView.addEventListener('mouseup', () => setTimeout(finish), { once: true });
  };
  return box;
}

/** Says whether the mouse is down on something in `host`. */
export function watchPress(doc, host) {
  let isDown = false;
  host.addEventListener?.('mousedown', () => void (isDown = true), true);
  doc.defaultView?.addEventListener?.('mouseup', () => void (isDown = false));
  return () => isDown;
}
