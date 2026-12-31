// proves: core_logic
import assert from 'node:assert/strict';
import test from 'node:test';
import { hideEmbeds } from '../src/embed-privacy.mjs';
import { EMBED_VIEWS, readEmbed, writeEmbed } from '../web/note-embed-line.js';

test('a line that shows a note reads back as it was written, and has an id and a view and nothing else', () => {
  for (const as of EMBED_VIEWS) {
    const line = writeEmbed({ id: 'note-1.a:b_2', as });
    assert.deepEqual(readEmbed(line), { id: 'note-1.a:b_2', as });
    assert.equal(line.includes('\n'), false);
  }
  assert.equal(writeEmbed({ id: 'n1', as: 'table', title: 'Secret' }), '[Shown here: table](tk:note/n1?as=table)');
  assert.throws(() => writeEmbed({ id: 'a) b', as: 'table' }));
  assert.throws(() => writeEmbed({ id: 'n1', as: 'spiral' }));
});

test('text that is not a whole known line stays text', () => {
  for (const line of [
    '',
    null,
    'See [Shown here: table](tk:note/n1?as=table)',
    '[Shown here: spiral](tk:note/n1?as=spiral)',
    '[Shown here: table](tk:note/n1)',
    '[A page](https://example.com)',
  ])
    assert.equal(readEmbed(line), null, String(line));
});

test('a line is hidden however it was written, also inside JSON that is kept as text', () => {
  const store = { get: () => null, list: () => [] };
  const hide = (text) => hideEmbeds({ result: { text } }, { scope: null, store }).result.text;
  for (const line of [
    '[My "bank" table](tk:note/n1?as=table)',
    '[a [b] c](tk:note/n1?as=table)',
    '[x](TK:NOTE/n1?as=table)',
    '[x](tk:note/n1?as=table "Bank")',
    'tk:note/n1',
    'Before [Shown here: table](tk:note/n1…',
    'Before [Shown here: chart…',
    'tk:kept/n1?as=table',
    JSON.stringify({ blocks: [{ text: '[x](tk:note/n1?as=table)' }] }),
  ])
    assert.doesNotMatch(hide(line), /n1|chart|here: table|as=table/, line);
  for (const own of [
    'Nothing to hide [here](https://example.com)',
    '[Shown here](https://example.com/a)',
    '[shown here: our plan]',
    '[Shown here: table of contents](https://example.com)',
  ])
    assert.equal(hide(own), own);
});
