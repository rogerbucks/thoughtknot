// A comment after code on its line (spec §3, and editor spec §77, comment_after_space). // starts a comment at the
// start of a line or after a space, so a line may end with one. Straight after code it is no comment: checking
// refuses it, with a problem that names the rule and its fix (§4, "Problems in place"). The Python reader says the
// same words: python/graph_spec/tests/test_gql_profile_drawn.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const gs = createRequire(import.meta.url)('../src/graph-spec-check.js');

test('checking reads a comment after a space, and refuses one straight after code, naming the rule and its fix', () => {
  assert.doesNotThrow(() => new gs.Store().apply("// graph: g\n(a:T {name: 'A'}), // the first\n(b:T)"));
  const block = "// graph: g\n(a:T {name: 'A'}),// the first\n(b:T {name: 'B // not a comment'})";
  assert.throws(
    () => new gs.Store().apply(block),
    (e) =>
      e instanceof gs.ProfileError &&
      e.line === 2 &&
      e.msg === 'a comment after code needs a space before it: // also occurs inside values, such as ni:/// hashes' &&
      e.fix === 'add a space before //',
  );
});

test('a // inside a string is text, not a comment', () => {
  assert.doesNotThrow(() => new gs.Store().apply("// graph: g\n(a:T {name: 'ni:///sha-256;abc // x'})"));
});
