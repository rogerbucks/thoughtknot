// The limits on a graph from outside the vault (ES§77, outside_graph_limited). The cases across origins are in
// test/outside-graph-limited.test.js; this is the module's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limitOutside, looksLikePlace } from '../src/outside-graph.ts';

test('a value is a place when it is shaped like a path, a home folder or an address', () => {
  for (const v of ['/etc/x', '~/x', '../x', 'C:\\x', 'https://a.test', 'file:x'])
    assert.equal(looksLikePlace(v), true, v);
  for (const v of ['Ann', 'a/b', 'plain words']) assert.equal(looksLikePlace(v), false, v);
});

test('an INSERT item of things and links is kept, and a SET item is left out', () => {
  const kept = limitOutside("// graph: g\nINSERT\n(a:T {name: 'A'}),\n(a)-[:R]->(a)\n", 'plug-in');
  assert.deepEqual(kept.left, []);
  const set = limitOutside("// graph: g\n(a:T {name: 'A'}),\nSET a.name = 'B'\n", 'plug-in');
  assert.deepEqual(
    set.left.map((l) => l.why),
    ['items'],
  );
});
