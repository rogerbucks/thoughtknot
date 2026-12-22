// The drawings in the theme's own font (editor spec §25, drawing_follows_theme_font). The plugin reads the interface's
// font, measures it, draws in it, and draws again when the theme changes it. An export stays in Helvetica.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { build, until } from './host/load-plugin.js';
import { fence } from './host/notes.js';
import { load, GRAPH, show } from './host/view-notes.js';

before(() => build());

/** Gives the page the font `family`, each letter `width` of an em wide, and a canvas that measures it. */
function theme(env, family, width) {
  const { doc } = env;
  activeWindow.getComputedStyle = () => ({ fontFamily: family });
  const make = (doc.realCreate ??= doc.createElement.bind(doc));
  const pen = { font: '', measureText: () => ({ width: width * Number(/(\d+)px/.exec(pen.font)[1]) }) };
  doc.createElement = (tag) => (tag === 'canvas' ? { getContext: () => pen } : make(tag));
}
/** How wide the first box of the drawing in `el` is, from its outline. */
const widthOf = (el) => {
  const xs = [
    ...el
      .querySelector('g.node path')
      .getAttribute('d')
      .matchAll(/(-?[\d.]+),/g),
  ].map((m) => Number(m[1]));
  return Math.max(...xs) - Math.min(...xs);
};
/** The font the first word of the drawing in `el` is written in. */
const fontOf = (el) => el.querySelector('g.node text')?.getAttribute('font-family');

describe('a drawing in the theme’s own font', () => {
  // proves: drawing_follows_theme_font
  test('is drawn in the interface’s font with room for it, and again when the theme changes', async () => {
    const env = await load();
    try {
      theme(env, 'Wide One', 0.9);
      const { el } = await show(env, fence(GRAPH));
      assert.equal(fontOf(el), 'Wide One');
      const wide = widthOf(el);
      theme(env, 'Narrow One', 0.4);
      env.plugin.app.workspace.tell('css-change');
      await until(() => fontOf(el) === 'Narrow One');
      assert.ok(widthOf(el) < wide, 'its boxes are sized again');
    } finally {
      env.uninstall();
    }
  });

  // proves: drawing_follows_theme_font
  test('an export stays in Helvetica, as does a drawing where the font cannot be measured', async () => {
    const env = await load();
    try {
      const { el } = await show(env, fence(GRAPH));
      assert.equal(fontOf(el), 'Helvetica,sans-Serif', 'no canvas to measure with');
      theme(env, 'Wide One', 0.9);
      const drawing = { graph: 'g', boxes: [{ key: 'a', kind: 'Place', text: 'A' }], links: [], estimates: [] };
      const drawn = await env.plugin.layoutForExport(drawing, 'light');
      assert.match(drawn.svg, /font-family="Helvetica,sans-Serif"/);
      assert.doesNotMatch(drawn.svg, /Wide One/);
    } finally {
      env.uninstall();
    }
  });
});
