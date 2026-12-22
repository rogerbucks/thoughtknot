// The words of a drawing in the page's own font (editor spec §25, drawing_follows_theme_font). The boxes are sized for
// it and the words drawn in it. An export stays in Helvetica.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readNote } from '../src/drawing.ts';
import { loadEngine } from '../src/engine.ts';
import { inThreadPort, serveLayouts } from '../src/layout-worker.ts';
import { FONT_LETTERS, fontNow, keptAs, useFont } from '../src/layouts/drawing-font.ts';
import { textWidth } from '../src/layouts/text-width.ts';

const NOTE = `// graph: trip
(home:Place {title: 'Home'}),
(park:Place {title: 'The park by the river'}),
(home)-[:NEAR]->(park)`;
const drawing = () => readNote([NOTE]).graphs.get('trip');

/** A font each of whose letters is `width` of an em wide. */
const fontOf = (width, family = '"Wide One", sans-serif') => ({
  family,
  plain: Array(FONT_LETTERS).fill(width * 1e6),
  bold: Array(FONT_LETTERS).fill(width * 1.1e6),
});

/** What the worker's side answers for `asked`, each in turn, one worker for them all. */
async function drawnFor(...asked) {
  const port = inThreadPort((scope) => serveLayouts(scope, loadEngine));
  const replies = new Map();
  let heard = () => {};
  port.onmessage = ({ data }) => (replies.set('id' in data ? data.id : 'ready', data), heard());
  const until = async (id) => {
    while (!replies.has(id)) await new Promise((r) => (heard = r));
    return replies.get(id);
  };
  await until('ready');
  const out = [];
  for (const [i, a] of asked.entries()) {
    port.postMessage({ id: i, sourceBytes: 1e6, ...a });
    out.push((await until(i)).drawn);
  }
  return out;
}

afterEach(() => useFont(undefined));

describe('a drawing in the page’s own font', () => {
  // proves: drawing_follows_theme_font
  test('a text is measured in it, plain and bold, and in Helvetica again without it', () => {
    const helvetica = textWidth('Home', 10, 'Helvetica');
    useFont(fontOf(0.9));
    assert.ok(Math.abs(textWidth('Home', 10, 'Helvetica') - 36) < 1e-9);
    assert.ok(Math.abs(textWidth('Home', 10, 'Helvetica', true) - 39.6) < 1e-9);
    assert.notEqual(textWidth('Home', 10, 'Courier'), 36, 'a font named in the source for itself is left alone');
    useFont(undefined);
    assert.equal(textWidth('Home', 10, 'Helvetica'), helvetica);
  });

  // proves: drawing_follows_theme_font
  test('widths that make no sense are not used', () => {
    const wrong = [{ plain: [] }, { plain: Array(FONT_LETTERS).fill(0) }, { bold: Array(FONT_LETTERS).fill(NaN) }];
    for (const w of [...wrong, { family: ' ' }, { plain: Array(FONT_LETTERS).fill(9e9) }]) {
      useFont({ ...fontOf(0.9), ...w });
      assert.equal(fontNow(), undefined);
    }
  });

  // proves: drawing_follows_theme_font
  test('the boxes are wider for a wider font and its name is written as text; an export and the next are in Helvetica', async () => {
    const font = fontOf(0.9);
    const [plain, wide, exported, again] = await drawnFor(
      { drawing: drawing() },
      { drawing: { ...drawing(), font } },
      { drawing: { ...drawing(), font }, theme: 'light' },
      { drawing: drawing() },
    );
    assert.ok(wide.width > plain.width || wide.height > plain.height, 'room for the wider letters');
    assert.match(wide.svg, /font-family="&quot;Wide One&quot;, sans&#45;serif"/);
    assert.doesNotMatch(wide.svg, /Helvetica/);
    assert.match(exported.svg, /font-family="Helvetica,sans-Serif"/);
    assert.doesNotMatch(exported.svg, /Wide One/);
    assert.equal(again.svg, plain.svg, 'no font is left behind');
  });

  // proves: drawing_follows_theme_font
  test('a drawing kept in one font is never shown for another', () => {
    assert.equal(keptAs('digraph', undefined), 'digraph');
    assert.equal(new Set([keptAs('digraph', fontOf(0.5)), keptAs('digraph', fontOf(0.6)), 'digraph']).size, 3);
  });
});
