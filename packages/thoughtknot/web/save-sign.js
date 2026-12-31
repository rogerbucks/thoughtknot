// The sign that says whether everything is saved (#3497). It has a shape and a word for each state, never only a colour,
// and stands beside the title on every screen that can be typed in.

import { wordsFor } from './words.js';

const say = wordsFor('saving', {
  saved: 'Saved',
  saving: 'Saving',
  offline: 'Offline',
  failed: 'Not saved',
  waiting: 'Not saved yet',
  allSaved: 'Everything is saved.',
  isSaving: 'What you typed is being saved.',
  offlineKept:
    'ThoughtKnot is not answering. What you type is kept on this device, and is saved when it answers again.',
  offlineHere: 'ThoughtKnot is not answering. Keep this window open: what you type is saved when it answers again.',
  isWaiting: 'What you typed is kept. Press Save when it is ready.',
  isWaitingHere: 'Press Save when it is ready. Keep this window open until then.',
  isFailed: 'Something is not saved. {why}',
  backOnline: 'Saved again',
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const SHAPES = {
  saved: ['M4 12.5l5 5L20 6.5'],
  saving: ['M20 12a8 8 0 1 1-3-6.2', 'M20 3v4h-4'],
  offline: ['M4 4l16 16', 'M7 18h10a4 4 0 0 0 1.6-7.7', 'M15.5 6.8A6 6 0 0 0 7 10a4 4 0 0 0 0 8'],
  waiting: ['M4 20l1-4L16 5l3 3L8 19z', 'M14 7l3 3'],
  failed: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17v.5'],
};

function icon(doc, state) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of SHAPES[state]) {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

/** What pressing the sign says. */
export function explain(saving) {
  const state = saving.state();
  if (state === 'failed') return say('isFailed', { why: saving.why() }).trim();
  if (state === 'offline') return say(saving.isKept() ? 'offlineKept' : 'offlineHere');
  if (state === 'waiting') return say(saving.isKept() ? 'isWaiting' : 'isWaitingHere');
  return say(state === 'saved' ? 'allSaved' : 'isSaving');
}

/** `tell` shows a sentence to the user. `onPress` can take the user to what waits instead, and says whether it did. The sign is one element that stays the same, so it can be put in a new bar. */
export function createSaveSign({ doc, saving, tell, onPress = null }) {
  const el = doc.createElement('span');
  el.className = 'tk-save';
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'tk-save-sign';
  button.dataset.k = 'save-sign';
  // A screen reader hears of trouble, and of the end of it. It would be told of every pause in the typing otherwise.
  const spoken = doc.createElement('span');
  spoken.className = 'tk-save-spoken';
  spoken.setAttribute('role', 'status');
  let was = null;
  const draw = () => {
    const state = saving.state();
    button.dataset.state = state;
    button.textContent = '';
    const word = doc.createElement('span');
    word.className = 'tk-save-word';
    word.textContent = say(state);
    button.append(icon(doc, state), word);
    button.setAttribute('aria-label', say(state));
    button.title = explain(saving);
    const isBad = (one) => one === 'offline' || one === 'failed';
    if (isBad(state)) spoken.textContent = explain(saving);
    else if (state === 'saved' && spoken.textContent && was !== null) spoken.textContent = say('backOnline');
    was = state;
  };
  button.onclick = () => {
    if (saving.state() !== 'offline' && onPress?.()) return;
    tell(explain(saving));
    void saving.lookAgain();
  };
  el.append(button, spoken);
  draw();
  saving.watch(draw);
  return el;
}
