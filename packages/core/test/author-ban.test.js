// The author ban's own answers, one at a time (editor spec §77, author_ban_one_check). The paths it guards are proved
// together in test/author-ban-one-check.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { additionDeclaresAuthor, declaresAuthor, declaresProvenance, declaresUnderAuthor } from '../src/author-ban.ts';

test('an author kind or a provenance link is refused, an ordinary one is not', () => {
  assert.equal(declaresAuthor('tk:Person'), true);
  assert.equal(declaresAuthor('Employee'), false);
  assert.equal(declaresProvenance('Had_Plan'), true);
  assert.equal(declaresProvenance('KNOWS'), false);
});

test('a SUBKIND_OF link joins an author kind only when one end is an author kind', () => {
  assert.equal(declaresUnderAuthor('SUBKIND_OF', 'Employee', 'Person'), true);
  assert.equal(declaresUnderAuthor('SUBKIND_OF', 'Employee', 'Staff'), false);
  assert.equal(declaresUnderAuthor('KNOWS', 'Employee', 'Person'), false);
});

test('a kind the given tree holds under an author kind is refused, and a loop ends', () => {
  const tree = { Employee: ['Staff'], Staff: ['Person'], A: ['B'], B: ['A'] };
  const broader = (k) => tree[k] ?? [];
  assert.equal(declaresAuthor('Employee', broader), true);
  assert.equal(declaresAuthor('A', broader), false);
});

test('a GQL addition with a SUBKIND_OF link under an author kind is refused', () => {
  assert.equal(additionDeclaresAuthor('(Employee)-[:SUBKIND_OF]->(Person)'), true);
  assert.equal(additionDeclaresAuthor('(Employee)-[:SUBKIND_OF]->(Staff)'), false);
});
