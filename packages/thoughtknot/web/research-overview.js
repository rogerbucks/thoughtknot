// The window that shows every step of the research together (#3573), from thesis to hypothesis, with what is challenged or
// to be looked at again. One press opens the note. It changes nothing.
import { mk } from './note-screen-menus.js';
import { createStepWindow } from './step-window.js';
import { wordsFor } from './words.js';

const say = wordsFor('researchOverview', {
  title: 'Research steps',
  words: 'thesis finding hypothesis evidence challenged research overview',
  close: 'Close',
  thesis: 'Theses',
  finding: 'Findings',
  hypothesis: 'Hypotheses',
  others: 'Rests on something that failed',
  draft: 'Draft',
  held: 'Held',
  withdrawn: 'Withdrawn',
  not_checked: 'Not checked',
  checked: 'Checked',
  untested: 'Untested',
  testing: 'Testing',
  supported: 'Supported',
  refuted: 'Refuted',
  inconclusive: 'Inconclusive',
  challenged: 'Challenged',
  again: 'Look again',
  untitled: 'Untitled',
  none: 'Nothing has a step yet. Open a note, choose More, then Evidence.',
  off: 'Research steps are off. Turn them on in Settings, under Appearance.',
  privateNotes: 'What private notes say is not counted here.',
});

const AT = '/api/core/research/research/overview';

/** `ask(path)` goes through the user's own door. */
export function createResearchOverview({ doc, ask, openNote }) {
  const win = createStepWindow({ doc, title: say('title'), close: say('close'), onOpen: () => void load() });
  const { show, text, plain } = win;

  const line = (note) => {
    const marks = [
      note.state && say(note.state),
      note.isChallenged && say('challenged'),
      note.isToCheck && say('again'),
    ];
    const label = [note.title || say('untitled'), ...marks.filter(Boolean)].join(' · ');
    const button = plain(label, () => {
      win.leave();
      // These are research notes, also when Private is open.
      void openNote(note.id, 'research');
    });
    button.dir = 'auto';
    return button;
  };

  const group = (key, notes) => {
    if (notes.length === 0) return null;
    const box = mk(doc, 'section', 'tk-load-step');
    box.append(mk(doc, 'h3', '', say(key)), ...notes.map(line));
    return box;
  };

  async function load() {
    let found;
    try {
      found = await ask(AT);
    } catch (err) {
      return void show(text(err.message));
    }
    if (!found.isOn) return void show(text(say('off')));
    const { notes, others } = found;
    if (notes.length + others.length === 0) return void show(text(say('none')));
    const parts = ['thesis', 'finding', 'hypothesis'].map((step) =>
      group(
        step,
        notes.filter((note) => note.step === step),
      ),
    );
    show(...parts, group('others', others), text(say('privateNotes'), 'tk-load-hint'));
  }

  const action = {
    id: 'research.steps',
    scope: 'app',
    group: 'App',
    get label() {
      return say('title');
    },
    get words() {
      return say('words');
    },
    icon: 'details',
    run: () => win.open(),
  };
  return { action, open: () => win.open() };
}
