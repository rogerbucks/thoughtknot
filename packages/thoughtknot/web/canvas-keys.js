// The keys of the old canvas: undo, redo, back to Select, and delete what is selected.

import { isTyping } from './app-shortcuts.js';

/** `isShown` says whether the canvas is on the screen. What is selected on it stays selected when it is not. */
export function bindCanvasKeys(win, { isShown, tool, hasSelection, undo, redo, select, deleteSelected }) {
  win.addEventListener('keydown', (ev) => {
    if (isTyping(ev.target)) return;
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) redo();
      else undo();
    } else if (ev.key === 'Escape') {
      if (tool() !== 'select' && !win.document.querySelector('dialog[open]')) select();
    } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && isShown() && hasSelection()) {
      ev.preventDefault();
      deleteSelected();
    }
  });
}
