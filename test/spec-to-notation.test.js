// The editor spec can be held in full in the plain notation of docs/design/semantic-layers.md. Every section is written
// out and read back, with no thing, kind, property, value or link lost. The section 77 proof page is up to date.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, readBack, readSpec, sameName, valueText, wordsName } from '../scripts/spec-to-notation.mjs';
import { buildAll, fencedBlocks, proveAll } from '../scripts/spec-to-notation-all.mjs';
import { readRequirements } from '../scripts/requirements-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = readRequirements();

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

// ── The whole spec (`--all`) ──
const N = createRequire(import.meta.url)('../packages/graph-spec/src/reader/notation.js');

describe('notation_read_directly > the whole spec in the plain notation', () => {
  const all = buildAll(SPEC);
  const spec = readSpec(SPEC);

  test('every section, rule, test and link reads back from the pages as written, with nothing lost', () => {
    assert.deepEqual(all.diffs, []);
    assert.equal(all.counts.sections, [...spec.nodes.values()].filter((n) => n.kind === 'Section').length);
    assert.equal(all.counts.links, spec.links.length);
    assert.ok(all.counts.rules > 1000 && all.counts.tests > 1000 && all.counts.sections > 70);
  });

  test('it is a folder with an index page, a page for each section, and the counts and contents up front', () => {
    const index = all.files.find((f) => f.file === 'README.md').text;
    assert.match(index, /^# Draft for review and reference — generated from the spec, do not edit by hand$/m);
    for (const [word, n] of [
      ['sections', all.counts.sections],
      ['rules', all.counts.rules],
      ['tests', all.counts.tests],
      ['links', all.counts.links],
    ]) {
      assert.ok(index.includes(`**${n} ${word}**`), `the index counts ${word}`);
    }
    const pages = new Set(all.files.map((f) => f.file));
    const linked = new Set([...index.matchAll(/\]\((section-[\w-]+\.md|other\.md)\)/g)].map((m) => m[1]));
    assert.equal(linked.size, pages.size - 1, 'the contents link every page but itself');
    for (const f of linked) assert.ok(pages.has(f), `${f} is written`);
    for (const f of all.files) assert.match(f.text, /Do not edit by hand/);
  });

  test('things are written in the taught forms, is a, is an and with, never in curly brackets', () => {
    const lines = all.files.flatMap((f) => fencedBlocks(f.text).flat()).filter((l) => / is an? \w+/.test(l));
    assert.ok(lines.length > 2500);
    assert.ok(lines.some((l) => /^[^"]+ is a Requirement with section: "\d+", slice: \d+, level: must/.test(l)));
    assert.ok(lines.some((l) => / is a Test with proves: /.test(l)));
    assert.ok(
      lines.every((l) => !/ \{[A-Z]/.test(l.split('"')[0])),
      'no bracket form',
    );
  });

  test('the real reader reads every page with no problem, to the same things, kinds, properties and links', () => {
    const reads = all.files.flatMap((f) =>
      fencedBlocks(f.text).map((b) => ({ f: f.file, r: N.readNotation(b.join('\n')) })),
    );
    const problems = reads.flatMap(({ f, r }) => r.problems.map((p) => `${f}:${p.line} ${p.code}`));
    assert.deepEqual(problems, []);
    const things = new Map();
    const links = new Set();
    for (const { f, r } of reads) {
      if (f === 'README.md') continue;
      // a link to a thing on another page names it with no kind there: only the page that declares it counts
      for (const t of r.things) if (t.kinds.length) things.set(sameName(t.name), t);
      for (const l of r.links)
        links.add(`${sameName(l.from)} ${l.type.toUpperCase().replace(/ /g, '_')} ${sameName(l.to)}`);
    }
    assert.equal(things.size, spec.nodes.size);
    assert.equal(links.size, spec.links.length);
    for (const n of spec.nodes.values()) {
      const t = things.get(sameName(n.id));
      assert.ok(t, `${n.id} is read`);
      assert.deepEqual(t.kinds, [n.kind], n.id);
      const got = Object.fromEntries(
        Object.entries(t.props).map(([k, [type, v]]) => [k, type === 'number' ? Number(v) : v]),
      );
      assert.deepEqual(got, n.props, n.id);
    }
  });

  test('a name that holds a word of the notation is quoted, and reads back as the name', () => {
    assert.equal(wordsName('style_is_a_graph'), '"style is a graph"');
    assert.equal(wordsName('use_line'), '"use line"');
    assert.equal(wordsName('compare_with_x'), '"compare with x"');
    assert.equal(wordsName('plain_name'), 'plain name');
    const back = readBack({
      kinds: [],
      things: ['"style is a graph" is a Test with n: 1', '"style is a graph" -> "use line" : proved by'],
    });
    assert.deepEqual([...back.nodes.keys()], ['style is a graph']);
    assert.deepEqual(back.links, [{ from: 'style is a graph', type: 'PROVED_BY', to: 'use line' }]);
  });

  test('a page that lost a rule fails the proof, so a lossy write is never kept', () => {
    const lossy = all.files.map((f) => ({ ...f, text: f.text.replace(/^layers named is a Requirement.*\n/m, '') }));
    assert.ok(proveAll(spec, lossy).some((d) => d.startsWith('missing thing layers_named')));
  });
});
