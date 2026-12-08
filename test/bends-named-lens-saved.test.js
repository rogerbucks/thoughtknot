// The fisheye and its kin are called bends, and a lens means only a saved question (editor spec §77,
// bends_named_lens_saved). Roger, 1 Dec 2026, took the recommendation: one word for one idea. A bend moves what a view
// drew round a focus. A lens is a saved question over the notes. Old notes still read: a Render line that names a
// `lens` is read as its bend. This spans the words, the core's names and the style graph's reader.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as core from '../packages/core/src/index.ts';
import { SOURCE_WORDS } from '../packages/core/src/source-words.ts';
import { readNote } from '../packages/core/src/drawing.ts';
import { readStyle } from '../packages/core/src/style.ts';
import { renderFor } from '../packages/core/src/render-choice.ts';

const DATA = "// graph: work\n(a:Task {name: 'A'}),\n(b:Task {name: 'B'}),\n(a)-[:NEXT]->(b)";
const styled = (...lines) => {
  const texts = [DATA, `// graph: work_style · STYLE work\n${lines.join(',\n')}`];
  return readStyle(texts, 'work', readNote(texts));
};

describe('the fisheye and its kin are bends (bends_named_lens_saved)', () => {
  // proves: bends_named_lens_saved
  test('the View menu says Bend, and no word on screen calls them a lens', () => {
    assert.equal(SOURCE_WORDS['view.bend'], 'Bend');
    assert.equal(SOURCE_WORDS['view.bend.fisheye'], 'Fisheye');
    const left = Object.keys(SOURCE_WORDS).filter((k) => k.startsWith('view.lens') || k === 'view.hint.lens');
    assert.deepEqual(left, []);
    assert.doesNotMatch(SOURCE_WORDS['view.hint.bend'], /\blens/i);
    assert.doesNotMatch(SOURCE_WORDS['view.not-here.cells'], /\blens/i);
  });

  // proves: bends_named_lens_saved
  test('the code names them bends, and lens is left to the saved question', () => {
    assert.ok(existsSync(new URL('../packages/core/src/bends.ts', import.meta.url)), 'bends.ts holds the sums');
    assert.ok(!existsSync(new URL('../packages/core/src/lenses.ts', import.meta.url)), 'lenses.ts is gone');
    for (const name of ['BEND_KINDS', 'WHOLE_BENDS', 'bendRound']) assert.ok(name in core, `${name} is exported`);
    for (const name of ['LENSES', 'WHOLE_LENSES', 'lensOf']) assert.ok(!(name in core), `${name} is not`);
    assert.deepEqual([...core.BEND_KINDS], ['none', 'fisheye', 'hyperbolic', 'sphere', 'semantic']);
    assert.equal(typeof core.lensLibrary, 'function', 'a lens is still a saved question');
  });

  // proves: bends_named_lens_saved
  test('a Render line picks a bend, and an old note that names a lens still reads the same', () => {
    const now = styled("(r1:Render {bend: 'fisheye', view: 'plan'})");
    assert.deepEqual(now.problems, []);
    assert.equal(renderFor(now.style, 'plan').bend, 'fisheye');
    const old = styled("(r1:Render {lens: 'hyperbolic'})");
    assert.deepEqual(old.problems, [], 'an old note reads with no problem');
    assert.equal(renderFor(old.style).bend, 'hyperbolic');
    const odd = styled("(r1:Render {bend: 'fishbowl'})");
    assert.deepEqual(
      odd.problems.map((p) => p.message),
      ['bend must be none, fisheye, hyperbolic, sphere or semantic'],
    );
  });
});
