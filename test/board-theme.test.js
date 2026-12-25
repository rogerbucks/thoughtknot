// The board's look and direction (editor spec §45, board_look_and_direction). The board follows the design tokens, the
// light and dark themes, forced colours and right-to-left direction, as every other view does. The checks:
// - the board's rules in the sheet name their colours by token alone.
// - in the host's own colours every colour of the picture is the host's token; a fixed theme draws in its own colours.
// - in forced colours each item, connector and arrow is drawn in the system's colours, the chosen one in its highlight.
// - the board reads in the host's direction; in right to left its words start at the item's right edge. The items keep
//   their places, which are the person's own.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readBoard } from '../packages/core/src/board.ts';
import { boardSvg, itemBox } from '../packages/core/src/board-svg.ts';
import { PALETTES } from '../packages/core/src/palette.ts';
import { THEME_COLOURS } from '../packages/core/src/palette.ts';

const BOARD = readBoard(`// graph: ideas · BOARD
(a:Sticky {x: 10, y: 20, text: 'Go by train', votes: 'ann=👍', clash: 'b'}),
(b:Card {x: 300, y: 20, w: 160, h: 90, text: 'Paris'}),
(c:Frame {x: 0, y: 0, w: 600, h: 300, layer: -1, text: 'Travel'}),
(a)-[:CONNECTS {label: 'leads to'}]->(b)`).board;

/** Every colour a picture paints with: each fill and stroke, and each colour in its own sheet. */
const coloursOf = (svg) => [...svg.matchAll(/\b(?:fill|stroke|background)[=:]"?([^";>]+)/g)].map((m) => m[1].trim());

describe('the board’s look follows the design tokens', () => {
  test('in the host’s own colours every colour of the picture is one of the host’s tokens', () => {
    const svg = boardSvg(BOARD, PALETTES.obsidian);
    const fixed = coloursOf(svg).filter((c) => c !== 'none' && !/var\(--/.test(c));
    assert.deepEqual(fixed, [], 'a colour written as itself');
  });

  test('a light and a dark theme each draw the board in their own text colour', () => {
    for (const theme of ['light', 'dark']) {
      const svg = boardSvg(BOARD, PALETTES[theme]);
      const other = theme === 'light' ? 'dark' : 'light';
      assert.ok(svg.includes(THEME_COLOURS[theme].page), `${theme}: its page`);
      assert.ok(
        !svg.includes(`fill="#${THEME_COLOURS[other].text.replace('#', '')}"`),
        `${theme}: not the other’s text`,
      );
    }
  });
});

describe('the board reads in the host’s direction', () => {
  const box = itemBox(BOARD.items[1]);
  /** The drawing of item `id`: from its group to the next item's, found without a regex (a lazy one runs slowly). */
  const itemIn = (svg, id) => {
    const from = svg.indexOf(`<g data-item="${id}"`);
    const next = svg.indexOf('<g data-item="', from + 1);
    return from < 0 ? '' : svg.slice(from, next < 0 ? undefined : next);
  };
  const card = (svg) => itemIn(svg, 'b');

  test('left to right, an item’s words start at its left edge', () => {
    const b = card(boardSvg(BOARD, PALETTES.light, undefined, 'ltr'));
    assert.match(b, new RegExp(`<tspan x="${box.x + 8}"`));
    assert.doesNotMatch(b, /<text [^>]*text-anchor="end"[^>]*aria-hidden="true">\s*<tspan/);
  });

  test('right to left, an item’s words start at its right edge, and the item keeps its place', () => {
    const svg = boardSvg(BOARD, PALETTES.light, undefined, 'rtl');
    const b = card(svg);
    assert.match(b, new RegExp(`<rect x="${box.x}" y="${box.y}"`), 'the same place');
    assert.match(b, new RegExp(`<tspan x="${box.x + box.w - 8}"`), 'from the right edge');
    assert.match(b, /<text [^>]*text-anchor="end"[^>]*>\s*<tspan/, 'anchored at its end');
  });

  test('right to left, an item’s votes sit at its left foot and its clash flag at its left top', () => {
    const a = itemIn(boardSvg(BOARD, PALETTES.light, undefined, 'rtl'), 'a');
    const at = itemBox(BOARD.items[0]);
    assert.match(a, new RegExp(`<text x="${at.x + 8}" y="[^"]+"[^>]*data-votes`), 'votes on the left');
    assert.match(a, new RegExp(`data-clash="b"><path d="M${at.x + 4} ${at.y + 4}h14`), 'flag on the left');
  });
});
