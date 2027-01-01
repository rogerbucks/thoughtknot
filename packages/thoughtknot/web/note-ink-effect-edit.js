// The settings of an effect on ink, under the strip of the timeline (#3402). What starts each of them, and what they do, is
// in docs/design/ink-effects.md.

import { INK_EFFECT, readInkEffect } from './ink-effect.js';
import { renderStart } from './note-ink-follow.js';
import { renderFlip } from './note-ink-flip.js';
import { renderWay } from './note-ink-way.js';
import { othersOf, renderInto } from './note-ink-parts.js';
import { barButton, mk } from './note-screen-menus.js';
import { EFFECTS } from './note-timeline-fx.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-effect', {
  does: 'Movement',
  stop: 'Stops',
  slow: 'Goes slowly',
  medium: 'Goes at a medium speed',
  fast: 'Goes fast',
  starts: 'Starts',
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
  springy: 'Springy',
  shape: 'Into',
  circle: 'Circle',
  square: 'Square',
  star: 'Star',
  heart: 'Heart',
  tick: 'Tick',
  lines: 'Other lines',
  here: 'Stay here',
  hereLong: 'Stay where the ink is, and only take the shape of the other lines',
  dx: 'Across',
  dy: 'Up or down',
  size: 'Size',
  turn: 'Turn',
  toRight: '{number} to the right',
  toLeft: '{number} to the left',
  toUp: '{number} up',
  toDown: '{number} down',
  none: 'None',
  near: 'How close',
  towards: 'Towards',
  left: 'The left',
  right: 'The right',
  top: 'The top',
  bottom: 'The bottom',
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
const goes = (less, more) => (n) => (n === 0 ? say('none') : say(n < 0 ? less : more, { number: Math.abs(n) }));
const FAR = [-400, -200, -100, -50, -20, 0, 20, 50, 100, 200, 400];
/** The numbers, as what they can be and how that is said. */
const NUMBERS = Object.freeze({
  near: [[1.2, 1.5, 1.8, 2, 3, 4, 5], percent],
  width: [[0.5, 1, 1.5, 2, 3, 4, 5], (n) => `${n}×`],
  strength: [[0.1, 0.25, 0.5, 0.75, 1], percent],
  amount: [[0.1, 0.25, 0.5, 0.75, 1], percent],
  dx: [FAR, goes('toLeft', 'toRight')],
  dy: [FAR, goes('toUp', 'toDown')],
  size: [[0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4], percent],
  turn: [[-360, -180, -90, -45, -20, -10, 0, 10, 20, 45, 90, 180, 360], (n) => `${n}°`],
  repeat: [[1, 2, 3, 5, 10, 20], (n) => `${n}×`],
  pause: [[0, 200, 500, 1000], (n) => `${n / 1000} s`],
});

const effectOf = (cue) => EFFECTS[cue.props.fx?.name];

/** Which settings an effect has. Those that would change nothing are left out. */
function settingsOf({ kind, edge, order, wave, item }) {
  if (kind === 'motion') return ['does'];
  if (kind === 'zoom') return ['near', 'towards', 'pace', 'repeat'];
  if (item)
    return [...(kind === 'style' ? ['color'] : []), 'edge', ...(edge === 'even' ? [] : ['from']), 'pace', 'repeat'];
  if (kind === 'morph') return ['shape', 'order', ...(order === 'once' ? [] : ['pause']), 'pace', 'repeat'];
  if (kind === 'move') {
    // One that rocks to both sides and back only turns.
    if (wave) return ['turn', 'pace', 'repeat'];
    return ['dx', 'dy', 'size', 'turn', 'order', ...(order === 'once' ? [] : ['pause']), 'pace', 'repeat'];
  }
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
  box.append(...renderStart(ctx, tl, cue));
  if (now.kind === 'flip') {
    box.append(renderFlip(ctx, cue, now));
    return box;
  }
  const others = now.kind === 'morph' ? othersOf(ctx, cue) : [];
  const can = (one) => {
    if (one === 'mine') return Boolean(now.part);
    if (one === 'springy') return ['move', 'morph'].includes(now.kind);
    return one !== 'lines' || others.length > 0;
  };
  if (now.kind === 'move' && !now.wave) box.append(...renderWay(ctx, cue, now, save));
  // A photo is wiped from a side, and words are read from their first one.
  const isPhoto = now.item && effectOf(cue)?.isFor?.includes('photo');
  const wordFor = (one) =>
    (now.kind === 'motion' && one === 'start' && 'starts') || (isPhoto && { start: 'left', end: 'right' }[one]) || one;
  for (const key of settingsOf(now)) {
    const [numbers, words] = NUMBERS[key] ?? [];
    const value = now[key] ?? (key === 'color' ? 'own' : 1);
    // One that was chosen in another way stays in the list.
    const all = numbers
      ? [...new Set([...numbers, value])].sort((a, b) => a - b)
      : INK_EFFECT[key].filter((one) => can(one) || one === value);
    const label = mk(doc, 'label', 'tk-tl-label', `${say(key)} `);
    const list = mk(doc, 'select', 'tk-tl-select');
    list.dataset.k = `tl-ink-${key}`;
    for (const one of all) {
      const option = mk(doc, 'option', '', words ? words(one) : say(wordFor(one)));
      option.value = String(one);
      list.append(option);
    }
    list.value = String(value);
    list.onchange = () => save(key, words ? Number(list.value) : list.value);
    label.append(list);
    box.append(label);
    if (key === 'shape' && value === 'lines' && others.length > 0) {
      const stay = () => save('here', !now.here);
      const words = { label: say('hereLong'), text: say('here') };
      box.append(
        renderInto(ctx, cue),
        barButton(doc, { key: 'tl-ink-here', ...words, pressed: Boolean(now.here), run: stay }),
      );
    }
  }
  if (now.wave || now.kind === 'motion') return box;
  const run = () => save('back', !now.isBack);
  box.append(barButton(doc, { key: 'tl-ink-back', label: say('back'), text: say('back'), pressed: now.isBack, run }));
  return box;
}
