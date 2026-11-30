// Editor spec §77, notation_taught_form: one form of the plain notation is taught for each job. Every other form
// still reads. The table is the grammar file's notation.taught, and the design's table of jobs by layer is the same.
// Asked by the owner on 30 Nov 2026: is a, is an and with are the taught forms for a kind and properties. The
// bracket forms are also read. Partial: that saving never rewrites a line is proved once the editor reads the notation.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { read, readJSON } from './repository/repo.js';

const N = createRequire(import.meta.url)('../packages/graph-spec/src/reader/notation.js');
const GRAMMAR = readJSON('requirements/graph-spec-grammar.json').notation;
const CASES = new Map(readJSON('python/graph_spec/tests/notation/agreement.json').cases.map((c) => [c.name, c]));
const H = '// graph: taught · format 2';

/** A reading's graph alone: its things and links, with no lines. */
const graph = (r) => ({
  things: r.things.map(({ name, kinds, props }) => ({ name, kinds, props })),
  links: r.links.map(({ line, ...l }) => l),
  problems: r.problems.map((p) => p.code),
});

/** The design's table of jobs by layer: each row's layer, job and taught form, as written. */
function designTable() {
  const text = read('docs/design/semantic-layers.md');
  const at = text.indexOf('### The taught form of each job');
  return text
    .slice(at)
    .split('\n')
    .filter((l) => /^\| (?!-|Layer)/.test(l))
    .slice(0, GRAMMAR.taught.rows.length)
    .map((l) => l.split('|').map((c) => c.trim()))
    .map(([, block, job, form]) => ({ block, job, form }));
}

describe('editor spec §77, notation_taught_form: one taught form for each job', () => {
  test('the design’s table is the grammar file’s, a row for each job', () => {
    const rows = GRAMMAR.taught.rows;
    assert.ok(rows.length >= 17);
    assert.equal(new Set(rows.map((r) => `${r.block} · ${r.job}`)).size, rows.length, 'one form for each job');
    const table = designTable();
    assert.deepEqual(
      table.map(({ block, job }) => `${block} · ${job}`),
      rows.map((r) => `${r.block} · ${r.job}`),
    );
    table.forEach((row, i) => {
      const written = [...row.form.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      const lines = rows[i].form.split('\n').map((l) => l.trim().replace(/^- /, ''));
      assert.ok(written.length && written.every((w) => lines.includes(w)), `${row.block} · ${row.job}: ${row.form}`);
    });
  });

  test('a kind and properties are taught in words, asked by the owner on 30 Nov 2026', () => {
    const form = (block, job) => GRAMMAR.taught.rows.find((r) => r.block === block && r.job === job).form;
    assert.equal(form('Things', 'a thing and its kind'), 'a is a Person with age: 42');
    assert.equal(form('Kinds', 'a kind'), 'Person is a Kind');
    assert.match(form('Questions', 'a lens'), /^urgent is a Lens with show: Task, where: priority is High$/);
    for (const r of GRAMMAR.taught.rows) assert.doesNotMatch(r.form, /\w \{[A-Z]/, `${r.block} · ${r.job}`);
    assert.match(GRAMMAR.words.about, /Asked by the owner on 30 Nov 2026/);
    const starter = GRAMMAR.phrases.starter.find((s) => s.phrase === 'is a');
    assert.equal(starter.example, 'Alice is a Person');
    // each starter phrase's example is a line of the design's box of starter phrases, as written there
    const text = read('docs/design/semantic-layers.md');
    const after = text.slice(text.indexOf('### Starter phrases by layer'));
    const box = after.slice(after.indexOf('```') + 4, after.indexOf('```', after.indexOf('```') + 4));
    const lines = new Set(box.split('\n').map((l) => l.split('//')[0].trim()));
    assert.deepEqual(
      GRAMMAR.phrases.starter.map((s) => s.example).filter((e) => !lines.has(e)),
      [],
    );
  });

  test('every taught form reads in its block with no problem, in both readers through the shared cases', () => {
    for (const r of GRAMMAR.taught.rows) {
      const c = CASES.get(`taught: ${r.block} · ${r.job}`);
      assert.ok(c, `${r.block} · ${r.job} has its case`);
      assert.deepEqual(c.lines.slice(1), r.form.split('\n'));
      assert.equal(c.reading.block, r.block);
      assert.deepEqual(c.reading.problems, [], `${r.block} · ${r.job}`);
      assert.ok(c.reading.things.length, `${r.block} · ${r.job} gives a thing`);
    }
  });
});

describe('editor spec §77, notation_taught_form: every other form still reads to the same graph', () => {
  test('each form in words reads to the graph of its bracket form', () => {
    for (const c of GRAMMAR.words.cases) {
      const words = N.readNotation(`${H}\n${c.line}`),
        brackets = N.readNotation(`${H}\n${c.is}`);
      assert.deepEqual(graph(words), graph(brackets), c.line);
      assert.ok(CASES.has(`words: ${c.line}`) && CASES.has(`words, as brackets: ${c.line}`), c.line);
    }
  });

  test('the taught forms and the forms also read give one graph', () => {
    const pairs = [
      ['a is a Person with age: 42', 'a {Person, age: 42}'],
      ['a is a Person with age: 42', 'a (Person, age: 42)'],
      ['a is a Person with age: 42', 'a: Person\na {age: 42}'],
      ['a is a Person with age: 42', 'a IS A Person WITH age = 42'],
      ['late with colour: red, shape: diamond', 'late {colour: red, shape: diamond}'],
      ['Alice -> Acme : works at with since: 2021', 'Alice -- works at {since: 2021} --> Acme'],
      ['a -> b', 'a --> b'],
      ['a <-> b', 'a ↔ b'],
    ];
    for (const [taught, also] of pairs)
      assert.deepEqual(graph(N.readNotation(`${H}\n${also}`)), graph(N.readNotation(`${H}\n${taught}`)), also);
  });

  test('a name holding the words needs quotes, and in a condition is still compares', () => {
    const r = N.readNotation(`${H}\n"Coffee with milk" -> "This is a test"\nCoffee with milk`);
    assert.deepEqual(
      r.things.map((t) => t.name),
      ['Coffee with milk', 'This is a test'],
    );
    // unquoted, with starts properties, and milk has no key
    assert.deepEqual(r.problems, [{ line: 3, code: 'GN557' }]);
    const lens = N.readNotation('// graph: taught · Questions · format 2\nodd is a Lens with where: x is a y');
    assert.deepEqual(lens.things[0].props, { where: ['text', 'x is a y'] });
  });
});
