// Forced colours and more contrast (editor spec §44, forced_colours). The system may force its own colours, such as a
// high contrast theme of Windows. Then every view is drawn in the system's colours with nothing lost. When it asks for
// more contrast, secondary text and lines take the full text colour. The checks:
// - the drawing gives each of its colours a system colour.
// - the tables give every colour token one, and more contrast touches colour tokens alone.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { FORCED_TOKEN_COLOURS, MORE_CONTRAST_TOKENS, THEME_TOKENS } from '../packages/core/src/theme-tokens.ts';
import { PALETTES } from '../packages/core/src/palette.ts';

const FORCED = '(forced-colors: active)';

/** The system colours of CSS Color 4 a forced colour may be. */
const SYSTEM = [
  'Canvas',
  'CanvasText',
  'LinkText',
  'Highlight',
  'HighlightText',
  'GrayText',
  'ButtonFace',
  'ButtonText',
];

describe('every view in forced colours and with more contrast', () => {
  test('a drawing shown as an image, which no browser forces, gives every one of its colours a system colour itself', () => {
    const style = PALETTES.system.style ?? '';
    const forced = style.slice(style.indexOf(`@media ${FORCED}`));
    assert.ok(forced.startsWith('@media'), 'the drawing’s sheet has a forced-colors block');
    const named = [...style.matchAll(/(--gn-[\w-]+):/g)].map((m) => m[1]);
    const given = new Map([...forced.matchAll(/(--gn-[\w-]+):([A-Za-z]+)/g)].map((m) => [m[1], m[2]]));
    for (const name of new Set(named)) assert.ok(SYSTEM.includes(given.get(name)), `${name}: ${given.get(name)}`);
  });

  test('the tables give every colour token a system colour, and more contrast only colour tokens', () => {
    const colours = Object.keys(THEME_TOKENS).filter((n) => THEME_TOKENS[n].kind === 'colour');
    assert.deepEqual(Object.keys(FORCED_TOKEN_COLOURS).sort(), colours.sort());
    for (const [name, value] of Object.entries(FORCED_TOKEN_COLOURS)) assert.ok(SYSTEM.includes(value), name);
    for (const [name, value] of Object.entries(MORE_CONTRAST_TOKENS)) {
      assert.ok(colours.includes(name), name);
      assert.match(value, /^var\(--gn-text-normal\)$/);
    }
  });
});
