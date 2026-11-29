// The editor spec can be held in full in the plain notation of docs/design/semantic-layers.md. Every section is written
// out and read back, with no thing, kind, property, value or link lost. The section 77 proof page is up to date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, readSpec, valueText, readBack } from '../scripts/spec-to-notation.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = readFileSync(join(ROOT, 'requirements/editor-requirements.md'), 'utf8');

test('notation_read_directly > section 77 reads back from the plain notation with nothing lost', () => {
  const { diffs, part } = build(SPEC, '77');
  assert.deepEqual(diffs, []);
  assert.ok(part.nodes.size > 20, 'the section has its rules and tests');
});

test('notation_read_directly > every section of the spec reads back from the plain notation with nothing lost', () => {
  const sections = [...readSpec(SPEC).nodes.values()].filter((n) => n.kind === 'Section').map((n) => n.props.num);
  assert.ok(sections.length > 70);
  const lossy = sections.flatMap((num) => build(SPEC, num).diffs.map((d) => `ES§${num}: ${d}`));
  assert.deepEqual(lossy, []);
});

test('notation_read_directly > the section 77 proof page is generated, never edited by hand', () => {
  const page = readFileSync(join(ROOT, 'docs/design/semantic-layers.section-77.md'), 'utf8');
  assert.equal(page, build(SPEC, '77').text);
});

test('notation_read_directly > a value with a comma or a quote is quoted, and reads back as typed', () => {
  assert.equal(valueText('plain words'), 'plain words');
  assert.equal(valueText('a, b'), '"a, b"');
  assert.equal(valueText('say "hi"'), '"say ""hi"""');
  assert.equal(valueText('42'), '"42"');
  const back = readBack({ kinds: [], things: ['x {Test, note: "say ""hi"", then, go", n: 3}'] });
  assert.deepEqual(back.nodes.get('x').props, { note: 'say "hi", then, go', n: 3 });
});
