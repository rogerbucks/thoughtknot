// Arbux type (editor spec ES§44, arbux_type). Labels are measured and drawn in Arbux Sans in Helvetica's place. Their
// layouts are saved apart. The optical size is picked from the size on screen, not the CSS size.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { useArbux, arbuxOn, opticalSize, zoomedType, OPSZ_MIN, OPSZ_MAX } from '../src/arbux-type.ts';
import { textWidth } from '../src/layouts/text-width.ts';
import { layoutKey } from '../src/layout-cache.ts';

afterEach(() => useArbux(false));

describe('arbux_type', () => {
  test('labels set in Helvetica are measured in Arbux Sans while it is on, and in Helvetica again after', () => {
    const helvetica = textWidth('Reading', 12.5, 'Helvetica');
    useArbux(true);
    assert.equal(arbuxOn(), true);
    const arbux = textWidth('Reading', 12.5, 'Helvetica');
    assert.ok(arbux > helvetica, `${arbux} > ${helvetica}`);
    assert.equal(arbux, textWidth('Reading', 12.5, 'Arbux Sans'));
    assert.ok(textWidth('Reading', 12.5, 'Helvetica', true) > arbux, 'bold is wider');
    useArbux(false);
    assert.equal(textWidth('Reading', 12.5, 'Helvetica'), helvetica);
  });

  test('Times and Courier labels are not changed', () => {
    const times = textWidth('Reading', 12, 'Times-Roman');
    useArbux(true);
    assert.equal(textWidth('Reading', 12, 'Times-Roman'), times);
  });

  test('accented letters and Greek are measured as whole letters, not by their bytes', () => {
    useArbux(true);
    assert.ok(textWidth('é', 10, 'Arbux Sans') >= textWidth('e', 10, 'Arbux Sans'));
    assert.ok(textWidth('αβγ', 10, 'Arbux Sans') > 0);
  });

  test('a layout made in Arbux is saved apart from the same source in Helvetica', async () => {
    const plain = await layoutKey('digraph G {a -> b}');
    useArbux(true);
    const arbux = await layoutKey('digraph G {a -> b}');
    assert.notEqual(plain, arbux);
    useArbux(false);
    assert.equal(await layoutKey('digraph G {a -> b}'), plain);
  });

  test('the optical size follows the size on screen: font size times zoom, within the font range', () => {
    assert.equal(opticalSize(16, 1), 16);
    assert.equal(opticalSize(16, 0.5), 8);
    assert.equal(opticalSize(16, 0.1), OPSZ_MIN);
    assert.equal(opticalSize(16, 10), OPSZ_MAX);
    assert.equal(opticalSize(16.7, 1), 16.75, 'quarter steps');
    assert.equal(opticalSize(0, 1), OPSZ_MIN);
  });

  test('words under 3 px on screen are flagged tiny, and the variation names the optical size', () => {
    assert.deepEqual(zoomedType(12, 0.2), { variation: '"opsz" 5', tiny: true });
    assert.deepEqual(zoomedType(12, 1), { variation: '"opsz" 12', tiny: false });
  });
});
