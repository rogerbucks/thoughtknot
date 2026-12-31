// The settings of an effect on ink, under the strip of the timeline (#3402). What starts each of them, and what they do, is
// in docs/design/ink-effects.md.

import { INK_EFFECT, readInkEffect } from './ink-effect.js';
import { barButton, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-effect', {
  edge: 'Edge',
  sharp: 'Sharp',
  faded: 'Faded',
  even: 'Even',
  from: 'Start from',
  start: 'The start',
  middle: 'The middle',
  end: 'The end',
  order: 'Order of the lines',
  drawn: 'As drawn',
  last: 'Last first',
  once: 'All at once',
  mine: 'As you picked them',
  pace: 'Pace',
  steady: 'Steady',
  smooth: 'Smooth',
  color: 'Colour',
  own: 'Its own',
  ink: 'Ink',
  pink: 'Pink',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  violet: 'Violet',
  width: 'Thickness',
  strength: 'Strength',
  amount: 'How much',
  repeat: 'Runs',
  pause: 'Pause between lines',
  back: 'There and back',
  newer: 'This effect was made in a newer version. Update ThoughtKnot to change it.',
});

const percent = (n) => `${Math.round(n * 100)}%`;
/** The numbers, as what they can be and how that is said. */
const NUMBERS = Object.freeze({
  width: [[0.5, 1, 1.5, 2, 3, 4, 5], (n) => `${n}×`],
  strength: [[0.1, 0.25, 0.5, 0.75, 1], percent],
  amount: [[0.1, 0.25, 0.5, 0.75, 1], percent],
  repeat: [[1, 2, 3, 5, 10, 20], (n) => `${n}×`],
  pause: [[0, 200, 500, 1000], (n) => `${n / 1000} s`],
});

/** Which settings an effect has. Those that would change nothing are left out. */
function settingsOf({ kind, edge, order }) {
  const isEven = edge === 'even';
  return [
    ...(kind === 'style' ? ['color', 'width', 'strength'] : []),
    'edge',
    !isEven && 'from',
    'order',
    // With an even edge, all of a line goes at once, and there is nothing to pause between.
    !isEven && order !== 'once' && 'pause',
    'amount',
    'pace',
    'repeat',
  ].filter(Boolean);
}

export function renderInkEffect(ctx, tl, cue) {
  const { doc } = ctx;
  const box = mk(doc, 'div', 'tk-tl-part');
  const now = readInkEffect(cue.props.ink);
  if (!now) {
    box.append(mk(doc, 'span', 'tk-tl-hint', say('newer')));
    return box;
  }
  const save = (key, value) =>
    void tl.change((data) => {
      const own = data.cues.find((one) => one.id === cue.id);
      if (!own) return null;
      const props = typeof own.props_json === 'string' ? JSON.parse(own.props_json) : own.props_json;
      const props_json = { ...props, ink: { ...props.ink, [key]: value } };
      return { cues: { update: [{ id: own.id, expected_rev: own.rev, patch: { props_json } }] } };
    });
  for (const key of settingsOf(now)) {
    const [numbers, words] = NUMBERS[key] ?? [];
    const value = now[key] ?? (key === 'color' ? 'own' : 1);
    // One that was chosen in another way stays in the list.
    const all = numbers
      ? [...new Set([...numbers, value])].sort((a, b) => a - b)
      : INK_EFFECT[key].filter((one) => one !== 'mine' || now.part);
    const label = mk(doc, 'label', 'tk-tl-label', `${say(key)} `);
    const list = mk(doc, 'select', 'tk-tl-select');
    list.dataset.k = `tl-ink-${key}`;
    for (const one of all) {
      const option = mk(doc, 'option', '', words ? words(one) : say(one));
      option.value = String(one);
      list.append(option);
    }
    list.value = String(value);
    list.onchange = () => save(key, words ? Number(list.value) : list.value);
    label.append(list);
    box.append(label);
  }
  const run = () => save('back', !now.isBack);
  box.append(barButton(doc, { key: 'tl-ink-back', label: say('back'), text: say('back'), pressed: now.isBack, run }));
  return box;
}
