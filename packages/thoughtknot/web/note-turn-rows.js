// The choices for turning and flipping, the same for drawings and for items on a canvas (#3455).

import { STEP } from './ink-turn.js';
import { tidyAngle } from './item-turn.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('turn', {
  turn: 'Turn',
  'by-15': '15° left',
  by15: '15° right',
  'by-90': '90° left',
  by90: '90° right',
  angle: 'Angle in degrees',
  by: 'Turn by, in degrees',
  upright: 'Upright',
  flip: 'Flip',
  across: 'Left to right',
  down: 'Top to bottom',
  turned: 'Turned.',
  flipped: 'Flipped.',
  writing: 'Writing stays upright.',
  drag: 'Drag to turn it. Shift goes in steps of 15°',
});
export const turnWords = say;

const KEYS = Object.freeze({ ',': -STEP, '.': STEP, '<': -1, '>': 1 });
/** How far a key turns, or nothing. */
export const turnKey = (key) => (Object.hasOwn(KEYS, key) ? KEYS[key] : undefined);

function group(doc, label, key, all, run) {
  const seg = mk(doc, 'div', 'tk-nm-seg is-widths is-two');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', label);
  for (const [name, one] of all) {
    seg.append(menuRow(doc, { key: `${key}-${name}`, label: say(name), run: () => run(one) }));
  }
  return seg;
}

/** By 15 and 90 degrees, a number, and back upright. What is `isLoose` has no angle of its own, so there it is by how much. */
export function turnChoices(doc, body, { key, angle, isTurned, isLoose = false, turn, turnTo }) {
  const turns = [-STEP, STEP, -90, 90].map((by) => [`by${by}`, by]);
  body.append(menuHeading(doc, say('turn')), group(doc, say('turn'), key, turns, turn));
  const row = mk(doc, 'div', 'tk-turn-row');
  const field = mk(doc, 'label', '', say(isLoose ? 'by' : 'angle'));
  const input = mk(doc, 'input', '');
  Object.assign(input, { type: 'number', step: 'any', value: angle === undefined ? '' : String(angle) });
  input.dataset.k = `${key}-angle`;
  input.onchange = () => {
    const to = Number(input.value);
    if (input.value === '' || !Number.isFinite(to)) return;
    if (isLoose) turn(tidyAngle(to));
    else turnTo(to);
  };
  field.append(input);
  const back = barButton(doc, {
    ...{ key: `${key}-upright`, label: say('upright'), text: say('upright') },
    run: () => turnTo(0),
  });
  back.disabled = !isTurned;
  row.append(field, back);
  body.append(row);
}

export function flipChoices(doc, body, { key, flip }) {
  const ways = ['across', 'down'].map((way) => [way, way]);
  body.append(menuHeading(doc, say('flip')), group(doc, say('flip'), key, ways, flip));
}
