// The code's structure is a graph (editor spec §43, structure_checked): each part of requirements/architecture.gql cut
// into areas, each naming its files. Every shipped file of such a part is in exactly one area, and no area is over its
// ceiling. The pairs of areas that import each other are the recorded ones. The Architecture page draws the areas and
// the imports between them. Pure: the real files are read.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  cycleProblems,
  globToRegExp,
  readStructure,
  repoFiles,
  structureChart,
  structureFacts,
  structureProblems,
  structureTable,
  withClaims,
} from '../scripts/code-structure.mjs';
import { read } from './repository/repo.js';

const ARCHITECTURE = read('requirements/architecture.gql');
const CYCLES = read('requirements/architecture-cycles.gql');

/** A small architecture: one part with two areas, and one part left whole. */
const SMALL = `// graph: project_architecture · SOURCE
(core:Layer {order: 1, name: 'Core'}),
(apps:Layer {order: 2, name: 'Apps'}),
(a_part:Part {name: 'A', path: 'packages/a'}),
(b_part:Part {name: 'B', path: 'packages/b'}),
(a_read:Area {name: 'Reading', section: '3', does: 'Reads.', files: 'packages/a/src/read*.ts'}),
(a_draw:Area {name: 'Drawing', section: '3', does: 'Draws.', files: 'packages/a/src/draw/**', not: 'packages/a/src/draw/deep/**', most: 2}),
(a_deep:Area {name: 'Deep drawing', section: '3', does: 'Draws deep.', files: 'packages/a/src/draw/deep/**'}),
(a_part)-[:IN_LAYER]->(core),
(b_part)-[:IN_LAYER]->(apps),
(a_read)-[:PART_OF]->(a_part),
(a_draw)-[:PART_OF]->(a_part),
(a_deep)-[:PART_OF]->(a_part),
(a_draw)-[:CYCLES_WITH]->(a_read)`;

const FILES = {
  'packages/a/src/read.ts': "import { box } from './draw/box.ts';",
  'packages/a/src/reader.ts': "import { read } from './read.ts';",
  'packages/a/src/draw/box.ts': "import { reader } from '../reader.ts';",
  'packages/a/src/draw/deep/line.ts': 'export const line = 1;',
  'packages/a/test/read.test.js': "import '../src/read.ts';",
  'packages/b/src/anything.ts': 'export const b = 1;',
};
const readSmall = (f) => FILES[f];

describe('the structure graph', () => {
  test('reads each part with its areas, closest folder first, a glob as a pattern and the globs an area leaves out', () => {
    const { parts, areas } = readStructure(SMALL);
    assert.deepEqual(
      parts.map((p) => [p.id, p.areas.map((a) => a.id)]),
      [
        ['a_part', ['a_read', 'a_draw', 'a_deep']],
        ['b_part', []],
      ],
    );
    assert.equal(areas.find((a) => a.id === 'a_draw').most, 2);
    assert.equal(areas.find((a) => a.id === 'a_read').most, 40);
    assert.deepEqual(areas.find((a) => a.id === 'a_draw').nots, ['packages/a/src/draw/deep/**']);
    assert.deepEqual(areas.find((a) => a.id === 'a_read').nots, []);
    assert.deepEqual([...readStructure(SMALL).cycles], ['a_draw a_read']);
    assert.ok(globToRegExp('packages/a/src/draw/**').test('packages/a/src/draw/deep/line.ts'));
    assert.ok(globToRegExp('packages/a/src/*-words.ts').test('packages/a/src/ai-words.ts'));
    assert.ok(!globToRegExp('packages/a/src/*-words.ts').test('packages/a/src/deep/ai-words.ts'));
  });

  test('passes files each in one area, leaves tests and a part without areas alone', () => {
    assert.deepEqual(structureProblems(readStructure(SMALL), Object.keys(FILES)), []);
  });

  test('reports a file in no area, a file in two, an area over its ceiling, matching no file or in no part', () => {
    const loose = structureProblems(readStructure(SMALL), [...Object.keys(FILES), 'packages/a/src/other.ts']);
    assert.match(loose.join('\n'), /packages\/a\/src\/other\.ts: in no area of a_part/);
    const twice = readStructure(
      SMALL.replace("files: 'packages/a/src/draw/**'", "files: 'packages/a/src/draw/** packages/a/src/read.ts'"),
    );
    assert.match(structureProblems(twice, Object.keys(FILES)).join('\n'), /read\.ts: in more than one area/);
    const crowded = structureProblems(readStructure(SMALL), [
      ...Object.keys(FILES),
      'packages/a/src/draw/more.ts',
      'packages/a/src/draw/most.ts',
    ]);
    assert.match(crowded.join('\n'), /a_draw: 3 files, over its ceiling of 2/);
    const empty = readStructure(SMALL.replace("files: 'packages/a/src/draw/**'", "files: 'packages/a/src/nothing/**'"));
    assert.match(structureProblems(empty, Object.keys(FILES)).join('\n'), /a_draw: the area matches no file/);
    const homeless = readStructure(SMALL.replace(',\n(a_draw)-[:PART_OF]->(a_part)', ''));
    assert.match(structureProblems(homeless, Object.keys(FILES)).join('\n'), /a_draw: the area is in no built part/);
    const mute = readStructure(SMALL.replace("does: 'Draws.', ", ''));
    assert.match(structureProblems(mute, Object.keys(FILES)).join('\n'), /a_draw: say what the area does/);
  });

  test('counts each area, the imports between areas and the pairs that import each other', () => {
    const [fact] = structureFacts(readStructure(SMALL), Object.keys(FILES), readSmall);
    assert.equal(fact.part, 'a_part');
    assert.deepEqual(
      fact.areas.map((a) => [a.id, a.files, a.lines]),
      [
        ['a_read', 2, 2],
        ['a_draw', 1, 1],
        ['a_deep', 1, 1],
      ],
    );
    assert.deepEqual(fact.edges, [
      { from: 'a_read', to: 'a_draw', count: 1 },
      { from: 'a_draw', to: 'a_read', count: 1 },
    ]);
    assert.deepEqual(fact.cycles, [['a_draw', 'a_read']]);
  });

  test('a cycle is a fault unless recorded, and a record of a cycle that is gone is a fault too', () => {
    const facts = (text) => structureFacts(readStructure(text), Object.keys(FILES), readSmall);
    assert.deepEqual(cycleProblems(readStructure(SMALL), facts(SMALL)), []);
    const unrecorded = SMALL.replace(',\n(a_draw)-[:CYCLES_WITH]->(a_read)', '');
    assert.deepEqual(cycleProblems(readStructure(unrecorded), facts(unrecorded)), [
      'a_draw and a_read: import each other: untangle them, or record it with CYCLES_WITH',
    ]);
    const stale = SMALL.replace('(a_draw)-[:CYCLES_WITH]->(a_read)', '(a_deep)-[:CYCLES_WITH]->(a_read)');
    assert.deepEqual(cycleProblems(readStructure(stale), facts(stale)), [
      'a_deep and a_read: recorded as a cycle, but no longer one',
      'a_draw and a_read: import each other: untangle them, or record it with CYCLES_WITH',
    ]);
  });

  test('draws the areas as ThoughtKnot draws a graph, and lists them with their ceilings and cycles', () => {
    const [fact] = structureFacts(readStructure(SMALL), Object.keys(FILES), readSmall);
    const chart = structureChart(fact);
    assert.match(chart, /a_read\["Reading<br\/><i>:Area<\/i> · 2 files"\]/);
    assert.match(chart, /a_read -->\|1\| a_draw/);
    const table = structureTable(fact);
    assert.match(table, /\| Drawing \| Draws\. \| §3 \| 1 \| 1 \| 2 \|/);
    assert.match(table, /- Drawing ↔ Reading/);
  });

  test('the repository as committed has every shipped file of the core and the display layer in one area', () => {
    const files = repoFiles();
    assert.deepEqual(structureProblems(withClaims(readStructure(ARCHITECTURE, CYCLES), files, read), files), []);
  });

  test('the repository as committed has no cycle between areas but the recorded ones, and no stale record', () => {
    const files = repoFiles();
    const structure = withClaims(readStructure(ARCHITECTURE, CYCLES), files, read);
    assert.deepEqual(cycleProblems(structure, structureFacts(structure, files, read)), []);
  });

  test('the display shell imports no other area of the display layer: the panels build on it, never the other way', () => {
    const files = repoFiles();
    const facts = structureFacts(readStructure(ARCHITECTURE, CYCLES), files, read);
    const display = facts.find((f) => f.part === 'display_part');
    assert.deepEqual(
      display.edges.filter((e) => e.from === 'display_shell').map((e) => e.to),
      [],
    );
  });
});

// The research app's modules are many and new ones come in nearly every pull request. Each names its area in its own
// claim file, so no pull request edits a shared list of its files (architecture review 3, R3-6).
describe('areas filled from claim files', () => {
  const CLAIMED = SMALL.replace(
    "path: 'packages/b'}",
    "path: 'packages/b', claims: 'packages/b/numbers', modules: 'packages/b/js'}",
  )
    .replace(
      '(a_deep:Area',
      "(b_one:Area {name: 'One', section: '4', does: 'One.'}),\n(b_two:Area {name: 'Two', section: '4', does: 'Two.'}),\n(a_deep:Area",
    )
    .replace(
      '(a_read)-[:PART_OF]',
      '(b_one)-[:PART_OF]->(b_part),\n(b_two)-[:PART_OF]->(b_part),\n(a_read)-[:PART_OF]',
    );
  const claim = (area) => `---\nspec: ""\nstatus: claimed\n${area ? `area: ${area}\n` : ''}---\n\nA module.\n`;
  const B = {
    'packages/b/numbers/10.md': claim('b_one'),
    'packages/b/numbers/20a-20b.md': claim('b_two'),
    'packages/b/js/10-first.js': '',
    'packages/b/js/20a-second.js': '',
    'packages/b/js/20b-third.js': '',
  };
  const files = [...Object.keys(FILES).filter((f) => !f.startsWith('packages/b/')), ...Object.keys(B)];
  const readB = (f) => B[f] ?? FILES[f];

  test('each claim puts its module, or each module of its range, in the area it names', () => {
    const s = withClaims(readStructure(CLAIMED), files, readB);
    const globs = (id) => s.areas.find((a) => a.id === id).globs;
    assert.deepEqual(globs('b_one'), ['packages/b/js/10-*.js']);
    assert.deepEqual(globs('b_two'), ['packages/b/js/20a-*.js', 'packages/b/js/20b-*.js']);
    assert.deepEqual(structureProblems(s, files), []);
  });

  test('a claim that names no area, or an area of another part, is a fault', () => {
    const none = { ...B, 'packages/b/numbers/10.md': claim('') };
    assert.deepEqual(
      structureProblems(
        withClaims(readStructure(CLAIMED), files, (f) => none[f] ?? FILES[f]),
        files,
      ),
      [
        'packages/b/numbers/10.md: names no area',
        "b_one: name the area's files",
        'packages/b/js/10-first.js: in no area of b_part: add it to one in requirements/architecture.gql',
      ],
    );
    const other = { ...B, 'packages/b/numbers/10.md': claim('a_read') };
    assert.ok(
      structureProblems(
        withClaims(readStructure(CLAIMED), files, (f) => other[f] ?? FILES[f]),
        files,
      ).includes('packages/b/numbers/10.md: names area a_read, not one of b_part'),
    );
  });

  test('no research area lists a module of its own: architecture.gql names none, so a new module edits no shared line', () => {
    const lines = ARCHITECTURE.split('\n').filter((l) => l.startsWith('(research_') && l.includes(':Area'));
    assert.ok(lines.length > 10);
    for (const l of lines) assert.doesNotMatch(l, /src\/js/, l.slice(0, 40));
  });
});

// A line that lists every file of a busy area is edited by every pull request that adds one, so they all conflict.
// The whiteboard area names its files by pattern instead, as the pull requests of one week showed.
describe('a busy area is named by pattern', () => {
  test('the whiteboard area matches its board files by glob, not by a list that each new file edits', () => {
    const line = ARCHITECTURE.split('\n').find((l) => l.startsWith('(core_board:Area'));
    assert.match(line, /packages\/core\/src\/board-\*\.ts/);
    assert.ok(line.length < 700, 'the line stays short, so two pull requests rarely change it together');
  });
});
