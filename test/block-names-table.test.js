// block_names_table (editor spec §77): a graph line names its block by one of the nine taught names. A name reads in
// any case, after a middle dot or a bar. Each old role word reads as the block the table gives it, in its own case (D-17). Any other
// word is one problem, GN552, naming the nearest block name, and is never read as data. Both readers give the same
// readings: python/graph_spec/tests/notation/agreement.json holds the header cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { readNotation, BLOCKS, OLD_WORDS } = createRequire(import.meta.url)(
  '../packages/graph-spec/src/reader/notation.js',
);
const GRAMMAR = JSON.parse(readFileSync(join(ROOT, 'requirements/graph-spec-grammar.json'), 'utf8')).notation;
const AGREEMENT = JSON.parse(readFileSync(join(ROOT, 'python/graph_spec/tests/notation/agreement.json'), 'utf8'));
const head = (words) => readNotation(`// graph: g ${words}\na -> b`);

test('block_names_table > the nine taught names are the grammar file’s blocks, Things first', () => {
  assert.deepEqual(BLOCKS, ['Things', 'Kinds', 'Lists', 'Numbers', 'Questions', 'Story', 'Screen', 'Layout', 'Looks']);
  assert.deepEqual(
    GRAMMAR.blocks.map((b) => b.name),
    BLOCKS,
  );
});

test('block_names_table > each name reads in any case, after a middle dot or a bar', () => {
  for (const name of BLOCKS)
    for (const word of [name, name.toLowerCase(), name.toUpperCase()])
      for (const sep of ['·', '|']) {
        const r = head(`${sep} ${word} ${sep} format 2`);
        assert.equal(r.block, name, `${sep} ${word}`);
        assert.deepEqual(r.problems, []);
      }
  assert.equal(head('· format 2').block, 'Things');
});

test('block_names_table > each old role word reads as the block the table gives it, in its own case only', () => {
  assert.deepEqual(OLD_WORDS, {
    SCHEMA: 'Kinds',
    QUERY: 'Questions',
    BOARD: 'Screen',
    SKETCH: 'Screen',
    LAYOUT: 'Layout',
    STYLE: 'Looks',
  });
  for (const [word, block] of Object.entries(OLD_WORDS)) {
    const r = head(`· ${word} · format 2`);
    assert.deepEqual([r.block, r.problems], [block, []], word);
  }
  assert.deepEqual(head('· board · format 2').problems, [{ line: 1, code: 'GN552', block: 'Screen' }]);
});

test('block_names_table > any other word is one problem naming the nearest block name, never read as data', () => {
  for (const [word, near] of [
    ['Thing', 'Things'],
    ['Kind', 'Kinds'],
    ['Questoins', 'Questions'],
    ['TAXONOMY', 'Lists'],
    ['MODEL', 'Numbers'],
  ]) {
    const r = head(`· ${word} · format 2`);
    assert.deepEqual(r.problems, [{ line: 1, code: 'GN552', block: near }], word);
    assert.deepEqual([r.things, r.links], [[], []], `${word} reads no lines`);
  }
});

test('block_names_table > both readers hold the header cases alike, the nearest block name with them', () => {
  const cases = AGREEMENT.cases.filter((c) => c.reading.problems.some((p) => p.code === 'GN552'));
  assert.ok(cases.length >= 4);
  for (const c of cases) {
    assert.deepEqual(readNotation(c.lines.join('\n')), c.reading, c.name);
    assert.ok(BLOCKS.includes(c.reading.problems[0].block), c.name);
  }
});
