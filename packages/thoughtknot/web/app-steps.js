// First steps that the welcome, the help and Less on screen can all take (#3496, #3499). Each presses what the user
// would press, so nothing here changes a note by itself.
import { wordsFor } from './words.js';

const say = wordsFor('appSteps', {
  yourNotesDid: 'Your notes did not open. Try again.',
  openNoteHolds: 'Open a note that holds other notes first.',
});

const TRIES = 40;
const EACH = 100;

const soon = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for a screen that is still being drawn. Answers whether it came. */
export async function until(isReady, tries = TRIES) {
  for (let i = 0; i < tries; i += 1) {
    if (isReady()) return true;
    await soon(EACH);
  }
  return false;
}

/** Opens what this app has for a new note: its own window, or the Add panel of the notes. */
export async function startNote(list) {
  if (list.can('app.new-note')) return list.run('app.new-note');
  if (!list.can('note.add')) await list.run('go.notes');
  return (await until(() => list.can('note.add'))) ? list.run('note.add') : say('yourNotesDid');
}

/** The Layout button, or its row in Tools on a phone. */
const layoutButton = (doc) => {
  const all = [...doc.querySelectorAll('[data-k="layout"]')];
  return all.find((el) => el.offsetParent) || doc.querySelector('[data-k="p-layout"]') || all[0] || null;
};

/** What the open note is called and how it is shown, or null when it has no layout. */
export function shownLayout(doc) {
  const el = doc.querySelector('[data-k="layout"]');
  const title = doc.querySelector('[data-k="title"]')?.textContent;
  return el ? { title, layout: el.getAttribute('aria-label') } : null;
}

/** Opens the choice of layouts. A plain note has none, so then it goes to `holder`, the note it is in. */
export async function startLayout({ doc, list, openNote, holder }) {
  if (!list.can('note.layout')) {
    if (list.can('go.notes')) await list.run('go.notes');
    if (!(await until(() => list.can('note.layout'), 15)) && holder) await openNote(holder);
  }
  if (!(await until(() => list.can('note.layout')))) return say('openNoteHolds');
  layoutButton(doc).click();
  return '';
}

/** Keeps something in sight over any window, because a window hides all that is not in it. Answers how to stop. */
export function keepOnTop(doc, el) {
  const opened = [...doc.querySelectorAll('dialog[open]')];
  const place = () => {
    const home = opened.at(-1) || doc.body;
    if (el.parentNode === home) return;
    const had = el.contains(doc.activeElement) ? doc.activeElement : null;
    home.append(el);
    had?.focus();
  };
  const seen = new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (target.tagName !== 'DIALOG') continue;
      const at = opened.indexOf(target);
      if (at >= 0) opened.splice(at, 1);
      if (target.open) opened.push(target);
    }
    place();
  });
  seen.observe(doc.body, { subtree: true, attributeFilter: ['open'] });
  place();
  return () => {
    seen.disconnect();
    el.remove();
  };
}
