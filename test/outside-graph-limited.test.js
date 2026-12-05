// A graph from outside the vault is read with no source resolved and every named place refused. It may bring things
// and links only (editor spec §77, outside_graph_limited). Outside means a plug-in, a repository or a parcel.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { limitOutside, readOutside } from '../packages/core/src/outside-graph.ts';
import { readSource } from '../packages/core/src/sources.ts';
import { repoGraphProposal } from '../packages/core/src/github-repo-extract.ts';

const GOOD = "// graph: g\n(a:Thing {name: 'A'}),\n(b:Thing {name: 'B'}),\n(a)-[:KNOWS]->(b)\n";
const plug = (text) => ({ source: { graph: 'g', kind: 'plugin', scheme: 'x', target: 't', block: 0 }, text });

describe('a graph from outside brings things and links only (outside_graph_limited)', () => {
  test('things and links are read, whatever the origin', () => {
    for (const origin of ['plug-in', 'repository', 'parcel']) {
      const r = readOutside(GOOD, origin);
      assert.equal(r.left.length, 0, origin);
      assert.equal(r.reading.graphs.get('g')?.boxes.length, 2, origin);
    }
  });

  test('a block that draws FROM a place is not read, and nothing is fetched or resolved', () => {
    const r = readOutside('// graph: g · FROM Graphs/other.gql\n', 'repository');
    assert.deepEqual(r.texts, []);
    assert.equal(r.left[0].why, 'source');
    assert.equal(readOutside('// graph: g · FROM sample:trip\n', 'plug-in').left[0].why, 'source');
  });

  test('a use line, and a notation block that is not things, is refused', () => {
    const kinds = '// graph: g · Kinds · format 2\nuse finance@1\n';
    assert.equal(limitOutside(kinds, 'parcel').left[0].why, 'source');
    for (const block of ['Lists', 'Looks', 'Questions', 'Layout'])
      assert.equal(limitOutside(`// graph: g · ${block} · format 2\nx\n`, 'parcel').left[0].why, 'layer', block);
  });

  test('a schema, a style and a step are not things and links, so they are left out', () => {
    for (const head of ['// graph: g · SCHEMA s', '// graph: g · STYLE g', '// graph: g · QUERY step s'])
      assert.equal(limitOutside(`${head}\n(a:T)\n`, 'plug-in').left[0].why, 'layer', head);
  });

  test('SET and MATCH items are left out, and the things and links beside them stay', () => {
    const r = readOutside(`${GOOD.trimEnd()},\nSET a.name = 'X'\n`, 'plug-in');
    assert.deepEqual(
      r.left.map((l) => l.why),
      ['items'],
    );
    assert.equal(r.reading.graphs.get('g')?.boxes.length, 2);
  });

  test('every named place is refused: by a property name or by a value shaped like a place', () => {
    const named = [
      "(a:DataSet {file: 'sales.csv'})",
      "(a:Thing {Icon: 'x.svg'})",
      "(a:Thing {text: '/etc/passwd'})",
      "(a:Thing {text: '../../secret'})",
      "(a:Thing {text: 'https://example.com/x'})",
      "(a:Thing {text: 'C:\\\\Users\\\\me'})",
      "(a:Thing {text: '~/notes'})",
    ];
    for (const item of named) {
      const r = readOutside(`// graph: g\n${item},\n(b:Thing {name: 'B'})\n`, 'repository');
      assert.deepEqual(
        r.left.map((l) => l.why),
        ['place'],
        item,
      );
      assert.equal(r.reading.graphs.get('g')?.boxes.length, 1, item);
    }
  });

  test('what was left out is said by block and line, and never holds the place', () => {
    const r = readOutside("// graph: g\n(a:DataSet {file: '/srv/private/sales.csv'})\n", 'plug-in');
    assert.match(r.left[0].said, /Block 1, line 2/);
    assert.doesNotMatch(JSON.stringify(r.left), /srv|private|sales/);
  });

  test('a plug-in’s source is read the same way', () => {
    const read = readSource(plug('').source, { found: 'x', text: `${GOOD}// graph: h · FROM a.gql\n` });
    assert.ok('reading' in read, 'read');
    assert.equal(read.reading.graphs.get('g')?.boxes.length, 2);
    const refused = readSource(plug('').source, { found: 'x', text: "// graph: g\n(a:T {file: 'x.csv'})\n" });
    assert.equal(refused.left?.[0].why, 'place');
  });

  test('a repository proposes nothing from a place or a source', () => {
    const note = "```gql\n// graph: g\n(z:Thing {name: 'Z'})\n```\n";
    const file = (text) => [{ path: 'a.md', text: `\`\`\`gql\n${text}\`\`\`\n` }];
    const some = repoGraphProposal(note, 'g', file(GOOD));
    assert.ok('proposal' in some);
    const bad = repoGraphProposal(note, 'g', file("// graph: g\n(q:T {url: 'https://x.test'})\n"));
    assert.ok(!('proposal' in bad) || !JSON.stringify(bad.proposal).includes('x.test'));
  });
});
