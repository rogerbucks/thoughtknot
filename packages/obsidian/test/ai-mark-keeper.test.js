// A hand edit to a marked line changes its mark (editor spec ES§77, ai_mark_kept). A person's own edit to a line an AI made
// changes its mark to the edited form, as its own step. Nothing else does: not an accepted offer, not an edit elsewhere.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { build, load, until } from './host/load-plugin.js';

before(() => build());

const MARK = '// by AI: claude-opus-5-5, 29 Nov 2026';
const NOTE = [
  '# Team',
  '',
  '```gql',
  '// graph: team',
  "(alice:Employee {name: 'Alice'}),",
  MARK,
  "(bob:Employee {name: 'Bob'}),",
  '(alice)-[:MANAGES]->(bob)',
  '```',
  '',
].join('\n');

/** An update of the note's own editor, as a person's typing made it, and where the editor is told to dispatch. */
function typing(before, after, event, dispatched) {
  const doc = { toString: () => after };
  const view = { state: { doc: { ...doc, line: (n) => lineOf(after, n) } }, dispatch: (spec) => dispatched.push(spec) };
  view.state.doc.toString = () => after;
  return {
    docChanged: true,
    startState: { doc: { toString: () => before } },
    state: view.state,
    view,
    transactions: [{ isUserEvent: (e) => e === event }],
    changes: { iterChanges: () => {} },
  };
}
/** The 1-based line of a text, as the editor's document gives it. */
function lineOf(text, n) {
  const lines = text.split('\n');
  const from = lines.slice(0, n - 1).reduce((a, l) => a + l.length + 1, 0);
  return { from, to: from + (lines[n - 1] ?? '').length };
}

// ai_mark_kept
test('a person editing a marked line changes its mark to the edited form, as its own step; other changes leave it', async () => {
  const env = await load({});
  try {
    const dispatched = [];
    const after = NOTE.replace("name: 'Bob'", "name: 'Robert'");
    for (const listener of env.state.listeners) listener(typing(NOTE, after, 'input.type', dispatched));
    assert.deepEqual(dispatched, [], 'not while the editor is updating');
    await until(() => dispatched.length > 0);
    assert.equal(dispatched.length, 1);
    const [{ changes, annotations }] = dispatched;
    assert.equal(changes.length, 1);
    assert.equal(changes[0].insert, '// edited, from AI: claude-opus-5-5, 29 Nov 2026');
    assert.equal(annotations.value, 'input.mark', 'its own step, so one undo takes back only it');
    // an accepted offer, or a change another tool made, is not a person's edit
    const more = [];
    for (const listener of env.state.listeners) listener(typing(NOTE, after, 'input.convert', more));
    // typing in a line the mark is not for leaves it
    for (const listener of env.state.listeners)
      listener(typing(NOTE, NOTE.replace("name: 'Alice'", "name: 'Alicia'"), 'input.type', more));
    // then a person's edit, last: a change wrongly made for either above would have come before it
    for (const listener of env.state.listeners) listener(typing(NOTE, after, 'input.paste', more));
    await until(() => more.length > 0);
    assert.equal(more.length, 1, "only the person's own edit changed the mark");
  } finally {
    env.uninstall();
  }
});
