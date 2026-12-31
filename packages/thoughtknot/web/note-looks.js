// How the values of a column are drawn: as words, a bar, stars, dots, a pill or a tick (#3346). The words always stay in
// the cell, also where only the drawing shows, so a screen reader reads them and the value can be changed as before.

import { isNumberKind, readValue } from './field-values.js';
import { rawOf } from './note-fields-data.js';
import { lookIn, optionsOf, setLook } from './note-options.js';
import { CHECKED } from './note-rules.js';
import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteLooks', {
  bar: 'Bar',
  both: 'Bar and number',
  stars: 'Stars',
  dots: 'Dots',
  progress: 'Progress',
  pill: 'Pill',
  tick: 'Tick',
  no: 'No',
  howDrawn: 'How {name} is drawn',
  words: 'As words',
});

/** Stars and dots are out of 5, and progress is out of 100. */
const MOST = 5;
/** How long a bar is, and what else a cell needs room for: its edges and the mark of a colour rule. */
const BAR = Object.freeze({ least: 12, usual: 72, alone: 104, beside: 48 });
const MOST_CHOICES = 10;
const BARS = ['bar', 'both'];
const SIGNS = Object.freeze({ stars: ['★', '☆'], dots: ['●', '○'] });
/** The looks that each kind of field can have, as they are stored. Each has its name in the list above. */
const LOOKS = Object.freeze({
  number: [...BARS, 'stars', 'dots'],
  money: BARS,
  percent: ['progress', ...BARS],
  duration: BARS,
  choice: ['pill', 'dots'],
  text: ['pill'],
  yesno: ['tick'],
});

function looksFor(field) {
  // More dots than that can't be told apart.
  if (field.kind === 'choice' && field.choices.length > MOST_CHOICES) return ['pill'];
  return LOOKS[field.kind] ?? [];
}

/** The look a column has, or null for plain words. One that no longer goes with the kind of the field doesn't count. */
export function lookOf(ctx, id, field) {
  const look = lookIn(ctx, id, field.id);
  return looksFor(field).includes(look) ? look : null;
}

/** The value to draw, or null when there is none or it doesn't fit. */
function valueIn(field, node) {
  if (field === CHECKED) return node.trust_status === 'official';
  const { empty, fits, value } = readValue(field, rawOf(node, field));
  return empty || !fits ? null : value;
}

/** Draws the values of one column, or null when it shows plain words. All bars of a column have the same scale. */
export function drawerFor(ctx, id, field, nodes) {
  const look = lookOf(ctx, id, field);
  if (!look) return null;
  let [least, most] = [0, 100];
  if (BARS.includes(look)) {
    const all = nodes.map((node) => Number(valueIn(field, node) ?? 0));
    least = all.reduce((a, b) => Math.min(a, b), 0);
    most = all.reduce((a, b) => Math.max(a, b), 0);
  }
  // Every bar of a column is as long as the others, or a longer one would not mean more. A wider column has longer ones.
  const width = optionsOf(ctx, id).widths[field.id];
  const usual = look === 'bar' ? BAR.alone : BAR.usual;
  const isRoomy = look === 'bar' && width;
  const long = width ? Math.max(BAR.least, isRoomy ? width - BAR.beside : Math.min(usual, width - BAR.beside)) : usual;
  return (node, words) => {
    const value = valueIn(field, node);
    if (value !== null) draw(ctx.doc, { field, look, value, least, most, long, isSized: Boolean(width) }, words);
  };
}

function barOf(doc, n, least, most) {
  const at = (x) => ((Math.min(most, Math.max(least, x)) - least) / (most - least || 1)) * 100;
  const bar = mk(doc, 'span', 'tk-l-bar');
  const fill = mk(doc, 'span', n < 0 ? 'is-below' : '');
  Object.assign(fill.style, {
    insetInlineStart: `${at(Math.min(0, n))}%`,
    width: `${at(Math.max(0, n)) - at(Math.min(0, n))}%`,
  });
  bar.append(fill);
  return bar;
}

function draw(doc, { field, look, value, least, most, long, isSized }, words) {
  const put = (el, isAlone) => {
    el.setAttribute('aria-hidden', 'true');
    if (isAlone) {
      el.title = words.textContent;
      words.classList.add('is-unseen');
    }
    words.before(el);
  };
  if (look === 'pill') return void words.classList.add('tk-l-pill');
  if (look === 'tick') {
    // An item that is not checked has no words of its own, and the sign alone can't be read out.
    words.textContent ||= say('no');
    return void put(mk(doc, 'span', 'tk-l-signs', value ? '✓' : '✕'), true);
  }
  if (!SIGNS[look]) {
    const bar = barOf(doc, Number(value), least, most);
    bar.style.width = `${long}px`;
    // With no width of its own, the column is as wide as what is in it.
    words.parentElement.classList.toggle('is-one-line', !isSized);
    return void put(bar, look === 'bar');
  }
  const isNumber = isNumberKind(field.kind);
  const n = isNumber ? Number(value) : field.choices.findIndex((one) => one.id === value) + 1;
  const all = isNumber ? MOST : field.choices.length;
  // What doesn't fit on the scale stays a number, and half a star shows its number too.
  if (n < 0 || n > all) return;
  const [on, off] = SIGNS[look];
  const full = Math.round(n);
  put(mk(doc, 'span', 'tk-l-signs', on.repeat(full) + off.repeat(all - full)), full === n);
}

/** Picks the look of a column. Empty for a field that has only one. */
export function lookPicker(ctx, id, field, key) {
  const { doc } = ctx;
  const looks = looksFor(field);
  if (looks.length === 0) return [];
  const now = lookOf(ctx, id, field) ?? '';
  const pick = mk(doc, 'select', 'tk-o-part tk-l-pick');
  pick.dataset.k = key;
  pick.setAttribute('aria-label', say('howDrawn', { name: field.name }));
  for (const value of ['', ...looks]) {
    const option = mk(doc, 'option', '', say(value || 'words'));
    option.value = value;
    option.selected = value === now;
    pick.append(option);
  }
  pick.value = now;
  pick.onchange = () => void setLook(ctx, id, field.id, pick.value || null);
  return [pick];
}
