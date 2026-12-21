// The PDF font pack (spec/33) is rebuilt from pinned sources, and pdf-pack-sums.json records the SHA-256 of each file.
// A publisher rebuilds it and checks every file against these sums before uploading it. These tests need no network.
// It extends exact_pins to the files the app ships beside its page.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packSums, sumProblems } from '../pdf-pack.mjs';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODULES = join(HERE, '..', '..', 'node_modules');
const json = (f) => JSON.parse(readFileSync(join(HERE, f), 'utf8'));
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

describe('the PDF font pack', () => {
  test('the sums name every file the pins make, and nothing else', () => {
    const pins = json('pdf-fonts.json');
    const fonts = pins.fonts.flatMap((f) => (f.bold ? [400, 700] : [400]).map((w) => `fonts/${f.id}-${w}.ttf`));
    const primary = pins.primary ? Object.keys(pins.primary.files).map((w) => `fonts/primary-${w}.ttf`) : [];
    const want = [...fonts, ...primary, 'fonts.json', 'harfbuzz.wasm', 'harfbuzz-subset.wasm', 'bidi.min.js'].sort();
    assert.deepEqual(Object.keys(json('pdf-pack-sums.json').files), want);
  });

  test('HarfBuzz and bidi-js are the files the lockfile installs, byte for byte', () => {
    const { files } = json('pdf-pack-sums.json');
    for (const f of ['harfbuzz.wasm', 'harfbuzz-subset.wasm'])
      assert.equal(files[f], sha(join(MODULES, 'harfbuzzjs', 'dist', f)), f);
    assert.equal(files['bidi.min.js'], sha(join(MODULES, 'bidi-js', 'dist', 'bidi.min.js')));
  });

  test('a changed, missing or unrecorded file stops the pack', () => {
    const want = packSums({ a: 'one', b: 'two' });
    assert.deepEqual(sumProblems(packSums({ a: 'one', b: 'two' }), want), []);
    assert.deepEqual(sumProblems(packSums({ a: 'one', b: 'TWO', c: 'three' }), want), [
      'b: sha256 differs',
      'c: not recorded',
    ]);
    assert.deepEqual(sumProblems(packSums({ a: 'one' }), want), ['b: not built']);
  });
});
