// A colour as numbers, for a painter on the graphics chip (editor spec §53, scale_gpu_painters): colour-numbers.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FADED, haloFor, inkOn, rgbaOf, seeThrough } from '../src/colour-numbers.ts';

test('a colour in hex digits is four numbers from 0 to 1, opaque when it says nothing of how opaque', () => {
  assert.deepEqual(rgbaOf('#ff8000'), [1, 128 / 255, 0, 1]);
  assert.deepEqual(rgbaOf('#FF800080'), [1, 128 / 255, 0, 128 / 255]);
});

test('a colour as red, green and blue numbers is four numbers, with how opaque when given', () => {
  assert.deepEqual(rgbaOf('rgb(255, 0, 51)'), [1, 0, 0.2, 1]);
  assert.deepEqual(rgbaOf('rgba(0, 255, 0, 0.5)'), [0, 1, 0, 0.5]);
  assert.deepEqual(rgbaOf('rgb(0 0 255 / 0.25)'), [0, 0, 1, 0.25]);
});

test('anything else is clear, so a colour the canvas could not read is not painted', () => {
  for (const css of ['', 'red', 'var(--gn-text)', '#12345', 'rgb(1, 2)'])
    assert.deepEqual(rgbaOf(css), [0, 0, 0, 0], css);
});

test('a colour a theme mixes is read too: a canvas writes it back as color(srgb …)', () => {
  assert.deepEqual(rgbaOf('color(srgb 1 0.5 0)'), [1, 0.5, 0, 1]);
  assert.deepEqual(rgbaOf('color(srgb 0.2 0.4 0.6 / 0.5)'), [0.2, 0.4, 0.6, 0.5]);
});

// proves: focus_space
test('a colour faded for the 3D view keeps its red, green and blue, and is a part as opaque as it was', () => {
  assert.equal(seeThrough('rgb(255, 0, 51)', FADED), 'rgb(255 0 51 / 0.3)');
  assert.equal(seeThrough('rgba(0, 255, 0, 0.5)', 0.5), 'rgb(0 255 0 / 0.25)');
  assert.equal(seeThrough('color(srgb 1 0.5 0)', 1), 'rgb(255 128 0 / 1)');
  assert.deepEqual(
    rgbaOf(seeThrough('rgb(10, 20, 30)', FADED)),
    [10 / 255, 20 / 255, 30 / 255, 0.3],
    'read back as it is',
  );
});

// proves: space_colours_any_form
test('a colour in a wider form a theme may use or mix in is read as the browser paints it, never as black', () => {
  // each as Chrome paints it on one pixel (red, green, blue and how opaque, from 0 to 255)
  const painted = {
    'oklab(0.539974 0.0962086 -0.0928316)': [140, 83, 162, 255],
    'oklch(0.7 0.1 200)': [64, 177, 183, 255],
    'oklch(62.8% 0.2577 29.23 / 0.5)': [255, 0, 0, 128],
    'lab(50 20 30)': [161, 105, 69, 255],
    'lch(60 40 120)': [125, 154, 81, 255],
    'color(display-p3 1 0 0)': [255, 0, 0, 255],
    'color(display-p3 0.2 0.6 0.4)': [0, 156, 97, 255],
    'color(srgb-linear 0.2 0.5 0.8)': [124, 188, 231, 255],
  };
  for (const [css, want] of Object.entries(painted))
    assert.deepEqual(
      rgbaOf(css).map((n) => Math.round(n * 255)),
      want,
      css,
    );
  assert.deepEqual(
    rgbaOf('oklch(1 0 none)').map((n) => Math.round(n * 255)),
    [255, 255, 255, 255],
    'a hue of none is white with no colour',
  );
  assert.deepEqual(rgbaOf('color(rec2020 1 0 0)'), [0, 0, 0, 0], 'a space not known is still clear');
  assert.equal(seeThrough('oklab(0.539974 0.0962086 -0.0928316)', FADED), 'rgb(140 83 162 / 0.3)', 'faded too');
});

// proves: space_colours_any_form
test('words in 3D keep a halo they stand out on, even where no page colour is painted behind them', () => {
  assert.equal(haloFor('rgb(30, 30, 30)', 'rgb(220, 221, 222)'), 'rgb(30, 30, 30)', 'a dark page round light words');
  assert.equal(haloFor('rgb(255, 255, 255)', 'rgb(34, 34, 34)'), 'rgb(255, 255, 255)', 'a light page round dark words');
  assert.equal(haloFor('Canvas', 'rgb(220, 221, 222)'), 'rgb(0, 0, 0)', 'no page known: dark round light words');
  assert.equal(haloFor('Canvas', 'rgb(34, 34, 34)'), 'rgb(255, 255, 255)', 'no page known: light round dark words');
  assert.equal(haloFor('rgb(250, 250, 250)', 'rgb(220, 221, 222)'), 'rgb(0, 0, 0)', 'never light round light words');
  assert.equal(haloFor('rgb(30, 30, 30)', 'CanvasText'), 'rgb(30, 30, 30)', 'words of no known colour keep the page');
});

// proves: space_name_contrast
test('a name on a ball takes black or white, whichever reads on it, edged in the other', () => {
  // Roger, 4 Nov 2026: "The text is illegible on the 3-D balls ... legible against all backgrounds"
  const lum = (c) => {
    const [r, g, b] = rgbaOf(c).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const balls = ['rgb(8, 109, 221)', 'rgb(0, 191, 188)', 'rgb(236, 117, 0)', 'rgb(8, 185, 78)', 'rgb(120, 82, 238)'];
  for (const ball of [...balls, 'rgb(213, 57, 132)', 'rgb(255, 255, 0)', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']) {
    const { ink, edge } = inkOn(ball);
    assert.ok(contrast(ink, ball) >= 4.5, `${ink} on ${ball}`);
    assert.ok(contrast(ink, edge) >= 15, 'the edge is the opposite of the ink, so lines and shading never swallow it');
  }
  assert.equal(inkOn('rgb(255, 255, 0)').ink, 'rgb(0, 0, 0)', 'black on yellow');
  assert.equal(inkOn('rgb(8, 109, 221)').ink, 'rgb(255, 255, 255)', 'white on blue');
});
