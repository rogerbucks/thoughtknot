// test_record_follows_rule (editor spec §77). When a rule's words change, each written test of the old words is
// marked partial again in the same change. So a met rule is never shown for words no test has proved. The check is
// scripts/check-requirements-flips.mjs, which CI runs on every pull request against its merge base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refusedChanges } from '../scripts/check-requirements-flips.mjs';
import { REQUIREMENTS, auditRequirements } from '../scripts/check-requirements.mjs';
import { existsSync } from 'node:fs';
import { path, read } from './repository/repo.js';
import { readRequirements } from '../scripts/requirements-files.mjs';

const FIXTURE = [
  "(follow_rule:Requirement {section: '1', slice: 1, level: 'must', rule: 'The fixture must hold for every note.'}),",
  "(follow_other:Requirement {section: '1', slice: 1, level: 'must', rule: 'The other fixture must hold.'}),",
  "(test_follow_a:Test {proves: 'the fixture holds', file: 'packages/core/test/follow-a.test.js', where: 'repo', status: 'written'}),",
  "(test_follow_b:Test {proves: 'the fixture holds too', file: 'packages/core/test/follow-b.test.js', where: 'repo', status: 'written'}),",
  "(test_follow_other:Test {proves: 'the other holds', file: 'packages/core/test/follow-c.test.js', where: 'repo', status: 'written'}),",
].join('\n');
const LINKS = [
  '(follow_rule)-[:PROVED_BY]->(test_follow_a),',
  '(follow_rule)-[:PROVED_BY]->(test_follow_b),',
  '(follow_other)-[:PROVED_BY]->(test_follow_other),',
  '',
].join('\n');
const base = () => readRequirements().replace('// ── Links ──\n', `${FIXTURE}\n// ── Links ──\n${LINKS}`);
const edit = (text, from, to) => {
  assert.ok(text.includes(from), `the copy holds ${from}`);
  return text.replace(from, to);
};
const replan = (text, id) => {
  const line = text.split('\n').find((l) => l.startsWith(`(${id}:Test {`));
  return edit(text, line, line.replace("status: 'written'", "status: 'planned'"));
};
const replanPartial = (text, id) => {
  const line = text.split('\n').find((l) => l.startsWith(`(${id}:Test {`));
  return edit(text, line, line.replace("status: 'written'", "status: 'partial'"));
};
const reworded = () => edit(base(), 'must hold for every note', 'must hold for every note and every block');
const check = (head) => refusedChanges(base(), head, { exists: () => true, named: 'Reword follow_rule' });
// the fixture files exist as well as the repository's own, so only the fixtures' own problems show
const exists = (rel) => /follow-[abc]\.test\.js$/.test(rel) || existsSync(path(rel));
const kinds = (problems) => problems.map((p) => [p.kind, p.id]);

test('test_record_follows_rule > a reworded rule whose written tests stay written is refused, naming each test', () => {
  const problems = check(reworded());
  assert.deepEqual(kinds(problems), [
    ['still-proving', 'test_follow_a'],
    ['still-proving', 'test_follow_b'],
  ]);
  assert.match(problems[0].message, /follow_rule, was reworded\. Mark it partial in the same change/);
});

test('test_record_follows_rule > marking only some of them planned again still names the rest', () => {
  assert.deepEqual(kinds(check(replan(reworded(), 'test_follow_a'))), [['still-proving', 'test_follow_b']]);
});

test('test_record_follows_rule > marking each planned again in the same change is accepted, though a test moved back', () => {
  assert.deepEqual(check(replan(replan(reworded(), 'test_follow_a'), 'test_follow_b')), []);
});

test('test_record_follows_rule > a reworded rule whose tests are marked partial passes the flips check and the audit alike', () => {
  const head = replanPartial(replanPartial(reworded(), 'test_follow_a'), 'test_follow_b');
  assert.deepEqual(check(head), []);
  assert.deepEqual(auditRequirements(head, { exists }), []);
});

test('test_record_follows_rule > a reworded rule whose tests are marked planned is accepted by the flips check, but the audit refuses while the file exists', () => {
  const head = replan(replan(reworded(), 'test_follow_a'), 'test_follow_b');
  assert.deepEqual(check(head), []);
  const audit = auditRequirements(head, { exists });
  assert.deepEqual(
    audit.map((p) => [p.kind, p.id]),
    [
      ['status', 'test_follow_a'],
      ['status', 'test_follow_b'],
    ],
  );
});

test('test_record_follows_rule > a test moved back with no reworded rule is still refused', () => {
  assert.deepEqual(kinds(check(replan(base(), 'test_follow_a'))), [['flip-back', 'test_follow_a']]);
  const other = replan(reworded(), 'test_follow_other');
  assert.ok(kinds(check(other)).some(([k, id]) => k === 'flip-back' && id === 'test_follow_other'));
});

test('test_record_follows_rule > a rule left as it was keeps its written tests, and other fields may change', () => {
  assert.deepEqual(check(base()), []);
  assert.deepEqual(
    check(edit(base(), "(follow_rule:Requirement {section: '1'", "(follow_rule:Requirement {section: '9'")),
    [],
  );
});

test('test_record_follows_rule > the real copy holds the rule and its test', () => {
  const real = readRequirements();
  assert.match(real, /\(test_record_follows_rule\)-\[:PROVED_BY\]->\(test_test_record_follows_rule\)/);
});
