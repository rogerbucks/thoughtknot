// The interface's design tokens (editor spec §44, ui_theme_tokens). There is one set of named tokens, `--gn-*`, for
// colour, type, spacing, corners, depth and motion. A host's theme is mapped to them in the core's one table
// (theme-tokens.ts, `obsidianTokenValue`).
// So a theme changes the interface with no code, and the interface looks native in each host.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  THEME_TOKENS,
  OBSIDIAN_TOKEN_MAP,
  TOKEN_DEFAULTS,
  obsidianTokenValue,
} from '../packages/core/src/theme-tokens.ts';
import { PALETTES } from '../packages/core/src/palette.ts';

const NAMES = Object.keys(THEME_TOKENS);

describe('the interface is styled through the design tokens alone', () => {
  test('each token says what it is for and what kind of thing it is, and none takes a name the drawing uses', () => {
    const kinds = new Set(['colour', 'type', 'spacing', 'corners', 'depth', 'pointer', 'motion']);
    for (const [name, t] of Object.entries(THEME_TOKENS)) {
      assert.match(name, /^--gn-[a-z][a-z0-9-]*$/);
      assert.ok(kinds.has(t.kind), `${name}: ${t.kind}`);
      assert.ok(t.says.length > 10, name);
      assert.ok(
        Object.hasOwn(OBSIDIAN_TOKEN_MAP, name) || Object.hasOwn(TOKEN_DEFAULTS, name),
        `${name} is mapped from Obsidian’s theme, or has a value of its own`,
      );
    }
    for (const kind of ['colour', 'type', 'spacing', 'corners', 'motion'])
      assert.ok(
        Object.values(THEME_TOKENS).some((t) => t.kind === kind),
        `a token of ${kind}`,
      );
    // the drawing carries its own sheet of --gn-* colours (palette.ts, systemPalette): a token must never shadow one
    const drawing = [...PALETTES.system.style.matchAll(/(--gn-[a-z0-9-]+):/g)].map((m) => m[1]);
    assert.ok(drawing.length > 4);
    assert.deepEqual(
      NAMES.filter((n) => drawing.includes(n)),
      [],
    );
  });
});

describe('the interface moves by the motion tokens', () => {
  // proves: ui_theme_tokens
  test('the times and easings are tokens of motion, and the soft easing follows Obsidian’s', () => {
    const motion = NAMES.filter((n) => THEME_TOKENS[n].kind === 'motion');
    assert.ok(motion.some((n) => n.startsWith('--gn-motion-')));
    assert.ok(motion.some((n) => n.startsWith('--gn-ease-')));
    assert.equal(obsidianTokenValue('--gn-ease-soft'), 'var(--anim-motion-smooth, ease-in-out)');
    for (const n of motion.filter((m) => m.startsWith('--gn-motion-')))
      assert.match(TOKEN_DEFAULTS[n], /^\d+(?:\.\d+)?s$/, `${n} has a time of its own`);
  });
});
