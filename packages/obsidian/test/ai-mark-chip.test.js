// The AI mark in the note's own editor (editor spec ES§77, ai_mark_chip and ai_mark_kept). In Source mode a mark is drawn
// as a small chip with a sign and words, and a bar beside the lines it covers. On the caret's line it stays as typed.
// A person's own edit to a marked line changes the mark to its edited form, as its own step; nothing else does.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { build, load } from './host/load-plugin.js';
import { cmState, cmView, editorLivePreviewField, editorInfoField } from './host/fake-obsidian.js';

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

const ownExtension = (env) => (env.state.editorExtensions ?? []).filter((e) => !e?.listener);

/** An editor state with the caret after `at`, in Source mode unless `livePreview`. */
function editorState(env, doc, at, livePreview = false) {
  return cmState.EditorState.create({
    doc,
    selection: { anchor: doc.indexOf(at) + at.length },
    extensions: [
      editorLivePreviewField.init(() => livePreview),
      editorInfoField.init(() => ({ file: { path: 'Team.md' } })),
      ...ownExtension(env),
    ],
  });
}

/** Every decoration the editor would draw: where it starts and ends, and its spec. */
function decorations(state) {
  const out = [];
  for (const source of state.facet(cmView.EditorView.decorations)) {
    const set = typeof source === 'function' ? null : source;
    set?.between(0, state.doc.length, (from, to, deco) => out.push({ from, to, spec: deco.spec }));
  }
  return out;
}

const chips = (state) => decorations(state).filter((d) => d.spec.widget?.constructor?.name === 'AiChip');
const bars = (state) => decorations(state).filter((d) => d.spec.class === 'thoughtknot-ai-group');

// ai_mark_chip
test('a mark is drawn as a chip with a sign and words, never colour alone, with a bar over the lines it covers', async () => {
  const env = await load({});
  try {
    const state = editorState(env, NOTE, '# Team');
    const [chip] = chips(state);
    assert.ok(chip, 'the mark is a chip');
    assert.equal(chip.from, NOTE.indexOf(MARK));
    assert.equal(chip.to, NOTE.indexOf(MARK) + MARK.length, 'it stands for the whole comment');
    const dom = chip.spec.widget.toDOM();
    assert.equal(dom.querySelector('.thoughtknot-ai-chip-sign').textContent, '✦', 'a sign');
    assert.equal(dom.querySelector('.thoughtknot-ai-chip-words').textContent, 'Made by AI', 'and words');
    assert.equal(dom.querySelector('.thoughtknot-ai-chip-detail').textContent, 'claude-opus-5-5, 29 Nov 2026');
    assert.match(
      dom.getAttribute('aria-label'),
      /Made by AI\. claude-opus-5-5, 29 Nov 2026/,
      'one sentence for a screen reader',
    );
    // the bar is on the mark's own line and the lines under it that the mark covers
    assert.equal(bars(state).length, 3, 'the mark line and the two lines under it');
    // Live Preview draws the block as a card: no chips here
    const card = editorState(env, NOTE, '# Team', true);
    assert.equal(chips(card).length + bars(card).length, 0);
  } finally {
    env.uninstall();
  }
});

// ai_mark_chip
test('on the caret line the mark is shown as typed, so it can be read and edited', async () => {
  const env = await load({});
  try {
    assert.deepEqual(chips(editorState(env, NOTE, MARK)), []);
    assert.equal(chips(editorState(env, NOTE, "(alice:Employee {name: 'Alice'}),")).length, 1);
  } finally {
    env.uninstall();
  }
});

// ai_mark_chip: an edited line is told by another sign and other words
test('a mark of a line edited since is a chip of its own, with another sign and words', async () => {
  const env = await load({});
  try {
    const edited = NOTE.replace(MARK, '// edited, from AI: claude-opus-5-5, 29 Nov 2026');
    const [chip] = chips(editorState(env, edited, '# Team'));
    const dom = chip.spec.widget.toDOM();
    assert.equal(dom.querySelector('.thoughtknot-ai-chip-sign').textContent, '✎');
    assert.equal(dom.querySelector('.thoughtknot-ai-chip-words').textContent, 'Edited, from AI');
    assert.ok(dom.classList.contains('is-edited'));
  } finally {
    env.uninstall();
  }
});
