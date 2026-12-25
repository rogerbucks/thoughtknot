// Every export of the core is used somewhere: named in another file, or more than once in its own. One named
// nowhere else is dead code, kept "in case". The weekly review found 80 on 26 Oct 2026 and 5 on 2 Nov. This fails
// the next one, so a thing is exported when something reads it. The check is by name, over every tracked file: code,
// tests, scripts and docs. So a name read anywhere counts, and a false alarm needs only a use. It is a ratchet on
// dead code (spec §12, quality_ratchet).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ROOT, path } from './repository/repo.js';

const CORE = 'packages/core/src/';
const EXPORT = /^export\s+(?:async\s+)?(?:function|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm;
const WORD = /[A-Za-z_$][\w$]*/g;

/**
 * The exports only the old editors read. Those hosts, and the drawing screens they
 * shared, were removed on 25 Dec 2026 (Roger). The rest of the core was kept whole.
 * Take one off when something reads it or it is taken out. Never add one: a new export must have a reader.
 */
const LEFT_BY_OLD_EDITORS = [
  'packages/core/src/bends.ts: FISHEYE_SHARE',
  'packages/core/src/bends.ts: pointsBox',
  'packages/core/src/board-access.ts: boardEditAs',
  'packages/core/src/board-access.ts: roleFor',
  'packages/core/src/board-keys.ts: onlyPan',
  'packages/core/src/card-choice.ts: CardChoice',
  'packages/core/src/card-choice.ts: fitOfStep',
  'packages/core/src/card-choice.ts: sharedStep',
  'packages/core/src/colour-numbers.ts: solidCss',
  'packages/core/src/colour-numbers.ts: solidOver',
  'packages/core/src/detail-levels.ts: levelPath',
  'packages/core/src/detail-levels.ts: stepToward',
  'packages/core/src/hosts/refusal-words.ts: pastPartsWords',
  'packages/core/src/palette.ts: BALL_LIGHT',
  'packages/core/src/render/render-cards.ts: CARD_ON_CHOICE',
  'packages/core/src/render/render-cards.ts: cardsInPlace',
  'packages/core/src/render/render-globe.ts: aroundAgain',
  'packages/core/src/render/render-globe.ts: ballFitted',
  'packages/core/src/space-globe.ts: globeOf',
  'packages/core/src/view-menu-rows.ts: GROUP_BY_ROW',
  'packages/core/src/view-menu-rows.ts: LAYOUT_LISTS',
  'packages/core/src/view-menu-rows.ts: LAYOUT_SLIDERS',
  'packages/core/src/view-menu-rows.ts: OWN_HINT_CLASS',
  'packages/core/src/view-menu-rows.ts: ladderAttributes',
  'packages/core/src/view-menu-rows.ts: layoutListRow',
  'packages/core/src/view-menu-rows.ts: layoutSliderRow',
  'packages/core/src/view-types/view-types.ts: FIRST_VIEW_TYPES',
];

/** The names exported by the core's source files that no other tracked file names, and the file names only once. */
export function exportsUsedNowhere(files, read) {
  const counts = new Map();
  const texts = new Map(files.map((f) => [f, read(f)]));
  const words = new Map([...texts].map(([f, t]) => [f, t.match(WORD) ?? []]));
  for (const ws of words.values()) for (const w of new Set(ws)) counts.set(w, (counts.get(w) ?? 0) + 1);
  const nowhere = [];
  for (const [f, t] of texts)
    if (f.startsWith(CORE) && /\.tsx?$/.test(f))
      for (const m of t.matchAll(EXPORT)) {
        const name = m[1];
        const own = words.get(f).filter((w) => w === name).length;
        if ((counts.get(name) ?? 0) < 2 && own < 2) nowhere.push(`${f}: ${name}`);
      }
  return nowhere;
}

describe('the exports of the core', () => {
  test('the check finds an export named nowhere else, and not one another file or its own file reads', () => {
    const files = ['packages/core/src/a.ts', 'packages/core/src/b.ts', 'test/c.test.js'];
    const texts = {
      'packages/core/src/a.ts':
        'export const one = 1;\nexport const two = 2;\nexport type Three = 3;\nexport function four() { return four; }\n',
      'packages/core/src/b.ts': 'import { one } from "./a.ts";\n',
      'test/c.test.js': 'two',
    };
    assert.deepEqual(
      exportsUsedNowhere(files, (f) => texts[f]),
      ['packages/core/src/a.ts: Three'],
    );
  });

  test('every export of the core is read somewhere in the repository', () => {
    const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((f) => /\.(ts|tsx|js|mjs|cjs|md|gql)$/.test(f) && !f.endsWith('.d.ts'));
    assert.deepEqual(
      exportsUsedNowhere(
        files.filter((f) => f !== 'test/core-exports-used.test.js'),
        (f) => readFileSync(path(f), 'utf8'),
      ).sort(),
      [...LEFT_BY_OLD_EDITORS].sort(),
      'an export no file names: use it, or take it out',
    );
  });
});
