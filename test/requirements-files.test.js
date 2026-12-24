// The requirements kept as one file per section, joined by one reader (requirements_split_by_section).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { auditRequirements, requirementsBlocks, requirementsGraph } from '../scripts/check-requirements.mjs';
import {
  BANNER,
  BLOCK_BUDGET,
  FORMER_NOTE,
  KINDS,
  PART_FENCE,
  REQUIREMENTS_DIR,
  joinParts,
  partLines,
  partOrder,
  readParts,
  readRequirements,
  requirementsAt,
} from '../scripts/requirements-files.mjs';
import { splitFiles, splitNote } from '../scripts/requirements-split.mjs';
import { exists } from './repository/repo.js';

const require = createRequire(import.meta.url);
const { read } = require('../packages/graph-spec/src/graph-spec-check.js');
const { LIMITS } = require('../packages/graph-spec/src/reader/limits.js');

const part = (...lines) => `# A part\n\n\`\`\`gql-part\n${lines.join('\n')}\n\`\`\`\n`;
const section = (n) => `(section_${n}:Section {num: '${n}', title: 'Part ${n}'}),`;
const rule = (id, n) => `(${id}:Requirement {section: '${n}', slice: 1, level: 'must', rule: 'It holds.'}),`;
const proof = (id) => `(${id}:Test {proves: 'it holds', file: 'test/${id}.test.js', status: 'planned'}),`;

describe('the requirements folder', () => {
  test('holds the requirements, and the one file they were kept in has not come back', () => {
    assert.ok(exists(REQUIREMENTS_DIR));
    assert.ok(
      !exists(FORMER_NOTE),
      `${FORMER_NOTE} is split into ${REQUIREMENTS_DIR}: run node scripts/requirements-split.mjs`,
    );
  });

  test('past what the reader reads in one block, still joins into a note that passes the audit', () => {
    const said = Array.from(
      { length: 300 },
      (_, i) => `// ${i}: ${'a remark kept with the line after it '.repeat(30)}`,
    );
    const parts = readParts().map((p) =>
      p.name === 'questions.md' ? { ...p, text: p.text.replace(PART_FENCE, [PART_FENCE, ...said].join('\n')) } : p,
    );
    const note = joinParts(parts);
    assert.ok(requirementsGraph(note).length > LIMITS.block_chars, 'past the reader’s limit');
    assert.deepEqual(auditRequirements(note, { exists }), []);
  });

  test('is exactly what the split script writes, so a clash is mended by running it again', () => {
    const kept = Object.fromEntries(readParts().map((p) => [p.name, p.text]));
    const written = splitFiles(readRequirements());
    assert.deepEqual(Object.keys(kept).sort(), Object.keys(written).sort(), 'the same files');
    for (const name of Object.keys(written))
      assert.equal(kept[name], written[name], `${name}: run node scripts/requirements-split.mjs`);
  });

  test('joins into one note that passes the audit, every graph line of every part ending in a comma', () => {
    for (const p of readParts().filter((x) => x.name !== 'README.md'))
      for (const line of partLines(p.text, p.name))
        assert.ok(line.startsWith('//') || line.endsWith(','), `${p.name}: ${line.slice(0, 60)}`);
    const note = readRequirements();
    assert.deepEqual(auditRequirements(note, { exists }), []);
    const blocks = requirementsBlocks(note);
    assert.equal((note.match(/^```gql$/gm) ?? []).length, blocks.length, 'every graph block is the graph');
    for (const block of blocks) {
      assert.equal(block.split('\n')[0], BANNER[0], 'each block opens on the banner');
      assert.ok(block.length <= BLOCK_BUDGET, `a block of ${block.length} characters, past ${BLOCK_BUDGET}`);
    }
  });
});

describe('the join', () => {
  test('reads the README first, the sections by number, then the questions and loose tests', () => {
    assert.deepEqual(partOrder(['tests.md', '10-ten.md', 'questions.md', 'README.md', '9-nine.md']), [
      'README.md',
      '9-nine.md',
      '10-ten.md',
      'questions.md',
      'tests.md',
    ]);
    assert.throws(() => partOrder(['README.md', 'notes.md']), /not parts: notes\.md/);
  });

  test('puts each kind under its heading, things before links, and drops the last comma', () => {
    const note = joinParts([
      { name: 'README.md', text: '# Requirements\n' },
      { name: '02-two.md', text: part(section(2), rule('b', 2), proof('test_b'), '(b)-[:PROVED_BY]->(test_b),') },
      { name: '01-one.md', text: part(section(1), rule('a', 1), '(a)-[:PART_OF]->(section_1),') },
    ]);
    const lines = requirementsGraph(note).trim().split('\n').slice(2);
    assert.deepEqual(lines, [
      KINDS[0][1],
      section(1),
      section(2),
      KINDS[1][1],
      rule('a', 1),
      rule('b', 2),
      KINDS[2][1],
      proof('test_b'),
      KINDS[4][1],
      '(a)-[:PART_OF]->(section_1),',
      '(b)-[:PROVED_BY]->(test_b)',
    ]);
  });
});

describe('the split', () => {
  const note = `# R\n\n\`\`\`gql\n${[
    section(1),
    section(2),
    rule('a', 1),
    rule('b', 2),
    '// shared by both',
    proof('test_ab'),
    proof('test_loose'),
    "(q_1:Question {num: 'Q-01', slice: 1, text: 'Which?'}),",
    '(b)-[:PROVED_BY]->(test_ab),',
    '(a)-[:PROVED_BY]->(test_ab),',
    '(q_1)-[:BLOCKS]->(a)',
  ].join('\n')}\n\`\`\`\n`;

  test('gives each line its section, a test the lowest section it proves, and a comment the line after it', () => {
    const parts = Object.fromEntries(splitNote(note).map((p) => [p.name, p.lines]));
    assert.deepEqual(Object.keys(parts), ['01-part-1.md', '02-part-2.md', 'questions.md', 'tests.md']);
    assert.deepEqual(parts['01-part-1.md'], [
      section(1),
      rule('a', 1),
      '// shared by both',
      proof('test_ab'),
      '(a)-[:PROVED_BY]->(test_ab),',
    ]);
    assert.deepEqual(parts['02-part-2.md'], [section(2), rule('b', 2), '(b)-[:PROVED_BY]->(test_ab),']);
    assert.deepEqual(parts['questions.md'], [
      "(q_1:Question {num: 'Q-01', slice: 1, text: 'Which?'}),",
      '(q_1)-[:BLOCKS]->(a),',
    ]);
    assert.deepEqual(parts['tests.md'], [proof('test_loose')]);
  });

  test('of the joined parts gives the same parts again', () => {
    const files = splitFiles(note);
    const again = splitFiles(joinParts(Object.entries(files).map(([name, text]) => ({ name, text }))));
    assert.deepEqual(again, files);
  });

  test('of a graph joined in several blocks, as one past the reader’s limit is, gives the same parts again', () => {
    const files = splitFiles(note);
    const parts = Object.entries(files).map(([name, text]) => ({ name, text }));
    const joined = joinParts(parts, 200);
    assert.ok((joined.match(/^```gql$/gm) ?? []).length > 2, 'several blocks');
    assert.deepEqual(splitFiles(joined), files);
    const whole = (text) => {
      const g = read(requirementsBlocks(text)).graph('editor_requirements');
      return [[...g.nodes.values()].map((n) => n.props.id).sort(), g.edges.length];
    };
    assert.deepEqual(
      whole(joined),
      whole(joinParts(parts)),
      'the same graph, its links naming things of earlier blocks',
    );
  });
});

describe('the requirements at a commit', () => {
  /** A git that answers for one commit, holding `files` by path. */
  const gitOf = (files) => {
    const blobs = Object.keys(files);
    return (...args) => {
      if (args[0] === 'ls-tree' && args[1] === `c:${REQUIREMENTS_DIR}`) {
        const inside = blobs.filter((p) => p.startsWith(`${REQUIREMENTS_DIR}/`));
        if (!inside.length) throw new Error('not a tree');
        return inside
          .map((p) => `100644 blob ${blobs.indexOf(p).toString(16).padStart(4, '0')}\t${p.split('/').pop()}`)
          .join('\n');
      }
      if (args[0] === 'ls-tree') return files[args.at(-1)] === undefined ? '' : args.at(-1);
      if (args[0] === 'cat-file') return files[blobs[parseInt(args[2], 16)]];
      if (args[0] === 'show') return files[args[1].slice(2)];
      throw new Error(`not known: ${args.join(' ')}`);
    };
  };

  test('is the folder joined, else the one note, else the graph file, else nothing', () => {
    const folder = gitOf({
      [`${REQUIREMENTS_DIR}/README.md`]: '# R\n',
      [`${REQUIREMENTS_DIR}/01-one.md`]: part(section(1)),
      [FORMER_NOTE]: 'the old note',
    });
    assert.match(requirementsAt(folder, 'c'), /^# R\n\n```gql\n[\s\S]*section_1:Section[^\n]*\)\n```\n$/);
    assert.equal(requirementsAt(gitOf({ [FORMER_NOTE]: 'the note' }), 'c'), 'the note');
    assert.equal(requirementsAt(gitOf({ 'requirements/editor-requirements.gql': 'the graph' }), 'c'), 'the graph');
    assert.equal(requirementsAt(gitOf({}), 'c'), null);
  });

  test('reads a file once for many commits that share it', () => {
    let reads = 0;
    const git = gitOf({ [`${REQUIREMENTS_DIR}/01-one.md`]: part(section(1)) });
    const counted = (...args) => {
      if (args[0] === 'cat-file') reads += 1;
      return git(...args);
    };
    const blobs = new Map();
    requirementsAt(counted, 'c', blobs);
    requirementsAt(counted, 'c', blobs);
    assert.equal(reads, 1);
  });
});
