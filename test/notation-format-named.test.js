// notation_format_named (editor spec §27): a block in the plain notation names its format version on its first line.
// tk, the phrase list, the notation card and its JSON Schema carry the same version as both readers. A reader older
// than a block shows its format plainly, as one problem, never as broken lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const require = createRequire(import.meta.url);
const { readNotation, NOTATION_FORMAT } = require('../packages/graph-spec/src/reader/notation.js');
const gs = require('../packages/graph-spec/src/graph-spec-check.js');
const GRAMMAR = JSON.parse(read('requirements/graph-spec-grammar.json')).notation;
const CARD = read('docs/design/semantic-layers.ai-card.md');
const SCHEMA = JSON.parse(read('docs/design/semantic-layers.ai-answer.schema.json'));
const PY = read('python/graph_spec/src/graphspec/reader/notation_text.py');

test('notation_format_named > the grammar, tk, the phrase list and both readers carry one format', () => {
  assert.equal(GRAMMAR.format, NOTATION_FORMAT);
  assert.equal(GRAMMAR.tk.format, NOTATION_FORMAT);
  assert.equal(GRAMMAR.phrases.format, NOTATION_FORMAT);
  assert.equal(Number(/^NOTATION_FORMAT = (\d+)$/m.exec(PY)?.[1]), NOTATION_FORMAT);
});

test('notation_format_named > the card and its schema carry the same format', () => {
  assert.equal(SCHEMA.properties.format.const, NOTATION_FORMAT);
  assert.match(SCHEMA.title, new RegExp(`format ${NOTATION_FORMAT}$`));
  const named = [...CARD.matchAll(/format (\d+)/g)].map((m) => Number(m[1]));
  assert.ok(named.length > 0);
  assert.deepEqual([...new Set(named)], [NOTATION_FORMAT]);
  assert.deepEqual([...new Set([...CARD.matchAll(/"format": (\d+)/g)].map((m) => Number(m[1])))], [NOTATION_FORMAT]);
});

test('notation_format_named > a block names its format on its first line, and is read', () => {
  const r = readNotation(`// graph: trip · Kinds · format ${NOTATION_FORMAT}\nPerson is a Kind`);
  assert.equal(r.format, NOTATION_FORMAT);
  assert.equal(r.block, 'Kinds');
  assert.deepEqual(r.problems, []);
});

test('notation_format_named > the notation reader shows a newer format as one problem, never as broken lines', () => {
  const r = readNotation(`// graph: trip · format ${NOTATION_FORMAT + 1}\nAlice -> Acme : works at\n((( not read`);
  assert.deepEqual(r.problems, [{ line: 1, code: 'GN106' }]);
  assert.deepEqual([r.things, r.links], [[], []]);
});

test('notation_format_named > the older GQL reader shows a notation block as its newer format, never as broken lines', () => {
  const block = `// graph: trip · format ${NOTATION_FORMAT}\nAlice is a Person\nAlice -> Acme : works at`;
  assert.throws(
    () => new gs.Store().apply(block),
    (e) => e.code === 'GN106' && e.message.includes(`format ${NOTATION_FORMAT}`) && e.line === 1,
  );
});
