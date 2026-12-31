// Requirements: container_layouts
// Where a note keeps its words, and changing one part of them (#3374).
import assert from 'node:assert/strict';
import test from 'node:test';
import { firstWords, partIn, placeInWords, readWords, withWords } from '../web/note-words.js';

const note = (content, role = 'element') => ({ role, content_json: JSON.stringify(content) });

test('words are found in each place a note can keep them', () => {
  for (const [content, key, words] of [
    [{ note: 'One' }, 'note', 'One'],
    [{ note: ' ', text: 'Two' }, 'text', 'Two'],
    [{ summary: 'Three' }, 'summary', 'Three'],
    [{ blocks: [{ type: 'image' }, { type: 'rich_text', text: 'Four' }] }, 'b1', 'Four'],
    [{ blocks: [{ type: 'image' }], note: 'Not shown' }, 'b1', ''],
    [{}, 'note', ''],
  ]) {
    assert.deepEqual([firstWords(note(content)), readWords(note(content), key)], [key, words]);
  }
  assert.equal(firstWords(note({ blocks: [{ type: 'image' }], note: 'Shown' }, 'container')), 'note');
  assert.equal(readWords({ content_json: '{broken' }, 'note'), '');
});

test('only the part that was changed is different afterwards', () => {
  const content = {
    id: 'x',
    fields: { cost: 5 },
    unknown: [1, { deep: true }],
    summary: 'Short',
    blocks: [
      { type: 'rich_text', text: 'A', mark: 7 },
      { type: 'image', src: 'a.png' },
      { type: 'text', text: 'B' },
    ],
  };
  assert.deepEqual(withWords(note(content), 'b0', 'New'), {
    ...content,
    blocks: [{ type: 'rich_text', text: 'New', mark: 7 }, content.blocks[1], content.blocks[2]],
  });
  assert.deepEqual(withWords(note(content), 'summary', ''), { ...content, summary: '' });
  assert.deepEqual(withWords(note({ blocks: [{ type: 'image' }] }), 'b1', 'New').blocks, [
    { type: 'image' },
    { type: 'rich_text', text: 'New' },
  ]);
});

test('two fields that held the same words stay the same', () => {
  assert.deepEqual(withWords(note({ note: 'A', text: 'A', body: 'C' }), 'note', 'B'), {
    note: 'B',
    text: 'B',
    body: 'C',
  });
  assert.deepEqual(withWords(note({ note: '', text: '' }), 'note', 'B'), { note: 'B', text: '' });
});

test('a part and a field that held the same words stay the same', () => {
  const content = { summary: 'A', body: 'C', blocks: [{ type: 'text', text: 'A' }] };
  assert.deepEqual(withWords(note(content), 'b0', 'B'), {
    summary: 'B',
    body: 'C',
    blocks: [{ type: 'text', text: 'B' }],
  });
});

test('line endings are read as a text box has them', () => {
  assert.equal(readWords(note({ note: 'a\r\nb\rc' }), 'note'), 'a\nb\nc');
});

test('a part is found again in a newer version, or not at all', () => {
  const text = (words) => ({ type: 'rich_text', text: words });
  const at = (was, now, key, saved) => partIn(note({ blocks: was }), note({ blocks: now }), key, saved);
  const [a, b, picture] = [text('A'), text('B'), { type: 'image' }];
  assert.equal(at([a, b], [a, b, b], 'b1', 'B'), 'b1', 'still there');
  assert.equal(at([a], [b, a], 'b0', 'A'), 'b1', 'moved');
  assert.equal(at([a], [text('A2')], 'b0', 'A'), 'b0', 'changed in place');
  assert.equal(at([a], [picture], 'b0', 'A'), null, 'something else is there now');
  assert.equal(at([a], [b, a, a], 'b0', 'A'), null, 'two of them');
  assert.equal(at([a, b], [b], 'b0', 'A'), null, 'removed');
  assert.equal(at([picture], [picture, picture], 'b1', ''), 'b2', 'not there yet');
  assert.equal(partIn(note({ blocks: [picture] }), note({ blocks: [picture, a] }), 'b1', '', 'A'), 'b1', 'just added');
  const locked = { ...a, privacy_tier: 'tier1_private' };
  assert.equal(at([a], [locked], 'b0', 'A'), null, 'it has a lock now');
});

test('the cursor goes where the words were pressed, past the signs that are not drawn', () => {
  const words = '# Beds\n\nTurn **the soil** in March';
  assert.equal(placeInWords(words, ''), 0);
  assert.equal(words.slice(placeInWords(words, 'BedsTurn the s')), 'oil** in March');
  assert.equal(words.slice(placeInWords(words, 'Beds')), '\n\nTurn **the soil** in March');
});
