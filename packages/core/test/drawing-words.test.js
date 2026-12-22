// The words in a drawing are big enough to read (editor spec §25, drawing_words_readable). The locked style's smallest
// words, a thing's kind and a link's label, stay at 12 pixels until the drawing is shown at 78% of its natural size. On
// a phone, a drawing whose words would be smaller than that is not shrunk to the card's width, but scrolled across.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { READABLE_PX, STYLE, WORDS_SCALE } from '../src/layout.ts';
import { scrollsOneWay } from '../src/types-table.ts';
import { AcrossZoom } from '../src/zoom-across.ts';

const PHONE = 375;
const least = (Math.min(STYLE.kind_font_size, STYLE.edge_font_size) * 4) / 3;

describe('the words in a drawing', () => {
  // proves: drawing_words_readable
  test('the smallest are about 15 pixels at natural size, and a word under 12 is too small to read', () => {
    assert.equal(READABLE_PX, 12);
    assert.ok(least > 15 && least < STYLE.font_size * (4 / 3), 'and still smaller than a name');
    assert.ok(Math.abs(least * WORDS_SCALE - READABLE_PX) < 1e-9);
  });

  // proves: drawing_words_readable
  test('on a phone, a network or lanes shrink to the card only while their smallest words can still be read', () => {
    const widest = PHONE / WORDS_SCALE;
    for (const type of ['network', 'lanes']) {
      assert.equal(scrollsOneWay(type, true, widest - 1, PHONE), false, `${type}: readable when fitted`);
      assert.equal(scrollsOneWay(type, true, widest + 1, PHONE), true, `${type}: too small when fitted`);
      assert.equal(scrollsOneWay(type, false, widest + 1, PHONE), false, `${type}: on a desktop, fitted as ever`);
    }
    assert.equal(scrollsOneWay('radial', true, widest + 1, PHONE), false, 'a radial drawing is read from its middle');
  });

  // proves: drawing_words_readable
  test('opened so, the words are readable, and zooming out still shows the whole drawing', () => {
    const zoom = new AcrossZoom({ width: 700, height: 400 }, { width: PHONE, height: 400 }, 'note');
    assert.ok(zoom.view().scale * least >= READABLE_PX);
    for (let i = 0; i < 20; i++) zoom.zoomOut();
    assert.ok(zoom.view().width <= PHONE + 1e-6, 'zoom_out_to_fit');
  });
});
