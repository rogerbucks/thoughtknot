// The dropdowns beside Undo and Redo on the whiteboard (#3938).
import { createPanels, icon } from './note-screen-menus.js';
import { drawSteps } from './undo-list.js';
import { wordsFor } from './words.js';

const say = wordsFor('whiteboardUndo', { undo: 'Changes to undo', redo: 'Changes to redo' });
const KINDS = ['undo', 'redo'];

/** `arrows` and `stacks()` have one for each kind, with the next change last. `take` gets the kind and how many. */
export function createUndoMenus({ doc, hostEl, arrows, stacks, take }) {
  const bodies = {};
  const draw = (kind) => {
    const body = bodies[kind];
    const lines = [...stacks()[kind]].reverse();
    const run = (count) => {
      panels.close();
      return take(kind, count);
    };
    body.textContent = '';
    body.append(drawSteps(doc, { kind, lines, run }));
  };
  const panels = createPanels({ doc, hostEl, onChange: (kind) => kind && draw(kind) });
  for (const kind of KINDS) {
    bodies[kind] = panels.add(kind, say(kind));
    arrows[kind].append(icon(doc, 'opened'));
    arrows[kind].onclick = () => {
      panels.toggle(kind, arrows[kind]);
      bodies[kind].querySelector('.tk-step')?.focus();
    };
  }
  return {
    /** After each change, and when the user chose another language. */
    sync() {
      for (const kind of KINDS) {
        arrows[kind].disabled = stacks()[kind].length === 0;
        arrows[kind].title = say(kind);
        arrows[kind].setAttribute('aria-label', say(kind));
      }
      panels.rename(say);
      const shown = panels.current();
      if (shown && arrows[shown].disabled) panels.close();
      else if (shown) draw(shown);
    },
  };
}
