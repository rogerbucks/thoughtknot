// Editor spec §77, notation_read_directly: both readers read the plain notation as typed, in every layer. A line
// takes its layer from the block it sits in. The cases are python/graph_spec/tests/notation/agreement.json, which
// python/graph_spec/tests/test_notation_agree.py reads too. Make the readings and the design cases again after a
// change: NOTATION_CASES=update npm run test:ai -- test/notation-read-directly.test.js
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { path, read, readJSON, walk } from './repository/repo.js';

const N = createRequire(import.meta.url)('../packages/graph-spec/src/reader/notation.js');
/** The reader's source: notation.js and its parts in notation/. */
const SOURCE = ['packages/graph-spec/src/reader/notation.js', ...walk('packages/graph-spec/src/reader/notation')]
  .map(read)
  .join('\n');
const GRAMMAR = readJSON('requirements/graph-spec-grammar.json').notation;
const CASES_FILE = 'python/graph_spec/tests/notation/agreement.json';
const DESIGN = 'docs/design/semantic-layers.md';

/**
 * Every example in the design, as a case. Each box is cut at a line that is only a block's name. Its block is
 * from its heading, else Things. A line holding forms 3 spaces apart is cut into one line each. test_notation_agree.py pulls
 * them the same way. A box that never closes is an error naming the line it opened on, never a scan past the end.
 */
export function designExamples(text) {
  const lines = text.split('\n'),
    out = [];
  let heading = '';
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('### ')) heading = lines[i].slice(4);
    if (lines[i] !== '```') continue;
    let j = i + 1;
    while (j < lines.length && lines[j] !== '```') j++;
    if (j === lines.length) throw new Error(`design: the box opened at line ${i + 1} is never closed`);
    const named = /^(\w+):/.exec(heading)?.[1];
    let block = N.BLOCKS.includes(named) ? named : 'Things',
      body = [];
    const flush = () => {
      while (body.length && !body[body.length - 1].trim()) body.pop();
      if (body.some((l) => l.trim()))
        out.push({
          name: `design: ${heading} · ${block}`,
          from: 'design',
          lines: [`// graph: example · ${block} · format 2`, ...body],
        });
      body = [];
    };
    for (const line of lines.slice(i + 1, j)) {
      if (N.BLOCKS.includes(line.trim())) {
        flush();
        block = line.trim();
        continue;
      }
      const at = /(^|\s)\/\//.exec(line);
      const code = (at ? line.slice(0, at.index) : line).trimEnd();
      if (/\S {3,}\S/.test(code)) {
        const indent = /^ */.exec(code)[0];
        body.push(
          ...code
            .trim()
            .split(/ {3,}/)
            .map((form) => indent + form),
        );
      } else body.push(line);
    }
    flush();
    i = j;
  }
  return out;
}

/** The cases made again: the hand cases kept, the design's pulled, and each one's reading from this reader. */
function made() {
  const old = readJSON(CASES_FILE);
  const cases = [...old.cases.filter((c) => c.from === 'hand'), ...designExamples(read(DESIGN))];
  return { ...old, cases: cases.map((c) => ({ ...c, reading: N.readNotation(c.lines.join('\n')) })) };
}

if (process.env.NOTATION_CASES === 'update') writeFileSync(path(CASES_FILE), `${JSON.stringify(made(), null, 2)}\n`);
const FILE = readJSON(CASES_FILE);
const byName = new Map(FILE.cases.map((c) => [c.name, c]));
const reading = (name) => {
  const c = byName.get(name);
  assert.ok(c, name);
  return N.readNotation(c.lines.join('\n'));
};

describe('editor spec §77, notation_read_directly: the shared cases', () => {
  test('every case reads to the reading the agreement file gives it', () => {
    const wrong = FILE.cases
      .filter((c) => JSON.stringify(N.readNotation(c.lines.join('\n'))) !== JSON.stringify(c.reading))
      .map((c) => c.name);
    assert.deepEqual(wrong, [], `make them again: ${FILE.update}`);
  });

  test('every example in the design has its case, as the design writes it', () => {
    const pulled = designExamples(read(DESIGN));
    assert.ok(pulled.length >= 15, `the examples found: ${pulled.length}`);
    assert.deepEqual(
      FILE.cases.filter((c) => c.from === 'design').map(({ name, lines }) => ({ name, lines })),
      pulled.map(({ name, lines }) => ({ name, lines })),
      `make them again: ${FILE.update}`,
    );
  });

  test('every example in the design reads with no problem, except the starter phrases, which are parts of lines', () => {
    const faults = FILE.cases
      .filter((c) => c.from === 'design' && !c.name.startsWith('design: Starter phrases'))
      .filter((c) => c.reading.problems.length)
      .map((c) => `${c.name}: ${JSON.stringify(c.reading.problems)}`);
    assert.deepEqual(faults, []);
  });
});

describe('editor spec §77, notation_read_directly: a design box that never closes', () => {
  test('fails at once, naming the line it opened on, instead of scanning past the end', () => {
    const text = ['### Things', '', '```', 'a > b', '', '```text', 'c > d'].join('\n');
    assert.throws(() => designExamples(text), /opened at line 3 is never closed/);
    assert.throws(() => designExamples('```\nx'), /opened at line 1 is never closed/);
  });
});

describe('editor spec §77, notation_read_directly: read as typed, never replaced by GQL', () => {
  test('the reading is the things, links and uses, with no GQL made or kept', () => {
    const r = reading('groups: one to many, many to one, and a group inside a group');
    assert.deepEqual(Object.keys(r), ['graph', 'block', 'format', 'things', 'links', 'uses', 'problems']);
    assert.doesNotMatch(JSON.stringify(r), /INSERT|\(\w+:/);
    assert.deepEqual(
      r.links.map((l) => `${l.from}>${l.to}`),
      ['c>d', 'a>b', 'a>c', 'e>g', 'f>g', 'h>j', 'h>k', 'i>j', 'i>k'],
    );
    assert.doesNotMatch(SOURCE, /to-gql|toGql|writeGql/);
  });

  test('a GQL line already in a note still reads as GQL, its comment after a space allowed', () => {
    const r = reading('gql: lines already in a note read as GQL');
    assert.deepEqual(
      r.things.map((t) => [t.name, t.kinds, t.props]),
      [
        ['Ann', ['Person'], { age: ['number', '4.50'], born: ['date', '2020-01-02'] }],
        ['Ben', ['Person'], {}],
        ['Cy', ['T'], {}],
      ],
    );
    assert.deepEqual(
      r.links.map((l) => [l.from, l.type, l.to]),
      [
        ['Ann', 'KNOWS', 'Ben'],
        ['Ann', 'RELATES_TO', 'Cy'],
      ],
    );
    // a comment touching the code, and a MATCH outside a GQL block, are each unread, and nothing else is
    assert.deepEqual(r.problems, [
      { line: 7, code: 'GN103' },
      { line: 8, code: 'GN563' },
    ]);
  });

  test('the same line reads by the layer of its block', () => {
    const things = reading('layers: one line read by the block it sits in, Things');
    const lists = reading('layers: one line read by the block it sits in, Lists');
    assert.equal(things.block, 'Things');
    assert.deepEqual(things.things[0], { name: 'Priority', kinds: ['High'], props: {}, line: 2 });
    assert.equal(lists.block, 'Lists');
    assert.deepEqual(
      lists.links.map((l) => [l.from, l.type, l.to]),
      [
        ['High', 'under', 'Priority'],
        ['Medium', 'under', 'Priority'],
        ['Low', 'under', 'Priority'],
      ],
    );
  });

  test('a line that cannot be read gives its problem, and every other line still reads (decision D-13)', () => {
    const r = reading('run-on lines: a bracket never closed is unread, and the next line still reads');
    assert.deepEqual(r.problems, [{ line: 2, code: 'GN555' }]);
    assert.deepEqual(
      r.links.map((l) => `${l.from}>${l.to}`),
      ['c>d'],
    );
  });

  test('each arrow reads as the grammar says', () => {
    const r = reading('arrows: every arrow the grammar names');
    assert.deepEqual(
      r.links.map((l) => `${l.from} ${l.direction} ${l.to}`),
      [
        'a one b',
        'a one c',
        'a one d',
        'a one e',
        'a both f',
        'a both g',
        'a both h',
        'a none i',
        'j one a',
        'k one a',
        'l one a',
        'a one n',
        'well-being one joy',
      ],
    );
    // the long dash a Mac types for -- opens a label
    assert.equal(r.links.find((l) => l.to === 'n')?.type, 'm');
    const labels = reading('arrows: a label, by -- and by a dash touching the word');
    assert.deepEqual(
      labels.links.map((l) => [l.type, l.props]),
      [
        ['likes', {}],
        ['likes', {}],
        ['knows', { since: ['number', '2020'] }],
        ['RELATES_TO', { p: ['number', '1'] }],
      ],
    );
  });
});

describe('editor spec §77, notation_grammar: the reader holds the grammar file’s rules', () => {
  test('the format, the blocks, the old words, the routes and the limits are the grammar file’s', () => {
    assert.equal(N.NOTATION_FORMAT, GRAMMAR.format);
    assert.deepEqual(
      N.BLOCKS,
      GRAMMAR.blocks.map((b) => b.name),
    );
    assert.deepEqual(N.OLD_WORDS, Object.fromEntries(GRAMMAR.blocks.flatMap((b) => b.old.map((w) => [w, b.name]))));
    assert.deepEqual(N.RETIRED, GRAMMAR.old_words.retired);
    assert.deepEqual(N.ROUTES, GRAMMAR.routes);
    for (const [key, value] of Object.entries(N.NOTATION_LIMITS)) assert.equal(value, GRAMMAR.limits[key].limit, key);
  });

  test('every code the reader gives is in the grammar file or the GQL table', () => {
    const ours = new Set(GRAMMAR.problems.codes.map((c) => c.code));
    const gql = new Set(readJSON('packages/graph-spec/src/reader/problem-codes.json').codes.map((c) => c.code));
    const given = new Set(SOURCE.match(/GN\d{3}/g));
    assert.deepEqual(
      [...given].filter((c) => !ours.has(c) && !gql.has(c)),
      [],
    );
    for (const c of FILE.cases)
      for (const p of c.reading.problems) assert.ok(ours.has(p.code) || gql.has(p.code), `${c.name}: ${p.code}`);
    // a code is never reused: the notation's own codes are in neither the GQL table nor the drawing table
    const drawing = new Set(readJSON('packages/core/src/drawing-problem-codes.json').codes.map((c) => c.code));
    assert.deepEqual(
      [...ours].filter((c) => gql.has(c) || drawing.has(c)),
      [],
    );
  });

  test('a GQL line is told from a notation line as the grammar file’s cases say (decision D-07)', () => {
    for (const c of GRAMMAR.gql_line.cases) assert.equal(N.GQL_START.test(c.line) ? 'gql' : 'notation', c.is, c.line);
  });
});
