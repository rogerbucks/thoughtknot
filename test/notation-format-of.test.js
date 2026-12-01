// notation_format_named (ES§27): formatOf reads the format a block names on its first line.
// It uses the notation header's separator rule, the same in both readers.
// list_values_held (ES§77), in part: the grammar file says how each notation block and value is stored.
// Design: docs/design/notation-to-store.md, PR A.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const require = createRequire(import.meta.url);
const { formatOf, readNotation, BLOCKS, NOTATION_LIMITS } = require('../packages/graph-spec/src/reader/notation.js');
const CASES = JSON.parse(read('packages/graph-spec/test/format-of-cases.json')).cases;
const GRAMMAR = JSON.parse(read('requirements/graph-spec-grammar.json')).notation;
const STORED = GRAMMAR.stored;

test('notation_format_named > formatOf gives each shared case its format', () => {
  for (const c of CASES) assert.equal(formatOf(c.block), c.format, c.name);
});

test('notation_format_named > formatOf agrees with the format the notation reader reads', () => {
  for (const c of CASES.filter((x) => x.format <= 2)) {
    const r = readNotation(c.block);
    if (r.problems.some((p) => ['GN101', 'GN102', 'GN552'].includes(p.code))) continue;
    assert.equal(r.format ?? 1, formatOf(c.block), c.name);
  }
});

test('notation_format_named > the grammar says how formatOf reads, and the Python twin has it', () => {
  assert.match(GRAMMAR.header.format_of, /formatOf/);
  assert.match(
    read('python/graph_spec/src/graphspec/reader/notation_text.py'),
    /^def format_of\(block: str\) -> int:/m,
  );
});

test('list_values_held > the grammar says where each block is stored', () => {
  assert.deepEqual(STORED.graphs.not_stored, ['Questions', 'Story', 'Screen', 'Layout', 'Looks']);
  assert.deepEqual(['Things', 'Kinds', 'Lists', 'Numbers', ...STORED.graphs.not_stored], BLOCKS);
  assert.ok(STORED.graphs.Things && STORED.graphs.layer);
});

test('list_values_held > the grammar holds each value type the notation reads, and the list form', () => {
  assert.deepEqual(Object.keys(STORED.values).sort(), GRAMMAR.values.map((v) => v.type).sort());
  assert.match(STORED.values.list, /in written order/);
  assert.match(STORED.values.list, /group_nesting/);
  assert.ok('group_nesting' in NOTATION_LIMITS);
  assert.ok(STORED.list.hash && STORED.list.gql_view && STORED.list.old_blocks);
});

test('list_values_held > the grammar says a property called type is free in Things and held as value_type in Kinds', () => {
  assert.deepEqual(STORED.type.rename, { block: 'Kinds', from: 'type', to: 'value_type' });
  assert.match(STORED.type.things, /person's own/);
  assert.match(STORED.links.fifth_part, /hashes as before/);
});
