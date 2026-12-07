// Changes sent back from code are held to the author ban (ES§77, author_ban_one_check). So is every path a model
// writes through. A kind declared under an author kind is refused. So is an ElementType renamed to one, or named by
// an escape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmExport, fromCode, planExport } from '../src/export-code.ts';
import { graphOf, CONFIRM } from './export-code-fixtures.js';

const KINDS = `// graph: kinds
(t_person:ElementType {name: 'Person'}),
(t_staff:ElementType {name: 'Staff'})`;

const record = () => {
  const g = graphOf(KINDS);
  return confirmExport(planExport('kinds', g), g, CONFIRM);
};
const back = (changes) => fromCode(record(), { kind: 'changes', id: 'c1', at: '2026-12-07T10:00:00Z', changes });

test('a link joining a kind to a kind the graph names Person is refused, by the ids alone', () => {
  assert.equal(back([{ op: 'add', gql: '(t_staff)-[:SUBKIND_OF]->(t_person)' }]).kind, 'refused');
  assert.equal(back([{ op: 'add', gql: '(t_staff)-[:SUBKIND_OF]->(t_staff)' }]).kind, 'proposal');
});

test('renaming a kind of the graph to Person is refused; another name is proposed', () => {
  assert.equal(back([{ op: 'set', thing: 't_staff', key: 'name', value: "'Person'" }]).kind, 'refused');
  assert.equal(back([{ op: 'set', thing: 't_staff', key: 'name', value: "'Pers\\u006fn'" }]).kind, 'refused');
  assert.equal(back([{ op: 'set', thing: 't_staff', key: 'name', value: "'Crew'" }]).kind, 'proposal');
});

test('an ElementType named by an escape is judged as the reader decodes it', () => {
  const gql = "(t:ElementType {name: 'Pers\\u006fn'})";
  assert.equal(back([{ op: 'add', gql }]).kind, 'refused');
  assert.equal(back([{ op: 'add', gql: "(t:ElementType {name: 'Crew'})" }]).kind, 'proposal');
});
