// The choices for lining things up, the same for drawings and for items on a map (#3337, section 7).

import { ALIGNS, EVENS } from './item-align.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('align', {
  button: 'Line up, turn and flip',
  each: 'Line up with each other',
  page: 'Line up with the page',
  even: 'Same room between them',
  evenHint: 'needs three or more',
  left: 'Left',
  centre: 'Centre',
  right: 'Right',
  top: 'Top',
  middle: 'Middle',
  bottom: 'Bottom',
  across: 'Across',
  down: 'Down',
  done: 'Lined up.',
  doneEven: 'The room between them is the same now.',
  already: 'They are lined up like that already.',
});
export const alignWords = say;
export const messageFor = (how) => say(EVENS.includes(how) ? 'doneEven' : 'done');

/** The choices, for `count` things. `run` gets the one that was pressed. */
export function alignRows(doc, body, { key, count, run }) {
  const group = (label, all, more = {}) => {
    const seg = mk(doc, 'div', 'tk-nm-seg is-widths');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', label);
    for (const how of all) {
      seg.append(menuRow(doc, { key: `${key}-${how}`, label: say(how), run: () => run(how), ...more }));
    }
    return seg;
  };
  const title = say(count > 1 ? 'each' : 'page');
  body.append(menuHeading(doc, title), group(title, ALIGNS));
  if (count < 2) return;
  const isFew = count < 3;
  body.append(menuHeading(doc, isFew ? `${say('even')}: ${say('evenHint')}` : say('even')));
  body.append(group(say('even'), EVENS, { disabled: isFew }));
}
