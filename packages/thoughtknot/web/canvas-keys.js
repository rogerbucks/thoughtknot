// The keys of the old canvas: undo, redo, back to Select, and delete what is selected.

import { isTyping } from './app-shortcuts.js';
import { readUndoKey } from './note-screen-undo.js';

/** `isShown` says whether the canvas is on the screen. What is selected on it stays selected when it is not. */
export function bindCanvasKeys(win, { isShown, tool, hasSelection, undo, redo, select, deleteSelected }) {
  win.addEventListener('keydown', (ev) => {
    if (isTyping(ev.target)) return;
    const step = readUndoKey(ev);
    if (step) {
      // Never a change that can't be seen happen (#3989).
      if (!isShown()) return;
      ev.preventDefault();
      if (step === 'redo') redo();
      else undo();
    } else if (ev.key === 'Escape') {
      if (tool() !== 'select' && !win.document.querySelector('dialog[open]')) select();
    } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && isShown() && hasSelection()) {
      ev.preventDefault();
      deleteSelected();
    }
  });
}
