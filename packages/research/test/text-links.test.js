// Links typed as text (packages/research/spec/59). The reader is a plain script with no page around it, so it runs here
// on its own. Spec section 81: test_research_app_text_links proves
// research_app_text_links.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const src = readFileSync(new URL('../src/js/89zzyt-text-read.js', import.meta.url), 'utf8');
const lxRead = new Function(`${src};return lxRead;`)();
const { readNotation } = createRequire(import.meta.url)('../../graph-spec/src/reader/notation.js');

const known = { kinds: { document: 'document' }, names: { 'big plan': 'n1', 'old map': 'n2' }, verbs: { governs: 1 } };
/** What a text reads as, in short: the names, the links as from|label|to|way, and each checklist with its steps. */
const read = (text, opt = known) => {
  const r = lxRead(text, opt);
  const name = Object.fromEntries(r.things.map((t) => [t.key, t.name]));
  return {
    names: r.things.map((t) => t.name),
    links: r.links.map((l) => [name[l.from], l.label, name[l.to], l.arrow].join('|')),
    lists: r.lists.map((l) => `${name[l.key]}: ${l.steps.map((s) => (s.done ? 'x ' : '- ') + s.text).join(', ')}`),
  };
};

describe('links typed as text', () => {
  test('arrows, labels, chains and groups read as in the plain notation', () => {
    const lines = [
      ...['a -> b', 'a->b', 'a --> b', 'a => b', 'a ==> b', 'a → b', 'a <- b', 'a <- b : x', 'a - b', 'a-b'],
      ...['a <-> b : knows', 'a ↔ b', 'a <> b', 'a -> b : prefers', 'a -> b: prefers', 'a -likes-> b'],
      ...['a -- likes --> b', 'a -> b -> c', 'a -> b -> c : x', 'a - b -> c', 'a -> b, c', 'a, b -> c : x'],
      ...['a -> {b, c}', '{a, b} -> c', 'a -> {b, c} : x', '"a -> b" -> c', 'a -> b // why', 'well-known -> x'],
      ...['Alice: works on\n  - Plan\n  - Budget', 'A -> b\na -> c'],
    ];
    for (const text of lines) {
      const want = readNotation(`// graph: g · Things · format 2\n${text}`);
      assert.deepEqual(want.problems, [], text);
      const got = read(text);
      assert.deepEqual(got.names.toSorted(), want.things.map((t) => t.name).toSorted(), text);
      const links = want.links.map((l) =>
        [l.from, l.type === 'RELATES_TO' ? '' : l.type, l.to, l.direction === 'one' ? 'to' : l.direction].join('|'),
      );
      assert.deepEqual(got.links.toSorted(), links.toSorted(), text);
    }
  });

  test('two names joined by a verb are a link without an arrow', () => {
    for (const [text, link] of [
      ['a prefers b', 'a|prefers|b|to'],
      ['Alice Smith works at Acme Ltd', 'Alice Smith|works at|Acme Ltd|to'],
      ['The board governs the plan', 'The board|governs|the plan|to'],
      ['big plan jumps over old map', 'big plan|jumps over|old map|to'],
      ['Alice [cannot stand] cold tea', 'Alice|cannot stand|cold tea|to'],
      ['a -->|likes| b', 'a|likes|b|to'],
      ['Bob is a Person', 'Bob|is a|Person|to'],
    ])
      assert.deepEqual(read(text).links, [link], text);
  });

  test('ordinary lines stay one note', () => {
    for (const text of [
      ...['Quick idea here', 'Buy milk, eggs', 'The sky is blue.', 'Who prefers tea?', 'Time: 10:30'],
      ...['See https://example.org/a-b', 'It is a good idea to test things often', '"Alice prefers tea"'],
    ])
      assert.deepEqual(read(text), { names: [text.replaceAll('"', '')], links: [], lists: [] }, text);
  });

  test('check items go in the note above them, or in To do', () => {
    assert.deepEqual(read('Shopping:\n- [ ] milk\n- [x] eggs').lists, ['Shopping: - milk, x eggs']);
    assert.deepEqual(read('- [ ] a -> b\n[] c').lists, ['To do: - a -> b, - c']);
    assert.deepEqual(read('- [ ] a -> b').links, [], 'a check item is never a link');
  });

  test('a kind is given only when the workspace has it, and pasted text reads arrows only', () => {
    assert.equal(lxRead('Guide is a Document', known).things[0].kind, 'document');
    assert.equal(lxRead('Bob is a Person', known).things[0].kind, '');
    assert.deepEqual(read('a prefers b', { ...known, arrows: true }).links, []);
  });
});
