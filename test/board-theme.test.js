// The board's look and direction (editor spec §45, board_look_and_direction). The board follows the design tokens, the
// light and dark themes, forced colours and right-to-left direction, as every other view does. The checks:
// - the board's rules in the sheet name their colours by token alone.
// - in the host's own colours every colour of the picture is the host's token; a fixed theme draws in its own colours.
// - in forced colours each item, connector and arrow is drawn in the system's colours, the chosen one in its highlight.
// - the board reads in the host's direction; in right to left its words start at the item's right edge. The items keep
//   their places, which are the person's own.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readBoard } from '../packages/core/src/board.ts';
import { boardSvg, itemBox } from '../packages/core/src/board-svg.ts';
import { PALETTES } from '../packages/core/src/palette.ts';
import { THEME_COLOURS } from '../packages/core/src/palette.ts';
import { rulesOf } from './repository/sheet-rules.js';

const BOARD = readBoard(`// graph: ideas · BOARD
(a:Sticky {x: 10, y: 20, text: 'Go by train', votes: 'ann=👍', clash: 'b'}),
(b:Card {x: 300, y: 20, w: 160, h: 90, text: 'Paris'}),
(c:Frame {x: 0, y: 0, w: 600, h: 300, layer: -1, text: 'Travel'}),
(a)-[:CONNECTS {label: 'leads to'}]->(b)`).board;

/** Every colour a picture paints with: each fill and stroke, and each colour in its own sheet. */
const coloursOf = (svg) => [...svg.matchAll(/\b(?:fill|stroke|background)[=:]"?([^";>]+)/g)].map((m) => m[1].trim());

const BOARD_RULE = /thoughtknot-board|\[data-item\]|\[data-connector\]/;
const COLOUR_PROPS =
  /^(color|background|background-color|border|border-color|outline|outline-color|fill|stroke|box-shadow)$/;

describe('the board’s look follows the design tokens', () => {
  test('each board rule of the sheet names its colours by token or by the system’s colour alone', () => {
    const bad = [];
    for (const rule of rulesOf('styles.css'))
      if (rule.selectors.some((s) => BOARD_RULE.test(s)))
        for (const [prop, value] of rule.declarations)
          if (COLOUR_PROPS.test(prop) && /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i.test(value))
            bad.push(`${rule.selectors.join(', ')} { ${prop}: ${value} }`);
    assert.deepEqual(bad, []);
  });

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

describe('in forced colours', () => {
  const forced = rulesOf('styles.css').filter((r) => r.media === '(forced-colors: active)');
  /** The system colour a forced rule gives `prop` of anything matching `selector`, or undefined. */
  const given = (selector, prop) =>
    forced
      .filter((r) => r.selectors.some((s) => s.includes(selector)))
      .flatMap((r) => r.declarations)
      .find(([p]) => p === prop)?.[1];

  test('each item’s shape is drawn on the system’s page, edged in its text colour', () => {
    assert.match(given('[data-item] > rect', 'fill') ?? '', /^Canvas !important$/);
    assert.match(given('[data-item] > rect', 'stroke') ?? '', /^CanvasText !important$/);
  });

  test('each connector and its arrow is drawn in the system’s text colour', () => {
    assert.match(given('[data-connector] > :is(line, path)', 'stroke') ?? '', /^CanvasText !important$/);
    assert.match(given('marker path', 'fill') ?? '', /^CanvasText !important$/);
  });

  test('a stroke of ink keeps its line in the system’s text colour, never a fill', () => {
    assert.match(given('[data-item] > path', 'stroke') ?? '', /^CanvasText !important$/);
  });

  test('the chosen and the focused item are edged in the system’s highlight', () => {
    assert.match(given('g.is-chosen > rect', 'stroke') ?? '', /^Highlight !important$/);
    assert.match(given('g.is-focused > rect', 'stroke') ?? '', /^Highlight !important$/);
  });
});

describe('the board reads in the host’s direction', () => {
  test('the board’s root is set to the host’s direction as it is made', () => {
    const src = readFileSync(new URL('../packages/core/src/display/board/board-view.ts', import.meta.url), 'utf8');
    assert.match(src, /readInHostDirection\(\s*el\.createDiv\(\{ cls: \['thoughtknot', 'thoughtknot-board'\] \}\)/);
  });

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
