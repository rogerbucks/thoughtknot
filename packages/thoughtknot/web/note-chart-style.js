// How a chart is shown (#3840): as bars, as a line over time, as a flow, as a stacked bar, or as a waterfall.

import { flowFor, flowRows } from './note-flow.js';
import { lineFor, lineRows } from './note-line.js';
import { menuHeading, menuRow } from './note-screen-menus.js';
import { stackedFor, stackedRows } from './note-stacked.js';
import { waterfallFor, waterfallRows } from './note-waterfall.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-chart-style', {
  style: 'Show it as',
  bars: 'Bars',
  line: 'Line over time',
  flow: 'Flow',
  stacked: 'Stacked',
  waterfall: 'Waterfall',
});

const STYLES = Object.freeze({ line: lineFor, flow: flowFor, stacked: stackedFor, waterfall: waterfallFor });
const styleOf = ({ style }) => (Object.hasOwn(STYLES, style ?? '') ? style : 'bars');

/** Draws the chart in the style that was chosen, or gives null where that is bars. */
export function styledChart(doc, given) {
  const style = styleOf(given.measures);
  return style === 'bars' || (style === 'flow' && !given.field) ? null : STYLES[style](doc, given);
}

/** The choice of a style and what belongs to it. Gives one more row for the amounts, where the style has one. */
export function chartRows(doc, body, given) {
  const now = styleOf(given.measures);
  body.append(menuHeading(doc, say('style')));
  for (const style of ['bars', 'line', 'flow', 'stacked', 'waterfall']) {
    const run = () => void given.set({ style: style === 'bars' ? null : style });
    body.append(menuRow(doc, { key: `chart-${style}`, label: say(style), checked: style === now, run }));
  }
  if (now === 'flow') flowRows(doc, body, given);
  if (now === 'stacked') stackedRows(doc, body, given);
  if (now === 'waterfall') waterfallRows(doc, body, given);
  return now === 'line' ? (lineRows(doc, body, given) ?? null) : null;
}
