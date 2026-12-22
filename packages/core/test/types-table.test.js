// Which drawings scroll across on a phone (editor spec §15 and §25, wide_types_phone and drawing_words_readable). They are
// those whose words could not be read if the drawing were shrunk to its card.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { WORDS_SCALE } from '../src/layout.ts';
import { scrollsOneWay } from '../src/types-table.ts';

const PHONE = 375;

describe('a drawing wider than its card', () => {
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
});
