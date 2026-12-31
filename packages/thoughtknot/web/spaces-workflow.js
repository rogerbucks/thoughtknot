// The workflow of one workspace, in the window with all of them (#3553, docs/design/workspaces.md, "Workflow for each
// workspace"): whether what an assistant changes shows in other places at once, or after the user has looked.
import { mk } from './note-screen-menus.js';
import { createSender } from './spaces-again.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspace-workflow', {
  title: 'When an assistant changes a note',
  legend: 'Show the change in other places',
  straight: 'Straight away',
  straightHint: 'A note that you ticked still waits for you.',
  check: 'After I check',
  checkHint: 'Other places keep the old words. A new note shows in them once you have looked.',
  always: 'The note itself always has the change, and you can undo it. What waits is in Review.',
  save: 'Save',
  saved: 'Saved. It counts from the next change on. What waits already keeps waiting.',
});

export function createWorkflowScreen({ doc, api, win }) {
  const send = createSender({ doc, api, win });
  const at = (code) => `/api/host/spaces/${code}/workflow`;
  /** Opens for the workspace with this code. `back` goes to where it was opened. */
  async function open(code, back) {
    const { workflow } = await api(at(code));
    const options = ['straight', 'check'].map((value) => ({ value, label: say(value), hint: say(`${value}Hint`) }));
    const choice = win.pick(say('legend'), 'workflow', options, workflow);
    const save = async () => {
      // "Straight away" lets more by unseen, so the app asks who it is.
      const answer = await send(at(code), { workflow: choice.value() }, draw);
      if (!answer) return;
      back();
      win.tell(say('saved'));
    };
    const always = mk(doc, 'p', 'tk-space-hint', say('always'));
    const form = win.form([choice.box, always], save, say('save'));
    const draw = () => {
      win.show(say('title'), back, form);
      win.focusBack();
    };
    draw();
  }
  return { open, title: () => say('title') };
}
