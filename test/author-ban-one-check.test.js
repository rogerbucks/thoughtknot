// One core check refuses a line that declares an author or a provenance link. Every path a model writes through uses
// it (editor spec §77, author_ban_one_check; H-03). Names are compared after folding: case, and any mark between
// letters, such as `Soft_Ware_Agent`. Each part of a name with a source prefix is judged, such as `tk:Person`. The
// paths are an AI answer's changes, a text graph's answer and an edit through the Cowork script. So are the changes
// that code made from an export sends back.
// Not built yet: the kind tree (a kind declared under Person), and name identity's full folding. Both wait on their
// own requirements and on use_line (PR 2500), so this test is partial.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { declaresAuthor, declaresProvenance } from '../packages/core/src/author-ban.ts';
import { changesIn } from '../packages/core/src/ai-request.ts';
import { textGraphIn } from '../packages/core/src/text-to-graph.ts';
import { apply, propose } from '../packages/cowork/src/cowork.ts';
import { confirmExport, fromCode, planExport } from '../packages/core/src/export-code.ts';
import { CONFIRM, graphOf } from '../packages/core/test/export-code-fixtures.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUTHORS = ['Person', 'PERSON', 'per_son', 'Soft_Ware_Agent', 'Organisation', 'model', 'STEP'];
const PROVENANCE = ['HAD_PLAN', 'hadPlan', 'Was_Attributed_To', 'associated__with'];
const TEXT = 'Alice Smith joined.';
const answer = (kind, type = 'KNOWS') =>
  JSON.stringify({
    things: [
      { name: 'alice', kind, text: 'Alice Smith', quote: 'Alice Smith' },
      { name: 'other', kind: 'Employee', text: 'joined', quote: 'joined' },
    ],
    links: [{ from: 'alice', type, to: 'other', quote: 'Alice Smith joined' }],
  });
const textGraph = (kind, type) => textGraphIn(answer(kind, type), { text: TEXT, graph: 'notes', known: [], texts: [] });
const aiChange = (c) =>
  changesIn(JSON.stringify({ changes: [{ certainty: 'likely', reason: 'the text says so', ...c }] }));

describe('the one check folds a name before it judges it (author_ban_one_check)', () => {
  test('an author kind, however it is written, is refused; an ordinary kind is not', () => {
    for (const k of [...AUTHORS, 'tk:Person', 'Thing:Model']) assert.equal(declaresAuthor(k), true, k);
    for (const k of ['Employee', 'Personal_note', 'Modeller', 'Steps']) assert.equal(declaresAuthor(k), false, k);
  });

  test('a provenance link type, however it is written, is refused; an ordinary one is not', () => {
    for (const t of [...PROVENANCE, 'prov:had_plan']) assert.equal(declaresProvenance(t), true, t);
    for (const t of ['KNOWS', 'HAD', 'PLANNED']) assert.equal(declaresProvenance(t), false, t);
  });
});

describe('every path a model writes through uses it (author_ban_one_check)', () => {
  test('an AI answer’s change that adds an author kind or a provenance link is refused', () => {
    for (const kind of AUTHORS) {
      const got = aiChange({ op: 'add-thing', name: 'x', kind });
      assert.ok('unread' in got, `${kind}: ${JSON.stringify(got)}`);
    }
    for (const type of PROVENANCE) {
      const got = aiChange({ op: 'add-link', from: 'a', type, to: 'b' });
      assert.ok('unread' in got, `${type}: ${JSON.stringify(got)}`);
    }
    assert.ok(Array.isArray(aiChange({ op: 'add-thing', name: 'x', kind: 'Employee' })));
  });

  test('a text graph’s answer that holds an author kind or a provenance link is refused', () => {
    for (const kind of AUTHORS) assert.ok('unread' in textGraph(kind), kind);
    for (const type of PROVENANCE) assert.ok('unread' in textGraph('Employee', type), type);
    assert.ok(!('unread' in textGraph('Employee', 'KNOWS')));
  });

  test('an edit through the Cowork script that adds one is never written', () => {
    const note =
      "---\nclassification: Public\n---\n```gql\n// graph: g\n(a:Thing {name: 'A'}),\n(b:Thing {name: 'B'})\n```\n";
    for (const ask of [
      { do: 'new', text: 'Someone', kind: 'Per_son' },
      { do: 'link', from: 'a', to: 'b', type: 'Had_Plan' },
    ]) {
      const made = propose(note, ask);
      const done = 'approve' in made ? apply(note, ask, made.approve) : made;
      assert.ok(!('write' in done), `${JSON.stringify(ask)}: ${JSON.stringify(done)}`);
    }
  });

  test('changes that code made from an export sends back are refused when one declares an author', () => {
    const g = graphOf();
    const record = confirmExport(planExport('mailer', g), g, CONFIRM);
    const back = (gql) =>
      fromCode(record, {
        kind: 'changes',
        id: 'from-code-1',
        at: '2026-11-30T10:00:00Z',
        changes: [{ op: 'add', gql }],
      });
    for (const gql of [
      '(me:Person)',
      "(me:Soft_Ware_Agent {name: 'x'})",
      '(me:Thing&Model)',
      '(a)-[:WAS_ATTRIBUTED_TO]->(me)',
      '(a)-[:hadPlan]->(p)',
    ])
      assert.equal(back(gql).kind, 'refused', gql);
    assert.equal(back("(n:Employee {name: 'Person'})").kind, 'proposal', 'a name in a text is not a kind');
  });

  test('neither reader keeps a list of its own', () => {
    for (const f of ['packages/core/src/ai-request.ts', 'packages/core/src/text-to-graph.ts']) {
      const text = readFileSync(join(ROOT, f), 'utf8').toLowerCase();
      assert.doesNotMatch(text, /'softwareagent'|'had_plan'/, f);
    }
  });
});
