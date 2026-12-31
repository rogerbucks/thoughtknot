// Exact place, size, turn and thickness of a drawing in its full view (#3382).

import { boxOf } from './drawn-lines.js';
import { mk } from './note-screen-menus.js';
import { angleOf } from './note-turn.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenInkNumbers', {
  left: 'Left',
  top: 'Top',
  width: 'Width',
  height: 'Height',
  turn: 'Turn °',
  thick: 'Thickness',
  exactNumbers: 'Exact numbers',
});

const FIELDS = Object.freeze(['left', 'top', 'width', 'height', 'turn', 'thick']);

/** The fields. `run` hears what was filled in. */
export function numbers(doc, run) {
  const el = mk(doc, 'div', 'tk-ink-numbers');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', say('exactNumbers'));
  for (const key of FIELDS) {
    const field = mk(doc, 'label', '', say(key));
    const input = mk(doc, 'input', '');
    Object.assign(input, { type: 'number', step: key === 'thick' ? '0.5' : 'any' });
    input.dataset.k = `full-n-${key}`;
    input.onchange = () => run(key, input.value === '' ? NaN : Number(input.value));
    field.append(input);
    el.append(field);
  }
  return el;
}

/** Fills in how the selected lines are now. A line without width or height has none to change. */
export function readNumbers(f, lines) {
  const { left, top, right, bottom } = boxOf(lines);
  const all = { left, top, width: right - left, height: bottom - top, turn: angleOf(f, lines), thick: lines[0].width };
  for (const input of f.numbers.querySelectorAll('input')) {
    const key = input.dataset.k.replace('full-n-', '');
    input.value = String(Math.round(all[key] * 10) / 10);
    input.disabled = ['width', 'height'].includes(key) && all[key] < 1;
  }
}
