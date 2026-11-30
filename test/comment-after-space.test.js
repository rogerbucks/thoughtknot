// Editor spec §77, comment_after_space: // starts a comment only at the start of a line or after a space. It is never
// a comment inside a quoted value or straight after a colon, so web addresses and ni:/// hashes are safe. A GQL line
// may end with such a comment. The GQL reader, the plain notation's reader and the reading for drawing all keep it.
// The Python readers are held to the same in python/graph_spec/tests/test_gql_profile_drawn.py.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readNote } from '../packages/core/src/drawing.ts';

const require = createRequire(import.meta.url);
const gs = require('../packages/graph-spec/src/graph-spec-check.js');
const N = require('../packages/graph-spec/src/reader/notation.js');

/** Each thing a GQL block reads to, as its properties. */
function things(block) {
  const store = new gs.Store();
  store.apply(block);
  return [...store.graph('g').nodes.values()].map((n) => n.props);
}

describe('a GQL line', () => {
  test('may end with a comment after a space, which is dropped', () => {
    assert.deepEqual(things("// graph: g\n(a:T {name: 'A'}) // the first"), [{ id: 'a', name: 'A' }]);
    assert.deepEqual(things("// graph: g\n(a:T {name: 'A'})\t// after a tab"), [{ id: 'a', name: 'A' }]);
  });

  test('a comment after a space is no part of the next pattern, and the missing comma goes before it', () => {
    const block = '// graph: g\n(a:T) // the first\n(b:T)';
    const store = new gs.Store();
    store.apply(block);
    assert.deepEqual(
      [...store.graph('g').nodes.values()].map((n) => n.props.id),
      ['a', 'b'],
    );
    assert.equal(store.corrected(block), '// graph: g\n(a:T), // the first\n(b:T)');
  });

  test('a // inside a quoted value is text, not a comment', () => {
    assert.deepEqual(things("// graph: g\n(a:T {u: 'https://example.org // x', h: 'ni:///sha-256;abc'})"), [
      { id: 'a', u: 'https://example.org // x', h: 'ni:///sha-256;abc' },
    ]);
  });

  test('a // straight after code is refused as GN103, whose fix adds a space before it', () => {
    assert.throws(
      () => new gs.Store().apply('// graph: g\n(a:T)// the first'),
      (e) =>
        e instanceof gs.ProfileError &&
        e.code === 'GN103' &&
        e.line === 2 &&
        e.msg === gs.COMMENT_RULE &&
        e.fix === 'add a space before //',
    );
  });
});

describe('a line of the plain notation', () => {
  /** The things a Things block of the notation reads to, with the codes of its problems. */
  const read = (line) => {
    const r = N.readNotation(`// graph: g · format 2\n${line}`);
    return { things: r.things.map((t) => [t.name, { ...t.props }]), codes: r.problems.map((p) => p.code) };
  };

  test('may end with a comment after a space', () => {
    assert.deepEqual(read('Alice is a Person // a friend'), {
      things: [['Alice', {}]],
      codes: [],
    });
  });

  test('keeps a // straight after a colon, so a web address is safe', () => {
    const { things: found, codes } = read('Alice with site: https://example.org');
    assert.deepEqual(codes, []);
    assert.deepEqual(found[0][1].site, ['link', 'https://example.org']);
  });

  test('a // straight after other code is GN103', () => {
    assert.deepEqual(read('Alice is a Person// a friend').codes, ['GN103']);
  });
});

describe('the reading for drawing', () => {
  test('reads a comment after a space with no warning', () => {
    const { graphs, problems } = readNote(["// graph: g\n(a:T {name: 'A'}), // the first\n(b:T {name: 'B'})"]);
    assert.deepEqual(
      graphs.get('g').boxes.map((b) => b.key),
      ['a', 'b'],
    );
    assert.deepEqual(problems, []);
  });

  test('draws the code before a // straight after it, with one warning whose fix adds the space', () => {
    const line = "(a:T {name: 'A'}),// the first";
    const { graphs, problems } = readNote([`// graph: g\n${line}\n(b:T {name: 'B'})`]);
    assert.deepEqual(
      graphs.get('g').boxes.map((b) => b.key),
      ['a', 'b'],
    );
    assert.deepEqual(
      problems.map((p) => [p.severity, p.line, p.code, p.fix, p.fixTitle]),
      [['warning', 2, 'GN103', 'add a space before //', 'Add a space before //']],
    );
    const at = line.indexOf('//');
    assert.deepEqual(problems[0].span, { line: 1, character: at, end: at + 2 });
    assert.deepEqual(problems[0].replace, { written: '//', with: [' //'] });
  });
});
