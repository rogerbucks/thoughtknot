// The mark a line keeps once an AI made it (editor spec ES§77, ai_mark_kept). One reserved comment, in one exact form,
// goes on the first line of what an AI made. A hand edit changes it to the edited form. The block still reads with it.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import gs from '@thoughtknot/graph-spec';
import { gqlSpans } from '../src/blocks.ts';
import { aiMarkText, marksOfNote, markDate, markEdited, readAiMark, withAiMark, withoutMark } from '../src/ai-mark.ts';
import { lineFromProposal } from '../src/line-to-gql-ai.ts';

const fence = (lines) => ['# Team', '', '```gql', ...lines, '```', ''].join('\n');
const GRAPH = ['// graph: team', "(alice:Employee {name: 'Alice'}),"];
const MARK = '// by AI: claude-opus-5-5, 29 Nov 2026';
/** Whether the library reads the first data block of the note. */
const reads = (note) => !gs.checkSyntax(gqlSpans(note)[0].text);

describe('ai_mark_kept', () => {
  test('the mark is in one exact form, from the model and the day of the send', () => {
    assert.equal(aiMarkText('claude-opus-5-5', '2026-11-29T23:30:00Z'), MARK);
    assert.equal(
      aiMarkText('claude-opus-5-5', new Date('2026-12-02T00:00:00Z')),
      '// by AI: claude-opus-5-5, 2 Dec 2026',
    );
    assert.equal(markDate('not a date'), '');
    // a host that does not know the model says so; a comma in the id cannot break the form
    assert.equal(aiMarkText('', '2026-11-29T00:00:00Z'), '// by AI: unknown model, 29 Nov 2026');
    assert.match(aiMarkText('a, b', '2026-11-29T00:00:00Z'), /^\/\/ by AI: a b, 29 Nov 2026$/);
  });

  test('a mark is read back from the end of a line or from a line of its own, and nothing else is one', () => {
    assert.deepEqual(
      { ...readAiMark(`(bob) ${MARK}`), at: undefined },
      { kind: 'ai', model: 'claude-opus-5-5', date: '29 Nov 2026', text: MARK, own: false, at: undefined },
    );
    assert.equal(readAiMark(`  ${MARK}`)?.own, true);
    assert.equal(readAiMark('// edited, from AI: claude-opus-5-5, 29 Nov 2026')?.kind, 'edited');
    assert.equal(readAiMark('// by AI: claude-opus-5-5'), null, 'no date');
    assert.equal(readAiMark('// a note by AI: x, 29 Nov 2026'), null);
    assert.equal(withoutMark(`(bob) ${MARK}`), '(bob)');
    assert.equal(withoutMark(`  ${MARK}`), '');
  });

  test('the mark goes on the first line of an answer, and the block still reads with it', () => {
    const note = fence([...GRAPH, "(bob:Employee {name: 'Bob'}),", '(alice)-[:MANAGES]->(bob)']);
    const line = note.split('\n').indexOf("(bob:Employee {name: 'Bob'}),");
    const marked = withAiMark(note, line, MARK);
    assert.ok(reads(marked), 'the library reads the block with the mark');
    const lines = marked.split('\n');
    assert.equal(lines.filter((l) => l.includes('by AI')).length, 1, 'one mark for the group, not one for each line');
    // the library reads a comment after a space at a line's end (comment_after_space), so the mark goes there
    assert.equal(lines[line], `(bob:Employee {name: 'Bob'}), ${MARK}`);
    assert.equal(lines.length, note.split('\n').length, 'no line is added');
    // a line that has a mark is left alone
    assert.equal(withAiMark(marked, line, MARK), marked);
  });

  test('the mark covers the group: the lines under it, up to a blank line or a comment', () => {
    const note = fence([...GRAPH, MARK, "(bob:Employee {name: 'Bob'}),", '(alice)-[:MANAGES]->(bob)']);
    const [m] = marksOfNote(note);
    const first = note.split('\n').indexOf(MARK);
    assert.equal(m.line, first);
    assert.deepEqual(m.covers, [first + 1, first + 2]);
  });

  test('a hand edit to a marked line changes the mark to the edited form, and an edit elsewhere or to the mark alone does not', () => {
    const note = fence([...GRAPH, MARK, "(bob:Employee {name: 'Bob'})"]);
    const edited = note.replace("name: 'Bob'", "name: 'Robert'");
    const out = markEdited(note, edited);
    assert.ok(out?.includes('// edited, from AI: claude-opus-5-5, 29 Nov 2026'));
    assert.ok(!out?.includes('// by AI'));
    assert.ok(out?.includes("name: 'Robert'"));
    // an edit to another line leaves the mark as it is
    assert.equal(markEdited(note, note.replace("name: 'Alice'", "name: 'Alicia'")), null);
    // a line added above moves the marked line and changes nothing of it
    assert.equal(markEdited(note, note.replace('// graph: team', '// graph: team\n(carol:Employee),')), null);
    // changing only the mark's own words is not an edit of the line
    assert.equal(markEdited(note, note.replace('29 Nov 2026', '30 Nov 2026')), null);
    // one already edited stays so
    assert.equal(markEdited(out, out.replace("'Robert'", "'Rob'")), null);
  });

  test('a mark at the end of a line is changed by an edit as well', () => {
    const note = fence([...GRAPH, `(bob:Employee {name: 'Bob'}) ${MARK}`]);
    const out = markEdited(note, note.replace("name: 'Bob'", "name: 'Rob'"));
    assert.match(out ?? '', /\(bob:Employee \{name: 'Rob'\}\) \/\/ edited, from AI: claude-opus-5-5, 29 Nov 2026/);
  });

  test('an answer put on a loose line takes the mark on its first line only when one is given', () => {
    const typed = 'Alice manages Bob and Carol';
    const note = fence([...GRAPH, typed]);
    const line = note.split('\n').indexOf(typed);
    const proposal = {
      graph: 'team',
      changes: [
        { id: 'a', op: 'add', gql: "(bob:Employee {name: 'Bob'})" },
        { id: 'b', op: 'add', gql: "(carol:Employee {name: 'Carol'})" },
        { id: 'c', op: 'add', gql: '(alice)-[:MANAGES]->(bob)' },
      ],
    };
    const plain = lineFromProposal(note, line, proposal);
    assert.ok(!plain.refused && !plain.note.includes('by AI'));
    const marked = lineFromProposal(note, line, proposal, MARK);
    assert.ok(marked.note, JSON.stringify(marked));
    assert.equal(marked.gql, plain.gql, 'what the review shows is the GQL, as before');
    assert.equal(marked.note.split('\n').filter((l) => l.includes('by AI')).length, 1);
    assert.ok(reads(marked.note));
    assert.equal(
      marked.note.split('\n')[line],
      `(bob:Employee {name: 'Bob'}), ${MARK}`,
      'at the end of the first line of the answer',
    );
  });
});
