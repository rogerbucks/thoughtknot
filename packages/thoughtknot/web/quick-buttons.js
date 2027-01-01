// The pen, new note and search buttons at the bottom right of the browser app's screens (#3884). Notes draws its own in the
// same place, and the Antigravity app has the same three in mcp-shell.html.
import { openPalette } from './app-palette.js';
import { wordsFor } from './words.js';

const say = wordsFor('quickButtons', {
  newNoteIn: 'New note in {topic}',
  newNote: 'New note',
  penHere: 'The whiteboard is where you can draw. The pen is in your hand.',
});

/**
 * `view()` tells how things are: isOn (signed in, and not in Notes), canWrite (the notes are open), isOnWhiteboard,
 * isDrawing, and the topic a new note goes in. `toWhiteboard`, `setPen(isOn)` and `addNote` do the work.
 */
export function createQuickButtons({ doc, view, toWhiteboard, setPen, addNote, tell }) {
  const ids = ['floatingActionStack', 'btnFloatingInk', 'btnFloatingNote', 'btnFloatingSearch'];
  const [stack, pen, add, find] = ids.map((id) => doc.getElementById(id));
  if (!stack || !pen || !add || !find) return { show() {} };
  pen.onclick = () => {
    const { isDrawing, isOnWhiteboard } = view();
    if (isDrawing) return void setPen(false);
    if (!isOnWhiteboard) toWhiteboard();
    setPen(true);
    if (!isOnWhiteboard) tell(say('penHere'));
  };
  add.onclick = () => void Promise.resolve(addNote()).catch((err) => tell(err.message));
  find.onclick = () => void openPalette();
  return {
    show() {
      const { isOn, canWrite, isDrawing, topic } = view();
      stack.hidden = !isOn;
      pen.hidden = !canWrite;
      add.hidden = !canWrite;
      pen.setAttribute('aria-pressed', String(Boolean(isDrawing)));
      const label = topic ? say('newNoteIn', { topic }) : say('newNote');
      add.title = label;
      add.setAttribute('aria-label', label);
    },
  };
}
